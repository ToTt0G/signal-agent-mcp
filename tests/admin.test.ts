import { describe, expect, it } from "vitest";
import { createHubApp } from "../src/app.js";
import { AppConfig, loadConfig } from "../src/config.js";
import { HubDatabase } from "../src/db/database.js";

function makeConfig(): AppConfig {
  return {
    port: 8090,
    publicUrl: "https://signal-mcp.test",
    dataDir: ":memory:",
    signalCliUrl: "http://signal-cli.test",
    adminPassword: "admin-test-password",
    sessionSecret: "test-session-secret",
    localMcpApiKey: "local-key",
    deviceName: "Test Hub",
    allowUnsafeLocalWebhooks: true,
  };
}

describe("Admin UI, Health & QR Link Flow", () => {
  it("protects /admin, logs in, checks /health without PII, and generates QR SVG", async () => {
    const db = new HubDatabase(":memory:", true);
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/check")) {
        return new Response("OK", { status: 200 });
      }
      if (url.endsWith("/api/v1/rpc")) {
        const rpc = JSON.parse(String(init?.body ?? "{}")) as {
          id: string;
          method: string;
        };
        if (rpc.method === "listAccounts") {
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: [] }), {
            status: 200,
          });
        }
        if (rpc.method === "startLink") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: rpc.id,
              result: { deviceLinkUri: "sgnl://linkdevice?uuid=abc&pub_key=xyz" },
            }),
            { status: 200 }
          );
        }
        if (rpc.method === "finishLink") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: rpc.id,
              result: { number: "+15559998888" },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: [] }), {
          status: 200,
        });
      }
      return new Response("Not found", { status: 404 });
    }) as typeof fetch;

    const hub = createHubApp(makeConfig(), { db, fetchImpl: mockFetch });

    // Unauthenticated /health returns boolean flags only (no PII)
    const health = await hub.app.request("/health");
    expect(health.status).toBe(200);
    const healthJson = (await health.json()) as {
      ok: boolean;
      signalCli: boolean;
      linkedAccount: boolean;
    };
    expect(healthJson).toEqual({
      ok: true,
      hub: "ok",
      signalCli: true,
      linkedAccount: false,
    });

    // Unauthenticated /admin redirects to /admin/login
    const unauthAdmin = await hub.app.request("/admin");
    expect(unauthAdmin.status).toBe(302);
    expect(unauthAdmin.headers.get("location")).toBe("/admin/login");

    // Wrong password returns 401
    const badLogin = await hub.app.request("/admin/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password: "wrong" }).toString(),
    });
    expect(badLogin.status).toBe(401);

    // Valid login sets cookie and redirects to /admin
    const goodLogin = await hub.app.request("/admin/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password: "admin-test-password" }).toString(),
    });
    expect(goodLogin.status).toBe(302);
    const sessionCookie = goodLogin.headers.get("set-cookie")!.split(";")[0];

    const adminPage = await hub.app.request("/admin", {
      headers: { cookie: sessionCookie },
    });
    expect(adminPage.status).toBe(200);
    const adminHtml = await adminPage.text();
    expect(adminHtml).toContain("Signal Agent Hub");
    expect(adminHtml).toContain('data-role="star-nudge"');
    expect(adminHtml).toContain("https://github.com/ToTt0G/signal-agent-mcp");
    expect(adminHtml.match(/<script>/g)).toHaveLength(1);
    const scriptMatch = adminHtml.match(/<script>([\s\S]*)<\/script>/);
    expect(scriptMatch).toBeTruthy();
    expect(() => new Function(scriptMatch![1])).not.toThrow();

    // Start QR link returns inline SVG & finishes link in background
    const startRes = await hub.app.request("/admin/api/link/start", {
      method: "POST",
      headers: { cookie: sessionCookie },
    });
    expect(startRes.status).toBe(200);
    const startJson = (await startRes.json()) as {
      linkId: string;
      svg: string;
      deviceLinkUri: string;
    };
    expect(startJson.svg).toContain("<svg");
    expect(startJson.deviceLinkUri).toContain("sgnl://linkdevice");

    // Wait a tick for async finishLink mock to settle
    await new Promise((r) => setTimeout(r, 30));
    const linkStatus = await hub.app.request(
      `/admin/api/link/status/${startJson.linkId}`,
      { headers: { cookie: sessionCookie } }
    );
    expect(linkStatus.status).toBe(200);
    const stJson = (await linkStatus.json()) as { status: string; account: string };
    expect(stJson.status).toBe("linked");
    expect(stJson.account).toBe("+15559998888");

    db.close();
  });

  it("uses portable defaults from loadConfig and explains unconfigured ADMIN_PASSWORD", async () => {
    const defaults = loadConfig({});
    expect(defaults.port).toBe(8090);
    expect(defaults.publicUrl).toBe("http://localhost:8090");
    expect(defaults.dataDir).toBe("./data");
    expect(defaults.signalCliUrl).toBe("http://signal-cli:8080");
    expect(defaults.deviceName).toBe("Signal Agent Hub");
    expect(defaults.adminPassword).toBe("");
    expect(defaults.localMcpApiKey).toBe("");
    expect(defaults.sessionSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(defaults.allowUnsafeLocalWebhooks).toBe(false);

    const blankEnv = loadConfig({
      PORT: "9000",
      PUBLIC_URL: "   ",
      DATA_DIR: "",
      SIGNAL_CLI_URL: " ",
      DEVICE_NAME: "",
    });
    expect(blankEnv.port).toBe(9000);
    expect(blankEnv.publicUrl).toBe("http://localhost:9000");
    expect(blankEnv.dataDir).toBe("./data");
    expect(blankEnv.signalCliUrl).toBe("http://signal-cli:8080");
    expect(blankEnv.deviceName).toBe("Signal Agent Hub");

    const db = new HubDatabase(":memory:", true);
    const hub = createHubApp(loadConfig({ DATA_DIR: ":memory:" }), { db });

    const loginPage = await hub.app.request("/admin/login");
    expect(loginPage.status).toBe(200);
    const setupHtml = await loginPage.text();
    expect(setupHtml).toContain("ADMIN_PASSWORD is not set");
    expect(setupHtml).toContain('class="notice notice-setup"');
    expect(setupHtml).not.toContain('name="password"');

    const blockedLogin = await hub.app.request("/admin/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password: "anything" }).toString(),
    });
    expect(blockedLogin.status).toBe(503);
    expect(await blockedLogin.text()).toContain("ADMIN_PASSWORD is not set");

    const dcrRes = await hub.app.request("/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Test Client",
        redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
        token_endpoint_auth_method: "none",
      }),
    });
    expect(dcrRes.status).toBe(201);
    const dcr = (await dcrRes.json()) as { client_id: string };

    const authGet = await hub.app.request(
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcr.client_id)}&redirect_uri=${encodeURIComponent("https://chatgpt.com/connector_platform_oauth_redirect")}&scope=${encodeURIComponent("signal:read")}&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256`
    );
    expect(authGet.status).toBe(200);
    const csrfCookie = authGet.headers.get("set-cookie")!.split(";")[0];
    const authHtml = await authGet.text();
    const csrfMatch = authHtml.match(/name="csrf_token"\s+value="([^"]+)"/);
    expect(csrfMatch).toBeTruthy();

    const authPost = await hub.app.request("/oauth/authorize", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: csrfCookie,
      },
      body: new URLSearchParams({
        client_id: dcr.client_id,
        redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect",
        scope: "signal:read",
        state: "",
        code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
        code_challenge_method: "S256",
        resource: "",
        csrf_token: csrfMatch![1],
        decision: "approve",
        password: "any",
      }).toString(),
    });
    expect(authPost.status).toBe(503);
    expect(await authPost.text()).toContain("ADMIN_PASSWORD is not configured");

    db.close();
  });
});
