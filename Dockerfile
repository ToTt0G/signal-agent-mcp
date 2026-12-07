FROM --platform=$BUILDPLATFORM node:24-slim AS builder
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci
COPY src/ ./src/
RUN npm run build

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8090
ENV DATA_DIR=/app/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=builder /app/dist ./dist
# Starts as root only to take ownership of mounted DATA_DIR, then src/index.ts drops to `node`.
RUN mkdir -p /app/data && chown node:node /app/data
EXPOSE 8090

LABEL org.opencontainers.image.title="Signal Agent MCP"
LABEL org.opencontainers.image.description="Self-hosted Signal Messenger MCP server, OAuth 2.1 gateway, policy & draft engine, and webhook hub for AI agents"
LABEL org.opencontainers.image.source="https://github.com/ToTt0G/signal-agent-mcp"
LABEL org.opencontainers.image.licenses="MIT"
LABEL io.modelcontextprotocol.server.name="io.github.ToTt0G/signal-agent-mcp"

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8090) + '/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js"]
