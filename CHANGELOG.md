# Changelog

## v1.0.0

Initial open-source release of Signal Agent Hub (`signal-agent-mcp`):

- **Remote & Local MCP Server (`/mcp` & stdio `signal-agent-mcp`)**: Streamable HTTP and stdio MCP exposing **71 tools** (`69` default, `26` in `core` profile, `2` opt-in dangerous tools), **5 MCP Prompts**, **5 MCP Resources**, OAuth 2.1 (`PKCE S256`, DCR, CIMD, RFC 9728/8414), and static Bearer tokens.
- **Rich Messaging, Polls & Scheduled Delivery**: Markdown-to-Signal styling (`textStyle`) with UTF-16 `@mentions`, auto-filled quotes, `voice_note`, `view_once`, link previews, `edit_message`, `delete_message`, `pin_message`/`unpin_message`, typing indicators, read receipts, Signal polls, and persistent atomic scheduled messages.
- **Groups, Contacts & Safety Guards**: Group creation/editing/moderation, contact & identity/trust management, linked-device/profile/privacy configuration, stickers, `MCP_READONLY` mode, and `ENABLE_DANGEROUS_ACCOUNT_TOOLS` guard.
- **Proactive Agent Events & Webhooks**: Native `io.modelcontextprotocol/events` (`2026-07-28`) with Standard Webhooks HMAC signing plus coalesced outbound webhook rules (`t3_webhook`, `claude_routine`, `generic_webhook`).
- **Privacy Policies & Approvals Workflow**: Default-deny per-chat policies (`ignored`, `read_only`, `draft_only`, `auto_send`) with an interactive Signal Approvals chat (`👍`/`❌`, quote-replies, `!help`, `!send`).
- **FTS5 Search, Directory & History Media**: BM25 relevance ranking with highlighted snippets and fallback search, full contact and group roster sync, persistent agent notes, 25 MiB signed attachments, CSV/JSON export, and Android Signal ZIP export import (up to 4 GiB).
- **Portable Self-Hosting**: Multi-arch Docker (`linux/amd64`, `linux/arm64`), `docker-compose.yml`, redesigned responsive Web Admin UI with light/system/dark themes and QR device linking, and MIT license.
