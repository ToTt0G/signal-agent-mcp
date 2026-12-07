import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { renderOAuthAuthorizePage } from "../admin/views.js";
import { AppConfig } from "../config.js";
import { HubDatabase } from "../db/database.js";
import { assertSafeExternalUrl, validateOAuthRedirectUri } from "../routing/ssrf.js";
import {
  LoginRateLimiter,
  SESSION_COOKIE_NAME,
  SessionManager,
  sha256Base64Url,
  sha256Hex,
  timingSafeEqualStr,
} from "./session.js";

const SUPPORTED_SCOPES = [
  "signal:read",
  "signal:draft",
  "signal:write",
  "signal:admin",
];

export interface AuthContext {
  principal: string;
  scope: string;
  clientId?: string;
}

interface OAuthClientRow {
  client_id: string;
  client_secret_hash: string | null;
  client_name: string | null;
  redirect_uris_json: string;
  token_endpoint_auth_method: string;
  is_cimd: number;
}

interface OAuthCodeRow {
  code_hash: string;
  client_id: string;
  redirect_uri: string;
  scope: string;
  resource: string | null;
  code_challenge: string;
  code_challenge_method: string;
  principal: string;
  expires_at: string;
  used: number;
}

interface OAuthTokenRow {
  token_hash: string;
  token_type: "access" | "refresh";
  client_id: string;
  principal: string;
  scope: string;
  resource: string | null;
  refresh_family_id: string;
  expires_at: string;
  revoked: number;
}

function getClientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  const cf = c.req.header("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = c.req.header("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "unknown";
}

function isLoopbackUri(uri: string): boolean {
  try {
    const u = new URL(uri);
    const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return (
      u.protocol === "http:" &&
      (host === "localhost" || host === "127.0.0.1" || host === "::1")
    );
  } catch {
    return false;
  }
}

function redirectUriMatches(registered: string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  // RFC 8252 §7.3: allow arbitrary ephemeral port for registered loopback redirect URIs
  if (!isLoopbackUri(requested)) return false;
  const reqUrl = new URL(requested);
  return registered.some((cand) => {
    if (!isLoopbackUri(cand)) return false;
    const candUrl = new URL(cand);
    return (
      candUrl.hostname === reqUrl.hostname &&
      candUrl.pathname === reqUrl.pathname
    );
  });
}

export class OAuthService {
  private readonly cimdCache = new Map<
    string,
    { client: OAuthClientRow; expiresAtMs: number }
  >();

  constructor(
    private readonly db: HubDatabase,
    private readonly config: AppConfig,
    private readonly sessionManager: SessionManager,
    private readonly rateLimiter: LoginRateLimiter,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  authenticateBearer(authHeader: string | undefined): AuthContext | null {
    if (!authHeader) return null;
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) return null;
    const token = match[1].trim();
    if (!token) return null;

    if (
      this.config.localMcpApiKey &&
      timingSafeEqualStr(token, this.config.localMcpApiKey)
    ) {
      return {
        principal: "local-api-key",
        scope: SUPPORTED_SCOPES.join(" "),
      };
    }

    const tokenHash = sha256Hex(token);
    const now = new Date().toISOString();
    const row = this.db.db
      .prepare(
        `SELECT * FROM oauth_tokens
         WHERE token_hash = ? AND token_type = 'access' AND revoked = 0 AND expires_at > ?`
      )
      .get(tokenHash, now) as unknown as OAuthTokenRow | undefined;

    if (!row) return null;
    return {
      principal: row.principal,
      scope: row.scope,
      clientId: row.client_id,
    };
  }

  getWwwAuthenticateHeader(): string {
    return `Bearer resource_metadata="${this.config.publicUrl}/.well-known/oauth-protected-resource"`;
  }

  async resolveClient(
    clientId: string,
    redirectUri: string
  ): Promise<OAuthClientRow> {
    validateOAuthRedirectUri(redirectUri);

    const existing = this.db.db
      .prepare("SELECT * FROM oauth_clients WHERE client_id = ?")
      .get(clientId) as unknown as OAuthClientRow | undefined;

    if (existing) {
      const uris = JSON.parse(existing.redirect_uris_json) as string[];
      if (!redirectUriMatches(uris, redirectUri)) {
        throw new Error("redirect_uri is not registered for this client_id");
      }
      return existing;
    }

    // CIMD support: client_id is an https:// URL pointing to metadata JSON
    if (clientId.startsWith("https://")) {
      const cached = this.cimdCache.get(clientId);
      if (cached && cached.expiresAtMs > Date.now()) {
        const uris = JSON.parse(cached.client.redirect_uris_json) as string[];
        if (!redirectUriMatches(uris, redirectUri)) {
          throw new Error("redirect_uri does not match CIMD client redirect_uris");
        }
        return cached.client;
      }

      await assertSafeExternalUrl(clientId, this.config.allowUnsafeLocalWebhooks);
      const res = await this.fetchImpl(clientId, {
        method: "GET",
        headers: { accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        throw new Error(`Failed fetching CIMD metadata (${res.status})`);
      }
      const rawText = await res.text();
      if (rawText.length > 65536) {
        throw new Error("CIMD metadata document exceeds 64 KiB limit");
      }
      const doc = JSON.parse(rawText) as {
        client_id?: string;
        client_name?: string;
        redirect_uris?: unknown[];
        token_endpoint_auth_method?: string;
      };
      if (doc.client_id !== clientId || !Array.isArray(doc.redirect_uris)) {
        throw new Error("Invalid CIMD document: client_id or redirect_uris mismatch");
      }
      const uris = doc.redirect_uris.map((u) => {
        const s = String(u);
        validateOAuthRedirectUri(s);
        return s;
      });
      if (!redirectUriMatches(uris, redirectUri)) {
        throw new Error("redirect_uri does not match CIMD redirect_uris");
      }

      const row: OAuthClientRow = {
        client_id: clientId,
        client_secret_hash: null,
        client_name: doc.client_name ?? clientId,
        redirect_uris_json: JSON.stringify(uris),
        token_endpoint_auth_method: "none",
        is_cimd: 1,
      };
      this.db.db
        .prepare(
          `INSERT OR REPLACE INTO oauth_clients (
            client_id, client_secret_hash, client_name, redirect_uris_json,
            token_endpoint_auth_method, is_cimd, created_at
          ) VALUES (?, NULL, ?, ?, 'none', 1, ?)`
        )
        .run(
          row.client_id,
          row.client_name,
          row.redirect_uris_json,
          new Date().toISOString()
        );
      this.cimdCache.set(clientId, {
        client: row,
        expiresAtMs: Date.now() + 5 * 60 * 1000,
      });
      return row;
    }

    throw new Error(`Unknown client_id: ${clientId}`);
  }

  registerDynamicClient(body: {
    client_name?: string;
    redirect_uris?: unknown[];
    token_endpoint_auth_method?: string;
  }): Record<string, unknown> {
    if (!Array.isArray(body.redirect_uris) || body.redirect_uris.length === 0) {
      throw new Error("redirect_uris must be a non-empty array");
    }

    const uris = body.redirect_uris.map((u) => {
      const s = String(u);
      validateOAuthRedirectUri(s);
      return s;
    });

    const requestedMethod = body.token_endpoint_auth_method ?? "none";
    const allowedMethods = ["none", "client_secret_post", "client_secret_basic"];
    const method = allowedMethods.includes(requestedMethod) ? requestedMethod : "none";

    const clientId = `dcr_${randomBytes(12).toString("hex")}`;
    const clientSecret =
      method === "none" ? null : `sec_${randomBytes(24).toString("base64url")}`;
    const secretHash = clientSecret ? sha256Hex(clientSecret) : null;
    const clientName = body.client_name?.trim() || "MCP Client";

    this.db.db
      .prepare(
        `INSERT INTO oauth_clients (
          client_id, client_secret_hash, client_name, redirect_uris_json,
          token_endpoint_auth_method, is_cimd, created_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?)`
      )
      .run(
        clientId,
        secretHash,
        clientName,
        JSON.stringify(uris),
        method,
        new Date().toISOString()
      );

    return {
      client_id: clientId,
      ...(clientSecret
        ? { client_secret: clientSecret, client_secret_expires_at: 0 }
        : {}),
      client_name: clientName,
      redirect_uris: uris,
      token_endpoint_auth_method: method,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    };
  }

  mountRoutes(app: Hono): void {
    const protectedResourceHandler = (c: any) => {
      return c.json({
        resource: `${this.config.publicUrl}/mcp`,
        authorization_servers: [this.config.publicUrl],
        scopes_supported: SUPPORTED_SCOPES,
        bearer_methods_supported: ["header"],
      });
    };

    app.get("/.well-known/oauth-protected-resource", protectedResourceHandler);
    app.get("/.well-known/oauth-protected-resource/mcp", protectedResourceHandler);

    const authServerMetadataHandler = (c: any) => {
      return c.json({
        issuer: this.config.publicUrl,
        authorization_endpoint: `${this.config.publicUrl}/oauth/authorize`,
        token_endpoint: `${this.config.publicUrl}/oauth/token`,
        registration_endpoint: `${this.config.publicUrl}/oauth/register`,
        revocation_endpoint: `${this.config.publicUrl}/oauth/revoke`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: [
          "none",
          "client_secret_post",
          "client_secret_basic",
        ],
        scopes_supported: SUPPORTED_SCOPES,
        client_id_metadata_document_supported: true,
      });
    };

    app.get("/.well-known/oauth-authorization-server", authServerMetadataHandler);
    app.get("/.well-known/openid-configuration", authServerMetadataHandler);

    app.post("/oauth/register", async (c) => {
      try {
        const body = (await c.req.json()) as {
          client_name?: string;
          redirect_uris?: unknown[];
          token_endpoint_auth_method?: string;
        };
        const created = this.registerDynamicClient(body);
        return c.json(created, 201);
      } catch (err) {
        return c.json(
          { error: "invalid_client_metadata", error_description: (err as Error).message },
          400
        );
      }
    });

    app.get("/oauth/authorize", async (c) => {
      const q = c.req.query();
      const responseType = q.response_type ?? "";
      const clientId = q.client_id ?? "";
      const redirectUri = q.redirect_uri ?? "";
      const scope = q.scope?.trim() || SUPPORTED_SCOPES.join(" ");
      const state = q.state ?? "";
      const codeChallenge = q.code_challenge ?? "";
      const codeChallengeMethod = q.code_challenge_method ?? "";
      const resource = q.resource ?? "";

      if (responseType !== "code") {
        return c.text("Unsupported response_type (must be code)", 400);
      }
      if (!codeChallenge || codeChallengeMethod !== "S256") {
        return c.text("PKCE S256 code_challenge is required", 400);
      }
      if (scope.split(/\s+/).some((item) => !SUPPORTED_SCOPES.includes(item))) {
        return c.text("Unsupported OAuth scope", 400);
      }

      let client: OAuthClientRow;
      try {
        client = await this.resolveClient(clientId, redirectUri);
      } catch (err) {
        return c.text((err as Error).message, 400);
      }

      const csrfToken = randomBytes(16).toString("hex");
      const cookieToken = this.sessionManager.parseCookie(
        c.req.header("cookie"),
        SESSION_COOKIE_NAME
      );
      const hasAdminSession = this.sessionManager.verifySession(cookieToken);

      const secure = this.config.publicUrl.startsWith("https://") ? "; Secure" : "";
      c.header(
        "set-cookie",
        `oauth_csrf=${csrfToken}; Path=/oauth/authorize; HttpOnly; SameSite=Lax; Max-Age=600${secure}`
      );

      return c.html(
        this.renderAuthorizePage({
          clientName: client.client_name || client.client_id,
          clientId,
          redirectUri,
          scope,
          state,
          codeChallenge,
          codeChallengeMethod,
          resource,
          csrfToken,
          hasAdminSession,
        })
      );
    });

    app.post("/oauth/authorize", async (c) => {
      const ip = getClientIp(c);
      if (this.rateLimiter.isBlocked(ip)) {
        return c.text("Too many failed authentication attempts. Try again later.", 429);
      }

      const form = await c.req.parseBody();
      const clientId = String(form.client_id ?? "");
      const redirectUri = String(form.redirect_uri ?? "");
      const scope = String(form.scope ?? SUPPORTED_SCOPES.join(" "));
      const state = String(form.state ?? "");
      const codeChallenge = String(form.code_challenge ?? "");
      const codeChallengeMethod = String(form.code_challenge_method ?? "");
      const resource = String(form.resource ?? "");
      const csrfForm = String(form.csrf_token ?? "");
      const decision = String(form.decision ?? "approve");
      const password = String(form.password ?? "");

      const csrfCookie = this.sessionManager.parseCookie(
        c.req.header("cookie"),
        "oauth_csrf"
      );
      if (!csrfCookie || !csrfForm || !timingSafeEqualStr(csrfCookie, csrfForm)) {
        return c.text("Invalid CSRF token", 403);
      }

      if (!codeChallenge || codeChallengeMethod !== "S256") {
        return c.text("Invalid PKCE challenge", 400);
      }

      let client: OAuthClientRow;
      try {
        client = await this.resolveClient(clientId, redirectUri);
      } catch (err) {
        return c.text((err as Error).message, 400);
      }

      if (decision === "deny") {
        const denyUrl = new URL(redirectUri);
        denyUrl.searchParams.set("error", "access_denied");
        if (state) denyUrl.searchParams.set("state", state);
        return c.redirect(denyUrl.toString(), 302);
      }

      if (!scope.trim() || scope.trim().split(/\s+/).some((item) => !SUPPORTED_SCOPES.includes(item))) {
        return c.text("Unsupported OAuth scope", 400);
      }

      const cookieToken = this.sessionManager.parseCookie(
        c.req.header("cookie"),
        SESSION_COOKIE_NAME
      );
      const hasAdminSession = this.sessionManager.verifySession(cookieToken);

      if (!hasAdminSession) {
        if (!this.sessionManager.isConfigured()) {
          return c.html(
            this.renderAuthorizePage({
              clientName: client.client_name || client.client_id,
              clientId,
              redirectUri,
              scope,
              state,
              codeChallenge,
              codeChallengeMethod,
              resource,
              csrfToken: csrfCookie,
              hasAdminSession: false,
              error: "ADMIN_PASSWORD is not configured on this server.",
            }),
            503
          );
        }
        if (!this.sessionManager.verifyAdminPassword(password)) {
          this.rateLimiter.recordFailure(ip);
          return c.html(
            this.renderAuthorizePage({
              clientName: client.client_name || client.client_id,
              clientId,
              redirectUri,
              scope,
              state,
              codeChallenge,
              codeChallengeMethod,
              resource,
              csrfToken: csrfCookie,
              hasAdminSession: false,
              error: "Incorrect admin password.",
            }),
            401
          );
        }
        this.rateLimiter.recordSuccess(ip);
        const sess = this.sessionManager.createSession();
        c.header("set-cookie", this.sessionManager.buildSessionCookie(sess.token), {
          append: true,
        });
      }

      const rawCode = randomBytes(24).toString("base64url");
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
      this.db.db
        .prepare(
          `INSERT INTO oauth_codes (
            code_hash, client_id, redirect_uri, scope, resource,
            code_challenge, code_challenge_method, principal, expires_at, used
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
        )
        .run(
          sha256Hex(rawCode),
          clientId,
          redirectUri,
          scope,
          resource || null,
          codeChallenge,
          codeChallengeMethod,
          `oauth:${clientId}`,
          expiresAt
        );

      const target = new URL(redirectUri);
      target.searchParams.set("code", rawCode);
      if (state) target.searchParams.set("state", state);
      return c.redirect(target.toString(), 302);
    });

    app.post("/oauth/token", async (c) => {
      const contentType = c.req.header("content-type") ?? "";
      let params: Record<string, string> = {};
      if (contentType.includes("application/json")) {
        const json = (await c.req.json()) as Record<string, unknown>;
        for (const [k, v] of Object.entries(json)) {
          params[k] = String(v ?? "");
        }
      } else {
        const raw = await c.req.text();
        const usp = new URLSearchParams(raw);
        for (const [k, v] of usp.entries()) {
          params[k] = v;
        }
      }

      // Check HTTP Basic auth for client_secret_basic
      let basicClientId: string | undefined;
      let basicClientSecret: string | undefined;
      const authHeader = c.req.header("authorization") ?? "";
      if (authHeader.toLowerCase().startsWith("basic ")) {
        try {
          const decoded = Buffer.from(authHeader.slice(6).trim(), "base64").toString("utf8");
          const colon = decoded.indexOf(":");
          if (colon !== -1) {
            basicClientId = decodeURIComponent(decoded.slice(0, colon));
            basicClientSecret = decodeURIComponent(decoded.slice(colon + 1));
          }
        } catch {
          // ignore malformed basic header
        }
      }

      const grantType = params.grant_type;
      const clientId = params.client_id || basicClientId || "";
      const clientSecret = params.client_secret || basicClientSecret || "";

      if (grantType === "authorization_code") {
        const code = params.code ?? "";
        const redirectUri = params.redirect_uri ?? "";
        const codeVerifier = params.code_verifier ?? "";

        if (!code || !redirectUri || !codeVerifier) {
          return c.json(
            { error: "invalid_request", error_description: "Missing code, redirect_uri, or code_verifier" },
            400
          );
        }

        const codeHash = sha256Hex(code);
        const codeRow = this.db.db
          .prepare("SELECT * FROM oauth_codes WHERE code_hash = ?")
          .get(codeHash) as unknown as OAuthCodeRow | undefined;

        if (
          !codeRow ||
          codeRow.used ||
          codeRow.expires_at <= new Date().toISOString() ||
          (clientId && codeRow.client_id !== clientId) ||
          codeRow.redirect_uri !== redirectUri
        ) {
          return c.json({ error: "invalid_grant" }, 400);
        }

        const effectiveClientId = clientId || codeRow.client_id;
        const clientRow = this.db.db
          .prepare("SELECT * FROM oauth_clients WHERE client_id = ?")
          .get(effectiveClientId) as unknown as OAuthClientRow | undefined;

        if (clientRow?.client_secret_hash) {
          if (
            !clientSecret ||
            !timingSafeEqualStr(sha256Hex(clientSecret), clientRow.client_secret_hash)
          ) {
            return c.json({ error: "invalid_client" }, 401);
          }
        }

        // Mark single-use code consumed before issuing tokens
        this.db.db
          .prepare("UPDATE oauth_codes SET used = 1 WHERE code_hash = ?")
          .run(codeHash);

        const expectedChallenge = sha256Base64Url(codeVerifier);
        if (!timingSafeEqualStr(expectedChallenge, codeRow.code_challenge)) {
          return c.json({ error: "invalid_grant", error_description: "PKCE verification failed" }, 400);
        }

        const tokens = this.issueTokenPair({
          clientId: effectiveClientId,
          principal: codeRow.principal,
          scope: codeRow.scope,
          resource: codeRow.resource,
        });
        return c.json(tokens);
      }

      if (grantType === "refresh_token") {
        const refreshToken = params.refresh_token ?? "";
        if (!refreshToken) {
          return c.json({ error: "invalid_request" }, 400);
        }

        const tokenHash = sha256Hex(refreshToken);
        const row = this.db.db
          .prepare(
            `SELECT * FROM oauth_tokens WHERE token_hash = ? AND token_type = 'refresh'`
          )
          .get(tokenHash) as unknown as OAuthTokenRow | undefined;

        if (!row || row.expires_at <= new Date().toISOString()) {
          return c.json({ error: "invalid_grant" }, 400);
        }

        if (row.revoked) {
          // Reuse detection: revoke entire token family
          this.db.db
            .prepare("UPDATE oauth_tokens SET revoked = 1 WHERE refresh_family_id = ?")
            .run(row.refresh_family_id);
          return c.json({ error: "invalid_grant" }, 400);
        }

        if (clientId && row.client_id !== clientId) {
          return c.json({ error: "invalid_grant" }, 400);
        }

        this.db.db
          .prepare("UPDATE oauth_tokens SET revoked = 1 WHERE token_hash = ?")
          .run(tokenHash);

        const tokens = this.issueTokenPair({
          clientId: row.client_id,
          principal: row.principal,
          scope: row.scope,
          resource: row.resource,
          familyId: row.refresh_family_id,
        });
        return c.json(tokens);
      }

      return c.json({ error: "unsupported_grant_type" }, 400);
    });

    app.post("/oauth/revoke", async (c) => {
      const contentType = c.req.header("content-type") ?? "";
      let token = "";
      if (contentType.includes("application/json")) {
        const json = (await c.req.json()) as { token?: string };
        token = json.token ?? "";
      } else {
        const raw = await c.req.text();
        token = new URLSearchParams(raw).get("token") ?? "";
      }
      if (token) {
        this.db.db
          .prepare("UPDATE oauth_tokens SET revoked = 1 WHERE token_hash = ?")
          .run(sha256Hex(token));
      }
      return c.json({ revoked: true }, 200);
    });
  }

  private issueTokenPair(opts: {
    clientId: string;
    principal: string;
    scope: string;
    resource: string | null;
    familyId?: string;
  }): {
    access_token: string;
    token_type: "Bearer";
    expires_in: number;
    refresh_token: string;
    scope: string;
  } {
    const familyId = opts.familyId ?? `fam_${randomBytes(12).toString("hex")}`;
    const accessToken = `sah_at_${randomBytes(32).toString("base64url")}`;
    const refreshToken = `sah_rt_${randomBytes(32).toString("base64url")}`;
    const now = new Date().toISOString();
    const accessExp = new Date(Date.now() + 3600 * 1000).toISOString();
    const refreshExp = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();

    const insert = this.db.db.prepare(
      `INSERT INTO oauth_tokens (
        token_hash, token_type, client_id, principal, scope, resource,
        refresh_family_id, expires_at, revoked, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    );

    insert.run(
      sha256Hex(accessToken),
      "access",
      opts.clientId,
      opts.principal,
      opts.scope,
      opts.resource,
      familyId,
      accessExp,
      now
    );
    insert.run(
      sha256Hex(refreshToken),
      "refresh",
      opts.clientId,
      opts.principal,
      opts.scope,
      opts.resource,
      familyId,
      refreshExp,
      now
    );

    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: refreshToken,
      scope: opts.scope,
    };
  }

  private renderAuthorizePage(opts: {
    clientName: string;
    clientId: string;
    redirectUri: string;
    scope: string;
    state: string;
    codeChallenge: string;
    codeChallengeMethod: string;
    resource: string;
    csrfToken: string;
    hasAdminSession: boolean;
    error?: string;
  }): string {
    return renderOAuthAuthorizePage(opts);
  }
}
