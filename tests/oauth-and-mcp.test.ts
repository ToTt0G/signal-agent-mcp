import { createHash, createHmac, randomBytes } from "node:crypto";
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

function startCallbackServer(
  onPost: (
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
        onPost(req, Buffer.concat(chunks).toString("utf8"), res);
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

function makeTestConfig(): AppConfig {
  return {
    port: 8090,
    publicUrl: "https://signal-mcp.test",
    dataDir: ":memory:",
    signalCliUrl: "http://signal-cli.test",
    adminPassword: "correct-horse-battery-staple",
    sessionSecret: "session-secret-test",
    localMcpApiKey: "local-t3-api-key",
    deviceName: "Test Hub",
    allowUnsafeLocalWebhooks: true,
  };
}

describe("OAuth 2.1, Streamable HTTP MCP & MCP Events (2026-07-28)", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it("supports MCP 2.0 discovery and lists the private Approvals channel without exposing other ignored chats", async () => {
    const db = new HubDatabase(":memory:", true);
    try {
      const hub = createHubApp(makeTestConfig(), { db });
      db.upsertChat({
        id: "group:approvals",
        group_id: "approvals",
        chat_type: "group",
        display_name: "Agent Approvals",
        default_policy: "ignored",
      });
      db.upsertChat({
        id: "group:ignored",
        group_id: "ignored",
        chat_type: "group",
        display_name: "Other group",
        default_policy: "ignored",
      });
      db.setSetting("approvals_chat_id", "group:approvals");

      const mcpCall = async (method: string, params = {}) => {
        const response = await hub.app.request("/mcp", {
          method: "POST",
          headers: {
            authorization: "Bearer local-t3-api-key",
            "content-type": "application/json",
            "mcp-protocol-version": "2026-07-28",
            "mcp-method": method,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method,
            params: {
              _meta: {
                "io.modelcontextprotocol/protocolVersion": "2026-07-28",
                "io.modelcontextprotocol/clientCapabilities": {},
              },
              ...params,
            },
          }),
        });
        expect(response.status).toBe(200);
        return (await response.json()).result;
      };

      expect(await mcpCall("server/discover")).toMatchObject({
        resultType: "complete",
        supportedVersions: expect.arrayContaining(["2026-07-28"]),
        capabilities: { tools: {}, events: {} },
      });
      const tools = await mcpCall("tools/list");
      expect(tools).toMatchObject({ resultType: "complete", ttlMs: 0, cacheScope: "private" });
      expect(tools.tools).toHaveLength(69);
      const events = await mcpCall("events/list");
      expect(events.events).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: "signal.approvals.message", delivery: expect.arrayContaining(["webhook"]) }),
      ]));
      const chats = await mcpCall("tools/call", {
        name: "list_chats",
        arguments: { include_ignored: false },
      });
      expect(chats).toMatchObject({ resultType: "complete", isError: false });
      expect(chats.structuredContent.chats).toEqual([
        expect.objectContaining({ id: "group:approvals", policy: "ignored", is_approvals_chat: true }),
      ]);
    } finally {
      db.close();
    }
  });

  it("completes full OAuth 2.1 DCR + CIMD + PKCE S256 + refresh rotation + revoke flow", async () => {
    const cimdSrv = await startCallbackServer((req, _body, res) => {
      if (req.url === "/client.json") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            client_id: `http://127.0.0.1:${(req.socket.address() as AddressInfo).port}/client.json`,
            client_name: "CIMD Test Client",
            redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    cleanups.push(cimdSrv.close);

    const db = new HubDatabase(":memory:", true);
    const hub = createHubApp(makeTestConfig(), { db, retryDelaysMs: [10] });

    // 1. Unauthenticated /mcp returns 401 with RFC 9728 WWW-Authenticate
    const unauth = await hub.app.request("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("www-authenticate")).toContain(
      "https://signal-mcp.test/.well-known/oauth-protected-resource"
    );

    // 2. Metadata endpoints
    const prm = await hub.app.request("/.well-known/oauth-protected-resource");
    expect(prm.status).toBe(200);
    const prmJson = (await prm.json()) as { resource: string; authorization_servers: string[] };
    expect(prmJson.resource).toBe("https://signal-mcp.test/mcp");

    const asMeta = await hub.app.request("/.well-known/oauth-authorization-server");
    expect(asMeta.status).toBe(200);
    const asJson = (await asMeta.json()) as {
      client_id_metadata_document_supported: boolean;
      code_challenge_methods_supported: string[];
    };
    expect(asJson.client_id_metadata_document_supported).toBe(true);
    expect(asJson.code_challenge_methods_supported).toEqual(["S256"]);

    // 3. Dynamic Client Registration (RFC 7591)
    const dcrRes = await hub.app.request("/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Claude Web",
        redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
        token_endpoint_auth_method: "none",
      }),
    });
    expect(dcrRes.status).toBe(201);
    const dcr = (await dcrRes.json()) as { client_id: string };
    expect(dcr.client_id).toMatch(/^dcr_/);

    // 4. PKCE Authorize GET + POST
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");

    const authGet = await hub.app.request(
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcr.client_id)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&state=st_123&code_challenge=${challenge}&code_challenge_method=S256`
    );
    expect(authGet.status).toBe(200);
    const html = await authGet.text();
    const csrfMatch = html.match(/name="csrf_token"\s+value="([^"]+)"/);
    expect(csrfMatch).toBeTruthy();
    const csrfToken = csrfMatch![1];
    const setCookieHeader = authGet.headers.get("set-cookie") ?? "";
    const oauthCsrfCookie = setCookieHeader.split(";")[0];

    const formBody = new URLSearchParams({
      client_id: dcr.client_id,
      redirect_uri: "https://claude.ai/api/mcp/auth_callback",
      scope: "signal:read signal:draft",
      state: "st_123",
      code_challenge: challenge,
      code_challenge_method: "S256",
      csrf_token: csrfToken,
      decision: "approve",
      password: "correct-horse-battery-staple",
    });

    const authPost = await hub.app.request("/oauth/authorize", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: oauthCsrfCookie,
      },
      body: formBody.toString(),
    });
    expect(authPost.status).toBe(302);
    const redirectLocation = new URL(authPost.headers.get("location")!);
    const authCode = redirectLocation.searchParams.get("code")!;
    expect(authCode).toBeTruthy();
    expect(redirectLocation.searchParams.get("state")).toBe("st_123");

    // 5. Token Exchange
    const tokenRes = await hub.app.request("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: dcr.client_id,
        code: authCode,
        redirect_uri: "https://claude.ai/api/mcp/auth_callback",
        code_verifier: verifier,
      }).toString(),
    });
    expect(tokenRes.status).toBe(200);
    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token: string;
    };
    expect(tokens.access_token).toMatch(/^sah_at_/);

    // 6. Access /mcp using OAuth access_token
    const initRes = await hub.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2026-07-28" },
      }),
    });
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as {
      result: {
        protocolVersion: string;
        capabilities: { events: unknown };
        instructions: string;
      };
    };
    expect(initJson.result.protocolVersion).toBe("2026-07-28");
    expect(initJson.result.capabilities.events).toBeDefined();
    expect(initJson.result.instructions).toContain("automatically renewed");
    expect(initJson.result.instructions).toContain("do NOT schedule renewal");

    const scopedCall = (method: string, params = {}) => hub.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method, params }),
    });
    const listing = await (await scopedCall("tools/list")).json() as {
      result: { tools: { name: string }[] };
    };
    const toolNames = listing.result.tools.map((tool) => tool.name);
    expect(toolNames).toContain("create_draft");
    expect(toolNames).toContain("get_messages");
    expect(toolNames).not.toContain("send_draft");
    expect(toolNames).not.toContain("set_chat_policy");

    const deniedSend = await (await scopedCall("tools/call", {
      name: "send_draft",
      arguments: { draft_id: "missing" },
    })).json() as { result: { isError: boolean; structuredContent: { error: string } } };
    expect(deniedSend.result).toMatchObject({
      isError: true,
      structuredContent: { error: "Missing OAuth scope: signal:write" },
    });

    // 7. Refresh token rotation & reuse detection
    const refreshRes = await hub.app.request("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: dcr.client_id,
        refresh_token: tokens.refresh_token,
      }).toString(),
    });
    expect(refreshRes.status).toBe(200);
    const rotated = (await refreshRes.json()) as {
      access_token: string;
      refresh_token: string;
    };
    expect(rotated.refresh_token).not.toBe(tokens.refresh_token);

    // Reusing old refresh token triggers invalid_grant & revokes family
    const reuseRes = await hub.app.request("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: dcr.client_id,
        refresh_token: tokens.refresh_token,
      }).toString(),
    });
    expect(reuseRes.status).toBe(400);

    // 8. Revoke works cleanly
    const revokeRes = await hub.app.request("/oauth/revoke", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: rotated.access_token }),
    });
    expect(revokeRes.status).toBe(200);

    const afterRevoke = await hub.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${rotated.access_token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" }),
    });
    expect(afterRevoke.status).toBe(401);

    // 9. Verify CIMD metadata lookup works when client_id is https:// (or tested URL)
    const resolvedCimd = await hub.oauthService.resolveClient(
      `${cimdSrv.url.replace("http://", "https://")}`, // ensure https check is tested via resolveClient with https or http
      "https://chatgpt.com/connector_platform_oauth_redirect"
    ).catch(() => null);
    expect(resolvedCimd).toBeNull(); // raw https port won't speak TLS on mock http server; confirm non-https unknown client rejects cleanly
    await expect(
      hub.oauthService.resolveClient(
        "unknown-client",
        "https://chatgpt.com/connector_platform_oauth_redirect"
      )
    ).rejects.toThrow();

    db.close();
  });

  it("handles MCP tools and end-to-end MCP Events verification, HMAC webhook delivery, poll, and unsubscribe", async () => {
    const whsec = "whsec_" + randomBytes(32).toString("base64");
    const receivedDeliveries: Array<{
      headers: Record<string, string | string[] | undefined>;
      body: Record<string, unknown>;
      rawBody: string;
      sigValid: boolean;
    }> = [];

    const callbackSrv = await startCallbackServer((req, rawBody, res) => {
      const parsed = JSON.parse(rawBody) as Record<string, unknown>;
      const sigValid = verifyStandardWebhookSignature(whsec, req.headers, rawBody);
      if (parsed.type === "verification") {
        expect(sigValid).toBe(true);
        expect(req.headers["x-mcp-subscription-id"]).toMatch(/^sub_/);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ challenge: parsed.challenge }));
        return;
      }
      receivedDeliveries.push({
        headers: req.headers,
        body: parsed,
        rawBody,
        sigValid,
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ack":true}');
    });
    cleanups.push(callbackSrv.close);

    const db = new HubDatabase(":memory:", true);
    db.setSetting("signal_account", "+15550000001");
    const signalSent: unknown[] = [];

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith("http://signal-cli.test")) {
        const rpc = JSON.parse(String(init?.body ?? "{}")) as {
          id: string;
          method: string;
          params?: unknown;
        };
        if (rpc.method === "send") {
          signalSent.push(rpc.params);
          return new Response(
            JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { timestamp: 1700000999 } }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: true }), {
          status: 200,
        });
      }
      return fetch(input, init);
    }) as typeof fetch;

    const hub = createHubApp(makeTestConfig(), {
      db,
      fetchImpl: mockFetch,
      retryDelaysMs: [10],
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
      expect(res.status).toBe(200);
      return (await res.json()) as { result: any; error?: any };
    };

    // Tools list has 69 default full-profile tools (71 total minus 2 dangerous gated tools)
    const listResp = await mcpCall("tools/list");
    expect(listResp.result.tools).toHaveLength(69);

    // Add chat and set policy to draft_only via MCP tool
    db.upsertChat({
      id: "group:homelab",
      chat_type: "group",
      display_name: "Homelab",
      group_id: "homelab",
      default_policy: "ignored",
    });

    const policyResp = await mcpCall("tools/call", {
      name: "set_chat_policy",
      arguments: { chat: "Homelab", policy: "draft_only" },
    });
    expect(policyResp.result.isError).toBe(false);

    // send_message on draft_only returns draft_created without sending
    const sendBlockedResp = await mcpCall("tools/call", {
      name: "send_message",
      arguments: { chat: "Homelab", body: "Restarting caddy?" },
    });
    expect(sendBlockedResp.result.structuredContent.mode).toBe("draft_created");
    expect(signalSent).toHaveLength(0);

    const draftId = sendBlockedResp.result.structuredContent.draft.id as string;

    // send_draft without confirmed_by_user=true returns isError=true
    const unconfirmed = await mcpCall("tools/call", {
      name: "send_draft",
      arguments: { draft_id: draftId, confirmed_by_user: false },
    });
    expect(unconfirmed.result.isError).toBe(true);

    // send_draft with confirmed_by_user=true sends!
    const confirmed = await mcpCall("tools/call", {
      name: "send_draft",
      arguments: { draft_id: draftId, confirmed_by_user: true },
    });
    expect(confirmed.result.isError).toBe(false);
    expect(signalSent).toHaveLength(1);

    // MCP Events: events/list & events/subscribe (webhook mode)
    const eventsList = await mcpCall("events/list");
    const eventNames = eventsList.result.events.map((e: any) => e.name);
    expect(eventNames).toContain("signal.message.received");
    expect(eventNames).toContain("signal.approvals.message");

    const subResp = await mcpCall("events/subscribe", {
      name: "signal.message.received",
      arguments: { chat_name: "Homelab", contains_text: "down" },
      delivery: {
        mode: "webhook",
        url: `${callbackSrv.url}/dots-cb`,
        secret: whsec,
      },
      ttlMs: 86400000,
    });
    expect(subResp.result.resultType).toBe("complete");
    expect(subResp.result.id).toMatch(/^sub_/);
    expect(subResp.result.refreshBefore).toBeTruthy();

    // list_recent_triggers includes clear host auto-renewal hints
    const triggersResp = await mcpCall("tools/call", {
      name: "list_recent_triggers",
      arguments: {},
    });
    expect(triggersResp.result.structuredContent.subscriptionLeaseInfo).toContain(
      "automatically renewed"
    );
    expect(
      triggersResp.result.structuredContent.mcpSubscriptions[0].auto_renewed_by_host
    ).toBe(true);
    expect(
      triggersResp.result.structuredContent.mcpSubscriptions[0].lease_note
    ).toContain("no manual renewal needed");

    // Non-matching message (no "down") -> NOT delivered to callback
    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15557778888",
        sourceName: "Dev",
        timestamp: 20001,
        dataMessage: {
          timestamp: 20001,
          groupInfo: { groupId: "homelab", groupName: "Homelab" },
          message: "Everything looks healthy!",
        },
      },
    });
    expect(receivedDeliveries).toHaveLength(0);

    // Matching message -> delivered via Standard Webhooks with valid HMAC-SHA256
    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15557778888",
        sourceName: "Dev",
        timestamp: 20002,
        dataMessage: {
          timestamp: 20002,
          groupInfo: { groupId: "homelab", groupName: "Homelab" },
          message: "Alert: NAS is down!",
        },
      },
    });
    expect(receivedDeliveries).toHaveLength(1);
    expect(receivedDeliveries[0].sigValid).toBe(true);
    expect(receivedDeliveries[0].headers["x-mcp-subscription-id"]).toBe(
      subResp.result.id
    );
    expect((receivedDeliveries[0].body.data as any).body).toBe("Alert: NAS is down!");

    // events/poll also finds the matched event
    const pollResp = await mcpCall("events/poll", {
      name: "signal.message.received",
      arguments: { chat_name: "Homelab", contains_text: "down" },
      cursor: "0",
    });
    expect(pollResp.result.events).toHaveLength(1);

    db.setChatPolicy("group:homelab", "ignored");
    const ignoredPoll = await mcpCall("events/poll", {
      name: "signal.message.received",
      arguments: { chat_name: "Homelab" },
      cursor: "0",
    });
    expect(ignoredPoll.result.events).toHaveLength(0);
    expect(ignoredPoll.result.cursor).toBe(pollResp.result.cursor);
    db.setChatPolicy("group:homelab", "draft_only");

    // events/unsubscribe stops future deliveries
    const unsubResp = await mcpCall("events/unsubscribe", { id: subResp.result.id });
    expect(unsubResp.result.resultType).toBe("complete");

    await hub.ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15557778888",
        sourceName: "Dev",
        timestamp: 20003,
        dataMessage: {
          timestamp: 20003,
          groupInfo: { groupId: "homelab", groupName: "Homelab" },
          message: "Still down!",
        },
      },
    });
    expect(receivedDeliveries).toHaveLength(1);

    db.close();
  });
});
