import { Hono } from "hono";
import { cors } from "hono/cors";
import { AdminRoutes } from "./admin/routes.js";
import { OAuthService } from "./auth/oauth.js";
import { LoginRateLimiter, SessionManager } from "./auth/session.js";
import { AppConfig } from "./config.js";
import { HubDatabase } from "./db/database.js";
import { McpServer } from "./mcp/server.js";
import { EventDispatcher } from "./routing/dispatcher.js";
import { AttachmentService } from "./services/attachments.js";
import { DirectoryService } from "./services/directory.js";
import { DraftService } from "./services/drafts.js";
import { ScheduledMessageService } from "./services/scheduler.js";
import { SignalCliClient } from "./signal/client.js";
import { SignalIngestor } from "./signal/ingestor.js";

export interface HubContainer {
  app: Hono;
  db: HubDatabase;
  config: AppConfig;
  signalClient: SignalCliClient;
  attachmentService: AttachmentService;
  directoryService: DirectoryService;
  dispatcher: EventDispatcher;
  draftService: DraftService;
  scheduler: ScheduledMessageService;
  ingestor: SignalIngestor;
  oauthService: OAuthService;
  mcpServer: McpServer;
}

export function createHubApp(
  config: AppConfig,
  opts?: {
    db?: HubDatabase;
    fetchImpl?: typeof fetch;
    retryDelaysMs?: number[];
    rateLimit?: { capacity?: number; refillPerSec?: number };
  }
): HubContainer {
  const db = opts?.db ?? new HubDatabase(config.dataDir);
  const fetchImpl = opts?.fetchImpl ?? fetch;

  const signalClient = new SignalCliClient(
    config.signalCliUrl,
    db,
    fetchImpl,
    opts?.rateLimit
  );
  const attachmentService = new AttachmentService(db, config, fetchImpl);
  const directoryService = new DirectoryService(db, signalClient, attachmentService);
  const dispatcher = new EventDispatcher(db, {
    allowUnsafeLocalWebhooks: config.allowUnsafeLocalWebhooks,
    fetchImpl,
    retryDelaysMs: opts?.retryDelaysMs,
    directoryService,
  });
  const draftService = new DraftService(
    db,
    signalClient,
    attachmentService,
    (data) => dispatcher.emitDraftEvent(data),
    directoryService
  );
  const scheduler = new ScheduledMessageService(db, draftService);
  const ingestor = new SignalIngestor(
    config.signalCliUrl,
    db,
    signalClient,
    attachmentService,
    draftService,
    dispatcher,
    fetchImpl
  );
  signalClient.setOnLinked(() => ingestor.reconnect());

  const sessionManager = new SessionManager(db, config.adminPassword, config.publicUrl);
  const rateLimiter = new LoginRateLimiter();
  const oauthService = new OAuthService(
    db,
    config,
    sessionManager,
    rateLimiter,
    fetchImpl
  );
  const mcpServer = new McpServer(
    db,
    signalClient,
    attachmentService,
    draftService,
    dispatcher,
    oauthService,
    directoryService,
    config,
    scheduler
  );
  const adminRoutes = new AdminRoutes(
    db,
    config,
    sessionManager,
    rateLimiter,
    signalClient,
    attachmentService,
    draftService,
    dispatcher,
    directoryService
  );

  const app = new Hono();

  const mcpCors = cors({
    origin: "*",
    allowHeaders: [
      "Authorization", "Content-Type", "Accept",
      "MCP-Protocol-Version", "Mcp-Method", "Mcp-Name",
    ],
    allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
  });
  app.use("/.well-known/*", mcpCors);
  app.use("/oauth/*", mcpCors);
  app.use("/mcp", mcpCors);
  app.use("/mcp/*", mcpCors);

  oauthService.mountRoutes(app);
  mcpServer.mountRoutes(app);
  adminRoutes.mountRoutes(app);

  return {
    app,
    db,
    config,
    signalClient,
    attachmentService,
    directoryService,
    dispatcher,
    draftService,
    scheduler,
    ingestor,
    oauthService,
    mcpServer,
  };
}
