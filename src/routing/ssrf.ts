import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback 127.0.0.0/8
  if (a === 169 && b === 254) return true; // Link-local 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const lower = ip.toLowerCase().split("%")[0];
  if (lower === "::" || lower === "::1") return true;
  if (lower.startsWith("::ffff:")) {
    const mappedV4 = lower.slice("::ffff:".length);
    if (isIP(mappedV4) === 4) {
      return isPrivateIpv4(mappedV4);
    }
  }
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // ULA fc00::/7
  if (/^fe[89ab]/.test(lower)) return true; // Link-local fe80::/10
  if (lower.startsWith("ff")) return true; // Multicast
  return false;
}

export function isDisallowedIp(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return isPrivateIpv4(address);
  if (kind === 6) return isPrivateIpv6(address);
  return true;
}

export async function assertSafeExternalUrl(
  rawUrl: string,
  allowUnsafeLocal = false
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }

  if (allowUnsafeLocal) {
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Error(`Unsupported URL protocol: ${url.protocol}`);
    }
    return url;
  }

  if (url.protocol !== "https:") {
    throw new Error("External webhook/metadata URLs must use https://");
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error(`Refusing private/local hostname: ${hostname}`);
  }

  if (isIP(hostname) !== 0) {
    if (isDisallowedIp(hostname)) {
      throw new Error(`Refusing private IP address: ${hostname}`);
    }
    return url;
  }

  let records: Array<{ address: string }>;
  try {
    records = await lookup(hostname, { all: true });
  } catch (err) {
    throw new Error(`DNS lookup failed for ${hostname}: ${(err as Error).message}`);
  }

  if (!records.length) {
    throw new Error(`No DNS records resolved for ${hostname}`);
  }

  for (const rec of records) {
    if (isDisallowedIp(rec.address)) {
      throw new Error(`Hostname ${hostname} resolved to disallowed IP ${rec.address}`);
    }
  }

  return url;
}

export function validateOAuthRedirectUri(rawUri: string): URL {
  let url: URL;
  try {
    url = new URL(rawUri);
  } catch {
    throw new Error(`Invalid redirect_uri: ${rawUri}`);
  }

  if (url.hash) {
    throw new Error("redirect_uri must not contain a URL fragment");
  }

  if (url.protocol === "https:") {
    return url;
  }

  if (url.protocol === "http:") {
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
      return url;
    }
  }

  throw new Error(
    `redirect_uri must use https:// or loopback http:// (got ${rawUri})`
  );
}
