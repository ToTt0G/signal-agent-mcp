# MCP Tools, Prompts, Resources & Events Reference

Signal Agent Hub (`signal-agent-mcp`) exposes **71 MCP tools** (`69` enabled by default, `2` dangerous account tools hidden behind `ENABLE_DANGEROUS_ACCOUNT_TOOLS=true`, and a focused `26`-tool `core` profile via `MCP_TOOL_PROFILE=core` or `/mcp?profile=core`), **5 MCP Prompts**, **5 MCP Resources / Templates**, and **4 MCP Events**.

Setting `MCP_READONLY=true` restricts `tools/list` and `tools/call` strictly to read-only tools.

---

## Directory, Contacts & Status (10)

| Tool | Scope | Mode | Profile | Purpose |
| --- | --- | --- | --- | --- |
| `signal_status` | `signal:read` | Read-only | `core` | Check `signal-cli` health, linked account, Approvals chat, and directory/queue counts |
| `list_chats` | `signal:read` | Read-only | `core` | List DMs, groups, Note to Self, policies, descriptions, and custom notes |
| `sync_contacts_and_groups` | `signal:read` | Syncs DB | `core` | Refresh contacts, profiles, and group member/admin rosters without resetting policies |
| `get_chat_context` | `signal:read` | Read-only | `core` | Get full group/DM context: member/admin/pending/banned roster, bio, notes, recent messages |
| `list_contacts` | `signal:read` | Read-only | `core` | List known Signal individuals with names, phones, UUIDs, usernames, bios, and groups |
| `get_contact` | `signal:read` | Read-only | `core` | Get a complete person dossier, shared groups, notes, recent messages, and identity keys |
| `search_directory` | `signal:read` | Read-only | `core` | Unified search across contacts, groups (including member matching), DMs, notes, and history |
| `get_avatar` | `signal:read` | Read-only | `full` | Fetch a group or contact avatar image from `signal-cli` |
| `set_context_note` | `signal:draft` | Writes Hub DB | `core` | Save persistent aliases, relationship, tags, language, tone, and notes |
| `lookup_signal_user` | `signal:read` | Read-only | `full` | Verify whether phone numbers or usernames are registered on Signal |

## History, FTS5 Search & Export (7)

| Tool | Scope | Mode | Profile | Purpose |
| --- | --- | --- | --- | --- |
| `get_messages` | `signal:read` | Read-only | `core` | Paginate stored history with sender, date bounds, attachments, and `around_timestamp` |
| `search_messages` | `signal:read` | Read-only | `core` | FTS5 search with BM25 relevance sorting, highlighted snippets, prefix/LIKE fallback, and offset pagination |
| `get_thread` | `signal:read` | Read-only | `core` | Walk an entire quote-reply tree (root and nested replies) plus surrounding context |
| `get_chat_timeline` | `signal:read` | Read-only | `full` | Daily, weekly, or monthly message activity buckets and top participants |
| `chat_activity` | `signal:read` | Read-only | `core` | Rank enabled chats by unanswered inbound messages and unread counts |
| `export_messages` | `signal:read` | Read-only | `full` | Export enabled chat history as JSON or RFC 4180 CSV |
| `prune_messages` | `signal:admin` | Destructive DB | `full` | Permanently prune locally stored messages older than N days (`confirm: true`) |

## Messaging, Drafts & Approvals (15)

| Tool | Scope | Mode | Profile | Purpose |
| --- | --- | --- | --- | --- |
| `send_message` | `signal:write` | Policy-gated | `core` | Rich send (Markdown `textStyle`, inline `@Name` / `@[target]` or `mentions` array, `parse_mentions`, auto quotes, `voice_note`, `view_once`, link preview, username); stages draft on `draft_only` |
| `create_draft` | `signal:draft` | Queues draft | `core` | Create an editable pending draft with optional rich styles, inline/explicit `@mentions`, and attachments |
| `update_draft` | `signal:draft` | Updates draft | `core` | Edit draft text, attachments, or rich send options |
| `discard_draft` | `signal:draft` | Discards draft | `core` | Discard a pending draft |
| `send_draft` | `signal:write` | Sends draft | `core` | Transmit a pending draft (`confirmed_by_user: true`) |
| `list_drafts` | `signal:read` | Read-only | `core` | List drafts filtered by status or chat |
| `edit_message` | `signal:write` | Policy-gated | `core` | Edit a previously sent Signal message (with optional Markdown & `@mentions`) and update SQLite/FTS5 |
| `delete_message` | `signal:write` | Policy-gated | `core` | Remote-delete a sent message (`remote_deleted=true` in audit metadata) |
| `reply_in_approvals_chat` | `signal:write` | Approvals chat | `core` | Reply directly (supporting `@mentions`, optional Markdown, files, or quote-reply) in the Agent Approvals group |
| `post_approvals_guide` | `signal:write` | Approvals chat | `full` | Send and pin the Agent Approvals usage guide |
| `send_reaction` | `signal:write` | Policy-gated | `core` | Add or remove an emoji reaction |
| `pin_message` | `signal:write` | Policy-gated | `full` | Pin a message in a DM or group |
| `unpin_message` | `signal:write` | Policy-gated | `full` | Unpin a pinned message |
| `send_typing` | `signal:write` | Policy-gated | `full` | Start or stop a typing indicator |
| `send_read_receipt` | `signal:write` | Policy-gated | `full` | Send `read` or `viewed` receipts and update local `is_read` flags |

## Polls & Scheduled Messages (6)

| Tool | Scope | Mode | Profile | Purpose |
| --- | --- | --- | --- | --- |
| `create_poll` | `signal:write` | Policy-gated | `full` | Create a Signal poll (auto-sends on `auto_send`, creates approval draft on `draft_only`) |
| `vote_poll` | `signal:write` | Policy-gated | `full` | Vote on a Signal poll with automatic monotonic `vote_count` tracking in SQLite |
| `terminate_poll` | `signal:write` | Policy-gated | `full` | Close an active Signal poll |
| `schedule_message` | `signal:draft` | Policy-gated | `full` | Queue a message for future ISO 8601 delivery via atomic worker claim |
| `list_scheduled_messages` | `signal:read` | Read-only | `full` | List pending, sent, failed, or cancelled scheduled messages |
| `cancel_scheduled_message` | `signal:draft` | Cancels job | `full` | Cancel a scheduled send before transmission |

## Attachments & Stickers (5)

| Tool | Scope | Mode | Profile | Purpose |
| --- | --- | --- | --- | --- |
| `list_attachments` | `signal:read` | Read-only | `core` | List incoming, Approvals, agent, and admin files with signed URLs |
| `get_attachment` | `signal:read` | Read-only | `core` | Inspect attachment metadata, inline raster image preview, text preview, or base64 |
| `upload_attachment` | `signal:draft` | Stages file | `core` | Stage files up to 25 MiB (base64, plain text, or SSRF-checked HTTPS URL) |
| `list_sticker_packs` | `signal:read` | Read-only | `full` | List installed Signal sticker packs |
| `send_sticker` | `signal:write` | Policy-gated | `full` | Send a sticker (`packId:stickerId`) respecting chat policy |

## Groups, Contacts, Identities & Account (20)

| Tool | Scope | Mode | Profile | Purpose |
| --- | --- | --- | --- | --- |
| `set_chat_policy` | `signal:admin` | Policy control | `core` | Set `ignored`, `read_only`, `draft_only`, or `auto_send` for a chat/contact |
| `create_group` | `signal:admin` | Writes Signal | `full` | Create a new Signal group with members, description, and optional avatar |
| `update_group` | `signal:admin` | Writes Signal | `full` | Update name, description, avatar, members, admins, bans, permissions, invite link, timer, or label |
| `join_group` | `signal:admin` | Writes Signal | `full` | Join a group from a `signal.group/#...` invite link |
| `leave_group` | `signal:admin` | Writes Signal | `full` | Leave a Signal group |
| `terminate_group` | `signal:admin` | **Dangerous** | `full` | Permanently disband a group (`ENABLE_DANGEROUS_ACCOUNT_TOOLS=true`, `confirm: true`) |
| `admin_delete_message` | `signal:admin` | Moderation | `full` | Group admin deletion of another member's message (`confirm: true`) |
| `set_expiration_timer` | `signal:admin` | Writes Signal | `full` | Set or disable disappearing message timer (seconds) |
| `update_contact` | `signal:admin` | Writes Signal | `full` | Update Signal contact name, nickname, Signal note, or timer |
| `block_contact` | `signal:admin` | Writes Signal | `full` | Block a Signal user or group |
| `unblock_contact` | `signal:admin` | Writes Signal | `full` | Unblock a Signal user or group |
| `remove_contact` | `signal:admin` | Writes Signal | `full` | Hide or forget a contact from the Signal address book |
| `send_message_request_response` | `signal:write` | Writes Signal | `full` | Accept or delete/decline an incoming message request |
| `list_identities` | `signal:read` | Read-only | `full` | List identity keys, safety numbers, and trust verification status |
| `trust_identity` | `signal:admin` | **Dangerous** | `full` | Trust/verify a contact's identity key (`ENABLE_DANGEROUS_ACCOUNT_TOOLS=true`) |
| `list_devices` | `signal:read` | Read-only | `full` | List linked Signal devices on the account |
| `update_device` | `signal:admin` | Writes Signal | `full` | Rename a linked Signal device |
| `update_profile` | `signal:admin` | Writes Signal | `full` | Update account profile name, bio, emoji, or avatar |
| `update_configuration` | `signal:admin` | Writes Signal | `full` | Toggle account read receipts, typing indicators, link previews, unidentified sender |
| `pairing_status` | `signal:admin` | Account pairing | `full` | Check device link status or start a headless `sgnl://linkdevice` QR link |

## Automations, Webhooks & Triggers (8)

| Tool | Scope | Mode | Profile | Purpose |
| --- | --- | --- | --- | --- |
| `list_targets` | `signal:admin` | Read-only | `full` | List configured webhook targets (`t3_webhook`, `claude_routine`, `generic_webhook`) |
| `upsert_target` | `signal:admin` | Writes config | `full` | Create or update an outbound wake-up webhook target |
| `delete_target` | `signal:admin` | Writes config | `full` | Delete a webhook target and cascade-delete dependent rules |
| `list_rules` | `signal:admin` | Read-only | `full` | List incoming message trigger rules |
| `create_rule` | `signal:admin` | Writes config | `full` | Create a coalesced, cooldown-gated trigger rule |
| `update_rule` | `signal:admin` | Writes config | `full` | Edit, pause, or resume a trigger rule |
| `delete_rule` | `signal:admin` | Writes config | `full` | Delete a trigger rule |
| `list_recent_triggers` | `signal:admin` | Read-only | `full` | Inspect recent webhook/MCP Event deliveries and active MCP subscriptions |

---

## MCP Prompts (5)

- `catch_up` *(optional `since`, `chat`)* — Summarize unanswered inbound messages, decisions, and suggested replies.
- `summarize_chat` *(`chat`, optional `limit`)* — Summarize topics, decisions, open questions, and items waiting on you.
- `draft_reply` *(`chat`, `intent`)* — Load relationship/tone/language context and stage a draft for approval.
- `triage_approvals` — Inspect pending drafts alongside recent Approvals chat messages and uploads.
- `search_and_analyze` *(`query`, optional `chat`)* — Run relevance-ranked FTS5 search, walk quote-reply threads, and synthesize.

## MCP Resources & Templates (5)

- `signal://status` — Live hub status, linked account, and queue counts.
- `signal://chats` — Enabled (non-ignored) chats, policies, and context notes.
- `signal://drafts/pending` — Pending drafts awaiting approval.
- `signal://chat/{chatId}/recent` — Recent stored messages for a readable (non-ignored) chat.
- `signal://contact/{contactId}` — Full contact dossier, shared groups, and context notes.

## MCP Events (`io.modelcontextprotocol/events`, `2026-07-28`)

- `signal.message.received` — Incoming or linked-device self messages on non-ignored chats (`chat_id`, `chat_name`, `chat_type`, `sender`, `direction`, `prefix`, `contains_text`, `mentioned_only`).
- `signal.approvals.message` — Owner commands and uploads inside the configured Agent Approvals group.
- `signal.reaction.received` — Emoji reactions added or removed on non-ignored chats.
- `signal.draft.updated` — Draft creation, edits, approvals, sends, failures, and discards.
