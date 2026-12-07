#!/usr/bin/env node
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { AuthContext } from "../auth/oauth.js";
import { createHubApp, HubContainer } from "../app.js";
import { loadConfig } from "../config.js";
import { JsonRpcRequest, McpServer } from "./server.js";

const FULL_LOCAL_AUTH: AuthContext = {
  principal: "stdio-local",
  clientId: "stdio-bridge",
  scope: "signal:read signal:draft signal:write signal:admin",
};

export interface StdioTransportTarget {
  mode: "remote" | "local";
  hubUrl?: string;
  apiKey?: string;
  profile?: "core" | "full";
  mcpServer?: McpServer;
  fetchImpl?: typeof fetch;
}

export async function processStdioJsonRpcLine(
  line: string,
  target: StdioTransportTarget
): Promise<string | null> {
  const trimmed = line.trim();
  if (!trimmed) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
  }

  if (target.mode === "remote") {
    if (!target.hubUrl) {
      return JSON.stringify({
        jsonrpc: "2.0",
        id: (parsed as { id?: string | number | null })?.id ?? null,
        error: { code: -32603, message: "SIGNAL_HUB_URL is not configured" },
      });
    }
    const base = target.hubUrl.replace(/\/+$/, "");
    const endpoint = base.endsWith("/mcp") ? base : `${base}/mcp`;
    const url = target.profile ? `${endpoint}?profile=${target.profile}` : endpoint;
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json",
    };
    if (target.apiKey) {
      headers.authorization = `Bearer ${target.apiKey}`;
    }
    const fetchFn = target.fetchImpl ?? fetch;
    try {
      const res = await fetchFn(url, {
        method: "POST",
        headers,
        body: JSON.stringify(parsed),
      });
      if (res.status === 202 || res.status === 204) {
        return null;
      }
      const text = await res.text();
      if (!res.ok) {
        return JSON.stringify({
          jsonrpc: "2.0",
          id: (parsed as { id?: string | number | null })?.id ?? null,
          error: {
            code: -32000,
            message: `Remote Hub HTTP ${res.status}: ${text || res.statusText}`,
          },
        });
      }
      return text.trim() || null;
    } catch (err) {
      return JSON.stringify({
        jsonrpc: "2.0",
        id: (parsed as { id?: string | number | null })?.id ?? null,
        error: {
          code: -32000,
          message: `Failed connecting to Signal Hub: ${(err as Error).message}`,
        },
      });
    }
  }

  if (!target.mcpServer) {
    return JSON.stringify({
      jsonrpc: "2.0",
      id: (parsed as { id?: string | number | null })?.id ?? null,
      error: { code: -32603, message: "In-process MCP server is not initialized" },
    });
  }

  if (Array.isArray(parsed)) {
    const responses: unknown[] = [];
    for (const item of parsed) {
      const resp = await target.mcpServer.handleJsonRpcMessage(
        item as JsonRpcRequest,
        FULL_LOCAL_AUTH,
        undefined,
        target.profile
      );
      if (resp !== null) responses.push(resp);
    }
    return responses.length > 0 ? JSON.stringify(responses) : null;
  }

  const resp = await target.mcpServer.handleJsonRpcMessage(
    parsed as JsonRpcRequest,
    FULL_LOCAL_AUTH,
    undefined,
    target.profile
  );
  return resp !== null ? JSON.stringify(resp) : null;
}

async function runStdioMain(): Promise<void> {
  const remoteHubUrl = process.env.SIGNAL_HUB_URL?.trim() || "";
  const apiKey = process.env.LOCAL_MCP_API_KEY?.trim() || "";
  const rawProfile = process.env.MCP_TOOL_PROFILE?.trim();
  const profile: "core" | "full" | undefined =
    rawProfile === "core" || rawProfile === "full" ? rawProfile : undefined;

  let localHub: HubContainer | null = null;
  let target: StdioTransportTarget;

  if (remoteHubUrl) {
    target = {
      mode: "remote",
      hubUrl: remoteHubUrl,
      apiKey: apiKey || undefined,
      profile,
    };
  } else {
    const config = loadConfig();
    localHub = createHubApp(config);
    target = {
      mode: "local",
      mcpServer: localHub.mcpServer,
      profile,
    };
  }

  const rl = createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  const cleanup = () => {
    rl.close();
    localHub?.scheduler.stop();
    localHub?.db.close();
  };

  process.on("SIGINT", () => {
    cleanup();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    cleanup();
    process.exit(0);
  });

  for await (const line of rl) {
    const out = await processStdioJsonRpcLine(line, target);
    if (out !== null) {
      process.stdout.write(`${out}\n`);
    }
  }

  cleanup();
}

const isDirectEntry =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectEntry) {
  void runStdioMain().catch((err) => {
    console.error("[signal-agent-mcp] Fatal stdio error:", err);
    process.exit(1);
  });
}
