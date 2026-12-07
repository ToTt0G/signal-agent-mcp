import { describe, expect, it } from "vitest";
import { HubDatabase } from "../src/db/database.js";
import { AttachmentService } from "../src/services/attachments.js";
import { DraftService, PolicyError } from "../src/services/drafts.js";
import { SignalCliClient } from "../src/signal/client.js";

function createMockFetch(sentLog: Array<{ method: string; params: Record<string, unknown> }>) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/v1/rpc")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        id: string;
        method: string;
        params?: Record<string, unknown>;
      };
      if (body.method === "send") {
        sentLog.push({ method: body.method, params: body.params ?? {} });
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { timestamp: 1700000000100 + sentLog.length },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: [] }), {
        status: 200,
      });
    }
    return new Response("OK", { status: 200 });
  }) as typeof fetch;
}

describe("Database, Privacy Gate, FTS5 Search & Draft Policy Enforcement", () => {
  it("enforces ignored privacy gate on queries & FTS5 search", () => {
    const db = new HubDatabase(":memory:", true);
    db.upsertChat({
      id: "dm:+15550001111",
      chat_type: "dm",
      display_name: "Secret Contact",
      phone_number: "+15550001111",
      default_policy: "ignored",
    });
    db.upsertChat({
      id: "group:ops1",
      chat_type: "group",
      display_name: "Homelab Ops",
      group_id: "ops1",
      default_policy: "draft_only",
    });

    // Even if a message somehow existed in an ignored chat, queries exclude it
    db.insertMessage({
      chat_id: "dm:+15550001111",
      signal_timestamp: 1000,
      sender_id: "+15550001111",
      sender_name: "Secret Contact",
      is_from_self: false,
      is_hub_sent: false,
      body: "top secret password xyzzy",
      raw_type: "dataMessage",
    });
    db.insertMessage({
      chat_id: "group:ops1",
      signal_timestamp: 2000,
      sender_id: "+15552223333",
      sender_name: "Alice",
      is_from_self: false,
      is_hub_sent: false,
      body: "server disk alert on node-01",
      raw_type: "dataMessage",
    });

    expect(db.getMessages({})).toHaveLength(1);
    expect(db.getMessages({})[0].chat_id).toBe("group:ops1");
    expect(db.searchMessages({ query: "xyzzy" })).toHaveLength(0);
    const hits = db.searchMessages({ query: "disk alert" });
    expect(hits).toHaveLength(1);
    expect(hits[0].chat_display_name).toBe("Homelab Ops");
    db.close();
  });

  it("enforces ignored, read_only, draft_only, and auto_send policies on drafts & sends", async () => {
    const db = new HubDatabase(":memory:", true);
    db.setSetting("signal_account", "+15559990000");

    const sentLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const signalClient = new SignalCliClient(
      "http://signal-cli.test",
      db,
      createMockFetch(sentLog)
    );
    const attachmentService = new AttachmentService(db, {
      port: 8090,
      publicUrl: "https://signal-mcp.test",
      dataDir: ":memory:",
      signalCliUrl: "http://signal-cli.test",
      adminPassword: "pw",
      sessionSecret: "sec",
      localMcpApiKey: "key",
      deviceName: "Test",
      allowUnsafeLocalWebhooks: true,
    });
    const draftEvents: Array<{ status: string; draftId: string }> = [];
    const draftService = new DraftService(
      db,
      signalClient,
      attachmentService,
      async (evt) => {
        draftEvents.push({ status: evt.status, draftId: evt.draftId });
      }
    );

    db.upsertChat({
      id: "dm:+111",
      chat_type: "dm",
      display_name: "Ignored Person",
      phone_number: "+111",
      default_policy: "ignored",
    });
    db.upsertChat({
      id: "dm:+222",
      chat_type: "dm",
      display_name: "Read Only Person",
      phone_number: "+222",
      default_policy: "read_only",
    });
    db.upsertChat({
      id: "dm:+333",
      chat_type: "dm",
      display_name: "Draft Person",
      phone_number: "+333",
      default_policy: "draft_only",
    });
    db.upsertChat({
      id: "group:auto",
      chat_type: "group",
      display_name: "Auto Group",
      group_id: "auto",
      default_policy: "auto_send",
    });

    await expect(
      draftService.sendOrDraftMessage({
        chatId: "dm:+111",
        body: "hi",
        createdBy: "test",
      })
    ).rejects.toThrow(PolicyError);

    await expect(
      draftService.createDraft({
        chatId: "dm:+222",
        body: "hi",
        createdBy: "test",
      })
    ).rejects.toThrow(PolicyError);

    // draft_only forces sendOrDraftMessage into creating a pending draft instead of sending
    const draftResult = await draftService.sendOrDraftMessage({
      chatId: "Draft Person",
      body: "Running 10 minutes late",
      reason: "User asked",
      createdBy: "dot-agent",
    });
    expect(draftResult.mode).toBe("draft_created");
    expect(draftResult.sent).toBe(false);
    expect(sentLog).toHaveLength(0);

    if (draftResult.mode !== "draft_created") throw new Error("unreachable");
    const editRes = await draftService.updateDraftBody(
      draftResult.draft.id,
      "Running 15 minutes late!"
    );
    expect(editRes.ok).toBe(true);
    expect(editRes.draft?.body).toBe("Running 15 minutes late!");

    const sendRes = await draftService.approveAndSendDraft(
      draftResult.draft.id,
      "user"
    );
    expect(sendRes.ok).toBe(true);
    expect(sendRes.draft?.status).toBe("sent");
    expect(sentLog).toHaveLength(1);
    expect(sentLog[0].params.message).toBe("Running 15 minutes late!");

    // Cannot edit or re-send an already sent draft
    const reEdit = await draftService.updateDraftBody(draftResult.draft.id, "nope");
    expect(reEdit.ok).toBe(false);
    const reSend = await draftService.approveAndSendDraft(draftResult.draft.id, "user");
    expect(reSend.ok).toBe(false);

    // auto_send sends directly
    const autoRes = await draftService.sendOrDraftMessage({
      chatId: "group:auto",
      body: "Deploy succeeded",
      createdBy: "t3",
    });
    expect(autoRes.mode).toBe("sent");
    expect(autoRes.sent).toBe(true);
    expect(sentLog).toHaveLength(2);
    expect(sentLog[1].params.groupId).toBe("auto");

    expect(draftEvents.map((e) => e.status)).toEqual(["pending", "pending", "sent"]);
    db.close();
  });
});
