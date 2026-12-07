import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { createHubApp } from "../src/app.js";
import { AppConfig } from "../src/config.js";
import { HubDatabase } from "../src/db/database.js";
import { processStdioJsonRpcLine } from "../src/mcp/stdio.js";
import { parseMarkdownToSignalStyles, slimPayload } from "../src/services/formatting.js";
import { parseHistoryImportPayload } from "../src/services/history-import.js";

function makeConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 8090,
    publicUrl: "https://signal-mcp.test",
    dataDir: ":memory:",
    signalCliUrl: "http://signal-cli.test",
    adminPassword: "admin-test-password",
    sessionSecret: "session-secret-test",
    localMcpApiKey: "local-t3-api-key",
    deviceName: "Test Hub",
    allowUnsafeLocalWebhooks: true,
    ...overrides,
  };
}

function createRpcMock(
  log: Array<{ method: string; params: Record<string, unknown> }>,
  overrides?: Record<string, (params: Record<string, unknown>) => unknown>
): typeof fetch {
  let ts = 1750000000000;
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/v1/check")) {
      return new Response("OK", { status: 200 });
    }
    if (url.endsWith("/api/v1/rpc")) {
      const req = JSON.parse(String(init?.body ?? "{}")) as {
        id: string;
        method: string;
        params?: Record<string, unknown>;
      };
      const params = req.params ?? {};
      log.push({ method: req.method, params });
      if (overrides && req.method in overrides) {
        const result = overrides[req.method](params);
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: req.id, result }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (
        req.method === "send" ||
        req.method === "sendPollCreate" ||
        req.method === "remoteDelete" ||
        req.method === "sendAdminDelete"
      ) {
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { timestamp: ++ts } }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (req.method === "updateGroup") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: { groupId: (params.groupId as string) || "grpNew123==", timestamp: ++ts },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (req.method === "startLink") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: { deviceLinkUri: "sgnl://linkdevice?uuid=abc&pub_key=xyz" },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (req.method === "listDevices") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: [{ id: 1, name: "Primary Phone" }, { id: 2, name: "Hub" }],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (req.method === "listStickerPacks") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: [{ packId: "pack1", title: "Cats", installed: true }],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (req.method === "listIdentities") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: [{ number: "+15551110001", trustLevel: "TRUSTED_UNVERIFIED", safetyNumber: "11111 22222" }],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: req.id, result: {} }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response("OK", { status: 200 });
  }) as typeof fetch;
}

describe("Extended Signal MCP Capabilities (Waves 1, 2 & 3)", () => {
  it("parses Markdown to UTF-16 Signal textStyles and accurately remaps @mentions across emoji & markers", () => {
    // 😀 is 2 UTF-16 code units (indices 0..1)
    const raw = "😀 **bold** and *italic* ~~gone~~ `code` ||secret|| @Alice";
    const mentionIdx = raw.indexOf("@Alice");
    const res = parseMarkdownToSignalStyles(raw, [`${mentionIdx}:6:+15551110001`]);

    expect(res.message).toBe("😀 bold and italic gone code secret @Alice");
    expect(res.textStyles).toEqual([
      "3:4:BOLD",
      "12:6:ITALIC",
      "19:4:STRIKETHROUGH",
      "24:4:MONOSPACE",
      "29:6:SPOILER",
    ]);
    const expectedMentionStart = res.message.indexOf("@Alice");
    expect(res.mentions).toEqual([`${expectedMentionStart}:6:+15551110001`]);

    // Does not falsely italicize math expressions
    const math = parseMarkdownToSignalStyles("2 * 3 = 6 and **ok**");
    expect(math.message).toBe("2 * 3 = 6 and ok");
    expect(math.textStyles).toEqual(["14:2:BOLD"]);

    // slimPayload omits null/""/[]/{} while preserving false and 0
    expect(
      slimPayload({
        a: 0,
        b: false,
        c: null,
        d: "",
        e: [],
        f: {},
        g: "ok",
        nested: { x: null, y: 42 },
      })
    ).toEqual({ a: 0, b: false, g: "ok", nested: { y: 42 } });
  });

  it("supports rich draft options round-trip, auto-filled quoteMessage, edit_message, delete_message, pin/unpin, typing, read receipt, activity, export & prune", async () => {
    const db = new HubDatabase(":memory:", true);
    db.setSetting("signal_account", "+15550000001");
    db.setSetting("signal_uuid", "11111111-1111-1111-1111-111111111111");
    db.upsertChat({
      id: "dm:+15551110001",
      chat_type: "dm",
      display_name: "Alice",
      phone_number: "+15551110001",
      default_policy: "draft_only",
    });
    db.upsertChat({
      id: "group:ops",
      chat_type: "group",
      display_name: "Ops",
      group_id: "ops",
      default_policy: "auto_send",
    });
    db.upsertChat({
      id: "dm:+15559999999",
      chat_type: "dm",
      display_name: "Secret",
      phone_number: "+15559999999",
      default_policy: "ignored",
    });

    // Seed messages
    db.insertMessage({
      chat_id: "dm:+15551110001",
      signal_timestamp: 100000,
      sender_id: "+15551110001",
      sender_name: "Alice",
      is_from_self: false,
      is_hub_sent: false,
      body: "Can you check invoice #42?",
      raw_type: "dataMessage",
    });
    db.insertMessage({
      chat_id: "dm:+15559999999",
      signal_timestamp: 100001,
      sender_id: "+15559999999",
      sender_name: "Secret",
      is_from_self: false,
      is_hub_sent: false,
      body: "Ignored secret message",
      raw_type: "dataMessage",
    });

    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const hub = createHubApp(makeConfig(), {
      db,
      fetchImpl: createRpcMock(rpcLog),
      rateLimit: { capacity: 100, refillPerSec: 1000 },
    });

    const callTool = async (name: string, args: Record<string, unknown> = {}) => {
      const res = await hub.app.request("/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer local-t3-api-key",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });
      return ((await res.json()) as { result: any }).result;
    };

    // 1. Draft with rich options survives round-trip & auto-populates quoteMessage
    const draftRes = await callTool("create_draft", {
      chat: "Alice",
      body: "Checking **now** @Alice",
      quote_timestamp: 100000,
      mentions: ["17:6:+15551110001"],
      no_urgent: true,
      preview_url: "https://example.com/inv/42",
      preview_title: "Invoice 42",
    });
    expect(draftRes.isError).toBe(false);
    const draftId = draftRes.structuredContent.draft.id as string;

    const sendDraftRes = await callTool("send_draft", {
      draft_id: draftId,
      confirmed_by_user: true,
    });
    expect(sendDraftRes.isError).toBe(false);
    const sendCall = rpcLog.find((r) => r.method === "send")!;
    expect(sendCall.params.message).toBe("Checking now @Alice");
    expect(sendCall.params.textStyle).toEqual(["9:3:BOLD"]);
    expect(sendCall.params.mention).toEqual(["13:6:+15551110001"]);
    expect(sendCall.params.quoteTimestamp).toBe(100000);
    expect(sendCall.params.quoteAuthor).toBe("+15551110001");
    expect(sendCall.params.quoteMessage).toBe("Can you check invoice #42?");
    expect(sendCall.params.noUrgent).toBe(true);
    expect(sendCall.params.previewUrl).toBe("https://example.com/inv/42");

    // 2. edit_message on auto_send group updates SQLite body + FTS5 + extras
    const sentGroup = await callTool("send_message", {
      chat: "Ops",
      body: "Deploy v1 started",
    });
    const sentTs = sentGroup.structuredContent.timestamp as number;

    const edited = await callTool("edit_message", {
      chat: "Ops",
      target_timestamp: sentTs,
      body: "Deploy **v2** completed",
    });
    expect(edited.isError).toBe(false);
    expect(edited.structuredContent.body).toBe("Deploy v2 completed");
    expect(db.searchMessages({ query: "v2" })).toHaveLength(1);
    const storedAfterEdit = db.findMessageByTimestamp("group:ops", sentTs)!;
    expect(JSON.parse(storedAfterEdit.extras_json!).edited).toBe(true);

    // 3. delete_message on draft_only requires confirmed_by_user=true; on auto_send runs directly
    const delBlocked = await callTool("delete_message", {
      chat: "Alice",
      target_timestamp: 100000,
    });
    expect(delBlocked.isError).toBe(true);

    const delOk = await callTool("delete_message", {
      chat: "Ops",
      target_timestamp: sentTs,
    });
    expect(delOk.isError).toBe(false);
    expect(
      JSON.parse(db.findMessageByTimestamp("group:ops", sentTs)!.extras_json!).remote_deleted
    ).toBe(true);

    // 4. pin_message, unpin_message, send_typing, list_identities
    expect(
      (
        await callTool("pin_message", {
          chat: "Ops",
          target_author: "+15550000001",
          target_timestamp: sentTs,
        })
      ).isError
    ).toBe(false);
    expect(
      (
        await callTool("unpin_message", {
          chat: "Ops",
          target_author: "+15550000001",
          target_timestamp: sentTs,
        })
      ).isError
    ).toBe(false);
    expect((await callTool("send_typing", { chat: "Ops", stop: false })).isError).toBe(false);
    const idents = await callTool("list_identities", { contact: "Alice" });
    expect(idents.isError).toBe(false);
    expect(idents.structuredContent.identities).toHaveLength(1);

    // 5. chat_activity & send_read_receipt
    db.insertMessage({
      chat_id: "dm:+15551110001",
      signal_timestamp: Date.now() + 5000,
      sender_id: "+15551110001",
      sender_name: "Alice",
      is_from_self: false,
      is_hub_sent: false,
      body: "Ping — still waiting!",
      raw_type: "dataMessage",
    });
    const actBefore = await callTool("chat_activity", { only_unanswered: true });
    expect(actBefore.isError).toBe(false);
    expect(actBefore.structuredContent.chats[0].chat_id).toBe("dm:+15551110001");
    expect(actBefore.structuredContent.chats[0].unread_count).toBeGreaterThanOrEqual(2);

    const receiptRes = await callTool("send_read_receipt", {
      chat: "Alice",
      target_timestamps: [100000],
      type: "read",
    });
    expect(receiptRes.isError).toBe(false);
    const rcptRpc = rpcLog.find((r) => r.method === "sendReceipt")!;
    expect(rcptRpc.params.recipient).toBe("+15551110001");
    expect(rcptRpc.params.targetTimestamp).toEqual([100000]);
    expect(db.findMessageByTimestamp("dm:+15551110001", 100000)!.is_read).toBe(1);

    // 6. export_messages (JSON & CSV) excludes ignored chats & round-trips through history-import
    const expJson = await callTool("export_messages", { format: "json" });
    expect(expJson.isError).toBe(false);
    expect(
      expJson.structuredContent.messages.some((m: any) => m.chat_id === "dm:+15559999999")
    ).toBe(false);

    const expCsv = await callTool("export_messages", { format: "csv", chat: "Alice" });
    expect(expCsv.isError).toBe(false);
    expect(expCsv.structuredContent.csv).toContain("Can you check invoice #42?");

    const parsedFromCsv = parseHistoryImportPayload(expCsv.structuredContent.csv, { db });
    expect(parsedFromCsv.length).toBeGreaterThanOrEqual(2);
    expect(parsedFromCsv.some((m) => m.body === "Can you check invoice #42?")).toBe(true);

    const parsedFromJson = parseHistoryImportPayload(
      JSON.stringify(expJson.structuredContent),
      { db }
    );
    expect(parsedFromJson.length).toBe(expJson.structuredContent.messages.length);

    // signal-export keyed object format
    const signalExportPayload = JSON.stringify({
      Alice: [
        { date: "2026-11-10T12:00:00Z", sender: "+15551110001", body: "Hello from signal-export" },
        { date: "2026-11-10T12:01:00Z", sender: "Me", body: "Reply from signal-export" },
      ],
    });
    const parsedSignalExport = parseHistoryImportPayload(signalExportPayload, {
      db,
      ownAccount: "+15550000001",
    });
    expect(parsedSignalExport).toHaveLength(2);
    expect(parsedSignalExport[0].chat_id).toBe("dm:+15551110001");
    expect(parsedSignalExport[1].is_from_self).toBe(true);

    // 7. prune_messages requires confirm=true
    const pruneDenied = await callTool("prune_messages", { days: 30, confirm: false });
    expect(pruneDenied.isError).toBe(true);
    const pruneOk = await callTool("prune_messages", { days: 1, confirm: true });
    expect(pruneOk.isError).toBe(false);
    expect(pruneOk.structuredContent.deleted_count).toBeGreaterThanOrEqual(1);

    // 8. Zod .strict() rejects unknown arguments explicitly
    const unknownArg = await callTool("chat_activity", { nonexistent_flag: true });
    expect(unknownArg.isError).toBe(true);

    db.close();
  });

  it("supports FTS5 BM25 relevance sort, snippet(), prefix & LIKE fallback, and pagination", async () => {
    const db = new HubDatabase(":memory:", true);
    db.upsertChat({
      id: "group:docs",
      chat_type: "group",
      display_name: "Docs",
      group_id: "docs",
      default_policy: "read_only",
    });

    db.insertMessage({
      chat_id: "group:docs",
      signal_timestamp: 1000,
      sender_id: "+1",
      sender_name: "A",
      is_from_self: false,
      is_hub_sent: false,
      body: "kubernetes cluster backup",
      raw_type: "dataMessage",
    });
    db.insertMessage({
      chat_id: "group:docs",
      signal_timestamp: 2000,
      sender_id: "+1",
      sender_name: "A",
      is_from_self: false,
      is_hub_sent: false,
      body: "kubernetes kubernetes kubernetes deployment guide",
      raw_type: "dataMessage",
    });
    db.insertMessage({
      chat_id: "group:docs",
      signal_timestamp: 3000,
      sender_id: "+1",
      sender_name: "A",
      is_from_self: false,
      is_hub_sent: false,
      body: "Check https://example.org/inv-9988_special%20pdf for invoice_2026",
      raw_type: "dataMessage",
    });

    const hub = createHubApp(makeConfig(), { db });
    const search = async (args: Record<string, unknown>) => {
      const res = await hub.app.request("/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer local-t3-api-key",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "search_messages", arguments: args },
        }),
      });
      return ((await res.json()) as { result: any }).result.structuredContent;
    };

    // BM25 relevance puts the 3x-repeated match first, includes match_snippet
    const rel = await search({ query: "kubernetes", sort: "relevance" });
    expect(rel.total_matching).toBe(2);
    expect(rel.results[0].signal_timestamp).toBe(2000);
    expect(rel.results[0].match_snippet).toContain("[kubernetes]");

    // Pagination via offset
    const page2 = await search({ query: "kubernetes", sort: "recent", limit: 1, offset: 1 });
    expect(page2.total_matching).toBe(2);
    expect(page2.returned_count).toBe(1);
    expect(page2.results[0].signal_timestamp).toBe(1000);

    // Prefix wildcard matching
    const pref = await search({ query: "kuber*" });
    expect(pref.total_matching).toBe(2);

    // Escaped LIKE fallback for mid-word substring with % and _ (cannot match FTS5 word-prefix)
    const likeRes = await search({ query: "cial%20pd" });
    expect(likeRes.search_mode).toBe("like_fallback");
    expect(likeRes.total_matching).toBe(1);
    expect(likeRes.results[0].match_snippet).toContain("[cial%20pd]");

    // Verify % and _ are literally escaped (not wildcard-matching unrelated text)
    const literalWildcard = await search({ query: "invoice%9999" });
    expect(literalWildcard.total_matching).toBe(0);

    db.close();
  });

  it("supports Polls (create, monotonic vote_count, terminate) and Scheduled Messages atomic claim worker", async () => {
    const db = new HubDatabase(":memory:", true);
    db.setSetting("signal_account", "+15550000001");
    db.upsertChat({
      id: "group:auto",
      chat_type: "group",
      display_name: "Auto Team",
      group_id: "auto",
      default_policy: "auto_send",
    });
    db.upsertChat({
      id: "group:draft",
      chat_type: "group",
      display_name: "Draft Team",
      group_id: "draft",
      default_policy: "draft_only",
    });

    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const hub = createHubApp(makeConfig(), {
      db,
      fetchImpl: createRpcMock(rpcLog),
      rateLimit: { capacity: 100, refillPerSec: 1000 },
    });

    const callTool = async (name: string, args: Record<string, unknown> = {}) => {
      const res = await hub.app.request("/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer local-t3-api-key",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });
      return ((await res.json()) as { result: any }).result;
    };

    // Polls: auto_send creates immediately; draft_only stages draft
    const pollAuto = await callTool("create_poll", {
      chat: "Auto Team",
      question: "Lunch?",
      options: ["Tacos", "Sushi"],
      allow_multiple: false,
    });
    expect(pollAuto.isError).toBe(false);
    expect(pollAuto.structuredContent.mode).toBe("sent");
    const pollTs = pollAuto.structuredContent.timestamp as number;

    const pollDraft = await callTool("create_poll", {
      chat: "Draft Team",
      question: "Retro time?",
      options: ["10am", "2pm"],
    });
    expect(pollDraft.structuredContent.mode).toBe("draft_created");

    // Monotonic vote_count increments 1 -> 2
    const v1 = await callTool("vote_poll", {
      chat: "Auto Team",
      poll_author: "+15550000001",
      poll_timestamp: pollTs,
      option_indexes: [0],
    });
    const v2 = await callTool("vote_poll", {
      chat: "Auto Team",
      poll_author: "+15550000001",
      poll_timestamp: pollTs,
      option_indexes: [1],
    });
    expect(v1.structuredContent.vote_count).toBe(1);
    expect(v2.structuredContent.vote_count).toBe(2);

    const term = await callTool("terminate_poll", {
      chat: "Auto Team",
      poll_timestamp: pollTs,
    });
    expect(term.isError).toBe(false);

    // Scheduled Messages: schedule on auto_send & draft_only
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const futureIso = new Date(Date.now() + 3_600_000).toISOString();

    const sAuto = await callTool("schedule_message", {
      chat: "Auto Team",
      scheduled_at: pastIso,
      body: "Scheduled **standup** reminder",
    });
    expect(sAuto.isError).toBe(false);
    expect(sAuto.structuredContent.requiresApproval).toBe(false);

    const sDraft = await callTool("schedule_message", {
      chat: "Draft Team",
      scheduled_at: pastIso,
      body: "Needs approval first",
    });
    expect(sDraft.isError).toBe(false);
    expect(sDraft.structuredContent.requiresApproval).toBe(true);
    expect(sDraft.structuredContent.draftId).toMatch(/^drf_/);

    const sCancelTarget = await callTool("schedule_message", {
      chat: "Auto Team",
      scheduled_at: futureIso,
      body: "Cancel me",
    });
    const cancelRes = await callTool("cancel_scheduled_message", {
      scheduled_id: sCancelTarget.structuredContent.scheduled.id,
    });
    expect(cancelRes.isError).toBe(false);
    expect(cancelRes.structuredContent.cancelled).toBe(true);

    // Run scheduler worker: auto_send sends once; draft_only blocks unapproved send; second run is idempotent (0 claimed)
    const run1 = await hub.scheduler.processDueMessages();
    expect(run1).toEqual({ claimed: 2, sent: 1, failed: 1, cancelled: 0 });
    const run2 = await hub.scheduler.processDueMessages();
    expect(run2).toEqual({ claimed: 0, sent: 0, failed: 0, cancelled: 0 });

    const listed = await callTool("list_scheduled_messages", {});
    expect(listed.structuredContent.scheduled_messages).toHaveLength(3);

    db.close();
  });

  it("supports group/contact/device/sticker/pairing ops, safety flags, tool profiles, prompts, resources & stdio bridge", async () => {
    const db = new HubDatabase(":memory:", true);
    db.setSetting("signal_account", "+15550000001");
    db.upsertChat({
      id: "group:eng",
      chat_type: "group",
      display_name: "Engineering",
      group_id: "eng",
      default_policy: "auto_send",
    });
    db.upsertChat({
      id: "dm:+15558887777",
      chat_type: "dm",
      display_name: "Private Ignored",
      phone_number: "+15558887777",
      default_policy: "ignored",
    });
    db.insertMessage({
      chat_id: "dm:+15558887777",
      signal_timestamp: 5000,
      sender_id: "+15558887777",
      sender_name: "Private Ignored",
      is_from_self: false,
      is_hub_sent: false,
      body: "do not expose via resource",
      raw_type: "dataMessage",
    });

    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const mockFetch = createRpcMock(rpcLog);

    // 1. Default config: dangerous tools hidden & blocked; ?profile=core returns 26 tools
    const hubDefault = createHubApp(makeConfig(), {
      db,
      fetchImpl: mockFetch,
      rateLimit: { capacity: 100, refillPerSec: 1000 },
    });

    const rpcPost = async (
      app: typeof hubDefault.app,
      method: string,
      params: Record<string, unknown> = {},
      path = "/mcp"
    ) => {
      const res = await app.request(path, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer local-t3-api-key",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      return (await res.json()) as { result?: any; error?: any };
    };

    const init = await rpcPost(hubDefault.app, "initialize", {
      protocolVersion: "2026-07-28",
    });
    expect(init.result.capabilities).toEqual({
      tools: {},
      events: {},
      prompts: {},
      resources: {},
    });

    const fullList = await rpcPost(hubDefault.app, "tools/list");
    expect(fullList.result.tools).toHaveLength(69);
    expect(
      fullList.result.tools.some((t: any) => t.name === "terminate_group")
    ).toBe(false);

    const coreList = await rpcPost(hubDefault.app, "tools/list", {}, "/mcp?profile=core");
    expect(coreList.result.tools).toHaveLength(26);

    const blockedDanger = await rpcPost(hubDefault.app, "tools/call", {
      name: "terminate_group",
      arguments: { chat: "Engineering", confirm: true },
    });
    expect(blockedDanger.result.isError).toBe(true);
    expect(blockedDanger.result.structuredContent.error).toContain(
      "ENABLE_DANGEROUS_ACCOUNT_TOOLS=true"
    );

    // 2. MCP Prompts & Resources (+ ignored chat gate!)
    const promptsList = await rpcPost(hubDefault.app, "prompts/list");
    expect(promptsList.result.prompts.map((p: any) => p.name)).toEqual([
      "catch_up",
      "summarize_chat",
      "draft_reply",
      "triage_approvals",
      "search_and_analyze",
    ]);

    const gotPrompt = await rpcPost(hubDefault.app, "prompts/get", {
      name: "draft_reply",
      arguments: { chat: "Engineering", intent: "Confirm release" },
    });
    expect(gotPrompt.result.messages[0].content.text).toContain("Confirm release");

    const resList = await rpcPost(hubDefault.app, "resources/list");
    expect(resList.result.resources.map((r: any) => r.uri)).toEqual([
      "signal://status",
      "signal://chats",
      "signal://drafts/pending",
    ]);
    const tmplList = await rpcPost(hubDefault.app, "resources/templates/list");
    expect(tmplList.result.resourceTemplates).toHaveLength(2);

    const statusRes = await rpcPost(hubDefault.app, "resources/read", {
      uri: "signal://status",
    });
    expect(JSON.parse(statusRes.result.contents[0].text).linkedAccount).toBe(
      "+15550000001"
    );

    const ignoredRes = await rpcPost(hubDefault.app, "resources/read", {
      uri: "signal://chat/dm%3A%2B15558887777/recent",
    });
    expect(ignoredRes.error).toBeDefined();
    expect(ignoredRes.error.message).toContain('policy "ignored"');

    // 3. MCP_READONLY filters tools/list to readOnlyHint=true & blocks writes
    const hubReadonly = createHubApp(makeConfig({ mcpReadonly: true }), {
      db,
      fetchImpl: mockFetch,
    });
    const roList = await rpcPost(hubReadonly.app, "tools/list");
    expect(roList.result.tools.every((t: any) => t.annotations.readOnlyHint === true)).toBe(
      true
    );
    const roBlocked = await rpcPost(hubReadonly.app, "tools/call", {
      name: "send_message",
      arguments: { chat: "Engineering", body: "blocked" },
    });
    expect(roBlocked.result.isError).toBe(true);
    expect(roBlocked.result.structuredContent.error).toContain("MCP_READONLY=true");

    // 4. ENABLE_DANGEROUS_ACCOUNT_TOOLS=true unlocks all 71 tools & group/contact/device/sticker ops work
    const hubFull = createHubApp(
      makeConfig({ enableDangerousAccountTools: true }),
      {
        db,
        fetchImpl: mockFetch,
        rateLimit: { capacity: 100, refillPerSec: 1000 },
      }
    );
    const dangerList = await rpcPost(hubFull.app, "tools/list");
    expect(dangerList.result.tools).toHaveLength(71);

    expect(
      (
        await rpcPost(hubFull.app, "tools/call", {
          name: "create_group",
          arguments: { name: "New Squad", members: ["+15551110001"] },
        })
      ).result.isError
    ).toBe(false);
    expect(
      (
        await rpcPost(hubFull.app, "tools/call", {
          name: "update_group",
          arguments: {
            chat: "Engineering",
            member_label: "Bot",
            member_label_emoji: "🤖",
            invite_link_mode: "enabled-with-approval",
          },
        })
      ).result.isError
    ).toBe(false);
    expect(
      (
        await rpcPost(hubFull.app, "tools/call", {
          name: "set_expiration_timer",
          arguments: { chat: "Engineering", seconds: 3600 },
        })
      ).result.isError
    ).toBe(false);
    expect(
      (
        await rpcPost(hubFull.app, "tools/call", {
          name: "admin_delete_message",
          arguments: {
            chat: "Engineering",
            target_author: "+15551110001",
            target_timestamp: 12345,
            confirm: true,
          },
        })
      ).result.isError
    ).toBe(false);
    expect(
      (
        await rpcPost(hubFull.app, "tools/call", {
          name: "terminate_group",
          arguments: { chat: "Engineering", confirm: true },
        })
      ).result.isError
    ).toBe(false);
    expect(
      (
        await rpcPost(hubFull.app, "tools/call", {
          name: "trust_identity",
          arguments: { contact: "+15551110001", trust_all_known_keys: true },
        })
      ).result.isError
    ).toBe(false);
    expect(
      (await rpcPost(hubFull.app, "tools/call", { name: "list_devices", arguments: {} }))
        .result.structuredContent.devices
    ).toHaveLength(2);
    expect(
      (
        await rpcPost(hubFull.app, "tools/call", {
          name: "list_sticker_packs",
          arguments: {},
        })
      ).result.structuredContent.sticker_packs
    ).toHaveLength(1);
    expect(
      (
        await rpcPost(hubFull.app, "tools/call", {
          name: "send_sticker",
          arguments: { chat: "Engineering", sticker: "pack1:0" },
        })
      ).result.isError
    ).toBe(false);
    expect(
      (
        await rpcPost(hubFull.app, "tools/call", {
          name: "pairing_status",
          arguments: {},
        })
      ).result.structuredContent.linked
    ).toBe(true);

    // 5. Stdio JSON-RPC line handler (local in-process & remote proxy)
    const stdioLocal = await processStdioJsonRpcLine(
      JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" }),
      { mode: "local", mcpServer: hubDefault.mcpServer, profile: "core" }
    );
    expect(JSON.parse(stdioLocal!).result.tools).toHaveLength(26);

    const stdioRemote = await processStdioJsonRpcLine(
      JSON.stringify({ jsonrpc: "2.0", id: 8, method: "ping" }),
      {
        mode: "remote",
        hubUrl: "https://hub.example",
        apiKey: "local-t3-api-key",
        fetchImpl: (async (_url, init) => {
          const req = new Request("http://localhost/mcp", {
            method: "POST",
            headers: init?.headers,
            body: init?.body,
          });
          return hubDefault.app.fetch(req);
        }) as typeof fetch,
      }
    );
    expect(JSON.parse(stdioRemote!).id).toBe(8);

    db.close();
  });

  it("captures rich signal-cli events in SignalIngestor extras_json and supports idempotent migrations", async () => {
    const db = new HubDatabase(":memory:", true);
    db.setSetting("signal_account", "+15550000001");
    db.upsertChat({
      id: "group:rich",
      chat_type: "group",
      display_name: "Rich Group",
      group_id: "rich",
      default_policy: "read_only",
    });

    const hub = createHubApp(makeConfig(), { db });

    // Poll create + vote + terminate
    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15551110001",
        sourceName: "Alice",
        timestamp: 40001,
        dataMessage: {
          timestamp: 40001,
          groupInfo: { groupId: "rich" },
          pollCreate: { question: "Ship today?", options: ["Yes", "No"], allowMultiple: false },
          previews: [{ url: "https://example.com", title: "Release Notes" }],
          expiresInSeconds: 86400,
        },
      },
    });
    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15552220002",
        sourceName: "Bob",
        timestamp: 40002,
        dataMessage: {
          timestamp: 40002,
          groupInfo: { groupId: "rich" },
          pollVote: { targetSentTimestamp: 40001, optionIndexes: [0], voteCount: 1 },
        },
      },
    });
    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15551110001",
        sourceName: "Alice",
        timestamp: 40003,
        dataMessage: {
          timestamp: 40003,
          groupInfo: { groupId: "rich" },
          pollTerminate: { targetSentTimestamp: 40001 },
        },
      },
    });

    const pollRow = db.findMessageByTimestamp("group:rich", 40001)!;
    expect(pollRow.body).toBe("[Poll] Ship today?");
    const pollExtras = JSON.parse(pollRow.extras_json!);
    expect(pollExtras.poll_create.question).toBe("Ship today?");
    expect(pollExtras.poll_votes["+15552220002"].option_indexes).toEqual([0]);
    expect(pollExtras.poll_terminated).toBe(true);
    expect(pollExtras.expires_in_seconds).toBe(86400);

    // Edit + Pin + RemoteDelete + Read sync
    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15551110001",
        sourceName: "Alice",
        timestamp: 40010,
        dataMessage: {
          timestamp: 40010,
          groupInfo: { groupId: "rich" },
          message: "Original typo",
          viewOnce: true,
        },
      },
    });
    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15551110001",
        sourceName: "Alice",
        timestamp: 40011,
        editMessage: {
          targetSentTimestamp: 40010,
          dataMessage: {
            timestamp: 40011,
            groupInfo: { groupId: "rich" },
            message: "Corrected body",
          },
        },
      },
    });
    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15551110001",
        timestamp: 40012,
        dataMessage: {
          timestamp: 40012,
          groupInfo: { groupId: "rich" },
          pinMessage: { targetSentTimestamp: 40010, pinDurationSeconds: -1 },
        },
      },
    });
    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15551110001",
        timestamp: 40013,
        dataMessage: {
          timestamp: 40013,
          groupInfo: { groupId: "rich" },
          remoteDelete: { targetSentTimestamp: 40010 },
        },
      },
    });
    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15550000001",
        timestamp: 40014,
        syncMessage: {
          readMessages: [{ senderNumber: "+15551110001", timestamp: 40010 }],
        },
      },
    });

    const msg40010 = db.findMessageByTimestamp("group:rich", 40010)!;
    expect(msg40010.body).toBe("Corrected body");
    expect(msg40010.is_read).toBe(1);
    const extras40010 = JSON.parse(msg40010.extras_json!);
    expect(extras40010.edited).toBe(true);
    expect(extras40010.edit_history[0].previous_body).toBe("Original typo");
    expect(extras40010.pinned).toBe(true);
    expect(extras40010.remote_deleted).toBe(true);
    expect(extras40010.view_once).toBe(true);

    // Verify idempotent migration on legacy pre-Wave1 SQLite database without losing data
    const tmpDir = mkdtempSync(join(tmpdir(), "sah-mig-"));
    try {
      const legacyPath = join(tmpDir, "legacy.db");
      const rawDb = new DatabaseSync(legacyPath);
      rawDb.exec(`
        CREATE TABLE chats (id TEXT PRIMARY KEY, chat_type TEXT NOT NULL, display_name TEXT NOT NULL, phone_number TEXT, uuid TEXT, group_id TEXT, policy TEXT NOT NULL DEFAULT 'ignored', metadata_json TEXT, last_message_at INTEGER, updated_at TEXT NOT NULL);
        CREATE TABLE messages (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, signal_timestamp INTEGER NOT NULL, sender_id TEXT NOT NULL, sender_name TEXT NOT NULL, is_from_self INTEGER NOT NULL DEFAULT 0, is_hub_sent INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL DEFAULT '', quote_timestamp INTEGER, quote_author TEXT, mentions_json TEXT, attachments_json TEXT, reactions_json TEXT, raw_type TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE drafts (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, body TEXT NOT NULL, quote_timestamp INTEGER, quote_author TEXT, reason TEXT, created_by TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', approval_msg_timestamp INTEGER, sent_signal_timestamp INTEGER, error_message TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE group_members (chat_id TEXT NOT NULL, member_key TEXT NOT NULL, contact_id TEXT, phone_number TEXT, uuid TEXT, username TEXT, role TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (chat_id, member_key, role));
        INSERT INTO chats VALUES ('dm:+15551234567', 'dm', 'Legacy User', '+15551234567', NULL, NULL, 'read_only', NULL, 1000, '2026-01-01T00:00:00Z');
        INSERT INTO messages VALUES ('msg_legacy', 'dm:+15551234567', 1000, '+15551234567', 'Legacy User', 0, 0, 'legacy preserved body', NULL, NULL, NULL, NULL, NULL, 'dataMessage', '2026-01-01T00:00:00Z');
      `);
      rawDb.close();

      // Open twice to verify 100% idempotency and FTS5 rebuild safeguard
      const migrated1 = new HubDatabase(legacyPath, true);
      expect(migrated1.getMessage("msg_legacy")?.body).toBe("legacy preserved body");
      expect(migrated1.searchMessages({ query: "preserved" })).toHaveLength(1);
      migrated1.close();

      const migrated2 = new HubDatabase(legacyPath, true);
      expect(migrated2.getMessage("msg_legacy")?.is_read).toBe(0);
      migrated2.close();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
    db.close();
  });
});
