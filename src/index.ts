import { chownSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createHubApp } from "./app.js";
import { loadConfig } from "./config.js";

function findNodeUserIds(): { uid: number; gid: number } | null {
  try {
    const passwd = readFileSync("/etc/passwd", "utf8");
    const match = passwd.match(/^node:[^:]*:(\d+):(\d+):/m);
    if (!match) return null;
    return { uid: Number(match[1]), gid: Number(match[2]) };
  } catch {
    return null;
  }
}

function chownRecursive(targetPath: string, uid: number, gid: number): void {
  try {
    chownSync(targetPath, uid, gid);
  } catch {
    // Ignore entries that cannot be chowned
  }
  try {
    for (const entry of readdirSync(targetPath, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = join(targetPath, entry.name);
      if (entry.isDirectory()) {
        chownRecursive(fullPath, uid, gid);
      } else {
        try {
          chownSync(fullPath, uid, gid);
        } catch {
          // Ignore entries that cannot be chowned
        }
      }
    }
  } catch {
    // Ignore unreadable directories
  }
}

const config = loadConfig();

// In Docker the server starts as root only to take ownership of mounted DATA_DIR, then drops to `node`.
mkdirSync(config.dataDir, { recursive: true });
if (typeof process.getuid === "function" && process.getuid() === 0) {
  const nodeIds = findNodeUserIds();
  if (nodeIds) {
    chownRecursive(config.dataDir, nodeIds.uid, nodeIds.gid);
    if (typeof process.initgroups === "function") {
      process.initgroups("node", nodeIds.gid);
    }
    process.setgid?.(nodeIds.gid);
    process.setuid?.(nodeIds.uid);
  }
}

const hub = createHubApp(config);

hub.ingestor.start();
hub.scheduler.start();

const server = serve(
  {
    fetch: hub.app.fetch,
    port: config.port,
    hostname: "0.0.0.0",
  },
  (info) => {
    console.log(
      `[signal-agent-hub] Listening on http://0.0.0.0:${info.port} (public: ${config.publicUrl})`
    );
    if (!config.adminPassword) {
      console.warn(
        "[signal-agent-hub] ADMIN_PASSWORD is not set — set ADMIN_PASSWORD and restart to enable /admin and OAuth sign-in."
      );
    }
    if (config.publicUrl.startsWith("http://localhost")) {
      console.log(
        "[signal-agent-hub] Using local PUBLIC_URL. For ChatGPT, Claude, or remote MCP clients, set PUBLIC_URL to your public HTTPS URL."
      );
    }
  }
);

const syncIfLinked = async () => {
  try {
    const account = await hub.signalClient.getLinkedAccount();
    if (!account) return;
    await hub.signalClient.syncDirectory(account);
  } catch (err) {
    console.warn("[signal-agent-hub] Background directory sync failed:", (err as Error).message);
  }
};

void syncIfLinked();
const directorySyncTimer = setInterval(() => {
  void syncIfLinked();
}, 15 * 60 * 1000);
directorySyncTimer.unref();

async function shutdown(signal: string): Promise<void> {
  console.log(`[signal-agent-hub] Received ${signal}, shutting down...`);
  clearInterval(directorySyncTimer);
  hub.scheduler.stop();
  await hub.ingestor.stop();
  await hub.dispatcher.coalescer.flushAll();
  server.close();
  hub.db.close();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
