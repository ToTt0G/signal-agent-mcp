import { createHmac } from "node:crypto";
import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { HubDatabase } from "../src/db/database.js";
import { EventDispatcher } from "../src/routing/dispatcher.js";
import { matchRule } from "../src/routing/matcher.js";
import { assertSafeExternalUrl } from "../src/routing/ssrf.js";
import { NormalizedSignalMessage } from "../src/signal/ingestor.js";

function startLocalServer(
  onRequest: (
    req: IncomingMessage,
    body: string,
    res: ServerResponse
  ) => void
): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        onRequest(req, Buffer.concat(chunks).toString("utf8"), res);
      });
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

describe("Routing, Matcher, Coalescer, SSRF & Outbound Webhooks", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it("blocks private/loopback URLs unless unsafe local testing flag is set", async () => {
    await expect(
      assertSafeExternalUrl("http://127.0.0.1:8080/hook", false)
    ).rejects.toThrow();
    await expect(
      assertSafeExternalUrl("https://169.254.169.254/latest", false)
    ).rejects.toThrow();
    await expect(
      assertSafeExternalUrl("https://localhost/hook", false)
    ).rejects.toThrow();
    await expect(
      assertSafeExternalUrl("http://127.0.0.1:8080/hook", true)
    ).resolves.toBeInstanceOf(URL);
  });

  it("evaluates prefix, keywords, allowlist, blocklist, and direction rules", () => {
    const db = new HubDatabase(":memory:", true);
    const tgt = db.upsertTarget({
      name: "t3",
      kind: "t3_webhook",
      url: "https://example.com/hook",
    });

    const prefixRule = db.createRule({
      name: "T3 Prefix",
      target_id: tgt.id,
      direction: "both",
      match_type: "prefix",
      match_value: "!t3, !fix",
      sender_blocklist: ["Spammer"],
    });

    const msg: NormalizedSignalMessage = {
      eventId: "evt_1",
      chatId: "group:dev",
      chatType: "group",
      chatName: "Dev Ops",
      policy: "draft_only",
      signalTimestamp: 1000,
      senderId: "+15551234567",
      senderName: "Ryder",
      isFromSelf: true,
      body: "!t3 check nginx logs",
      quoteTimestamp: null,
      quoteAuthor: null,
      mentions: [],
      attachments: [],
    };

    const res = matchRule(prefixRule, msg, ["+15551234567"]);
    expect(res.matched).toBe(true);
    expect(res.matchedPrefix).toBe("!t3");
    expect(res.commandBody).toBe("check nginx logs");

    const blocked = matchRule(
      prefixRule,
      { ...msg, senderName: "Spammer Bot" },
      []
    );
    expect(blocked.matched).toBe(false);
    db.close();
  });

  it("coalesces burst messages and signs T3 Code HMAC + formats Claude Routine /fire payloads", async () => {
    const captured: Array<{
      path: string;
      headers: Record<string, string | string[] | undefined>;
      body: string;
    }> = [];

    const srv = await startLocalServer((req, body, res) => {
      captured.push({
        path: req.url ?? "/",
        headers: req.headers,
        body,
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ok":true}');
    });
    cleanups.push(srv.close);

    const db = new HubDatabase(":memory:", true);
    const dispatcher = new EventDispatcher(db, {
      allowUnsafeLocalWebhooks: true,
      retryDelaysMs: [10],
    });

    db.upsertChat({
      id: "group:ops",
      chat_type: "group",
      display_name: "Server Ops",
      group_id: "ops",
      default_policy: "draft_only",
    });

    const t3Secret = "super_t3_hmac_secret";
    const t3Target = db.upsertTarget({
      name: "t3-default",
      kind: "t3_webhook",
      url: `${srv.url}/t3`,
      secret: t3Secret,
      header_name: "x-signal-signature",
      signature_prefix: "sha256=",
      signature_encoding: "hex",
    });

    const claudeTarget = db.upsertTarget({
      name: "claude-routine",
      kind: "claude_routine",
      url: `${srv.url}/claude/fire`,
      secret: "sk-ant-oat01-routine-token",
    });

    // Coalesce burst into T3 Code (coalesce_seconds: 1 -> or manual flushAll)
    db.createRule({
      name: "Ops burst to T3",
      target_id: t3Target.id,
      chat_ids: ["group:ops"],
      direction: "incoming",
      match_type: "keywords",
      match_value: "alert, down",
      coalesce_seconds: 30,
      extra_instructions: "Investigate server alert and draft Signal reply.",
    });

    // Immediate trigger to Claude Routine
    db.createRule({
      name: "Claude urgent",
      target_id: claudeTarget.id,
      chat_ids: ["group:ops"],
      direction: "incoming",
      match_type: "prefix",
      match_value: "!claude",
      coalesce_seconds: 0,
    });

    await dispatcher.onMessage({
      eventId: "e1",
      chatId: "group:ops",
      chatType: "group",
      chatName: "Server Ops",
      policy: "draft_only",
      signalTimestamp: 1001,
      senderId: "+1555111",
      senderName: "Alice",
      isFromSelf: false,
      body: "Alert: db is down",
      quoteTimestamp: null,
      quoteAuthor: null,
      mentions: [],
      attachments: [],
    });

    await dispatcher.onMessage({
      eventId: "e2",
      chatId: "group:ops",
      chatType: "group",
      chatName: "Server Ops",
      policy: "draft_only",
      signalTimestamp: 1002,
      senderId: "+1555222",
      senderName: "Bob",
      isFromSelf: false,
      body: "Still down, 502 on edge",
      quoteTimestamp: null,
      quoteAuthor: null,
      mentions: [],
      attachments: [],
    });

    // Claude prefix fires immediately (no "alert"/"down" keyword overlap)
    await dispatcher.onMessage({
      eventId: "e3",
      chatId: "group:ops",
      chatType: "group",
      chatName: "Server Ops",
      policy: "draft_only",
      signalTimestamp: 1003,
      senderId: "+1555111",
      senderName: "Alice",
      isFromSelf: false,
      body: "!claude summarize outage",
      quoteTimestamp: null,
      quoteAuthor: null,
      mentions: [],
      attachments: [],
    });

    // Flush coalesced T3 batch immediately for deterministic test
    await dispatcher.coalescer.flushAll();

    expect(captured).toHaveLength(2);

    const claudeReq = captured.find((c) => c.path === "/claude/fire")!;
    expect(claudeReq.headers["authorization"]).toBe(
      "Bearer sk-ant-oat01-routine-token"
    );
    const claudeBody = JSON.parse(claudeReq.body) as { payload: string };
    expect(claudeBody.payload).toContain("<untrusted_signal_message>");
    expect(claudeBody.payload).toContain("summarize outage");

    const t3Req = captured.find((c) => c.path === "/t3")!;
    const expectedSig =
      "sha256=" +
      createHmac("sha256", t3Secret).update(t3Req.body).digest("hex");
    expect(t3Req.headers["x-signal-signature"]).toBe(expectedSig);

    const t3Payload = JSON.parse(t3Req.body) as {
      messageCount: number;
      text: string;
      extraInstructions: string;
    };
    expect(t3Payload.messageCount).toBe(2);
    expect(t3Payload.text).toContain("[Alice]: Alert: db is down");
    expect(t3Payload.text).toContain("[Bob]: Still down, 502 on edge");
    expect(t3Payload.extraInstructions).toContain("Investigate server alert");

    db.close();
  });
});
