<!-- mcp-name: io.github.ToTt0G/signal-agent-mcp -->

<div align="center">

# Signal Agent Hub (`signal-agent-mcp`)

**The self-hosted Signal Messenger MCP server for Cloud & Local AI Agents.**

Connect a linked Signal account (`signal-cli`) to **ChatGPT / ChatGPT Dots**, **Claude / Claude Code / Claude Desktop**, **Cursor**, **VS Code Copilot**, **Codex**, **T3 Code**, and custom webhooks.

**71 MCP Tools · Remote OAuth 2.1 · MCP Events (`2026-07-28`) · Default-Deny Privacy · Mobile Draft Approvals · Web Admin UI · Local Stdio Bridge**

[![CI](https://github.com/ToTt0G/signal-agent-mcp/actions/workflows/deploy.yml/badge.svg)](https://github.com/ToTt0G/signal-agent-mcp/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Docker Multi-Arch](https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ED?logo=docker&logoColor=white)](https://github.com/ToTt0G/signal-agent-mcp/pkgs/container/signal-agent-mcp)
[![Glama](https://glama.ai/mcp/servers/ToTt0G/signal-agent-mcp/badges/score.svg)](https://glama.ai/mcp/servers/ToTt0G/signal-agent-mcp)
[![GitHub Stars](https://img.shields.io/github/stars/ToTt0G/signal-agent-mcp?style=flat)](https://github.com/ToTt0G/signal-agent-mcp/stargazers)

</div>

> **Independent project:** Signal Agent Hub uses `signal-cli` and is not affiliated with or endorsed by Signal Messenger.

![Signal Agent Hub Dashboard](./docs/dashboard-preview.png)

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

---

## Architecture

```mermaid
flowchart LR
  Signal["Signal Mobile / Servers"] <-->|"Linked Device"| CLI["signal-cli JSON-RPC Daemon"]
  CLI <-->|"Internal Bridge Network"| Hub["Signal Agent Hub (OAuth 2.1, Policy Engine, FTS5, Drafts, Scheduler)"]
  Hub -->|"Web Admin /admin"| Browser["Desktop & Mobile Web UI"]
  Hub <-->|"Remote /mcp + MCP Events"| Cloud["ChatGPT Dots & Claude.ai"]
  Hub <-->|"Bearer /mcp, Webhooks, or stdio"| Local["Claude Code, Desktop, Cursor, VS Code, Codex, T3 Code"]
```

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
<summary>Copy-paste setup for ChatGPT Dots, Claude, Claude Code, Claude Desktop, Cursor, VS Code, Codex & T3 Code</summary>

- **ChatGPT & ChatGPT Dots:** Enable **Developer Mode** (when available on your plan) → add custom MCP server `https://your-domain/mcp` with **OAuth** → sign in with `ADMIN_PASSWORD`.
- **Claude (`claude.ai`) & Routines:** Add `https://your-domain/mcp` under **Settings → Connectors** (OAuth 2.1). Add Cloud Routine `/fire` triggers under **Automations**.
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
- **Security & Privacy**: Default-deny `ignored` chats never touch disk or MCP; `signal-cli` stays isolated on `signal-internal`; OAuth 2.1 enforces PKCE `S256` and granular scopes (`signal:read`, `signal:draft`, `signal:write`, `signal:admin`); optional `MCP_READONLY=true` locks all writes globally; SSRF guards block private-network fetches unless `ALLOW_UNSAFE_LOCAL_WEBHOOKS=true`.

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

## Development & License

```bash
npm install
npm run typecheck
npm test
npm run build
```

Licensed under the [MIT License](./LICENSE).

If Signal Agent Hub saves you time, give it a ⭐ on [GitHub](https://github.com/ToTt0G/signal-agent-mcp)!
