import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createHubApp } from "../src/app.js";
import { AppConfig } from "../src/config.js";
import { HubDatabase } from "../src/db/database.js";

const TINY_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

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

describe("Full Signal Directory, Group Rosters, Contacts & Custom Context", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it("syncs full contacts & group rosters, merges duplicates, enforces ignored message gate, and exposes all MCP/Admin context APIs", async () => {
    const db = new HubDatabase(":memory:", true);
    db.setSetting("signal_account", "+15550000001");
    db.setSetting("signal_uuid", "11111111-1111-1111-1111-111111111111");

    let sendSyncCalled = 0;
    const avatarCalls: Array<Record<string, unknown>> = [];

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/check")) {
        return new Response("OK", { status: 200 });
      }
      if (url.endsWith("/api/v1/rpc")) {
        const rpc = JSON.parse(String(init?.body ?? "{}")) as {
          id: string;
          method: string;
          params?: Record<string, unknown>;
        };
        const params = rpc.params ?? {};

        if (rpc.method === "sendSyncRequest") {
          sendSyncCalled++;
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: {} }), {
            status: 200,
          });
        }

        if (rpc.method === "listContacts") {
          if (params.allRecipients) {
            return new Response(
              JSON.stringify({
                jsonrpc: "2.0",
                id: rpc.id,
                result: [
                  {
                    number: "+15551110001",
                    uuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
                    username: "alice.01",
                    name: "Alice Anderson",
                    givenName: "Alice",
                    familyName: "Anderson",
                    nickName: "Ali",
                    note: "Signal address book note",
                    profile: {
                      givenName: "Alice",
                      familyName: "A",
                      about: "Distributed systems",
                      aboutEmoji: "🛰️",
                      hasAvatar: true,
                      lastUpdateTimestamp: 1700000000,
                    },
                  },
                  {
                    number: null,
                    uuid: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
                    username: "bob.priv",
                    profileName: "Bob Builder",
                    profile: {
                      givenName: "Bob",
                      familyName: "Builder",
                      about: "Privacy phone off",
                      hasAvatar: false,
                    },
                  },
                  {
                    number: "+15551110003",
                    uuid: "cccccccc-cccc-cccc-cccc-cccccccccccc",
                    name: "Blocked Person",
                    blocked: true,
                  },
                ],
              }),
              { status: 200 }
            );
          }
          // Direct contacts only
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: rpc.id,
              result: [
                {
                  number: "+15551110001",
                  uuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
                  name: "Alice Anderson",
                },
              ],
            }),
            { status: 200 }
          );
        }

        if (rpc.method === "listGroups") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: rpc.id,
              result: [
                {
                  id: "grpOps1==",
                  name: "Infrastructure Ops",
                  description: "Production alerts and deploys",
                  isMember: true,
                  isBlocked: false,
                  messageExpirationTime: 604800,
                  permissionAddMember: "ONLY_ADMINS",
                  permissionEditDetails: "ONLY_ADMINS",
                  permissionSendMessage: "EVERY_MEMBER",
                  groupInviteLink: "https://signal.group/#example",
                  admins: [
                    { number: "+15550000001", uuid: "11111111-1111-1111-1111-111111111111" },
                    { number: "+15551110001", uuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" },
                  ],
                  members: [
                    { number: "+15550000001", uuid: "11111111-1111-1111-1111-111111111111" },
                    { number: "+15551110001", uuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" },
                    { number: null, uuid: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" },
                    "dddddddd-dddd-dddd-dddd-dddddddddddd",
                  ],
                  pendingMembers: [{ number: "+15559990009", uuid: null }],
                  requestingMembers: [],
                  banned: [{ number: "+15551110003", uuid: "cccccccc-cccc-cccc-cccc-cccccccccccc" }],
                },
              ],
            }),
            { status: 200 }
          );
        }

        if (rpc.method === "getAvatar") {
          avatarCalls.push(params);
          if (params.groupId === "grpOps1==" || params.profile === "+15551110001") {
            return new Response(
              JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: TINY_PNG_B64 }),
              { status: 200 }
            );
          }
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: rpc.id,
              error: { code: -1, message: "Avatar not found" },
            }),
            { status: 200 }
          );
        }

        if (rpc.method === "listIdentities") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: rpc.id,
              result: [
                {
                  number: "+15551110001",
                  uuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
                  trustLevel: "TRUSTED_VERIFIED",
                  safetyNumber: "12345 67890",
                },
              ],
            }),
            { status: 200 }
          );
        }

        if (rpc.method === "getUserStatus") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: rpc.id,
              result: [
                {
                  recipient: "+15557778888",
                  number: "+15557778888",
                  uuid: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
                  isRegistered: true,
                },
              ],
            }),
            { status: 200 }
          );
        }

        return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: [] }), {
          status: 200,
        });
      }
      return globalThis.fetch(input, init);
    }) as typeof fetch;

    const hub = createHubApp(makeConfig(), { db, fetchImpl: mockFetch });

    const mcpCall = async (method: string, params: Record<string, unknown> = {}) => {
      const res = await hub.app.request("/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer local-t3-api-key",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      expect(res.status).toBe(200);
      return (await res.json()) as { result: any; error?: any };
    };

    // Capture MCP event webhook payload for incoming message enrichment
    const deliveredEvents: Array<Record<string, unknown>> = [];
    const srv = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<
          string,
          unknown
        >;
        if (body.type === "verification") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ challenge: body.challenge }));
          return;
        }
        deliveredEvents.push(body);
        res.writeHead(204);
        res.end();
      });
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    cleanups.push(() => new Promise((r) => srv.close(() => r())));
    const srvPort = (srv.address() as AddressInfo).port;

    // 1. Run rich directory sync directly with requestPhoneSync: true
    const syncRes = await hub.signalClient.syncDirectory(undefined, {
      requestPhoneSync: true,
      phoneSyncDelayMs: 1,
    });
    expect(sendSyncCalled).toBe(1);
    expect(syncRes.phoneSyncRequested).toBe(true);
    expect(syncRes.groupsCount).toBe(1);
    expect(syncRes.contactsCount).toBe(3);
    // admins(2) + non-admin members(2: bob + dddd...) + pending(1) + banned(1) = 6
    expect(syncRes.groupMembershipsCount).toBe(6);

    // 2. Group-only chat is ignored by default, yet get_chat_context returns full roster & blocks messages!
    const ignoredCtxResp = await mcpCall("tools/call", {
      name: "get_chat_context",
      arguments: { chat: "Infrastructure Ops" },
    });
    expect(ignoredCtxResp.result.isError).toBe(false);
    const ignoredCtx = ignoredCtxResp.result.structuredContent;
    expect(ignoredCtx.messages_access).toBe("blocked_ignored_policy");
    expect(ignoredCtx.recent_messages).toEqual([]);
    expect(ignoredCtx.chat.description).toBe("Production alerts and deploys");
    expect(ignoredCtx.chat.permissions.send_message).toBe("EVERY_MEMBER");
    expect(ignoredCtx.group_roster.total_active).toBe(4);
    expect(ignoredCtx.group_roster.admin_count).toBe(2);
    expect(ignoredCtx.group_roster.pending_members).toHaveLength(1);
    expect(ignoredCtx.group_roster.banned_members).toHaveLength(1);
    expect(ignoredCtx.group_roster.phone_number_privacy_note).toContain("phone_number=null");
    const bobInRoster = ignoredCtx.group_roster.members.find(
      (m: any) => m.uuid === "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
    );
    expect(bobInRoster.display_name).toBe("Bob Builder");
    expect(bobInRoster.username).toBe("bob.priv");
    expect(bobInRoster.phone_number).toBeNull();

    // 3. list_contacts filters by group and has_phone_number
    const grpContactsResp = await mcpCall("tools/call", {
      name: "list_contacts",
      arguments: { group: "Infrastructure Ops" },
    });
    const grpContacts = grpContactsResp.result.structuredContent;
    expect(grpContacts.total_matching).toBe(5); // self + alice + bob + dddd + pending(9990009) (blocked excluded by default)

    const noPhoneResp = await mcpCall("tools/call", {
      name: "list_contacts",
      arguments: { has_phone_number: false },
    });
    expect(
      noPhoneResp.result.structuredContent.contacts.some(
        (c: any) => c.uuid === "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
      )
    ).toBe(true);

    // 4. set_context_note saves aliases/relationship/notes and persists across re-sync!
    const noteResp = await mcpCall("tools/call", {
      name: "set_context_note",
      arguments: {
        target: "Alice Anderson",
        aliases: ["Work Bestie", "OnCall Lead"],
        relationship: "Engineering Manager",
        tags: ["vip", "infra"],
        preferred_language: "en",
        tone: "concise",
        notes: "Primary escalation contact for Kubernetes issues.",
      },
    });
    expect(noteResp.result.isError).toBe(false);
    expect(noteResp.result.structuredContent.entity_type).toBe("contact");

    await hub.signalClient.syncDirectory();
    const afterResyncDossier = await mcpCall("tools/call", {
      name: "get_contact",
      arguments: { contact: "OnCall Lead", include_identities: true },
    });
    expect(afterResyncDossier.result.isError).toBe(false);
    const aliceDossier = afterResyncDossier.result.structuredContent;
    expect(aliceDossier.contact.context.relationship).toBe("Engineering Manager");
    expect(aliceDossier.contact.context.notes).toContain("Kubernetes");
    expect(aliceDossier.contact.groups).toHaveLength(1);
    expect(aliceDossier.identities[0].trustLevel).toBe("TRUSTED_VERIFIED");

    // 5. Contact deduplication when UUID-only member later gets a phone number
    const existingGroupNote = await mcpCall("tools/call", {
      name: "set_context_note",
      arguments: {
        target: "dddddddd-dddd-dddd-dddd-dddddddddddd",
        notes: "Joined from Signal link",
        tags: ["contractor"],
      },
    });
    expect(existingGroupNote.result.structuredContent.entity_id).toBe(
      "uuid:dddddddd-dddd-dddd-dddd-dddddddddddd"
    );
    const mergedPhoneOnly = db.upsertContact({
      phone_number: "+15554445555",
      display_name: "+15554445555",
    });
    expect(mergedPhoneOnly.id).toBe("phone:+15554445555");
    const merged = db.upsertContact({
      uuid: "dddddddd-dddd-dddd-dddd-dddddddddddd",
      phone_number: "+15554445555",
      display_name: "Dave Developer",
      replaceProfileFields: true,
    });
    expect(merged.id).toBe("uuid:dddddddd-dddd-dddd-dddd-dddddddddddd");
    expect(merged.display_name).toBe("Dave Developer");
    expect(db.getContact("phone:+15554445555")).toBeNull();
    const daveCtx = db.getEntityContext("contact", merged.id);
    expect(daveCtx?.notes).toContain("Joined from Signal link");

    // 6. search_directory finds group by member name AND by custom alias
    const searchRes = await mcpCall("tools/call", {
      name: "search_directory",
      arguments: { query: "OnCall Lead" },
    });
    const searchData = searchRes.result.structuredContent;
    expect(searchData.contacts).toHaveLength(1);
    expect(searchData.chats.some((c: any) => c.id === "group:grpOps1==")).toBe(true);

    // 7. get_avatar returns native MCP image content block & graceful missing
    const groupAvatar = await mcpCall("tools/call", {
      name: "get_avatar",
      arguments: { chat: "Infrastructure Ops" },
    });
    expect(groupAvatar.result.isError).toBe(false);
    expect(groupAvatar.result.content).toHaveLength(2);
    expect(groupAvatar.result.content[1].type).toBe("image");
    expect(groupAvatar.result.content[1].mimeType).toBe("image/png");

    const missingAvatar = await mcpCall("tools/call", {
      name: "get_avatar",
      arguments: { contact: "Bob Builder" },
    });
    expect(missingAvatar.result.structuredContent.hasAvatar).toBe(false);

    // 8. lookup_signal_user
    const userLookup = await mcpCall("tools/call", {
      name: "lookup_signal_user",
      arguments: { phone_numbers: ["+15557778888"] },
    });
    expect(userLookup.result.structuredContent.results[0].isRegistered).toBe(true);

    // 9. set_chat_policy materializes DM chat for group-only member Bob
    const matPolicy = await mcpCall("tools/call", {
      name: "set_chat_policy",
      arguments: { chat: "Bob Builder", policy: "draft_only" },
    });
    expect(matPolicy.result.structuredContent.chat.id).toBe(
      "dm:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
    );
    expect(matPolicy.result.structuredContent.chat.policy).toBe("draft_only");

    // 10. Incoming message enrichment & non-clobbering display_name
    await mcpCall("tools/call", {
      name: "set_chat_policy",
      arguments: { chat: "Infrastructure Ops", policy: "read_only" },
    });
    await mcpCall("events/subscribe", {
      name: "signal.message.received",
      delivery: {
        mode: "webhook",
        url: `http://127.0.0.1:${srvPort}/hook`,
        secret: "whsec_dGVzdHNlY3JldGtleWZvcmhvb2sxMjM0NTY=",
      },
    });

    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15551110001",
        sourceUuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        sourceName: "Alice Short",
        timestamp: 90001,
        dataMessage: {
          timestamp: 90001,
          message: "Hey @bob please check node-2",
          groupInfo: { groupId: "grpOps1==" }, // Nameless groupInfo!
          mentions: [{ uuid: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", start: 4, length: 4 }],
        },
      },
    });

    // Human group name is preserved!
    expect(db.getChat("group:grpOps1==")?.display_name).toBe("Infrastructure Ops");
    // Alice's address-book name wasn't overwritten by sourceName!
    expect(db.getContact("uuid:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")?.display_name).toBe(
      "Alice Anderson"
    );

    // Webhook event includes senderContext & chatContext
    expect(deliveredEvents).toHaveLength(1);
    const evtData = deliveredEvents[0].data as any;
    expect(evtData.senderContext.relationship).toBe("Engineering Manager");
    expect(evtData.chatContext.description).toBe("Production alerts and deploys");

    // get_messages enriches sender & mentions
    const msgsResp = await mcpCall("tools/call", {
      name: "get_messages",
      arguments: { chat: "Infrastructure Ops" },
    });
    const m0 = msgsResp.result.structuredContent.messages[0];
    expect(m0.sender_display_name).toBe("Alice Anderson");
    expect(m0.mentions[0].display_name).toBe("Bob Builder");

    // 11. syncMessage.sentMessage does NOT clobber Alice's DM display name with raw number
    await mcpCall("tools/call", {
      name: "set_chat_policy",
      arguments: { chat: "OnCall Lead", policy: "read_only" },
    });
    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15550000001",
        timestamp: 90002,
        syncMessage: {
          sentMessage: {
            destinationNumber: "+15551110001",
            timestamp: 90002,
            message: "Checking now",
          },
        },
      },
    });
    expect(db.getChat("dm:+15551110001")?.display_name).toBe("Alice Anderson");

    // 12. Admin UI endpoints & valid <script> JS check
    const login = await hub.app.request("/admin/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password: "admin-test-password" }).toString(),
    });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];

    const adminPage = await hub.app.request("/admin", { headers: { cookie } });
    const adminHtml = await adminPage.text();
    const scriptMatch = adminHtml.match(/<script>([\s\S]*)<\/script>/);
    expect(() => new Function(scriptMatch![1])).not.toThrow();

    const adminGrpCtx = await hub.app.request(
      `/admin/api/chats/${encodeURIComponent("group:grpOps1==")}/context`,
      { headers: { cookie } }
    );
    expect(adminGrpCtx.status).toBe(200);
    const adminGrpJson = (await adminGrpCtx.json()) as any;
    expect(adminGrpJson.group_roster.members.length).toBeGreaterThanOrEqual(4);

    const adminPutCtx = await hub.app.request("/admin/api/context", {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        entity_type: "chat",
        entity_id: "group:grpOps1==",
        notes: "Admin note on group",
      }),
    });
    expect(adminPutCtx.status).toBe(200);
    expect(((await adminPutCtx.json()) as any).context.notes).toBe("Admin note on group");

    db.close();
  });
});
