import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { HubDatabase } from "../db/database.js";

export const SESSION_COOKIE_NAME = "signal_hub_session";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function sha256Base64Url(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("base64url");
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a, "utf8").digest();
  const hashB = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(hashA, hashB);
}

export class LoginRateLimiter {
  private readonly attempts = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly maxAttempts = 12,
    private readonly windowMs = 15 * 60 * 1000
  ) {}

  isBlocked(ip: string): boolean {
    const now = Date.now();
    const rec = this.attempts.get(ip);
    if (!rec) return false;
    if (now >= rec.resetAt) {
      this.attempts.delete(ip);
      return false;
    }
    return rec.count >= this.maxAttempts;
  }

  recordFailure(ip: string): void {
    const now = Date.now();
    const rec = this.attempts.get(ip);
    if (!rec || now >= rec.resetAt) {
      this.attempts.set(ip, { count: 1, resetAt: now + this.windowMs });
      return;
    }
    rec.count += 1;
  }

  recordSuccess(ip: string): void {
    this.attempts.delete(ip);
  }
}

export class SessionManager {
  constructor(
    private readonly db: HubDatabase,
    private readonly adminPassword: string,
    private readonly publicUrl: string
  ) {}

  isConfigured(): boolean {
    return Boolean(this.adminPassword);
  }

  verifyAdminPassword(candidate: string): boolean {
    if (!this.adminPassword || !candidate) return false;
    return timingSafeEqualStr(candidate, this.adminPassword);
  }

  createSession(): { token: string; expiresAt: string } {
    const token = randomBytes(32).toString("base64url");
    const hash = sha256Hex(token);
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    this.db.db
      .prepare(
        `INSERT INTO admin_sessions (session_hash, expires_at, created_at) VALUES (?, ?, ?)`
      )
      .run(hash, expiresAt, now);
    return { token, expiresAt };
  }

  verifySession(token: string | undefined): boolean {
    if (!token) return false;
    const hash = sha256Hex(token);
    const now = new Date().toISOString();
    const row = this.db.db
      .prepare(
        `SELECT session_hash FROM admin_sessions WHERE session_hash = ? AND expires_at > ?`
      )
      .get(hash, now) as { session_hash: string } | undefined;
    return Boolean(row);
  }

  revokeSession(token: string | undefined): void {
    if (!token) return;
    this.db.db
      .prepare("DELETE FROM admin_sessions WHERE session_hash = ?")
      .run(sha256Hex(token));
  }

  parseCookie(cookieHeader: string | undefined, name: string): string | undefined {
    if (!cookieHeader) return undefined;
    for (const part of cookieHeader.split(";")) {
      const idx = part.indexOf("=");
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      if (k === name) {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
    return undefined;
  }

  buildSessionCookie(token: string, maxAgeSeconds = 7 * 24 * 60 * 60): string {
    const secure = this.publicUrl.startsWith("https://") ? "; Secure" : "";
    return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
  }

  buildClearCookie(): string {
    const secure = this.publicUrl.startsWith("https://") ? "; Secure" : "";
    return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
  }
}
