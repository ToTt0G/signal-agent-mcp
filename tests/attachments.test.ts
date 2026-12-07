import { createHmac, randomBytes } from "node:crypto";
import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createHubApp } from "../src/app.js";
import { AppConfig } from "../src/config.js";
import { HubDatabase } from "../src/db/database.js";

function verifyStandardWebhookSignature(
  whsecSecret: string,
  headers: Record<string, string | string[] | undefined>,
  rawBody: string
): boolean {
  const id = String(headers["webhook-id"] ?? "");
  const ts = String(headers["webhook-timestamp"] ?? "");
  const sigHeader = String(headers["webhook-signature"] ?? "");
  const key = Buffer.from(whsecSecret.slice("whsec_".length), "base64");
  const expected =
    "v1," +
    createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest("base64");
  return sigHeader.split(" ").includes(expected);
}

function startLocalHttpServer(
  onRequest: (req: IncomingMessage, body: string, res: ServerResponse) => void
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

function makeConfig(): AppConfig {
  return {
    port: 8090,
    publicUrl: "https://signal-mcp.test",
    dataDir: ":memory:",
    signalCliUrl: "http://signal-cli.test",
    adminPassword: "pw",
    sessionSecret: "attachment-signing-secret-123456",
    localMcpApiKey: "local-t3-api-key",
    deviceName: "Test Hub",
    allowUnsafeLocalWebhooks: true,
  };
}

describe("Attachments, HTTP File Serving, Draft Revisions & Approvals Events", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it("uploads, views (image block + text preview), downloads safely via signed & Bearer URLs, and updates drafts", async () => {
    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

    const fileSrv = await startLocalHttpServer((req, _body, res) => {
      if (req.url === "/notes.txt") {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end("hello from url");
        return;
      }
      res.writeHead(404);
      res.end();
    });
    cleanups.push(fileSrv.close);

    const db = new HubDatabase(":memory:", true);
    db.setSetting("signal_account", "+15550000001");
    db.setSetting("approvals_chat_id", "group:approvals");

    const signalSent: Array<Record<string, unknown>> = [];
    let tsSeq = 5000;
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith("http://signal-cli.test")) {
        const rpc = JSON.parse(String(init?.body ?? "{}")) as {
          id: string;
          method: string;
          params?: Record<string, unknown>;
        };
        if (rpc.method === "send") {
          signalSent.push(rpc.params ?? {});
          return new Response(
            JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { timestamp: ++tsSeq } }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: true }), {
          status: 200,
        });
      }
      return fetch(input, init);
    }) as typeof fetch;

    const hub = createHubApp(makeConfig(), {
      db,
      fetchImpl: mockFetch,
      retryDelaysMs: [10],
      rateLimit: { capacity: 100, refillPerSec: 1000 },
    });

    const mcpCall = async (method: string, params: Record<string, unknown> = {}) => {
      const res = await hub.app.request("/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer local-t3-api-key",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      return (await res.json()) as { result: any };
    };

    // 1. upload_attachment via data_base64 (PNG)
    const upPng = await mcpCall("tools/call", {
      name: "upload_attachment",
      arguments: {
        filename: "chart.png",
        content_type: "image/png",
        data_base64: pngBase64,
        caption: "CPU spike",
      },
    });
    expect(upPng.result.isError).toBe(false);
    const pngAtt = upPng.result.structuredContent.attachment;
    expect(pngAtt.id).toMatch(/^att_/);
    expect(pngAtt.downloadUrl).toContain("/files/");

    // 2. upload_attachment via text_content (HTML - must download as attachment, never inline!)
    const upHtml = await mcpCall("tools/call", {
      name: "upload_attachment",
      arguments: {
        filename: "report.html",
        content_type: "text/html",
        text_content: "<script>alert(1)</script>",
      },
    });
    const htmlAtt = upHtml.result.structuredContent.attachment;

    // 3. upload_attachment via source_url
    const upUrl = await mcpCall("tools/call", {
      name: "upload_attachment",
      arguments: {
        filename: "remote-notes.txt",
        source_url: `${fileSrv.url}/notes.txt`,
      },
    });
    expect(upUrl.result.isError).toBe(false);
    const txtAtt = upUrl.result.structuredContent.attachment;

    // 4. get_attachment returns native MCP image block for PNG
    const getPng = await mcpCall("tools/call", {
      name: "get_attachment",
      arguments: { attachment_id: pngAtt.id },
    });
    expect(getPng.result.content).toHaveLength(2);
    expect(getPng.result.content[1]).toEqual({
      type: "image",
      data: pngBase64,
      mimeType: "image/png",
    });

    // 5. get_attachment returns text_preview for text file
    const getTxt = await mcpCall("tools/call", {
      name: "get_attachment",
      arguments: { attachment_id: txtAtt.id },
    });
    expect(getTxt.result.structuredContent.text_preview).toBe("hello from url");

    // 6. Signed download URL & Bearer endpoint + XSS Content-Disposition protection
    const signedUrlObj = new URL(pngAtt.downloadUrl);
    const dlOk = await hub.app.request(signedUrlObj.pathname + signedUrlObj.search);
    expect(dlOk.status).toBe(200);
    expect(dlOk.headers.get("content-disposition")).toContain("inline;");
    expect(dlOk.headers.get("x-content-type-options")).toBe("nosniff");

    const htmlUrlObj = new URL(htmlAtt.downloadUrl);
    const dlHtml = await hub.app.request(htmlUrlObj.pathname + htmlUrlObj.search);
    expect(dlHtml.status).toBe(200);
    expect(dlHtml.headers.get("content-disposition")).toContain("attachment;");

    const tampered = await hub.app.request(
      `${signedUrlObj.pathname}?exp=${signedUrlObj.searchParams.get("exp")}&sig=tampered`
    );
    expect(tampered.status).toBe(403);

    const expired = await hub.app.request(
      `${signedUrlObj.pathname}?exp=1000&sig=${signedUrlObj.searchParams.get("sig")}`
    );
    expect(expired.status).toBe(403);

    const bearerUnauth = await hub.app.request(`/mcp/attachments/${pngAtt.id}`);
    expect(bearerUnauth.status).toBe(401);
    const bearerOk = await hub.app.request(`/mcp/attachments/${pngAtt.id}`, {
      headers: { authorization: "Bearer local-t3-api-key" },
    });
    expect(bearerOk.status).toBe(200);

    // 7. Create draft with attachment, update_draft to swap attachments & repost preview, then send_draft
    db.upsertChat({
      id: "dm:+15552223333",
      chat_type: "dm",
      display_name: "Sarah",
      phone_number: "+15552223333",
      default_policy: "draft_only",
    });

    const created = await mcpCall("tools/call", {
      name: "create_draft",
      arguments: {
        chat: "Sarah",
        body: "First draft",
        attachment_ids: [pngAtt.id],
      },
    });
    expect(created.result.isError).toBe(false);
    const draftId = created.result.structuredContent.draft.id as string;
    expect(() => hub.attachmentService.deleteAttachment(pngAtt.id)).toThrow(
      "Remove this file from active drafts"
    );
    expect(db.getAttachment(pngAtt.id)).not.toBeNull();

    const updated = await mcpCall("tools/call", {
      name: "update_draft",
      arguments: {
        draft_id: draftId,
        body: "Revised draft with notes",
        add_attachment_ids: [txtAtt.id],
        remove_attachment_ids: [pngAtt.id],
      },
    });
    expect(updated.result.isError).toBe(false);
    expect(updated.result.structuredContent.notifiedApprovalsChat).toBe(true);
    expect(updated.result.structuredContent.attachments).toHaveLength(1);
    expect(updated.result.structuredContent.attachments[0].id).toBe(txtAtt.id);

    const sent = await mcpCall("tools/call", {
      name: "send_draft",
      arguments: { draft_id: draftId, confirmed_by_user: true },
    });
    expect(sent.result.isError).toBe(false);
    expect(sent.result.structuredContent.attachmentCount).toBe(1);
    const finalRpc = signalSent[signalSent.length - 1];
    expect(finalRpc.message).toBe("Revised draft with notes");
    expect(String((finalRpc.attachments as string[])[0])).toMatch(
      /^data:text\/plain;filename=remote-notes\.txt;base64,/
    );

    // 8. reply_in_approvals_chat sends text + attachments into approvals group
    const replyRes = await mcpCall("tools/call", {
      name: "reply_in_approvals_chat",
      arguments: {
        message: "Updated your draft!",
        attachment_ids: [pngAtt.id],
      },
    });
    expect(replyRes.result.isError).toBe(false);
    expect(replyRes.result.structuredContent.attachmentCount).toBe(1);

    const chatFile = hub.attachmentService.saveBuffer({
      buffer: Buffer.from("Chat attachment"),
      filename: "chat-file.txt",
      contentType: "text/plain",
      source: "signal_incoming",
      chatId: "dm:+15552223333",
      createdBy: "test",
    });
    const fileUrl = new URL(chatFile.downloadUrl);
    const filePath = fileUrl.pathname + fileUrl.search;
    expect((await hub.app.request(filePath)).status).toBe(200);

    db.setChatPolicy("dm:+15552223333", "ignored");
    const listed = await mcpCall("tools/call", {
      name: "list_attachments",
      arguments: { chat: "Sarah" },
    });
    expect(listed.result.structuredContent.attachments).toEqual([]);
    const unlisted = await mcpCall("tools/call", {
      name: "get_attachment",
      arguments: { attachment_id: chatFile.id },
    });
    expect(unlisted.result.isError).toBe(true);
    expect((await hub.app.request(filePath)).status).toBe(404);

    db.close();
  });

  it("delivers signed signal.approvals.message events via MCP Events webhook", async () => {
    const whsec = "whsec_" + randomBytes(32).toString("base64");
    const deliveries: Array<{ body: any; sigValid: boolean }> = [];

    const cbSrv = await startLocalHttpServer((req, rawBody, res) => {
      const parsed = JSON.parse(rawBody);
      const sigValid = verifyStandardWebhookSignature(whsec, req.headers, rawBody);
      if (parsed.type === "verification") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ challenge: parsed.challenge }));
        return;
      }
      deliveries.push({ body: parsed, sigValid });
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ok":true}');
    });
    cleanups.push(cbSrv.close);

    const db = new HubDatabase(":memory:", true);
    db.setSetting("signal_account", "+15550000001");
    db.setSetting("approvals_chat_id", "group:approvals");

    const hub = createHubApp(makeConfig(), {
      db,
      retryDelaysMs: [10],
      rateLimit: { capacity: 100, refillPerSec: 1000 },
    });

    const subRes = await hub.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer local-t3-api-key",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "events/subscribe",
        params: {
          name: "signal.approvals.message",
          arguments: {},
          delivery: {
            mode: "webhook",
            url: `${cbSrv.url}/approvals-cb`,
            secret: whsec,
          },
        },
      }),
    });
    expect(subRes.status).toBe(200);
    const subJson = (await subRes.json()) as { result: { id: string } };
    expect(subJson.result.id).toMatch(/^sub_/);

    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15550000001",
        timestamp: 12345,
        syncMessage: {
          sentMessage: {
            groupInfo: { groupId: "approvals", groupName: "Agent Approvals" },
            timestamp: 12345,
            message: "Draft a note to Sarah saying I'll call tomorrow",
          },
        },
      },
    });

    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].sigValid).toBe(true);
    expect(deliveries[0].body.name).toBe("signal.approvals.message");
    expect(deliveries[0].body.timestamp).toBe(new Date(deliveries[0].body.timestamp).toISOString());
    expect(deliveries[0].body.data.isTrustedOwnerCommand).toBe(true);
    expect(deliveries[0].body.data.body).toContain("Draft a note to Sarah");

    db.close();
  });
});
