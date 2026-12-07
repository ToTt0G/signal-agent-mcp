import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import QRCode from "qrcode";
import { z } from "zod";
import { AppConfig } from "../config.js";
import {
  LoginRateLimiter,
  SESSION_COOKIE_NAME,
  SessionManager,
} from "../auth/session.js";
import { ChatPolicy, HubDatabase } from "../db/database.js";
import { EventDispatcher } from "../routing/dispatcher.js";
import { AttachmentService } from "../services/attachments.js";
import { DirectoryService } from "../services/directory.js";
import { DraftService } from "../services/drafts.js";
import { parseHistoryImportPayload } from "../services/history-import.js";
import { SignalCliClient } from "../signal/client.js";
import { ArchiveImportError, importSignalArchive } from "../services/signal-archive.js";
import { ArchiveJobs } from "./archive-jobs.js";
import { renderAdminDashboard, renderLoginPage } from "./views.js";

interface PendingLinkSession {
  status: "waiting" | "linked" | "error";
  account?: string;
  error?: string;
  createdAt: number;
}

function getClientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  const cf = c.req.header("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = c.req.header("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "unknown";
}

export class AdminRoutes {
  private readonly linkSessions = new Map<string, PendingLinkSession>();
  private readonly archiveJobs: ArchiveJobs;

  constructor(
    private readonly db: HubDatabase,
    private readonly config: AppConfig,
    private readonly sessionManager: SessionManager,
    private readonly rateLimiter: LoginRateLimiter,
    private readonly signalClient: SignalCliClient,
    private readonly attachmentService: AttachmentService,
    private readonly draftService: DraftService,
    private readonly dispatcher: EventDispatcher,
    private readonly directoryService: DirectoryService
  ) {
    this.archiveJobs = new ArchiveJobs(async (path, update) => {
      const account = await this.signalClient.getLinkedAccount();
      if (!account) throw new ArchiveImportError("Link Signal before importing its chat history.");
      return importSignalArchive(path, this.db, this.attachmentService, account, update);
    });
  }

  private requireAuth(c: any): boolean {
    const token = this.sessionManager.parseCookie(
      c.req.header("cookie"),
      SESSION_COOKIE_NAME
    );
    return this.sessionManager.verifySession(token);
  }

  mountRoutes(app: Hono): void {
    app.get("/health", async (c) => {
      const signalCli = await this.signalClient.checkHealth();
      const linkedAccount = Boolean(await this.signalClient.getLinkedAccount());
      return c.json({
        ok: true,
        hub: "ok",
        signalCli,
        linkedAccount,
      });
    });

    app.get("/", (c) => c.redirect("/admin"));

    app.get("/admin/login", (c) => {
      if (this.requireAuth(c)) {
        return c.redirect("/admin");
      }
      if (!this.sessionManager.isConfigured()) {
        return c.html(
          renderLoginPage(
            "ADMIN_PASSWORD is not set. Add ADMIN_PASSWORD to your .env or container environment and restart Signal Agent Hub.",
            { setupRequired: true }
          )
        );
      }
      return c.html(renderLoginPage());
    });

    app.post("/admin/login", async (c) => {
      if (!this.sessionManager.isConfigured()) {
        return c.html(
          renderLoginPage(
            "ADMIN_PASSWORD is not set. Add ADMIN_PASSWORD to your .env or container environment and restart Signal Agent Hub.",
            { setupRequired: true }
          ),
          503
        );
      }
      const ip = getClientIp(c);
      if (this.rateLimiter.isBlocked(ip)) {
        return c.html(
          renderLoginPage("Too many failed attempts. Please wait 15 minutes."),
          429
        );
      }
      const form = await c.req.parseBody();
      const password = String(form.password ?? "");
      if (!this.sessionManager.verifyAdminPassword(password)) {
        this.rateLimiter.recordFailure(ip);
        return c.html(renderLoginPage("Invalid admin password."), 401);
      }
      this.rateLimiter.recordSuccess(ip);
      const sess = this.sessionManager.createSession();
      c.header("set-cookie", this.sessionManager.buildSessionCookie(sess.token));
      return c.redirect("/admin");
    });

    app.post("/admin/logout", (c) => {
      const token = this.sessionManager.parseCookie(
        c.req.header("cookie"),
        SESSION_COOKIE_NAME
      );
      this.sessionManager.revokeSession(token);
      c.header("set-cookie", this.sessionManager.buildClearCookie());
      return c.redirect("/admin/login");
    });

    app.get("/admin", (c) => {
      if (!this.requireAuth(c)) {
        return c.redirect("/admin/login");
      }
      return c.html(renderAdminDashboard(this.config.publicUrl));
    });

    app.use("/admin/api/*", async (c, next) => {
      if (!this.requireAuth(c)) {
        return c.json({ error: "unauthorized" }, 401);
      }
      await next();
    });

    app.get("/admin/api/status", async (c) => {
      const signalCliHealthy = await this.signalClient.checkHealth();
      const linkedAccount = await this.signalClient.getLinkedAccount();
      const chats = this.db.listChats();
      return c.json({
        signalCliHealthy,
        linkedAccount,
        approvalsChatId: this.db.getSetting("approvals_chat_id"),
        lastDirectorySyncAt: this.db.getSetting("last_directory_sync_at"),
        counts: {
          totalChats: chats.length,
          totalContacts: this.db.countContacts(),
          totalGroupMemberships: this.db.countGroupMemberships(),
          enabledChats: chats.filter((ch) => ch.policy !== "ignored").length,
          pendingDrafts: this.db.countDraftsForReview(),
          activeRules: this.db.listRules(true).length,
          activeMcpSubscriptions: this.db.listSubscriptions().length,
        },
      });
    });

    app.post("/admin/api/link/start", async (c) => {
      try {
        // Prune stale link sessions older than 10 minutes
        const cutoff = Date.now() - 10 * 60 * 1000;
        for (const [k, v] of this.linkSessions.entries()) {
          if (v.createdAt < cutoff) this.linkSessions.delete(k);
        }

        const { deviceLinkUri } = await this.signalClient.startLink();
        const svg = await QRCode.toString(deviceLinkUri, {
          type: "svg",
          margin: 2,
          width: 240,
        });
        const linkId = randomUUID();
        const session: PendingLinkSession = {
          status: "waiting",
          createdAt: Date.now(),
        };
        this.linkSessions.set(linkId, session);

        void this.signalClient
          .finishLink(deviceLinkUri, this.config.deviceName)
          .then((res) => {
            session.status = "linked";
            session.account = res.account;
          })
          .catch((err) => {
            session.status = "error";
            session.error = (err as Error).message;
          });

        return c.json({ linkId, svg, deviceLinkUri });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 500);
      }
    });

    app.get("/admin/api/link/status/:linkId", (c) => {
      const linkId = c.req.param("linkId");
      const session = this.linkSessions.get(linkId);
      if (!session) {
        return c.json({ error: "Link session not found" }, 404);
      }
      return c.json(session);
    });

    app.post("/admin/api/sync", async (c) => {
      try {
        let requestPhoneSync = false;
        try {
          const body = await c.req.json();
          const parsed = z
            .object({ requestPhoneSync: z.boolean().optional() })
            .parse(body);
          requestPhoneSync = Boolean(parsed.requestPhoneSync);
        } catch {
          // Empty body defaults to requestPhoneSync=false
        }
        const res = await this.signalClient.syncDirectory(undefined, {
          requestPhoneSync,
        });
        return c.json(res);
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    });

    app.get("/admin/api/chats", (c) => {
      return c.json({
        chats: this.directoryService.listRichChats({
          include_ignored: true,
          query: c.req.query("query"),
        }),
        approvalsChatId: this.db.getSetting("approvals_chat_id"),
      });
    });

    app.get("/admin/api/chats/:id/context", async (c) => {
      try {
        const ctx = await this.directoryService.getChatContext(c.req.param("id"), {
          include_recent_messages: false,
        });
        return c.json(ctx);
      } catch (err) {
        return c.json({ error: (err as Error).message }, 404);
      }
    });

    app.get("/admin/api/contacts", async (c) => {
      const query = c.req.query("query") || undefined;
      return c.json(
        await this.directoryService.listContacts({
          query,
          include_blocked: true,
          limit: 500,
        })
      );
    });

    app.get("/admin/api/contacts/:id/context", async (c) => {
      try {
        const dossier = await this.directoryService.getContactDossier(
          c.req.param("id"),
          { include_recent_messages: false }
        );
        return c.json(dossier);
      } catch (err) {
        return c.json({ error: (err as Error).message }, 404);
      }
    });

    app.put("/admin/api/context", async (c) => {
      try {
        const parsed = z
          .object({
            entity_type: z.enum(["contact", "chat"]),
            entity_id: z.string().min(1),
            aliases: z.array(z.string()).nullable().optional(),
            relationship: z.string().nullable().optional(),
            tags: z.array(z.string()).nullable().optional(),
            preferred_language: z.string().nullable().optional(),
            tone: z.string().nullable().optional(),
            notes: z.string().nullable().optional(),
          })
          .parse(await c.req.json());
        const saved = this.directoryService.setContextNote({
          target: parsed.entity_id,
          target_type: parsed.entity_type,
          aliases: parsed.aliases,
          relationship: parsed.relationship,
          tags: parsed.tags,
          preferred_language: parsed.preferred_language,
          tone: parsed.tone,
          notes: parsed.notes,
          updated_by: "admin-ui",
        });
        return c.json(saved);
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    });

    app.post("/admin/api/settings/approvals-chat", async (c) => {
      const { chatId } = z
        .object({ chatId: z.string().nullable() })
        .parse(await c.req.json());
      if (chatId) {
        this.db.setSetting("approvals_chat_id", chatId);
        const guide = await this.draftService
          .postApprovalsGuide({ force: false, pin: true })
          .catch((err) => ({
            sent: false,
            pinned: false,
            error: (err as Error).message,
          }));
        return c.json({ ok: true, approvalsChatId: chatId, guide });
      }
      this.db.deleteSetting("approvals_chat_id");
      return c.json({ ok: true, approvalsChatId: null });
    });

    app.post("/admin/api/approvals/guide", async (c) => {
      try {
        const guide = await this.draftService.postApprovalsGuide({
          force: true,
          pin: true,
        });
        return c.json({ ok: true, guide });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    });

    app.post("/admin/api/chats/policy", async (c) => {
      const { chatId, policy } = z
        .object({
          chatId: z.string().min(1),
          policy: z.enum(["ignored", "read_only", "draft_only", "auto_send"]),
        })
        .parse(await c.req.json());
      const resolved = this.directoryService.resolveOrMaterializeChat(chatId);
      if (!resolved) return c.json({ error: "Chat or contact not found" }, 404);
      const updated = this.db.setChatPolicy(resolved.id, policy);
      if (!updated) return c.json({ error: "Chat not found" }, 404);
      return c.json({ chat: updated });
    });

    app.post("/admin/api/chats/bulk-policy", async (c) => {
      try {
        const { fromPolicy, toPolicy } = z
          .object({
            fromPolicy: z
              .enum(["ignored", "read_only", "draft_only", "auto_send"])
              .default("ignored"),
            toPolicy: z.enum(["ignored", "read_only", "draft_only", "auto_send"]),
          })
          .parse(await c.req.json());
        const updatedCount = this.db.bulkSetChatPolicies(fromPolicy, toPolicy);
        return c.json({ ok: true, updatedCount, fromPolicy, toPolicy });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    });

    const archiveError = (error: unknown) =>
      error instanceof ArchiveImportError ? error.message : "The Hub could not process this ZIP upload.";

    app.post("/admin/api/history/archive", async (c) => {
      try {
        const { size } = await c.req.json();
        return c.json(await this.archiveJobs.start(size), 201);
      } catch (error) {
        return c.json({ error: archiveError(error) }, 400);
      }
    });

    app.put("/admin/api/history/archive/:id", async (c) => {
      try {
        const offset = c.req.query("offset");
        return c.json(await this.archiveJobs.put(c.req.param("id"), offset === undefined ? NaN : Number(offset), c.req.raw.body));
      } catch (error) {
        return c.json({ error: archiveError(error) }, 400);
      }
    });

    app.post("/admin/api/history/archive/:id/finish", (c) => {
      try {
        return c.json(this.archiveJobs.finish(c.req.param("id")), 202);
      } catch (error) {
        return c.json({ error: archiveError(error) }, 400);
      }
    });

    app.get("/admin/api/history/archive/:id", (c) => {
      try {
        return c.json(this.archiveJobs.describe(c.req.param("id")));
      } catch (error) {
        return c.json({ error: archiveError(error) }, 404);
      }
    });

    app.post("/admin/api/history/import", async (c) => {
      try {
        const ct = c.req.header("content-type") ?? "";
        let rawText = "";
        let defaultChatId: string | undefined;
        let enableChatPolicy: ChatPolicy | undefined;

        if (ct.includes("multipart/form-data")) {
          const body = await c.req.parseBody();
          const file = body.file;
          if (!file || typeof file === "string") {
            return c.json({ error: "Missing multipart file field" }, 400);
          }
          rawText = await file.text();
          if (typeof body.chatId === "string" && body.chatId.trim()) {
            defaultChatId = body.chatId.trim();
          }
          if (typeof body.enableChatPolicy === "string" && body.enableChatPolicy.trim()) {
            enableChatPolicy = z
              .enum(["ignored", "read_only", "draft_only", "auto_send"])
              .parse(body.enableChatPolicy.trim());
          }
        } else {
          const parsed = z
            .object({
              chatId: z.string().optional(),
              enableChatPolicy: z
                .enum(["ignored", "read_only", "draft_only", "auto_send"])
                .optional(),
              data: z.unknown(),
            })
            .parse(await c.req.json());
          defaultChatId = parsed.chatId?.trim() || undefined;
          enableChatPolicy = parsed.enableChatPolicy;
          rawText =
            typeof parsed.data === "string"
              ? parsed.data
              : JSON.stringify(parsed.data);
        }

        const ownAccount = await this.signalClient.getLinkedAccount().catch(() => null);
        const records = parseHistoryImportPayload(rawText, {
          defaultChatId,
          ownAccount,
          db: this.db,
          directoryService: this.directoryService,
        });

        const result = this.db.importHistoricalMessages(records, {
          defaultPolicyForNewChats: enableChatPolicy ?? "read_only",
        });

        if (enableChatPolicy) {
          for (const touchedId of result.chatsTouched) {
            const ch = this.db.getChat(touchedId);
            if (ch && ch.policy === "ignored") {
              this.db.setChatPolicy(ch.id, enableChatPolicy);
            }
          }
        }

        return c.json({ ok: true, ...result });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    });

    app.get("/admin/api/drafts", (c) => {
      const drafts = [...this.db.listDraftsForReview(), ...this.db.listDraftHistory(25)].map((d) => ({
        ...d,
        chat_display_name: this.db.getChat(d.chat_id)?.display_name ?? d.chat_id,
        attachments: this.attachmentService.resolveDraftAttachmentSummaries(
          d.attachments_json
        ),
      }));
      return c.json({ drafts });
    });

    app.patch("/admin/api/drafts/:id", async (c) => {
      try {
        const parsed = z
          .object({
            body: z.string().optional(),
            attachment_ids: z.array(z.string().min(1)).optional(),
            add_attachment_ids: z.array(z.string().min(1)).optional(),
            remove_attachment_ids: z.array(z.string().min(1)).optional(),
            notify_approvals_chat: z.boolean().optional(),
          })
          .parse(await c.req.json());
        const res = await this.draftService.updateDraft(c.req.param("id"), {
          body: parsed.body,
          attachmentIds: parsed.attachment_ids,
          addAttachmentIds: parsed.add_attachment_ids,
          removeAttachmentIds: parsed.remove_attachment_ids,
          notifyApprovalsChat: parsed.notify_approvals_chat ?? false,
        });
        if (!res.ok) return c.json({ error: res.error }, 400);
        return c.json(res);
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    });

    app.get("/admin/api/attachments", (c) => {
      const rows = this.db.listAttachments({ limit: 100 });
      return c.json({
        attachments: rows.map((r) => this.attachmentService.formatSummary(r)),
      });
    });

    app.post("/admin/api/attachments/upload", async (c) => {
      try {
        const ct = c.req.header("content-type") ?? "";
        if (ct.includes("multipart/form-data")) {
          const body = await c.req.parseBody();
          const file = body.file;
          if (!file || typeof file === "string") {
            return c.json({ error: "Missing multipart file field" }, 400);
          }
          const buf = Buffer.from(await file.arrayBuffer());
          const caption = typeof body.caption === "string" && body.caption.trim()
            ? body.caption.trim()
            : null;
          const summary = this.attachmentService.saveBuffer({
            buffer: buf,
            filename: file.name || "upload",
            contentType: file.type || null,
            source: "admin_upload",
            caption,
            createdBy: "admin-ui",
          });
          return c.json({ attachment: summary });
        }

        const parsed = z
          .object({
            filename: z.string().min(1),
            content_type: z.string().optional(),
            data_base64: z.string().min(1),
            caption: z.string().optional(),
          })
          .parse(await c.req.json());
        const summary = this.attachmentService.saveFromBase64({
          dataBase64: parsed.data_base64,
          filename: parsed.filename,
          contentType: parsed.content_type,
          source: "admin_upload",
          caption: parsed.caption,
          createdBy: "admin-ui",
        });
        return c.json({ attachment: summary });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    });

    app.delete("/admin/api/attachments/:id", (c) => {
      try {
        return c.json({
          deleted: this.attachmentService.deleteAttachment(c.req.param("id")),
        });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 409);
      }
    });

    app.post("/admin/api/drafts/:id/send", async (c) => {
      const res = await this.draftService.approveAndSendDraft(
        c.req.param("id"),
        "admin-ui"
      );
      if (!res.ok) return c.json({ error: res.error }, 400);
      return c.json(res);
    });

    app.post("/admin/api/drafts/:id/discard", async (c) => {
      const res = await this.draftService.discardDraft(c.req.param("id"), "admin-ui");
      if (!res.ok) return c.json({ error: res.error }, 400);
      return c.json(res);
    });

    app.get("/admin/api/automation", (c) => {
      return c.json({
        targets: this.db.listTargets().map((t) => ({
          ...t,
          secret: t.secret ? "••••••••" : null,
        })),
        rules: this.db.listRules(),
        subscriptions: this.db.listSubscriptions(),
        deliveries: this.db.listDeliveries(50),
      });
    });

    app.post("/admin/api/targets", async (c) => {
      try {
        const body = z
          .object({
            name: z.string().min(1),
            kind: z.enum(["t3_webhook", "claude_routine", "generic_webhook"]),
            url: z.string().url(),
            secret: z.string().nullable().optional(),
            header_name: z.string().nullable().optional(),
            signature_prefix: z.string().nullable().optional(),
          })
          .parse(await c.req.json());
        const t = this.db.upsertTarget(body);
        return c.json({ target: { ...t, secret: t.secret ? "••••••••" : null } });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    });

    app.post("/admin/api/targets/:id/test", async (c) => {
      try {
        const res = await this.dispatcher.sendTestTargetEvent(c.req.param("id"));
        return c.json(res);
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    });

    app.delete("/admin/api/targets/:id", (c) => {
      return c.json({ deleted: this.db.deleteTarget(c.req.param("id")) });
    });

    app.post("/admin/api/rules", async (c) => {
      try {
        const body = z
          .object({
            name: z.string().min(1),
            target_id: z.string().min(1),
            chat_ids: z.array(z.string()).nullable().optional(),
            direction: z.enum(["incoming", "self", "both"]).default("incoming"),
            match_type: z
              .enum(["all", "prefix", "keywords", "regex", "mentioned_only"])
              .default("all"),
            match_value: z.string().nullable().optional(),
            coalesce_seconds: z.number().int().min(0).max(600).default(15),
            cooldown_seconds: z.number().int().min(0).max(86400).default(0),
            extra_instructions: z.string().nullable().optional(),
          })
          .parse(await c.req.json());

        if (["prefix", "keywords", "regex"].includes(body.match_type) && !body.match_value?.trim()) {
          return c.json({ error: "Enter a match value for this rule." }, 400);
        }
        if (body.match_type === "regex") {
          const pattern = body.match_value!.trim();
          if (pattern.length > 256) {
            return c.json({ error: "Regular expressions can be at most 256 characters." }, 400);
          }
          new RegExp(pattern, "i");
        }

        const resolvedChats = body.chat_ids?.map((ch) => {
          const found = this.db.findChatByIdentifier(ch);
          return found ? found.id : ch;
        });

        const rule = this.db.createRule({
          ...body,
          chat_ids: resolvedChats ?? null,
        });
        return c.json({ rule });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    });

    app.patch("/admin/api/rules/:id", async (c) => {
      const body = z
        .object({ enabled: z.boolean().optional() })
        .parse(await c.req.json());
      const updated = this.db.updateRule(c.req.param("id"), body);
      if (!updated) return c.json({ error: "Rule not found" }, 404);
      return c.json({ rule: updated });
    });

    app.delete("/admin/api/rules/:id", (c) => {
      return c.json({ deleted: this.db.deleteRule(c.req.param("id")) });
    });

    app.delete("/admin/api/subscriptions/:id", (c) => {
      return c.json({ deleted: this.db.deleteSubscription(c.req.param("id")) });
    });
  }
}
