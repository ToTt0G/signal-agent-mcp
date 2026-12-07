import {
  ChatRecord,
  HubDatabase,
  ScheduledMessageRecord,
  ScheduledMessageStatus,
} from "../db/database.js";
import {
  DraftService,
  PolicyError,
  RichSendOptions,
  parseRichSendOptions,
  serializeRichSendOptions,
} from "./drafts.js";

export class ScheduledMessageService {
  private timer: NodeJS.Timeout | null = null;
  private processing = false;

  constructor(
    private readonly db: HubDatabase,
    private readonly draftService: DraftService
  ) {}

  start(pollIntervalMs = 5000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.processDueMessages().catch((err) => {
        console.warn("[scheduler] Failed processing scheduled messages:", err);
      });
    }, Math.max(500, pollIntervalMs));
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async scheduleMessage(opts: {
    chatId: string;
    body?: string;
    attachmentIds?: string[];
    sendOptions?: RichSendOptions | null;
    quoteTimestamp?: number | null;
    quoteAuthor?: string | null;
    scheduledAt: string;
    reason?: string | null;
    createdBy: string;
  }): Promise<{
    scheduled: ScheduledMessageRecord;
    chat: ChatRecord;
    requiresApproval: boolean;
    draftId: string | null;
  }> {
    const parsedMs = Date.parse(opts.scheduledAt);
    if (Number.isNaN(parsedMs)) {
      throw new Error(`Invalid scheduled_at ISO timestamp: "${opts.scheduledAt}"`);
    }
    const scheduledIso = new Date(parsedMs).toISOString();

    const chat = this.draftService.resolveChatOrThrow(opts.chatId);
    if (chat.policy === "ignored" || chat.policy === "read_only") {
      throw new PolicyError(
        `Chat "${chat.display_name}" (${chat.id}) has policy "${chat.policy}", which blocks scheduling and sending messages.`
      );
    }

    const body = opts.body ?? "";
    const attIds = opts.attachmentIds ?? [];
    if (!body.trim() && attIds.length === 0 && !opts.sendOptions?.sticker) {
      throw new Error("Scheduled message requires body text, attachment_ids, or sticker");
    }

    let draftId: string | null = null;
    let requiresApproval = false;
    if (chat.policy === "draft_only") {
      requiresApproval = true;
      const reasonPrefix = `Scheduled for ${scheduledIso}`;
      const fullReason = opts.reason ? `${reasonPrefix} — ${opts.reason}` : reasonPrefix;
      const created = await this.draftService.createDraft({
        chatId: chat.id,
        body,
        attachmentIds: attIds.length > 0 ? attIds : undefined,
        sendOptions: opts.sendOptions,
        quoteTimestamp: opts.quoteTimestamp,
        quoteAuthor: opts.quoteAuthor,
        reason: fullReason,
        createdBy: opts.createdBy,
      });
      draftId = created.draft.id;
    }

    const scheduled = this.db.createScheduledMessage({
      chat_id: chat.id,
      body,
      attachments_json: attIds.length > 0 ? JSON.stringify(attIds) : null,
      send_options_json: serializeRichSendOptions(opts.sendOptions),
      quote_timestamp: opts.quoteTimestamp ?? null,
      quote_author: opts.quoteAuthor ?? null,
      draft_id: draftId,
      scheduled_at: scheduledIso,
      created_by: opts.createdBy,
    });

    return {
      scheduled,
      chat,
      requiresApproval,
      draftId,
    };
  }

  listScheduledMessages(opts?: {
    chat?: string;
    status?: ScheduledMessageStatus;
    limit?: number;
  }): Array<ScheduledMessageRecord & { chat_display_name: string }> {
    const chatId = opts?.chat
      ? this.draftService.resolveChatOrThrow(opts.chat).id
      : undefined;
    const rows = this.db.listScheduledMessages({
      chat_id: chatId,
      status: opts?.status,
      limit: opts?.limit,
      readable_only: true,
    });
    return rows.map((r) => ({
      ...r,
      chat_display_name: this.db.getChat(r.chat_id)?.display_name ?? r.chat_id,
    }));
  }

  async cancelScheduledMessage(
    id: string,
    actor: string
  ): Promise<{ cancelled: boolean; scheduled: ScheduledMessageRecord }> {
    const updated = this.db.cancelScheduledMessage(id);
    if (!updated) {
      throw new Error(`Scheduled message not found: ${id}`);
    }
    if (updated.draft_id) {
      const draft = this.db.getDraft(updated.draft_id);
      if (draft && draft.status === "pending") {
        await this.draftService.discardDraft(draft.id, actor).catch(() => {});
      }
    }
    return { cancelled: true, scheduled: updated };
  }

  async processDueMessages(nowIso: string = new Date().toISOString()): Promise<{
    claimed: number;
    sent: number;
    failed: number;
    cancelled: number;
  }> {
    if (this.processing) {
      return { claimed: 0, sent: 0, failed: 0, cancelled: 0 };
    }
    this.processing = true;
    let sent = 0;
    let failed = 0;
    let cancelled = 0;
    let claimedRows: ScheduledMessageRecord[] = [];
    try {
      claimedRows = this.db.claimDueScheduledMessages(nowIso, 20);
      for (const row of claimedRows) {
        const chat = this.db.getChat(row.chat_id);
        if (!chat) {
          this.db.markScheduledMessageFailed(
            row.id,
            `Target chat no longer exists: ${row.chat_id}`
          );
          failed++;
          continue;
        }
        if (chat.policy === "ignored" || chat.policy === "read_only") {
          this.db.markScheduledMessageFailed(
            row.id,
            `Chat policy "${chat.policy}" blocks scheduled sending.`
          );
          failed++;
          continue;
        }

        let attIds: string[] = [];
        if (row.attachments_json) {
          try {
            const parsed = JSON.parse(row.attachments_json) as unknown;
            if (Array.isArray(parsed)) attIds = parsed.map(String).filter(Boolean);
          } catch {
            attIds = [];
          }
        }
        const sendOptions = parseRichSendOptions(row.send_options_json);

        if (chat.policy === "draft_only") {
          const linkedDraft = row.draft_id ? this.db.getDraft(row.draft_id) : null;
          if (linkedDraft?.status === "sent") {
            this.db.markScheduledMessageSent(row.id, linkedDraft.sent_signal_timestamp);
            sent++;
            continue;
          }
          if (linkedDraft?.status === "discarded") {
            this.db.markScheduledMessageCancelled(
              row.id,
              `Linked draft ${linkedDraft.id} was discarded`
            );
            cancelled++;
            continue;
          }
          if (linkedDraft?.status === "approved") {
            try {
              const res = await this.draftService.sendDirectNow(chat, {
                body: row.body,
                attachmentIds: attIds.length > 0 ? attIds : undefined,
                sendOptions,
                quoteTimestamp: row.quote_timestamp,
                quoteAuthor: row.quote_author,
              });
              this.db.updateDraft(linkedDraft.id, {
                status: "sent",
                sent_signal_timestamp: res.timestamp,
              });
              this.db.markScheduledMessageSent(row.id, res.timestamp);
              sent++;
            } catch (err) {
              this.db.markScheduledMessageFailed(row.id, (err as Error).message);
              failed++;
            }
            continue;
          }

          // Policy is draft_only and not yet approved: create/link draft if needed and block unapproved send
          let pendingDraftId = linkedDraft?.id ?? null;
          if (!pendingDraftId) {
            try {
              const created = await this.draftService.createDraft({
                chatId: chat.id,
                body: row.body,
                attachmentIds: attIds.length > 0 ? attIds : undefined,
                sendOptions,
                quoteTimestamp: row.quote_timestamp,
                quoteAuthor: row.quote_author,
                reason: `Scheduled message ${row.id} due at ${row.scheduled_at}`,
                createdBy: row.created_by,
              });
              pendingDraftId = created.draft.id;
            } catch (err) {
              this.db.markScheduledMessageFailed(row.id, (err as Error).message);
              failed++;
              continue;
            }
          }
          this.db.markScheduledMessageFailed(
            row.id,
            `Blocked unapproved send on draft_only chat; draft ${pendingDraftId} requires user approval.`,
            pendingDraftId
          );
          failed++;
          continue;
        }

        // policy === "auto_send"
        try {
          const res = await this.draftService.sendDirectNow(chat, {
            body: row.body,
            attachmentIds: attIds.length > 0 ? attIds : undefined,
            sendOptions,
            quoteTimestamp: row.quote_timestamp,
            quoteAuthor: row.quote_author,
          });
          this.db.markScheduledMessageSent(row.id, res.timestamp);
          sent++;
        } catch (err) {
          this.db.markScheduledMessageFailed(row.id, (err as Error).message);
          failed++;
        }
      }
      return { claimed: claimedRows.length, sent, failed, cancelled };
    } finally {
      this.processing = false;
    }
  }
}
