import { describe, expect, it } from "vitest";
import { createHubApp } from "../src/app.js";
import { AppConfig } from "../src/config.js";
import { HubDatabase } from "../src/db/database.js";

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

function createRpcMock(log: Array<{ method: string; params: Record<string, unknown> }>): typeof fetch {
  let ts = 1760000000000;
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
      log.push({ method: req.method, params: req.params ?? {} });
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { timestamp: ++ts } }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }
    return new Response("OK", { status: 200 });
  }) as typeof fetch;
}

function seedDirectory(db: HubDatabase) {
  db.setSetting("signal_account", "+15550000001");
  db.setSetting("signal_uuid", "11111111-1111-1111-1111-111111111111");
  db.setSetting("approvals_chat_id", "group:approvalsGrp==");

  const alice = db.upsertContact({
    phone_number: "+15551110001",
    uuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    display_name: "Alice Anderson",
    given_name: "Alice",
    username: "alice.01",
  });
  const bob = db.upsertContact({
    uuid: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
    display_name: "Bob Builder",
    given_name: "Bob",
  });
  const asa = db.upsertContact({
    uuid: "cccccccc-cccc-cccc-cccc-cccccccccccc",
    display_name: "Åsa Lind",
    given_name: "Åsa",
  });
  const alex1 = db.upsertContact({
    phone_number: "+15551110004",
    uuid: "dddddddd-dddd-dddd-dddd-dddddddddddd",
    display_name: "Alex Smith",
    given_name: "Alex",
  });
  const alex2 = db.upsertContact({
    phone_number: "+15551110005",
    uuid: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
    display_name: "Alex Jones",
    given_name: "Alex",
  });
  const outsider = db.upsertContact({
    phone_number: "+15559990001",
    uuid: "ffffffff-ffff-ffff-ffff-ffffffffffff",
    display_name: "Charlie External",
    given_name: "Charlie",
  });

  db.upsertEntityContext({
    entity_type: "contact",
    entity_id: bob.id,
    aliases: ["OnCall Lead"],
    updated_by: "test",
  });

  db.upsertChat({
    id: "group:teamGrp==",
    chat_type: "group",
    display_name: "Engineering Team",
    group_id: "teamGrp==",
    default_policy: "auto_send",
  });
  db.replaceGroupMembers("group:teamGrp==", [
    {
      member_key: alice.uuid!,
      contact_id: alice.id,
      phone_number: alice.phone_number,
      uuid: alice.uuid,
      role: "admin",
    },
    {
      member_key: bob.uuid!,
      contact_id: bob.id,
      uuid: bob.uuid,
      role: "member",
    },
    {
      member_key: asa.uuid!,
      contact_id: asa.id,
      uuid: asa.uuid,
      role: "member",
    },
    {
      member_key: alex1.uuid!,
      contact_id: alex1.id,
      phone_number: alex1.phone_number,
      uuid: alex1.uuid,
      role: "member",
    },
    {
      member_key: alex2.uuid!,
      contact_id: alex2.id,
      phone_number: alex2.phone_number,
      uuid: alex2.uuid,
      role: "member",
    },
  ]);

  db.upsertChat({
    id: "dm:+15551110001",
    chat_type: "dm",
    display_name: "Alice Anderson",
    phone_number: "+15551110001",
    uuid: alice.uuid,
    default_policy: "draft_only",
  });
  db.upsertChat({
    id: "group:approvalsGrp==",
    chat_type: "group",
    display_name: "Agent Approvals",
    group_id: "approvalsGrp==",
    default_policy: "ignored",
  });
  db.replaceGroupMembers("group:approvalsGrp==", [
    {
      member_key: alice.uuid!,
      contact_id: alice.id,
      phone_number: alice.phone_number,
      uuid: alice.uuid,
      role: "admin",
    },
  ]);

  return { alice, bob, asa, alex1, alex2, outsider };
}

describe("First-Class Ergonomic Signal @Mentions", () => {
  it("resolves inline @Name, multi-word, Unicode, UUID-first, Markdown + emoji offsets, and code skips", async () => {
    const db = new HubDatabase(":memory:", true);
    const { alice, bob, asa } = seedDirectory(db);
    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const hub = createHubApp(makeConfig(), {
      db,
      fetchImpl: createRpcMock(rpcLog),
      rateLimit: { capacity: 100, refillPerSec: 1000 },
    });

    const callTool = async (name: string, args: Record<string, unknown>) => {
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

    const res = await callTool("send_message", {
      chat: "Engineering Team",
      body: "😀 **@Alice**, ask @Bob Builder and @Åsa; skip `@Alice`!",
    });
    expect(res.isError).toBe(false);
    expect(res.structuredContent.resolvedMentions).toHaveLength(3);

    const sendCall = rpcLog.find((r) => r.method === "send")!;
    // Wire message uses \uFFFC placeholders (UTF-16 length 1) + accurate post-markdown UTF-16 offsets
    expect(sendCall.params.message).toBe("😀 \uFFFC, ask \uFFFC and \uFFFC; skip @Alice!");
    // Bold spans 😀(0..1) space(2) \uFFFC(3), comma(4) -> bold start=3, length=1; code '@Alice' starts at UTF-16 index 24
    expect(sendCall.params.textStyle).toEqual(["3:1:BOLD", "24:6:MONOSPACE"]);
    expect(sendCall.params.mention).toEqual([
      `3:1:${alice.uuid}`,
      `10:1:${bob.uuid}`,
      `16:1:${asa.uuid}`,
    ]);

    // Archived history keeps readable @DisplayName without \uFFFC
    const msgsRes = await callTool("get_messages", { chat: "Engineering Team" });
    const stored = msgsRes.result?.structuredContent?.messages ?? msgsRes.structuredContent.messages;
    expect(stored[0].body).toBe("😀 @Alice Anderson, ask @Bob Builder and @Åsa Lind; skip @Alice!");
    expect(stored[0].mentions).toHaveLength(3);
    expect(stored[0].mentions[1].display_name).toBe("Bob Builder");

    db.close();
  });

  it("supports explicit @[Full Name], @[+E164], @[uuid], custom aliases, and ignores emails & @everyone", async () => {
    const db = new HubDatabase(":memory:", true);
    const { alice, bob, outsider } = seedDirectory(db);
    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const hub = createHubApp(makeConfig(), {
      db,
      fetchImpl: createRpcMock(rpcLog),
      rateLimit: { capacity: 100, refillPerSec: 1000 },
    });

    const callTool = async (name: string, args: Record<string, unknown>) => {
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

    const res = await callTool("send_message", {
      chat: "Engineering Team",
      body: "Email alice@example.com or a.b+1@alice.io, ping @everyone, and ask @[OnCall Lead] + @[Charlie External] + @[+15551110001] + @[ffffffff-ffff-ffff-ffff-ffffffffffff]?",
    });
    expect(res.isError).toBe(false);

    const sendCall = rpcLog.find((r) => r.method === "send")!;
    expect(sendCall.params.message).toBe(
      "Email alice@example.com or a.b+1@alice.io, ping @everyone, and ask \uFFFC + \uFFFC + \uFFFC + \uFFFC?"
    );
    expect(sendCall.params.mention).toEqual([
      `${sendCall.params.message.toString().indexOf("\uFFFC")}:1:${bob.uuid}`,
      expect.stringContaining(`:${outsider.uuid}`),
      expect.stringContaining(`:${alice.uuid}`),
      expect.stringContaining(`:${outsider.uuid}`),
    ]);

    db.close();
  });

  it("warns on ambiguous bare @Alex without replacing, and errors cleanly on ambiguous/unknown @[target]", async () => {
    const db = new HubDatabase(":memory:", true);
    const { alex1 } = seedDirectory(db);
    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const hub = createHubApp(makeConfig(), {
      db,
      fetchImpl: createRpcMock(rpcLog),
      rateLimit: { capacity: 100, refillPerSec: 1000 },
    });

    const callTool = async (name: string, args: Record<string, unknown>) => {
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

    // Ambiguous bare @Alex leaves literal @Alex and surfaces a clear warning
    const warnRes = await callTool("send_message", {
      chat: "Engineering Team",
      body: "Hey @Alex check build",
    });
    expect(warnRes.isError).toBe(false);
    expect(warnRes.structuredContent.mentionWarnings?.[0]).toContain("Ambiguous @Alex");
    expect(rpcLog[0].params.message).toBe("Hey @Alex check build");
    expect(rpcLog[0].params.mention).toBeUndefined();

    // Disambiguated @Alex Smith resolves cleanly
    const clearRes = await callTool("send_message", {
      chat: "Engineering Team",
      body: "Hey @Alex Smith check build",
    });
    expect(clearRes.isError).toBe(false);
    expect(rpcLog[1].params.message).toBe("Hey \uFFFC check build");
    expect(rpcLog[1].params.mention).toEqual([`4:1:${alex1.uuid}`]);

    // Explicit @[Alex] errors with candidates
    const ambigExplicit = await callTool("send_message", {
      chat: "Engineering Team",
      body: "Hey @[Alex]",
    });
    expect(ambigExplicit.isError).toBe(true);
    expect(ambigExplicit.content[0].text).toContain("ambiguous");

    // Explicit @[Nobody] errors cleanly
    const unknownExplicit = await callTool("send_message", {
      chat: "Engineering Team",
      body: "Hey @[Nobody]",
    });
    expect(unknownExplicit.isError).toBe(true);
    expect(unknownExplicit.content[0].text).toContain("Could not resolve mention");

    db.close();
  });

  it("auto-prepends simple mentions array entries, deduplicates inline duplicates, and respects parse_mentions=false", async () => {
    const db = new HubDatabase(":memory:", true);
    const { alice, bob } = seedDirectory(db);
    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const hub = createHubApp(makeConfig(), {
      db,
      fetchImpl: createRpcMock(rpcLog),
      rateLimit: { capacity: 100, refillPerSec: 1000 },
    });

    const callTool = async (name: string, args: Record<string, unknown>) => {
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

    // 1. Simple array auto-prepend + deduplication when Bob is already inline
    const prepended = await callTool("send_message", {
      chat: "Engineering Team",
      body: "please review with @Bob",
      mentions: ["Alice Anderson", "Bob Builder"],
    });
    expect(prepended.isError).toBe(false);
    expect(rpcLog[0].params.message).toBe("\uFFFC please review with \uFFFC");
    expect(rpcLog[0].params.mention).toEqual([
      `0:1:${alice.uuid}`,
      `21:1:${bob.uuid}`,
    ]);

    // Archived readable version starts with "@Alice Anderson please review with @Bob Builder"
    const history1 = await callTool("get_messages", { chat: "Engineering Team" });
    expect(history1.structuredContent.messages[0].body).toBe(
      "@Alice Anderson please review with @Bob Builder"
    );

    // 1b. Two auto-prepended mentions
    const twoPrepended = await callTool("send_message", {
      chat: "Engineering Team",
      body: "please check",
      mentions: ["Alice Anderson", "Bob Builder"],
    });
    expect(twoPrepended.isError).toBe(false);
    expect(rpcLog[1].params.message).toBe("\uFFFC \uFFFC please check");
    expect(rpcLog[1].params.mention).toEqual([
      `0:1:${alice.uuid}`,
      `2:1:${bob.uuid}`,
    ]);

    // 2. parse_mentions=false keeps literal @Alice untouched
    const lit = await callTool("send_message", {
      chat: "Engineering Team",
      body: "Literal @Alice handle",
      parse_mentions: false,
    });
    expect(lit.isError).toBe(false);
    expect(rpcLog[2].params.message).toBe("Literal @Alice handle");
    expect(rpcLog[2].params.mention).toBeUndefined();

    db.close();
  });

  it("supports @mentions in create_draft/Approvals/send_draft, edit_message, schedule_message, reply_in_approvals_chat, and incoming rendering", async () => {
    const db = new HubDatabase(":memory:", true);
    const { alice, bob } = seedDirectory(db);
    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const hub = createHubApp(makeConfig(), {
      db,
      fetchImpl: createRpcMock(rpcLog),
      rateLimit: { capacity: 100, refillPerSec: 1000 },
    });

    const callTool = async (name: string, args: Record<string, unknown>) => {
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

    // 1. Draft creation validates early & posts Approvals preview with Mentions line
    const badDraft = await callTool("create_draft", {
      chat: "Alice Anderson",
      body: "Hi @[Unknown Person]",
    });
    expect(badDraft.isError).toBe(true);

    const draftRes = await callTool("create_draft", {
      chat: "Alice Anderson",
      body: "Hey @[Alice Anderson], loop in @[Bob Builder]!",
    });
    expect(draftRes.isError).toBe(false);
    expect(draftRes.structuredContent.resolvedMentions).toHaveLength(2);

    const approvalsPreview = rpcLog.find(
      (r) => r.method === "send" && r.params.groupId === "approvalsGrp=="
    )!;
    expect(String(approvalsPreview.params.message)).toContain(
      '"Hey @Alice Anderson, loop in @Bob Builder!"'
    );
    expect(String(approvalsPreview.params.message)).toContain(
      "Mentions: @Alice Anderson, @Bob Builder"
    );

    const draftId = draftRes.structuredContent.draft.id as string;
    const sendDraftRes = await callTool("send_draft", {
      draft_id: draftId,
      confirmed_by_user: true,
    });
    expect(sendDraftRes.isError).toBe(false);

    const dmSend = rpcLog.find(
      (r) => r.method === "send" && Array.isArray(r.params.recipient)
    )!;
    expect(dmSend.params.message).toBe("Hey \uFFFC, loop in \uFFFC!");
    expect(dmSend.params.mention).toEqual([
      `4:1:${alice.uuid}`,
      `15:1:${bob.uuid}`,
    ]);

    // 2. edit_message with inline mention
    const sentGroup = await callTool("send_message", {
      chat: "Engineering Team",
      body: "Initial note",
    });
    const sentTs = sentGroup.structuredContent.timestamp as number;
    const edited = await callTool("edit_message", {
      chat: "Engineering Team",
      target_timestamp: sentTs,
      body: "Updated note for @Alice",
    });
    expect(edited.isError).toBe(false);
    expect(edited.structuredContent.body).toBe("Updated note for @Alice Anderson");

    const editRpc = rpcLog.find((r) => r.params.editTimestamp === sentTs)!;
    expect(editRpc.params.message).toBe("Updated note for \uFFFC");
    expect(editRpc.params.mention).toEqual([`17:1:${alice.uuid}`]);

    // 3. schedule_message on auto_send chat executes with inline mention
    const sched = await callTool("schedule_message", {
      chat: "Engineering Team",
      scheduled_at: "2020-01-01T00:00:00Z",
      body: "Reminder @Bob",
    });
    expect(sched.isError).toBe(false);
    await hub.scheduler.processDueMessages();
    const schedRpc = rpcLog.find(
      (r) => r.method === "send" && r.params.message === "Reminder \uFFFC"
    )!;
    expect(schedRpc.params.mention).toEqual([`9:1:${bob.uuid}`]);

    // 4. reply_in_approvals_chat supports inline @Alice & global @[Bob Builder]
    const replyRes = await callTool("reply_in_approvals_chat", {
      message: "Sent draft to @Alice; cc @[Bob Builder]",
    });
    expect(replyRes.isError).toBe(false);
    expect(replyRes.structuredContent.resolvedMentions).toHaveLength(2);
    const approvalReplyRpc = rpcLog[rpcLog.length - 1];
    expect(approvalReplyRpc.params.message).toBe("Sent draft to \uFFFC; cc \uFFFC");

    // 5. Incoming Signal message containing \uFFFC renders @Bob Builder cleanly in get_messages
    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceUuid: alice.uuid!,
        sourceName: "Alice",
        timestamp: 9999001,
        dataMessage: {
          timestamp: 9999001,
          message: "Paging \uFFFC now!",
          groupInfo: { groupId: "teamGrp==" },
          mentions: [{ uuid: bob.uuid!, start: 7, length: 1 }],
        },
      },
    });

    const readRes = await callTool("get_messages", {
      chat: "Engineering Team",
      limit: 5,
    });
    const incomingMsg = readRes.structuredContent.messages.find(
      (m: any) => m.signal_timestamp === 9999001
    );
    expect(incomingMsg.body).toBe("Paging @Bob Builder now!");
    expect(incomingMsg.mentions[0].display_name).toBe("Bob Builder");

    db.close();
  });
});
