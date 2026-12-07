import { describe, expect, it } from "vitest";
import { createHubApp } from "../src/app.js";
import { AppConfig } from "../src/config.js";
import { HubDatabase } from "../src/db/database.js";
import { parseHistoryImportPayload } from "../src/services/history-import.js";

function makeConfig(): AppConfig {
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
  };
}

describe("Approvals Usage Guide, Pinning, History Time-Travel, Threads & Import", () => {
  it("posts & pins the Approvals guide on first save, supports !help shortcut, and falls back gracefully when pin fails", async () => {
    const db = new HubDatabase(":memory:", true);
    db.setSetting("signal_account", "+15550000001");
    db.setSetting("signal_uuid", "11111111-1111-1111-1111-111111111111");
    db.upsertChat({
      id: "group:appr1",
      chat_type: "group",
      display_name: "Agent Approvals",
      group_id: "appr1",
      default_policy: "ignored",
    });

    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    let pinBehavior: "sendPinMessage" | "fallbackPinMessage" | "unsupported" = "fallbackPinMessage";
    let ts = 1700000001000;

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/api/v1/rpc")) {
        const req = JSON.parse(String(init?.body ?? "{}")) as {
          id: string;
          method: string;
          params?: Record<string, unknown>;
        };
        rpcLog.push({ method: req.method, params: req.params ?? {} });

        if (req.method === "send") {
          return new Response(
            JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { timestamp: ++ts } }),
            { status: 200 }
          );
        }
        if (req.method === "sendPinMessage") {
          if (pinBehavior === "sendPinMessage") {
            return new Response(
              JSON.stringify({ jsonrpc: "2.0", id: req.id, result: {} }),
              { status: 200 }
            );
          }
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: req.id,
              error: { code: -32601, message: "Method not found: sendPinMessage" },
            }),
            { status: 200 }
          );
        }
        if (req.method === "pinMessage") {
          if (pinBehavior === "fallbackPinMessage") {
            return new Response(
              JSON.stringify({ jsonrpc: "2.0", id: req.id, result: {} }),
              { status: 200 }
            );
          }
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: req.id,
              error: { code: -32601, message: "Method not found: pinMessage" },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: {} }), {
          status: 200,
        });
      }
      return new Response("OK", { status: 200 });
    }) as typeof fetch;

    const hub = createHubApp(makeConfig(), {
      db,
      fetchImpl: mockFetch,
      rateLimit: { capacity: 100, refillPerSec: 1000 },
    });

    const login = await hub.app.request("/admin/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password: "admin-test-password" }).toString(),
    });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];

    // 1. Saving approvals chat automatically sends & pins usage guide once (with fallbackPinMessage)
    const saveRes = await hub.app.request("/admin/api/settings/approvals-chat", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ chatId: "group:appr1" }),
    });
    expect(saveRes.status).toBe(200);
    const saveJson = (await saveRes.json()) as any;
    expect(saveJson.guide.sent).toBe(true);
    expect(saveJson.guide.pinned).toBe(true);
    expect(saveJson.guide.pinMethod).toBe("pinMessage");

    // 2. Saving same approvals chat again does NOT duplicate guide (idempotent)
    const reSave = await hub.app.request("/admin/api/settings/approvals-chat", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ chatId: "group:appr1" }),
    });
    const reSaveJson = (await reSave.json()) as any;
    expect(reSaveJson.guide.alreadySent).toBe(true);
    expect(reSaveJson.guide.sent).toBe(false);

    // 3. MCP post_approvals_guide with force=true & unsupported pin still succeeds gracefully
    pinBehavior = "unsupported";
    const mcpGuide = await hub.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer local-t3-api-key",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "post_approvals_guide", arguments: { force: true, pin: true } },
      }),
    });
    const mcpGuideJson = ((await mcpGuide.json()) as any).result.structuredContent;
    expect(mcpGuideJson.sent).toBe(true);
    expect(mcpGuideJson.pinned).toBe(false);
    expect(mcpGuideJson.pinError).toContain("pinMessage");

    // 4. Typing !help in Approvals chat replies immediately with the usage guide
    const beforeSends = rpcLog.filter((r) => r.method === "send").length;
    const helpRes = await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15550000001",
        timestamp: 99999999,
        syncMessage: {
          sentMessage: {
            timestamp: 99999999,
            message: "!help",
            groupInfo: { groupId: "appr1" },
          },
        },
      },
    });
    expect(helpRes).toEqual({ handled: true, reason: "approvals_action" });
    const sendCalls = rpcLog.filter((r) => r.method === "send");
    expect(sendCalls).toHaveLength(beforeSends + 1);
    expect(String(sendCalls[sendCalls.length - 1].params.message)).toContain(
      "Approvals & Control Guide"
    );

    db.close();
  });

  it("navigates historical messages back in time, reconstructs quote threads, summarizes timelines, imports JSON/JSONL history, and bulk-archives ignored chats", async () => {
    const db = new HubDatabase(":memory:", true);
    db.setSetting("signal_account", "+15550000001");
    db.upsertContact({
      phone_number: "+15551110001",
      uuid: "aaaa-1111",
      display_name: "Alice",
    });
    db.upsertContact({
      phone_number: "+15552220002",
      uuid: "bbbb-2222",
      display_name: "Bob",
    });
    db.upsertChat({
      id: "group:eng",
      chat_type: "group",
      display_name: "Engineering",
      group_id: "eng",
      default_policy: "read_only",
    });
    db.upsertChat({
      id: "group:secret",
      chat_type: "group",
      display_name: "Ignored Secret",
      group_id: "secret",
      default_policy: "ignored",
    });
    db.upsertChat({
      id: "dm:+15551110001",
      chat_type: "dm",
      display_name: "Alice",
      phone_number: "+15551110001",
      default_policy: "draft_only",
    });

    const hub = createHubApp(makeConfig(), { db });
    const mcpCall = async (name: string, args: Record<string, unknown>) => {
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
      return ((await res.json()) as any).result;
    };

    // Import mixed JSON (Signal Desktop + standard fields) spanning multiple days + quote chain
    const day1 = Date.parse("2026-10-01T10:00:00Z");
    const day2 = Date.parse("2026-10-08T12:00:00Z");
    const day3 = Date.parse("2026-11-05T15:30:00Z");

    const login = await hub.app.request("/admin/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password: "admin-test-password" }).toString(),
    });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];

    const importPayload = [
      {
        chat: "Engineering",
        sent_at: day1,
        sourceNumber: "+15551110001",
        body: "Q4 planning thread starts here",
      },
      {
        chat: "Engineering",
        sent_at: day1 + 60_000,
        sourceNumber: "+15552220002",
        body: "Agreed — let us review database migrations",
        quote: { id: day1, authorNumber: "+15551110001" },
      },
      {
        chat: "Engineering",
        sent_at: day1 + 120_000,
        type: "outgoing",
        body: "Sounds good to me too",
        quote: { id: day1 + 60_000, authorNumber: "+15552220002" },
      },
      {
        chat: "Engineering",
        sent_at: day2,
        sourceNumber: "+15552220002",
        body: "Mid-October unrelated status check",
      },
      {
        chat: "Engineering",
        sent_at: day3,
        sourceNumber: "+15551110001",
        body: "November launch checklist ready",
        attachments: [],
      },
    ];

    const importRes = await hub.app.request("/admin/api/history/import", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ data: importPayload }),
    });
    expect(importRes.status).toBe(200);
    const importJson = (await importRes.json()) as any;
    expect(importJson.importedCount).toBe(5);
    expect(importJson.skippedDuplicates).toBe(0);

    // Re-importing JSONL skips duplicates cleanly and adds 1 new message
    const jsonlPayload = [
      JSON.stringify(importPayload[0]),
      JSON.stringify({
        chat: "Engineering",
        timestamp: day3 + 5000,
        sender: "+15551110001",
        isFromSelf: false,
        body: "Follow-up JSONL line",
      }),
    ].join("\n");

    const form = new FormData();
    form.append("file", new Blob([jsonlPayload], { type: "application/jsonl" }), "hist.jsonl");
    const importRes2 = await hub.app.request("/admin/api/history/import", {
      method: "POST",
      headers: { cookie },
      body: form,
    });
    expect(importRes2.status).toBe(200);
    const importJson2 = (await importRes2.json()) as any;
    expect(importJson2.importedCount).toBe(1);
    expect(importJson2.skippedDuplicates).toBe(1);

    // Add an attachment message to test has_attachment filter
    db.insertMessage({
      chat_id: "group:eng",
      signal_timestamp: day3 + 10_000,
      sender_id: "+15552220002",
      sender_name: "Bob",
      is_from_self: false,
      is_hub_sent: false,
      body: "Here is the checklist file",
      attachments_json: JSON.stringify([{ id: "att_missing" }]),
      raw_type: "dataMessage",
    });

    // Insert a message into ignored chat to verify privacy gates
    db.insertMessage({
      chat_id: "group:secret",
      signal_timestamp: day3,
      sender_id: "+15551110001",
      sender_name: "Alice",
      is_from_self: false,
      is_hub_sent: false,
      body: "top secret quote root",
      raw_type: "dataMessage",
    });

    // 1. Time-travel pagination: page backward via next_older_before_timestamp & asc order
    const p1 = (
      await mcpCall("get_messages", { chat: "Engineering", limit: 3, order: "desc" })
    ).structuredContent;
    expect(p1.total_matching).toBe(7);
    expect(p1.returned_count).toBe(3);
    expect(p1.has_more_older).toBe(true);
    expect(p1.has_more_newer).toBe(false);
    expect(p1.messages[0].signal_timestamp_iso).toBeTruthy();

    const p2 = (
      await mcpCall("get_messages", {
        chat: "Engineering",
        limit: 10,
        before_timestamp: p1.next_older_before_timestamp,
        order: "asc",
      })
    ).structuredContent;
    expect(p2.returned_count).toBe(4);
    expect(p2.messages[0].body).toBe("Q4 planning thread starts here");

    // 2. Date range & sender filters
    const octOnly = (
      await mcpCall("get_messages", {
        chat: "Engineering",
        since: "2026-10-07",
        until: "2026-10-10",
        sender: "Bob",
      })
    ).structuredContent;
    expect(octOnly.returned_count).toBe(1);
    expect(octOnly.messages[0].body).toContain("Mid-October");

    // 3. around_timestamp jump & has_attachment filter
    const around = (
      await mcpCall("get_messages", {
        chat: "Engineering",
        around_timestamp: day1 + 60_000,
        limit: 4,
      })
    ).structuredContent;
    expect(around.messages.some((m: any) => m.signal_timestamp === day1)).toBe(true);
    expect(around.messages.some((m: any) => m.signal_timestamp === day1 + 120_000)).toBe(
      true
    );

    const attOnly = (
      await mcpCall("get_messages", { chat: "Engineering", has_attachment: true })
    ).structuredContent;
    expect(attOnly.returned_count).toBe(1);
    expect(attOnly.messages[0].body).toBe("Here is the checklist file");

    // 4. get_thread reconstructs entire quote chain starting from leaf or middle reply!
    const threadRes = (
      await mcpCall("get_thread", {
        chat: "Engineering",
        timestamp: day1 + 120_000,
        context_before: 2,
        context_after: 2,
      })
    ).structuredContent;
    expect(threadRes.root.signal_timestamp).toBe(day1);
    expect(threadRes.thread_messages).toHaveLength(3);
    expect(threadRes.thread_messages[0].body).toBe("Q4 planning thread starts here");
    expect(threadRes.thread_messages[2].body).toBe("Sounds good to me too");

    // Ignored chat blocked on get_thread and get_chat_timeline
    const blockedThread = await mcpCall("get_thread", {
      chat: "Ignored Secret",
      timestamp: day3,
    });
    expect(blockedThread.isError).toBe(true);

    const blockedTimeline = await mcpCall("get_chat_timeline", {
      chat: "Ignored Secret",
    });
    expect(blockedTimeline.isError).toBe(true);

    // 5. get_chat_timeline summarizes months/days and top participants
    const timeline = (
      await mcpCall("get_chat_timeline", {
        chat: "Engineering",
        granularity: "month",
      })
    ).structuredContent;
    expect(timeline.total_messages).toBe(7);
    expect(timeline.buckets).toHaveLength(2); // 2026-10 and 2026-11
    expect(timeline.top_participants[0].sender_name).toBe("Alice");

    // 6. search_messages FTS5 finds imported historical messages & respects date bounds
    const fts = (
      await mcpCall("search_messages", {
        query: "migrations",
        since: "2026-10-01",
        until: "2026-10-02",
      })
    ).structuredContent;
    expect(fts.results).toHaveLength(1);
    expect(fts.navigationHint).toContain("get_thread");

    // 7. bulk-policy promotes ignored -> read_only without touching draft_only!
    const bulkRes = await hub.app.request("/admin/api/chats/bulk-policy", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ fromPolicy: "ignored", toPolicy: "read_only" }),
    });
    expect(bulkRes.status).toBe(200);
    const bulkJson = (await bulkRes.json()) as any;
    expect(bulkJson.updatedCount).toBe(1); // Only group:secret was ignored
    expect(db.getChat("group:secret")?.policy).toBe("read_only");
    expect(db.getChat("dm:+15551110001")?.policy).toBe("draft_only");

    // Verify parseHistoryImportPayload helper directly rejects empty payload
    expect(() => parseHistoryImportPayload("   ")).toThrow();

    db.close();
  });
});
