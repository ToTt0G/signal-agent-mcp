# Contributing

Contributions are welcome!

## Local Setup

Requires **Node.js 24+** (uses built-in `node:sqlite`).

```bash
git clone https://github.com/ToTt0G/signal-agent-mcp.git
cd signal-agent-mcp
npm install
npm run typecheck
npm test
npm run build
```

## Pull Request Guidelines

- Run `npm run typecheck && npm test && npm run build` before opening a PR.
- Keep `docker-compose.yml`, `Dockerfile`, and code host-agnostic (no personal domains or hardcoded credentials).
- Preserve privacy/policy guards (`ignored`, `read_only`, `draft_only`, `auto_send`) and OAuth scope checks on any new MCP tools or routes.
- Open an issue first for large architectural changes.
