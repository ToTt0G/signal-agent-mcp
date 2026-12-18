<!-- mcp-name: io.github.ToTt0G/signal-agent-mcp -->

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/media/hero-dark.png" />
  <img src="./docs/media/hero-light.png" width="100%" alt="Signal Agent Hub: a self-hosted Signal Messenger MCP server. The web dashboard shows agent drafts waiting for review, next to a phone approving a draft with a thumbs-up reaction in Signal." />
</picture>

# Signal Agent Hub (`signal-agent-mcp`)

**The self-hosted Signal Messenger MCP server for Cloud & Local AI Agents.**

Give your AI agent Signal. Keep the send button.

Connect a linked Signal account (`signal-cli`) to **ChatGPT / ChatGPT Dots**, **Claude / Claude Code / Claude Desktop**, **Grok / Grok Bot**, **Gemini / Gemini CLI**, **Cursor**, **VS Code Copilot**, **Codex**, **T3 Code**, and custom webhooks.

**71 MCP Tools · Remote OAuth 2.1 · MCP Events (`2026-07-28`) · Default-Deny Privacy · Mobile Draft Approvals · Web Admin UI · Local Stdio Bridge**

[![CI](https://github.com/ToTt0G/signal-agent-mcp/actions/workflows/deploy.yml/badge.svg)](https://github.com/ToTt0G/signal-agent-mcp/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Docker Multi-Arch](https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ED?logo=docker&logoColor=white)](https://github.com/ToTt0G/signal-agent-mcp/pkgs/container/signal-agent-mcp)
[![Glama](https://glama.ai/mcp/servers/ToTt0G/signal-agent-mcp/badges/score.svg)](https://glama.ai/mcp/servers/ToTt0G/signal-agent-mcp)
[![GitHub Stars](https://img.shields.io/github/stars/ToTt0G/signal-agent-mcp?style=flat)](https://github.com/ToTt0G/signal-agent-mcp/stargazers)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-tott0g-signal-agent-mcp-788a7568/badge.svg)](https://www.tensorblock.co/mcp/servers/github-tott0g-signal-agent-mcp-788a7568)

[Quick Start](#quick-start-docker-compose--2-minutes) · [How Approvals Work](#you-approve-every-message-from-your-phone) · [Privacy](#nothing-is-exposed-until-you-say-so) · [Connect AI Clients](#connect-ai-clients) · [All 71 Tools](./TOOLS.md) · [FAQ](#faq)

</div>

> **Independent project:** Signal Agent Hub uses `signal-cli` and is not affiliated with or endorsed by Signal Messenger.

---

## Your Signal Chats Are Private. Your Agent Should Respect That.

Handing an AI agent your whole Signal account is a hard thing to say yes to. Signal Agent Hub is built so you do not have to:

- **The agent reads nothing by default.** Every DM and group starts as `ignored`: its messages are not stored, not searchable, and not readable by any MCP client. You switch on the chats you want, one at a time.
- **The agent writes, you send.** In a `draft_only` chat the agent can only stage a draft. The preview arrives in a private Signal chat on your phone, and a 👍 sends it.
- **It works where your agents live.** One server covers ChatGPT Dots, Claude.ai, Grok Bot, and the Gemini app over remote OAuth 2.1, and Claude Code, Claude Desktop, Gemini CLI, Cursor, VS Code, and Codex over Bearer or stdio.
- **It can wake your agent up.** New messages, reactions, and approvals fire MCP Events and signed webhooks, so the agent reacts when something happens and does not have to poll.

It all runs on your own machine with one `docker compose up -d`.

### What It Looks Like in an Agent Thread

![Animated demo of an always-on AI agent thread using Signal Agent Hub over MCP: an MCP Event wakes the agent to summarize a new Signal message, the agent runs chat_activity and get_messages to find the one message that needs a reply, stages it with create_draft, and the owner approves it in Signal with a thumbs-up.](./docs/media/agent-chat.gif)

Your agent tells you when something on Signal needs you, finds the one message that is waiting on a reply, and drafts the answer. You tap 👍.

---

## You Approve Every Message, From Your Phone

![Animated walkthrough of the Signal Agent Hub draft approval flow: a user asks an AI agent to reply to the Ops group, the agent stages a draft with create_draft, a preview card arrives in the private Agent Approvals chat in Signal, and a thumbs-up reaction sends the message.](./docs/media/approval-flow.gif)

1. **Ask your agent** in ChatGPT Dots, Claude, Grok Bot, Gemini, or your editor: *"Reply to Ops confirming Thursday at 2:30."*
2. **The agent stages a draft** with `create_draft` (or `send_message`, which is downgraded to a draft in `draft_only` chats). Nothing has been sent.
3. **A preview lands in your Approvals chat**, a private Signal group you pick. It shows the recipient, the exact text, mentions, attachments, and the agent's reason.
4. **You decide in Signal:**

| You do this in the Approvals chat | What happens |
| --- | --- |
| React 👍, ✅, ❤️, or 🚀 on the preview | The draft is sent right away |
| React ❌, 👎, or 🚫 | The draft is discarded |
| Quote-reply *"Make it shorter and attach the PDF"* | Your agent gets the request as a `signal.approvals.message` event, revises the draft, and an updated preview is posted |
| `!drafts`, `!send <id>`, `!drop <id>`, `!edit <id> <text>`, `!files` | Shortcut commands, no agent round trip |
| Drop a photo, PDF, or file | Agents can inspect it or attach it to a draft |

Prefer a bigger screen? The same drafts sit in the web dashboard **Inbox**, where you can edit, attach, send, or discard them.

---

## Nothing Is Exposed Until You Say So

![Diagram of the default-deny privacy gate: each Signal chat carries a policy chip. Ignored chats never reach the AI agent, read_only chats can be read and searched, draft_only chats accept drafts that need owner approval, and auto_send chats let the agent send directly.](./docs/media/privacy-gate.png)

Each chat has one policy, set in the dashboard or with `set_chat_policy`:

| Policy | Agent can read & search messages | Agent can draft | Agent can send | Messages stored on disk |
| --- | --- | --- | --- | --- |
| `ignored` (**default for every chat**) | No | No | No | No |
| `read_only` | Yes | No | No | Yes |
| `draft_only` | Yes | Yes, you approve each one | No | Yes |
| `auto_send` | Yes | Yes | Yes | Yes |

The agent can still look up chat and contact names in the directory, so it can tell you a chat is `ignored` and ask you to enable it. It cannot read what was said there.

Extra guard rails: `MCP_READONLY=true` locks every write tool globally, OAuth scopes (`signal:read`, `signal:draft`, `signal:write`, `signal:admin`) limit each client, and account-level tools such as `terminate_group` and `trust_identity` stay hidden unless you opt in.

---

## Why Signal Agent Hub?

Most Signal MCP servers are local-only stdio wrappers that expose every conversation on your account immediately and cannot connect to ChatGPT, Claude Connectors, or wake agents in real time. **Signal Agent Hub** is built from the ground up as a complete, privacy-first gateway:

| Capability | Signal Agent Hub (`signal-agent-mcp`) | Local Stdio Signal MCP Wrappers | Desktop DB Readers |
| --- | --- | --- | --- |
| **ChatGPT Dots & Claude.ai Remote OAuth 2.1** | Built-in (`PKCE S256`, DCR, CIMD) | Stdio only | No / Bearer only |
| **Local Stdio MCP (`Claude Desktop` / `npx`)** | Included (`signal-agent-mcp`) | Yes | Yes |
| **Native Push Events (`MCP Events 2026-07-28`)** | 4 event types + HMAC webhooks | Single unsigned webhook | No |
| **Default-Deny Privacy Gate per Chat** | Every chat starts `ignored` | All chats exposed | All chats exposed |
| **Phone-First Draft Approvals** | Signal Approvals group (`👍`/`❌` + replies) | Terminal/macOS dialog | Drafts or read-only |
| **Web Dashboard & QR Device Linking** | Desktop & mobile light/dark UI | CLI only | CLI only |
| **Tools, Prompts & Resources** | **71 tools** (`26` core), 5 prompts, 5 resources | Tools only | ~9 tools |
| **History Search & Media Backfill** | FTS5 BM25 + 4 GiB Android ZIP media import | FTS5 local | Desktop DB read |

### What You Can Ask Your Agent

| Workflow | Example Prompt |
| --- | --- |
| **Catch Up** | *"Check my unanswered Signal messages since yesterday and summarize what needs a reply."* |
| **Search & Threads** | *"Search Signal for the deployment checklist and walk the full quote-reply thread."* |
| **Safe Drafting** | *"Draft a reply to Ops in Signal confirming Thursday at 2:30 PM and attach the timeline CSV."* |
| **Monitor & Wake Up** | *"Notify me when anyone mentions a production outage in the Ops group."* |
| **Manage Groups & Polls** | *"Create a poll in Weekend Plans asking whether Friday or Saturday works best."* |
| **Schedule** | *"Schedule a Signal message to Riley for 9 AM tomorrow reminding them about the invoice."* |
| **Remember Context** | *"Remember that Alex is my contractor and prefers short text-only replies."* |

---

## A Dashboard You Will Actually Use

![Signal Agent Hub web admin UI on desktop and mobile: the Inbox with agent drafts and staged files, and the Chats list with per-chat policy selectors, in light and dark themes.](./docs/media/screens-showcase.png)

Link your phone by QR code, choose the policy for each chat, review and edit drafts, browse received files, build trigger rules, and import old history. It runs at `/admin` on desktop and mobile with light, dark, and system themes.

<details>
<summary>More screenshots</summary>

| Inbox (light) | Inbox (dark) |
| --- | --- |
| ![Signal Agent Hub Inbox in light theme with two agent drafts awaiting review and a staged files panel](./docs/media/screenshot-inbox-light.png) | ![Signal Agent Hub Inbox in dark theme with agent drafts awaiting review](./docs/media/screenshot-inbox-dark.png) |

| Chats & per-chat policies | Mobile |
| --- | --- |
| ![Signal Agent Hub Chats tab listing Signal groups and DMs with Ignored, Read only, Draft only, and Auto send policy selectors](./docs/media/screenshot-chats-dark.png) | ![Signal Agent Hub mobile web UI in dark theme showing the Chats tab with per-chat policy selectors](./docs/media/screenshot-mobile-dark.png) |

**Files library**

![Signal Agent Hub Files library showing uploaded and received Signal media in a searchable grid with filters](./docs/media/screenshot-files-dark.png)

</details>

---

## Architecture

```mermaid
flowchart LR
  Signal["Signal Mobile / Servers"] <-->|"Linked Device"| CLI["signal-cli JSON-RPC Daemon"]
  CLI <-->|"Internal Bridge Network"| Hub["Signal Agent Hub (OAuth 2.1, Policy Engine, FTS5, Drafts, Scheduler)"]
  Hub -->|"Web Admin /admin"| Browser["Desktop & Mobile Web UI"]
  Hub <-->|"Remote /mcp + MCP Events"| Cloud["ChatGPT Dots, Claude.ai, Grok Bot, Gemini"]
  Hub <-->|"Bearer /mcp, Webhooks, or stdio"| Local["Claude Code, Desktop, Gemini CLI, Cursor, VS Code, Codex, T3 Code"]
```

The Hub joins your Signal account as a **linked device**, the same way Signal Desktop does, so you keep your existing number and your phone keeps working as usual. `signal-cli` sits on an internal Docker network that only the Hub can reach.

---

## Quick Start (Docker Compose — 2 Minutes)

Works out of the box on both **`linux/amd64`** and **`linux/arm64`**.

1. **Clone and set your admin password**

   ```bash
   git clone https://github.com/ToTt0G/signal-agent-mcp.git
   cd signal-agent-mcp
   cp .env.example .env
   ```

   Edit `.env` and set a strong `ADMIN_PASSWORD` (and `SESSION_SECRET`, e.g. `openssl rand -hex 32`).

2. **Start Signal Agent Hub + `signal-cli`**

   ```bash
   docker compose up -d
   ```

   *(Uncomment `# build: .` in [`docker-compose.yml`](./docker-compose.yml) to build locally from source.)*

3. **Link Signal & enable chats**

   - Open `http://localhost:8090/admin` and sign in with `ADMIN_PASSWORD`.
   - Click **Link device** and scan the QR code in Signal (**Settings → Linked Devices → Link New Device**).
   - Click **Sync directory**, optionally select a private **Approvals chat** (e.g., a 1-person Signal group), and enable individual chats (`Read only`, `Draft only`, or `Auto send`) on the **Chats** tab.

That is the whole setup. Until you enable a chat in step 3, a connected agent cannot read a single message.

<details>
<summary>Alternative: Native Node.js 24+ or Local Stdio Bridge (`Claude Desktop` / CLI)</summary>

Requires **Node.js 24+** (`node:sqlite`) and a `signal-cli` HTTP daemon at `SIGNAL_CLI_URL`:

```bash
npm ci && npm run build
export ADMIN_PASSWORD="your-strong-password"
export SIGNAL_CLI_URL="http://127.0.0.1:8080"
npm start
```

For local **stdio MCP** (`signal-agent-mcp`), set `SIGNAL_HUB_URL` + `LOCAL_MCP_API_KEY` to proxy to a running Hub (or omit `SIGNAL_HUB_URL` to talk directly to `DATA_DIR` + `SIGNAL_CLI_URL`):

```json
{
  "mcpServers": {
    "signal": {
      "command": "node",
      "args": ["/path/to/signal-agent-mcp/dist/mcp/stdio.js"],
      "env": {
        "SIGNAL_HUB_URL": "http://localhost:8090",
        "LOCAL_MCP_API_KEY": "your-local-mcp-key"
      }
    }
  }
}
```

</details>

---

## Expose Over HTTPS (Required for ChatGPT & Claude.ai)

Set `PUBLIC_URL=https://your-domain` (and `BIND_HOST=127.0.0.1` for local reverse proxies) in `.env`:

| Reverse Proxy | Minimal Configuration |
| --- | --- |
| **Caddy** | `signal-mcp.example.com { reverse_proxy 127.0.0.1:8090 }` |
| **Cloudflare Tunnel** | Route `https://signal-mcp.example.com` → `http://localhost:8090` |
| **Tailscale Funnel** | `tailscale funnel --bg 8090` and set `PUBLIC_URL` to your `https://<node>.ts.net` URL |
| **Nginx / Traefik** | Forward `/` → port `8090` with `X-Forwarded-Proto: https` |

> If `/admin` is behind Cloudflare Access or SSO, **bypass** `/mcp`, `/.well-known/*`, `/oauth/*`, `/files/*`, and `/health` so OAuth 2.1 clients and signed attachment URLs work cleanly.

---

## Connect AI Clients

Use `https://your-domain/mcp` (or add `?profile=core` to load the focused 26-tool set instead of all 69 default tools):

<details>
<summary>Copy-paste setup for ChatGPT Dots, Claude, Claude Code, Claude Desktop, Grok Bot, Gemini, Cursor, VS Code, Codex & T3 Code</summary>

- **ChatGPT & ChatGPT Dots:** Enable **Developer Mode** (when available on your plan) → add custom MCP server `https://your-domain/mcp` with **OAuth** → sign in with `ADMIN_PASSWORD`.
- **Claude (`claude.ai`) & Routines:** Add `https://your-domain/mcp` under **Settings → Connectors** (OAuth 2.1). Add Cloud Routine `/fire` triggers under **Automations**.
- **Grok & Grok Bot (Grokbot):** At `grok.com/connectors` choose **New Connector → Custom**, enter `https://your-domain/mcp`, and complete the OAuth sign-in with `ADMIN_PASSWORD`. In Grok Bot, add it as a remote MCP server and sign in from the connect card.
- **Gemini app:** Add a custom app in the Gemini web app with the MCP server URL `https://your-domain/mcp`; it is then available on web and mobile.
- **Gemini CLI:** Add `signal` to `mcpServers` in `~/.gemini/settings.json` with `"httpUrl": "https://your-domain/mcp"` and the same `Authorization: Bearer` header as below.
- **Claude Code:**
  ```bash
  claude mcp add --transport http signal https://your-domain/mcp \
    --header "Authorization: Bearer $LOCAL_MCP_API_KEY"
  ```
- **Cursor / Codex / VS Code (`.vscode/mcp.json` / `~/.cursor/mcp.json`) / T3 Code:**
  ```json
  {
    "mcpServers": {
      "signal": {
        "type": "http",
        "url": "https://your-domain/mcp",
        "headers": {
          "Authorization": "Bearer ${LOCAL_MCP_API_KEY}"
        }
      }
    }
  }
  ```

</details>

---

## Key Capabilities & Reference

- **71 MCP Tools · 5 Prompts · 5 Resources · 4 MCP Events**: Covers rich messaging (Markdown→`textStyle`, natural inline `@Name` / `@[Full Name / phone / UUID]` & `mentions`, `voice_note`, `view_once`, link previews, edits, deletes, pins, typing, receipts), polls, scheduled messages, group & contact administration, identity safety numbers, devices, stickers, attachments, webhooks, FTS5 BM25 search, and thread/timeline traversal. See **[`TOOLS.md`](./TOOLS.md)** for the full catalog.
- **Android Signal ZIP & History Import**: Open Signal Android **Settings → Chats → Export chat history** (with media), zip the folder (`main.jsonl` + `files/`), and upload up to **4 GiB** via **Settings → Import message history** (also supports CSV and `signal-export` JSON).
- **Security & Privacy**: Messages in default-deny `ignored` chats never touch disk or MCP; `signal-cli` stays isolated on `signal-internal`; OAuth 2.1 enforces PKCE `S256` and granular scopes (`signal:read`, `signal:draft`, `signal:write`, `signal:admin`); optional `MCP_READONLY=true` locks all writes globally; SSRF guards block private-network fetches unless `ALLOW_UNSAFE_LOCAL_WEBHOOKS=true`.

### The 71 Tools at a Glance

| Area | Tools | Highlights |
| --- | --- | --- |
| **Directory, Contacts & Status** | 10 | `signal_status`, `list_chats`, `get_chat_context`, `search_directory`, `set_context_note` |
| **History, FTS5 Search & Export** | 7 | `search_messages`, `get_thread`, `chat_activity`, `get_chat_timeline`, `export_messages` |
| **Messaging, Drafts & Approvals** | 15 | `send_message`, `create_draft`, `send_draft`, `edit_message`, `send_reaction`, `reply_in_approvals_chat` |
| **Polls & Scheduled Messages** | 6 | `create_poll`, `vote_poll`, `schedule_message`, `cancel_scheduled_message` |
| **Attachments & Stickers** | 5 | `upload_attachment`, `get_attachment`, `list_attachments`, `send_sticker` |
| **Groups, Contacts, Identities & Account** | 20 | `create_group`, `update_group`, `update_contact`, `list_identities`, `list_devices` |
| **Automations, Webhooks & Triggers** | 8 | `create_rule`, `upsert_target`, `list_recent_triggers`, `set_chat_policy` |

### Agents That Wake Up on Their Own

![Animated illustration of MCP Events in Signal Agent Hub: a Signal message arrives in the Operations group, the Hub fires a signal.message.received event, and the AI agent wakes up, calls get_messages, and summarizes what happened.](./docs/media/event-wake.gif)

**MCP Events** (`io.modelcontextprotocol/events`, `2026-07-28`): `signal.message.received`, `signal.approvals.message`, `signal.reaction.received`, `signal.draft.updated`. Outbound webhook targets (`t3_webhook`, `claude_routine`, `generic_webhook`) are coalesced and HMAC-signed.

<details>
<summary>Environment Variables Reference</summary>

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `ADMIN_PASSWORD` | **Yes** | `""` | Password for `/admin` and OAuth 2.1 sign-in |
| `PUBLIC_URL` | Prod **Yes** | `http://localhost:<PORT>` | External base URL (`https://...`) for OAuth & signed file URLs |
| `PORT` / `BIND_HOST` | No | `8090` / `0.0.0.0` | HTTP listen port and Compose host bind interface |
| `DATA_DIR` | No | `./data` (`/app/data`) | Persistent SQLite + attachments directory |
| `SIGNAL_CLI_URL` | No | `http://signal-cli:8080` | `signal-cli` HTTP/JSON-RPC daemon URL |
| `SESSION_SECRET` | Recommended | Random 32-byte hex | HMAC key keeping `/files/:id` URLs valid across restarts |
| `LOCAL_MCP_API_KEY` | No | `""` | Static Bearer token for non-OAuth local clients |
| `MCP_READONLY` | No | `false` | Enforce global read-only mode across all MCP tools |
| `ENABLE_DANGEROUS_ACCOUNT_TOOLS` | No | `false` | Opt in to `terminate_group` and `trust_identity` |
| `MCP_TOOL_PROFILE` | No | `full` | `full` (69 tools default) or `core` (26 essential tools) |
| `DEVICE_NAME` | No | `Signal Agent Hub` | Device name displayed in Signal Linked Devices |
| `ALLOW_UNSAFE_LOCAL_WEBHOOKS` | No | `false` | Allow loopback/private webhook destinations |

</details>

---

## FAQ

**Can ChatGPT or Claude read all my Signal messages once I connect it?**
No. Every chat starts as `ignored`, which means its messages are not stored and no MCP client can read or search them. The agent only reads chats you set to `read_only`, `draft_only`, or `auto_send`. Chat and contact names stay visible in the directory so the agent can find the chat you mean.

**Can the agent send a message without me knowing?**
Only in chats you have set to `auto_send`. In `draft_only` chats every message waits for your 👍 in the Approvals chat or the dashboard. With `MCP_READONLY=true` nothing can be sent at all.

**Do I need a second phone number or a new Signal account?**
No. The Hub links to your existing account as a linked device by QR code, like Signal Desktop. You can unlink it at any time in Signal under **Settings → Linked Devices**.

**What does this mean for end-to-end encryption?**
Signal traffic stays end-to-end encrypted between your devices and your contacts. The Hub is one of your devices: it decrypts messages on your own server, stores enabled chats in a local SQLite database, and passes what an agent requests to that agent. Anything an agent reads is then subject to that AI provider's data handling, which is why chats are opt-in.

**Does it work with ChatGPT Dots, Claude, Grok Bot, and Gemini, or only local clients?**
Both. Cloud clients such as ChatGPT Dots, Claude.ai, Grok / Grok Bot, and the Gemini app connect to `https://your-domain/mcp` with OAuth 2.1 (PKCE `S256`, dynamic client registration, CIMD). Local clients such as Claude Code, Claude Desktop, Gemini CLI, Cursor, VS Code, and Codex use a Bearer token or the `signal-agent-mcp` stdio bridge.

**Can my agent respond to new Signal messages on its own?**
Yes. MCP Events (`signal.message.received` and three more) and signed webhooks wake the agent when a message, reaction, or approval arrives. What it may do next still depends on the chat's policy.

**Can I search messages from before I installed it?**
Yes. Import a Signal Android chat export ZIP with media (up to 4 GiB), a CSV, or `signal-export` JSON, then search it with FTS5 BM25 ranking.

**What does it cost and where does my data go?**
It is MIT-licensed and free. It runs on your hardware (`linux/amd64` or `linux/arm64`), and message history stays in your `DATA_DIR`. There is no hosted service, no account to create, and no telemetry.

---

## Development & License

```bash
npm install
npm run typecheck
npm test
npm run build
```

Contributions are welcome: see [`CONTRIBUTING.md`](./CONTRIBUTING.md), [`SECURITY.md`](./SECURITY.md), and the [`CHANGELOG`](./CHANGELOG.md).

Licensed under the [MIT License](./LICENSE).

If Signal Agent Hub saves you time, give it a ⭐ on [GitHub](https://github.com/ToTt0G/signal-agent-mcp)!
