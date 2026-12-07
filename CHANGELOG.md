# Changelog

## v1.0.2

- **Natural Signal `@Mentions`**: Agents can now mention people directly inline with `@Name` (matched against group members or DM partners), explicit `@[Full Name / phone / UUID / alias]`, or simple `mentions: ["Name"]` entries across `send_message`, `create_draft`, `update_draft`, `edit_message`, `schedule_message`, and `reply_in_approvals_chat` (with `parse_mentions` enabled by default).
- **Canonical Wire Encoding & Readable History**: Compiles mentions to Signal's `\uFFFC` (`length: 1`) UTF-16 protocol with Markdown offset preservation, displays readable `@Display Name` previews and a `Mentions:` summary in Approvals chat cards, archives human-readable `@Display Name` text alongside structured `mentions_json`, and renders `\uFFFC` placeholders in incoming Signal messages into `@Display Name` when read via MCP.

## v1.0.1

- **Scalable Files Library & Staged Inbox Rail**: Reworked file management for libraries with hundreds or thousands of attachments. The Inbox Drafts sidebar now stays compact with up to 5 prioritized staged/recent uploads and a summary link into the full-canvas **Files** library, featuring server-side pagination, search (filename, caption, MIME type, ID, chat), source/type/chat/sort filters, month-grouped contact-sheet **Grid** and **List** views, multi-select **bulk delete**, and a one-click **Browse…** draft attachment workflow.
- **File Preview Drawer & Authenticated Media Fix**: Added an inline File Preview Drawer (image, HTML5 video/audio, metadata, download, copy ID, delete, attach to draft, and per-chat file jumps). Added a session-authenticated `/admin/api/attachments/:id/file` route with a strict inline media allowlist and graceful icon/badge fallbacks so imported media from `ignored` chats and non-browser formats (`HEIC`, etc.) render reliably without relaxing public `/files/:id` policy isolation.
- **Official MCP Registry OCI & OIDC Support**: Added `io.modelcontextprotocol.server.name` OCI image annotation, schema-compliant `server.json` (`2025-12-11`), and automated Sigstore-verified `mcp-publisher` (`github-oidc`) publishing on `v*` tags.

## v1.0.0

Initial open-source release of Signal Agent Hub (`signal-agent-mcp`):

- **Remote & Local MCP Server (`/mcp` & stdio `signal-agent-mcp`)**: Streamable HTTP and stdio MCP exposing **71 tools** (`69` default, `26` in `core` profile, `2` opt-in dangerous tools), **5 MCP Prompts**, **5 MCP Resources**, OAuth 2.1 (`PKCE S256`, DCR, CIMD, RFC 9728/8414), and static Bearer tokens.
- **Rich Messaging, Polls & Scheduled Delivery**: Markdown-to-Signal styling (`textStyle`) with UTF-16 `@mentions`, auto-filled quotes, `voice_note`, `view_once`, link previews, `edit_message`, `delete_message`, `pin_message`/`unpin_message`, typing indicators, read receipts, Signal polls, and persistent atomic scheduled messages.
- **Groups, Contacts & Safety Guards**: Group creation/editing/moderation, contact & identity/trust management, linked-device/profile/privacy configuration, stickers, `MCP_READONLY` mode, and `ENABLE_DANGEROUS_ACCOUNT_TOOLS` guard.
- **Proactive Agent Events & Webhooks**: Native `io.modelcontextprotocol/events` (`2026-07-28`) with Standard Webhooks HMAC signing plus coalesced outbound webhook rules (`t3_webhook`, `claude_routine`, `generic_webhook`).
- **Privacy Policies & Approvals Workflow**: Default-deny per-chat policies (`ignored`, `read_only`, `draft_only`, `auto_send`) with an interactive Signal Approvals chat (`👍`/`❌`, quote-replies, `!help`, `!send`).
- **FTS5 Search, Directory & History Media**: BM25 relevance ranking with highlighted snippets and fallback search, full contact and group roster sync, persistent agent notes, 25 MiB signed attachments, CSV/JSON export, and Android Signal ZIP export import (up to 4 GiB).
- **Portable Self-Hosting**: Multi-arch Docker (`linux/amd64`, `linux/arm64`), `docker-compose.yml`, redesigned responsive Web Admin UI with light/system/dark themes and QR device linking, and MIT license.
