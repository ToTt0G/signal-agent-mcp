# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in Signal Agent Hub, please report it privately via [GitHub Security Advisories](https://github.com/ToTt0G/signal-agent-mcp/security/advisories/new) instead of opening a public issue. Include reproduction steps, affected versions, and impact if known.

## Security Model

- **Default-Deny Privacy Gate**: All Signal DMs and groups default to `ignored` — never persisted in SQLite or exposed via MCP until explicitly enabled.
- **Daemon Isolation**: In Docker Compose, `signal-cli` binds only on the internal `signal-internal` bridge network with no host ports published.
- **Authentication & Scopes**: Admin routes require `HttpOnly` session cookies backed by `timingSafeEqual` checks and IP login rate limiting. Remote MCP uses OAuth 2.1 (PKCE `S256`, RFC 9728/8414, DCR/CIMD) with scoped permissions (`signal:read`, `signal:draft`, `signal:write`, `signal:admin`).
- **SSRF & Payload Boundaries**: Outbound webhooks and attachment `source_url` fetches block loopback/private targets unless `ALLOW_UNSAFE_LOCAL_WEBHOOKS=true`. External Signal messages are tagged with `untrustedWarning` metadata.
