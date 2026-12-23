import { describe, expect, it } from "vitest";
import { createHubApp } from "../src/app.js";
import { AppConfig } from "../src/config.js";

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
    enableDangerousAccountTools: true,
    ...overrides,
  };
}

function createRpcMock(
  log: Array<{ method: string; params: Record<string, unknown> }>
): typeof fetch {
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
      const params = req.params ?? {};
      log.push({ method: req.method, params });

      if (req.method === "listAccounts") {
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: req.id, result: [{ number: "+15550000000" }] }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (req.method === "listContacts") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: [
              {
                number: "+15551110001",
                uuid: "uuid-alice-1",
                name: "Alice",
                profile: { givenName: "Alice", familyName: "Smith" },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (req.method === "listGroups") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: [
              {
                id: "grpSync1==",
                name: "Ops Team",
                description: "Operations chat",
                isMember: true,
                admins: [{ number: "+15550000000" }],
                members: [{ number: "+15551110001", uuid: "uuid-alice-1" }],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (req.method === "joinGroup") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: req.id,
            result: { groupId: "grpJoined99==", timestamp: ++ts },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (req.method === "quitGroup" || req.method === "send" || req.method === "sendReaction") {
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { timestamp: ++ts } }),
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

describe("MCP Tool Annotations & Complete Tool Coverage", () => {
  it("exposes explicit boolean annotation hints on all 71 MCP tools", async () => {
    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const { app } = createHubApp(makeConfig(), {
      fetchImpl: createRpcMock(rpcLog),
      rateLimit: { capacity: 100, refillPerSec: 100 },
    });

    const resp = await app.request("http://localhost/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer local-t3-api-key",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(resp.status).toBe(200);
    const body = (await resp.json()) as {
      result: {
        tools: Array<{
          name: string;
          annotations: {
            title?: string;
            readOnlyHint?: unknown;
            destructiveHint?: unknown;
            idempotentHint?: unknown;
            openWorldHint?: unknown;
          };
        }>;
      };
    };

    expect(body.result.tools).toHaveLength(71);
    for (const tool of body.result.tools) {
      expect(typeof tool.annotations.readOnlyHint, `${tool.name} readOnlyHint`).toBe("boolean");
      expect(typeof tool.annotations.destructiveHint, `${tool.name} destructiveHint`).toBe("boolean");
      expect(typeof tool.annotations.idempotentHint, `${tool.name} idempotentHint`).toBe("boolean");
      expect(typeof tool.annotations.openWorldHint, `${tool.name} openWorldHint`).toBe("boolean");

      if (tool.annotations.readOnlyHint === true) {
        expect(tool.annotations.destructiveHint, `${tool.name} readOnly -> non-destructive`).toBe(false);
        expect(tool.annotations.idempotentHint, `${tool.name} readOnly -> idempotent`).toBe(true);
      }
    }
  });

  it("exercises status, directory sync, drafts, reactions, targets, and rules MCP tools", async () => {
    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const { app, db } = createHubApp(makeConfig(), {
      fetchImpl: createRpcMock(rpcLog),
      rateLimit: { capacity: 100, refillPerSec: 100 },
    });

    db.setSetting("signal_account", "+15550000000");
    db.setSetting("approvals_chat_id", "group:approvals");
    db.upsertChat({
      id: "dm:+15551110001",
      chat_type: "dm",
      display_name: "Alice",
      phone_number: "+15551110001",
      default_policy: "draft_only",
    });
    db.upsertChat({
      id: "dm:+15552220002",
      chat_type: "dm",
      display_name: "ReadOnlyBob",
      phone_number: "+15552220002",
      default_policy: "read_only",
    });

    const callTool = async (name: string, args: Record<string, unknown> = {}) => {
      const resp = await app.request("http://localhost/mcp", {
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
      const json = (await resp.json()) as {
        result: { isError: boolean; structuredContent?: Record<string, any>; content: Array<{ text: string }> };
      };
      return json.result;
    };

    // 1. signal_status
    const statusRes = await callTool("signal_status");
    expect(statusRes.isError).toBe(false);
    expect(statusRes.structuredContent?.signalCliHealthy).toBe(true);
    expect(statusRes.structuredContent?.linkedAccount).toBe("+15550000000");
    expect(statusRes.structuredContent?.approvalsChatId).toBe("group:approvals");

    // 2. sync_contacts_and_groups
    const syncRes = await callTool("sync_contacts_and_groups", { request_phone_sync: true });
    expect(syncRes.isError).toBe(false);
    expect(syncRes.structuredContent?.contactsCount).toBe(1);
    expect(syncRes.structuredContent?.groupsCount).toBe(1);
    expect(rpcLog.some((r) => r.method === "sendSyncRequest")).toBe(true);
    expect(rpcLog.some((r) => r.method === "listContacts")).toBe(true);
    expect(rpcLog.some((r) => r.method === "listGroups")).toBe(true);

    // 3. list_drafts & discard_draft
    const created = await callTool("create_draft", {
      chat: "Alice",
      body: "Draft to inspect and discard",
      reason: "Test coverage",
    });
    expect(created.isError).toBe(false);
    const draftId = created.structuredContent?.draft?.id as string;
    expect(draftId).toBeTruthy();

    const listedDrafts = await callTool("list_drafts", { status: "pending", chat: "Alice" });
    expect(listedDrafts.isError).toBe(false);
    expect(listedDrafts.structuredContent?.drafts.some((d: any) => d.id === draftId)).toBe(true);

    const discarded = await callTool("discard_draft", { draft_id: draftId });
    expect(discarded.isError).toBe(false);
    expect(discarded.structuredContent?.draft?.status).toBe("discarded");

    // 4. send_reaction (blocked on read_only, allowed on draft_only)
    const blockedReaction = await callTool("send_reaction", {
      chat: "ReadOnlyBob",
      emoji: "👍",
      target_author: "+15552220002",
      target_timestamp: 1700000000001,
    });
    expect(blockedReaction.isError).toBe(true);

    const reactionRes = await callTool("send_reaction", {
      chat: "Alice",
      emoji: "🔥",
      target_author: "+15551110001",
      target_timestamp: 1700000000002,
      remove: false,
    });
    expect(reactionRes.isError).toBe(false);
    expect(reactionRes.structuredContent?.emoji).toBe("🔥");
    expect(rpcLog.some((r) => r.method === "sendReaction")).toBe(true);

    // 5. upsert_target, list_targets, create_rule, list_rules, update_rule, delete_rule, delete_target
    const upsertedTarget = await callTool("upsert_target", {
      name: "Ops Webhook",
      kind: "generic_webhook",
      url: "https://hooks.example.test/signal",
      secret: "super-secret-signing-key",
    });
    expect(upsertedTarget.isError).toBe(false);
    const targetId = upsertedTarget.structuredContent?.target?.id as string;
    expect(targetId).toBeTruthy();
    expect(upsertedTarget.structuredContent?.target?.hasSecret).toBe(true);

    const targetsList = await callTool("list_targets");
    expect(targetsList.isError).toBe(false);
    expect(targetsList.structuredContent?.targets).toHaveLength(1);
    expect(targetsList.structuredContent?.targets[0].secret).toBeUndefined();

    const createdRule = await callTool("create_rule", {
      name: "Alert Watcher",
      target: targetId,
      chat_ids: ["Alice"],
      match_type: "keywords",
      match_value: "urgent,outage",
      coalesce_seconds: 5,
    });
    expect(createdRule.isError).toBe(false);
    const ruleId = createdRule.structuredContent?.rule?.id as string;
    expect(ruleId).toBeTruthy();

    const rulesList = await callTool("list_rules", { enabled_only: true });
    expect(rulesList.isError).toBe(false);
    expect(rulesList.structuredContent?.rules.some((r: any) => r.id === ruleId)).toBe(true);

    const updatedRule = await callTool("update_rule", {
      rule_id: ruleId,
      enabled: false,
      match_value: "critical",
    });
    expect(updatedRule.isError).toBe(false);
    expect(updatedRule.structuredContent?.rule?.enabled).toBe(0);

    const deletedRule = await callTool("delete_rule", { rule_id: ruleId });
    expect(deletedRule.isError).toBe(false);
    expect(deletedRule.structuredContent?.deleted).toBe(true);

    const deletedTarget = await callTool("delete_target", { target_id: targetId });
    expect(deletedTarget.isError).toBe(false);
    expect(deletedTarget.structuredContent?.deleted).toBe(true);
  });

  it("exercises group membership, contact management, device, profile, and account configuration tools", async () => {
    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const { app, db } = createHubApp(makeConfig(), {
      fetchImpl: createRpcMock(rpcLog),
      rateLimit: { capacity: 100, refillPerSec: 100 },
    });

    db.setSetting("signal_account", "+15550000000");
    db.upsertChat({
      id: "group:grpAlpha==",
      chat_type: "group",
      display_name: "Alpha Squad",
      group_id: "grpAlpha==",
      default_policy: "auto_send",
    });
    db.upsertContact({
      phone_number: "+15551110001",
      uuid: "uuid-alice-1",
      display_name: "Alice",
    });

    const callTool = async (name: string, args: Record<string, unknown> = {}) => {
      const resp = await app.request("http://localhost/mcp", {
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
      const json = (await resp.json()) as {
        result: { isError: boolean; structuredContent?: Record<string, any> };
      };
      return json.result;
    };

    // join_group & leave_group
    const joined = await callTool("join_group", { uri: "https://signal.group/#CjQKtest" });
    expect(joined.isError).toBe(false);
    expect(joined.structuredContent?.group_id).toBe("grpJoined99==");

    const left = await callTool("leave_group", {
      chat: "Alpha Squad",
      new_admins: ["Alice"],
      delete_local: false,
    });
    expect(left.isError).toBe(false);
    expect(rpcLog.some((r) => r.method === "quitGroup")).toBe(true);

    // update_contact, block_contact, unblock_contact, remove_contact
    const updatedContact = await callTool("update_contact", {
      contact: "Alice",
      given_name: "Alicia",
      note: "On-call lead",
      expiration: 3600,
    });
    expect(updatedContact.isError).toBe(false);
    expect(rpcLog.some((r) => r.method === "updateContact")).toBe(true);

    const blockedContact = await callTool("block_contact", { contact: "Alice" });
    expect(blockedContact.isError).toBe(false);
    expect(rpcLog.some((r) => r.method === "block")).toBe(true);

    const unblockedContact = await callTool("unblock_contact", { contact: "Alice" });
    expect(unblockedContact.isError).toBe(false);
    expect(rpcLog.some((r) => r.method === "unblock")).toBe(true);

    const refusedRemove = await callTool("remove_contact", { contact: "Alice", confirm: false });
    expect(refusedRemove.isError).toBe(true);

    const removedContact = await callTool("remove_contact", {
      contact: "Alice",
      hide: true,
      forget: false,
      confirm: true,
    });
    expect(removedContact.isError).toBe(false);
    expect(rpcLog.some((r) => r.method === "removeContact")).toBe(true);

    // send_message_request_response (DM & group)
    const acceptDm = await callTool("send_message_request_response", {
      target: "Alice",
      action: "accept",
    });
    expect(acceptDm.isError).toBe(false);

    const declineGroup = await callTool("send_message_request_response", {
      target: "Alpha Squad",
      action: "delete",
    });
    expect(declineGroup.isError).toBe(false);
    expect(rpcLog.filter((r) => r.method === "sendMessageRequestResponse")).toHaveLength(2);

    // update_device, update_profile, update_configuration
    const renamedDevice = await callTool("update_device", {
      device_id: 2,
      device_name: "Basement Hub",
    });
    expect(renamedDevice.isError).toBe(false);
    expect(rpcLog.some((r) => r.method === "updateDevice")).toBe(true);

    const updatedProfile = await callTool("update_profile", {
      given_name: "Signal",
      family_name: "Hub",
      about: "Self-hosted MCP gateway",
      about_emoji: "🤖",
    });
    expect(updatedProfile.isError).toBe(false);
    expect(rpcLog.some((r) => r.method === "updateProfile")).toBe(true);

    const updatedConfig = await callTool("update_configuration", {
      read_receipts: true,
      typing_indicators: true,
      link_previews: false,
      unidentified_delivery_indicators: true,
    });
    expect(updatedConfig.isError).toBe(false);
    expect(rpcLog.some((r) => r.method === "updateConfiguration")).toBe(true);
  });

  it("lists, subscribes to, and polls signal.reaction.received and signal.draft.updated MCP events", async () => {
    const rpcLog: Array<{ method: string; params: Record<string, unknown> }> = [];
    const { app, db, dispatcher } = createHubApp(makeConfig(), {
      fetchImpl: createRpcMock(rpcLog),
      rateLimit: { capacity: 100, refillPerSec: 100 },
    });

    db.setSetting("signal_account", "+15550000000");
    db.upsertChat({
      id: "dm:+15551110001",
      chat_type: "dm",
      display_name: "Alice",
      phone_number: "+15551110001",
      default_policy: "draft_only",
    });

    const mcpCall = async (method: string, params: Record<string, unknown> = {}) => {
      const resp = await app.request("http://localhost/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer local-t3-api-key",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      return (await resp.json()) as { result: Record<string, any> };
    };

    const listed = await mcpCall("events/list");
    const names = listed.result.events.map((e: any) => e.name);
    expect(names).toEqual([
      "signal.message.received",
      "signal.approvals.message",
      "signal.reaction.received",
      "signal.draft.updated",
    ]);

    const reactionSub = await mcpCall("events/subscribe", {
      name: "signal.reaction.received",
      arguments: { emoji: "🎉" },
      delivery: { mode: "poll" },
    });
    expect(reactionSub.result.id).toBeTruthy();

    const draftSub = await mcpCall("events/subscribe", {
      name: "signal.draft.updated",
      arguments: { chat_id: "dm:+15551110001" },
      delivery: { mode: "poll" },
    });
    expect(draftSub.result.id).toBeTruthy();

    // Emit reaction and draft update events
    await dispatcher.onReaction({
      eventId: "evt_rxn_1",
      chatId: "dm:+15551110001",
      chatName: "Alice",
      chatType: "dm",
      senderId: "+15551110001",
      senderName: "Alice",
      isFromSelf: false,
      emoji: "🎉",
      targetAuthor: "+15550000000",
      targetTimestamp: 1700000000010,
      signalTimestamp: 1700000000011,
      remove: false,
    });

    await mcpCall("tools/call", {
      name: "create_draft",
      arguments: { chat: "Alice", body: "Draft event test" },
    });

    const polledReactions = await mcpCall("events/poll", {
      name: "signal.reaction.received",
      arguments: { emoji: "🎉" },
      cursor: "0",
    });
    expect(polledReactions.result.events).toHaveLength(1);
    expect(polledReactions.result.events[0].data.emoji).toBe("🎉");

    const polledDrafts = await mcpCall("events/poll", {
      name: "signal.draft.updated",
      arguments: { chat_id: "dm:+15551110001" },
      cursor: "0",
    });
    expect(polledDrafts.result.events.length).toBeGreaterThanOrEqual(1);
    expect(polledDrafts.result.events[0].data.chatId).toBe("dm:+15551110001");
  });
});
