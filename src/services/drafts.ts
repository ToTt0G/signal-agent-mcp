import {
  AttachmentRecord,
  ChatPolicy,
  ChatRecord,
  DraftRecord,
  HubDatabase,
} from "../db/database.js";
import { SignalCliClient } from "../signal/client.js";
import { DraftApprovalHandler } from "../signal/ingestor.js";
import { AttachmentService, AttachmentSummary } from "./attachments.js";
import { DirectoryService } from "./directory.js";
import { parseMarkdownToSignalStyles, parseMentionString } from "./formatting.js";
import {
  compileMentionsForSend,
  isE164,
  isUuid,
  ResolvedMention,
  StoredMentionObject,
} from "./mentions.js";

export interface RichSendOptions {
  mentions?: string[];
  parseMentions?: boolean;
  textStyles?: string[];
  parseMarkdown?: boolean;
  quoteMessage?: string | null;
  voiceNote?: boolean;
  viewOnce?: boolean;
  noUrgent?: boolean;
  notifySelf?: boolean;
  previewUrl?: string | null;
  previewTitle?: string | null;
  previewDescription?: string | null;
  previewImageAttachmentId?: string | null;
  sticker?: string | null;
  username?: string | null;
  poll?: {
    question: string;
    options: string[];
    noMulti?: boolean;
  } | null;
}

export function parseRichSendOptions(json: string | null | undefined): RichSendOptions {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as RichSendOptions)
      : {};
  } catch {
    return {};
  }
}

export function serializeRichSendOptions(opts?: RichSendOptions | null): string | null {
  if (!opts) return null;
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(opts)) {
    if (v === undefined || v === null || v === false) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    cleaned[k] = v;
  }
  if (opts.parseMarkdown === false) {
    cleaned.parseMarkdown = false;
  }
  if (opts.parseMentions === false) {
    cleaned.parseMentions = false;
  }
  return Object.keys(cleaned).length > 0 ? JSON.stringify(cleaned) : null;
}

export type DraftEventEmitter = (data: {
  draftId: string;
  chatId: string;
  chatName: string;
  status: string;
  body: string;
  attachments: AttachmentSummary[];
  createdBy: string;
  reason: string | null;
  sentSignalTimestamp: number | null;
}) => Promise<void>;

export function buildApprovalsGuideMessage(): string {
  return [
    "Signal Agent Hub — Approvals & Control Guide",
    "",
    "This chat is your trusted command center for reviewing drafts, managing attachments, and talking to your agents right inside Signal.",
    "",
    "1) Draft Preview Reactions",
    "• React 👍, ✅, ❤️, or 🚀 on a draft preview to send it right away",
    "• React ❌, 👎, or 🚫 on a draft preview to discard it",
    "",
    "2) Natural Language & Quote-Replies",
    "• Ask directly to draft a message (e.g. \"Draft a reply to Mom saying I'll be there at 7\")",
    "• Quote-reply to any draft preview with edits (e.g. \"Make it shorter and attach the PDF\")",
    "• Share context notes for agents to save (e.g. \"Remember Alex is my contractor and prefers text only\")",
    "• Drop any photo, PDF, or file here so agents can inspect it or attach it to a draft",
    "",
    "3) Instant Shortcut Commands",
    "• !drafts — list pending drafts",
    "• !send <id> — send a pending draft immediately",
    "• !drop <id> — discard a pending draft",
    "• !edit <id> <new text> — update draft text",
    "• !files — list recent uploaded/received attachments",
    "• !help or !guide — show this guide again",
    "",
    "Privacy: External chats default to 'ignored' until enabled in Admin UI or via set_chat_policy.",
  ].join("\n");
}

export class PolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PolicyError";
  }
}

export class DraftService implements DraftApprovalHandler {
  private readonly sendingDrafts = new Set<string>();

  constructor(
    private readonly db: HubDatabase,
    private readonly signalClient: SignalCliClient,
    private readonly attachmentService: AttachmentService,
    private readonly emitDraftEvent: DraftEventEmitter,
    private readonly directoryService?: DirectoryService
  ) {}

  resolveChatOrThrow(chatIdentifier: string): ChatRecord {
    if (this.directoryService) {
      return this.directoryService.resolveChatOrThrow(chatIdentifier);
    }
    const chat = this.db.findChatByIdentifier(chatIdentifier);
    if (!chat) {
      throw new Error(
        `Chat not found: "${chatIdentifier}". Call list_chats or sync_contacts_and_groups first.`
      );
    }
    return chat;
  }

  private assertCanWrite(chat: ChatRecord): void {
    if (chat.policy === "ignored" || chat.policy === "read_only") {
      throw new PolicyError(
        `Chat "${chat.display_name}" (${chat.id}) has policy "${chat.policy}", which blocks drafting and sending. Ask the user to enable "draft_only" or "auto_send" first.`
      );
    }
  }

  private parseAttachmentIds(json: string | null): string[] {
    if (!json) return [];
    try {
      const parsed = JSON.parse(json) as unknown;
      return Array.isArray(parsed) ? parsed.map((v) => String(v)).filter(Boolean) : [];
    } catch {
      return [];
    }
  }

  private resolveAttachmentRecords(ids?: string[] | null): AttachmentRecord[] {
    if (!ids || ids.length === 0) return [];
    const seen = new Set<string>();
    const resolved: AttachmentRecord[] = [];
    for (const rawId of ids) {
      const id = rawId.trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const rec = this.db.getAttachment(id);
      if (!rec) {
        throw new Error(`Attachment not found: ${id}`);
      }
      resolved.push(rec);
    }
    return resolved;
  }

  prepareRichSend(
    chatId: string,
    rawBody: string,
    quoteTimestamp?: number | null,
    quoteAuthor?: string | null,
    sendOptions?: RichSendOptions | null
  ): {
    message: string;
    displayMessage: string;
    mentions?: string[];
    resolvedMentions: ResolvedMention[];
    archivedMentions: StoredMentionObject[];
    mentionWarnings: string[];
    textStyles?: string[];
    quoteTimestamp?: number | null;
    quoteAuthor?: string | null;
    quoteMessage?: string | null;
    voiceNote?: boolean;
    viewOnce?: boolean;
    noUrgent?: boolean;
    notifySelf?: boolean;
    previewUrl?: string | null;
    previewTitle?: string | null;
    previewDescription?: string | null;
    previewImage?: string | null;
    sticker?: string | null;
    username?: string | null;
  } {
    const opts = sendOptions ?? {};
    const compiled = compileMentionsForSend({
      db: this.db,
      chatId,
      rawBody,
      explicitMentions: opts.mentions,
      explicitTextStyles: opts.textStyles,
      parseMentions: opts.parseMentions,
      directoryService: this.directoryService,
    });

    let message = compiled.wirePreMd;
    let displayMessage = compiled.displayPreMd;
    let mentions =
      compiled.mentionsPreMd.length > 0
        ? compiled.mentionsPreMd.map((m) => `${m.start}:${m.length}:${m.author}`)
        : undefined;
    let textStyles = compiled.shiftedTextStyles
      ? [...compiled.shiftedTextStyles]
      : undefined;

    if (opts.parseMarkdown !== false && compiled.wirePreMd) {
      const parsedWire = parseMarkdownToSignalStyles(
        compiled.wirePreMd,
        compiled.mentionsPreMd
      );
      message = parsedWire.message;
      if (parsedWire.textStyles.length > 0) {
        textStyles = textStyles
          ? [...textStyles, ...parsedWire.textStyles]
          : parsedWire.textStyles;
      }
      if (compiled.mentionsPreMd.length > 0) {
        mentions = parsedWire.mentions;
      }
      displayMessage = parseMarkdownToSignalStyles(compiled.displayPreMd).message;
    }

    const resolvedMentions: ResolvedMention[] = [];
    const archivedMentions: StoredMentionObject[] = [];
    if (mentions && mentions.length > 0) {
      for (let idx = 0; idx < mentions.length; idx++) {
        const parsed = parseMentionString(mentions[idx]);
        if (!parsed) continue;
        const matchedCand =
          compiled.mentionsPreMd[idx]?.author === parsed.author
            ? compiled.mentionsPreMd[idx]?.candidate
            : compiled.mentionsPreMd.find((m) => m.author === parsed.author)?.candidate;
        const fallbackContact = matchedCand
          ? null
          : this.db.findContactByPhoneOrUuid(parsed.author);
        const uuid =
          matchedCand?.uuid ??
          fallbackContact?.uuid ??
          (isUuid(parsed.author) ? parsed.author : null);
        const phoneNumber =
          matchedCand?.phone_number ??
          fallbackContact?.phone_number ??
          (isE164(parsed.author) ? parsed.author : null);
        const displayName =
          matchedCand?.display_name ??
          fallbackContact?.display_name ??
          parsed.author;
        resolvedMentions.push({
          start: parsed.start,
          length: parsed.length,
          address: parsed.author,
          display_name: displayName,
          uuid,
          phone_number: phoneNumber,
        });
        archivedMentions.push({
          start: parsed.start,
          length: parsed.length,
          ...(uuid ? { uuid } : {}),
          ...(phoneNumber ? { number: phoneNumber } : {}),
          ...(displayName ? { name: displayName } : {}),
        });
      }
    }

    let resolvedQuoteAuthor = quoteAuthor ?? null;
    let resolvedQuoteMessage = opts.quoteMessage ?? null;
    if (quoteTimestamp) {
      const quoted = this.db.findMessageByTimestamp(chatId, quoteTimestamp);
      if (quoted) {
        if (!resolvedQuoteMessage && quoted.body) {
          resolvedQuoteMessage = quoted.body;
        }
        if (!resolvedQuoteAuthor && quoted.sender_id) {
          resolvedQuoteAuthor = quoted.sender_id;
        }
      }
    }

    let previewImage: string | null = null;
    if (opts.previewImageAttachmentId) {
      const imgRec = this.db.getAttachment(opts.previewImageAttachmentId);
      if (!imgRec) {
        throw new Error(`Preview image attachment not found: ${opts.previewImageAttachmentId}`);
      }
      previewImage = this.attachmentService.toSignalDataUri(imgRec);
    }

    return {
      message,
      displayMessage,
      mentions: mentions && mentions.length > 0 ? mentions : undefined,
      resolvedMentions,
      archivedMentions,
      mentionWarnings: compiled.warnings,
      textStyles: textStyles && textStyles.length > 0 ? textStyles : undefined,
      quoteTimestamp: quoteTimestamp ?? null,
      quoteAuthor: resolvedQuoteAuthor,
      quoteMessage: resolvedQuoteMessage,
      voiceNote: opts.voiceNote,
      viewOnce: opts.viewOnce,
      noUrgent: opts.noUrgent,
      notifySelf: opts.notifySelf,
      previewUrl: opts.previewUrl,
      previewTitle: opts.previewTitle,
      previewDescription: opts.previewDescription,
      previewImage,
      sticker: opts.sticker,
      username: opts.username,
    };
  }

  private async postPreviewToApprovalsChat(
    draft: DraftRecord,
    chat: ChatRecord,
    attachments: AttachmentRecord[],
    isUpdate = false
  ): Promise<boolean> {
    const approvalsChatId = this.db.getSetting("approvals_chat_id");
    if (!approvalsChatId) return false;

    try {
      let previewText = draft.body;
      let mentionNames: string[] = [];
      try {
        const sendOpts = parseRichSendOptions(draft.send_options_json);
        if (!sendOpts.poll) {
          const compiledPreview = this.prepareRichSend(
            chat.id,
            draft.body,
            draft.quote_timestamp,
            draft.quote_author,
            sendOpts
          );
          if (compiledPreview.displayMessage) {
            previewText = compiledPreview.displayMessage;
          }
          mentionNames = compiledPreview.resolvedMentions.map(
            (m) => `@${m.display_name}`
          );
        }
      } catch {
        // Fallback to raw draft body if mention lookup fails at preview time
      }

      const attLine =
        attachments.length > 0
          ? `Attachments (${attachments.length}): ${attachments
              .map(
                (a) =>
                  `${a.filename} (${Math.max(1, Math.round(a.size_bytes / 1024))} KB)`
              )
              .join(", ")}`
          : null;
      const previewLines = [
        `${isUpdate ? "Updated Draft" : "Draft"} ${draft.id} -> ${chat.display_name}`,
        ...(previewText ? [`"${previewText}"`] : ["(attachment-only message)"]),
        ...(mentionNames.length > 0 ? [`Mentions: ${mentionNames.join(", ")}`] : []),
        ...(attLine ? [attLine] : []),
        ...(draft.reason ? [`Reason: ${draft.reason}`] : []),
        `React 👍 to send · ❌ to discard · reply with natural-language edits · or !send ${draft.id}`,
      ];
      const dataUris = attachments.map((a) =>
        this.attachmentService.toSignalDataUri(a)
      );
      const sent = await this.signalClient.sendMessage({
        chatId: approvalsChatId,
        message: previewLines.join("\n"),
        attachments: dataUris.length > 0 ? dataUris : undefined,
      });
      this.db.updateDraft(draft.id, {
        approval_msg_timestamp: sent.timestamp,
      });
      return true;
    } catch (err) {
      console.warn("[drafts] Failed posting preview to approvals chat:", err);
      return false;
    }
  }

  async createDraft(opts: {
    chatId: string;
    body?: string;
    attachmentIds?: string[];
    sendOptions?: RichSendOptions | null;
    quoteTimestamp?: number | null;
    quoteAuthor?: string | null;
    reason?: string | null;
    createdBy: string;
  }): Promise<{
    draft: DraftRecord;
    attachments: AttachmentSummary[];
    chat: ChatRecord;
    notifiedApprovalsChat: boolean;
    resolvedMentions?: ResolvedMention[];
    mentionWarnings?: string[];
  }> {
    const chat = this.resolveChatOrThrow(opts.chatId);
    this.assertCanWrite(chat);

    const body = opts.body ?? "";
    const attRecords = this.resolveAttachmentRecords(opts.attachmentIds);
    const hasSticker = Boolean(opts.sendOptions?.sticker);
    const hasPoll = Boolean(opts.sendOptions?.poll);
    if (!body.trim() && attRecords.length === 0 && !hasSticker && !hasPoll) {
      throw new Error("Draft requires either non-empty body text, attachment_ids, sticker, or poll");
    }

    const compiledPreview = hasPoll
      ? null
      : this.prepareRichSend(
          chat.id,
          body,
          opts.quoteTimestamp ?? null,
          opts.quoteAuthor ?? null,
          opts.sendOptions
        );

    const draft = this.db.createDraft({
      chat_id: chat.id,
      body,
      attachments_json:
        attRecords.length > 0
          ? JSON.stringify(attRecords.map((a) => a.id))
          : null,
      send_options_json: serializeRichSendOptions(opts.sendOptions),
      quote_timestamp: opts.quoteTimestamp ?? null,
      quote_author: opts.quoteAuthor ?? null,
      reason: opts.reason ?? null,
      created_by: opts.createdBy,
    });

    const notifiedApprovalsChat = await this.postPreviewToApprovalsChat(
      draft,
      chat,
      attRecords,
      false
    );

    const updated = this.db.getDraft(draft.id)!;
    const attachments = attRecords.map((a) => this.attachmentService.formatSummary(a));
    await this.notifyDraftUpdated(updated, chat, attachments);
    return {
      draft: updated,
      attachments,
      chat,
      notifiedApprovalsChat,
      ...(compiledPreview?.resolvedMentions.length
        ? { resolvedMentions: compiledPreview.resolvedMentions }
        : {}),
      ...(compiledPreview?.mentionWarnings.length
        ? { mentionWarnings: compiledPreview.mentionWarnings }
        : {}),
    };
  }

  async updateDraft(
    draftId: string,
    opts: {
      body?: string;
      attachmentIds?: string[];
      addAttachmentIds?: string[];
      removeAttachmentIds?: string[];
      sendOptions?: RichSendOptions | null;
      notifyApprovalsChat?: boolean;
    }
  ): Promise<{
    ok: boolean;
    draft?: DraftRecord;
    attachments?: AttachmentSummary[];
    notifiedApprovalsChat?: boolean;
    resolvedMentions?: ResolvedMention[];
    mentionWarnings?: string[];
    error?: string;
  }> {
    if (this.sendingDrafts.has(draftId)) {
      return { ok: false, error: "This draft is already being sent" };
    }
    const existing = this.db.getDraft(draftId);
    if (!existing) {
      return { ok: false, error: `Draft not found: ${draftId}` };
    }
    if (existing.status === "sent" || existing.status === "discarded") {
      return { ok: false, error: `Cannot edit draft in status "${existing.status}"` };
    }

    let nextIds = this.parseAttachmentIds(existing.attachments_json);
    if (opts.attachmentIds !== undefined) {
      nextIds = opts.attachmentIds;
    }
    if (opts.addAttachmentIds?.length) {
      nextIds = [...nextIds, ...opts.addAttachmentIds];
    }
    if (opts.removeAttachmentIds?.length) {
      const toRemove = new Set(opts.removeAttachmentIds);
      nextIds = nextIds.filter((id) => !toRemove.has(id));
    }

    const attRecords = this.resolveAttachmentRecords(nextIds);
    const nextBody = opts.body !== undefined ? opts.body : existing.body;
    const nextSendOptionsJson =
      opts.sendOptions !== undefined
        ? serializeRichSendOptions(opts.sendOptions)
        : existing.send_options_json;
    const parsedNextOpts = parseRichSendOptions(nextSendOptionsJson);
    if (
      !nextBody.trim() &&
      attRecords.length === 0 &&
      !parsedNextOpts.sticker &&
      !parsedNextOpts.poll
    ) {
      return {
        ok: false,
        error: "Draft cannot be empty; provide body text or at least one attachment",
      };
    }

    let compiledPreview: ReturnType<DraftService["prepareRichSend"]> | null = null;
    if (!parsedNextOpts.poll) {
      try {
        compiledPreview = this.prepareRichSend(
          existing.chat_id,
          nextBody,
          existing.quote_timestamp,
          existing.quote_author,
          parsedNextOpts
        );
      } catch (err) {
        return { ok: false, error: (err as Error).message };
      }
    }

    const updated = this.db.updateDraft(draftId, {
      body: nextBody,
      attachments_json:
        attRecords.length > 0
          ? JSON.stringify(attRecords.map((a) => a.id))
          : null,
      send_options_json: nextSendOptionsJson,
      status: "pending",
      error_message: null,
    })!;

    const chat = this.db.getChat(updated.chat_id);
    let notifiedApprovalsChat = false;
    if (chat && opts.notifyApprovalsChat !== false) {
      notifiedApprovalsChat = await this.postPreviewToApprovalsChat(
        updated,
        chat,
        attRecords,
        true
      );
    }

    const finalDraft = this.db.getDraft(draftId)!;
    const attachments = attRecords.map((a) => this.attachmentService.formatSummary(a));
    if (chat) {
      await this.notifyDraftUpdated(finalDraft, chat, attachments);
    }
    return {
      ok: true,
      draft: finalDraft,
      attachments,
      notifiedApprovalsChat,
      ...(compiledPreview?.resolvedMentions.length
        ? { resolvedMentions: compiledPreview.resolvedMentions }
        : {}),
      ...(compiledPreview?.mentionWarnings.length
        ? { mentionWarnings: compiledPreview.mentionWarnings }
        : {}),
    };
  }

  async updateDraftBody(
    draftId: string,
    body: string
  ): Promise<{ ok: boolean; draft?: DraftRecord; error?: string }> {
    const res = await this.updateDraft(draftId, {
      body,
      notifyApprovalsChat: true,
    });
    return { ok: res.ok, draft: res.draft, error: res.error };
  }

  async discardDraft(
    draftId: string,
    _actor: string
  ): Promise<{ ok: boolean; draft?: DraftRecord; error?: string }> {
    if (this.sendingDrafts.has(draftId)) {
      return { ok: false, error: "This draft is already being sent" };
    }
    const existing = this.db.getDraft(draftId);
    if (!existing) {
      return { ok: false, error: `Draft not found: ${draftId}` };
    }
    if (existing.status === "sent") {
      return { ok: false, error: "Draft has already been sent" };
    }
    const updated = this.db.updateDraft(draftId, { status: "discarded" })!;
    const chat = this.db.getChat(updated.chat_id);
    const attachments = this.attachmentService.resolveDraftAttachmentSummaries(
      updated.attachments_json
    );
    if (chat) {
      await this.notifyDraftUpdated(updated, chat, attachments);
    }
    return { ok: true, draft: updated };
  }

  async approveAndSendDraft(
    draftId: string,
    _actor: string
  ): Promise<{
    ok: boolean;
    draft?: DraftRecord;
    sentTimestamp?: number;
    attachmentCount?: number;
    resolvedMentions?: ResolvedMention[];
    mentionWarnings?: string[];
    error?: string;
  }> {
    if (this.sendingDrafts.has(draftId)) {
      return { ok: false, error: "This draft is already being sent" };
    }
    const existing = this.db.getDraft(draftId);
    if (!existing) {
      return { ok: false, error: `Draft not found: ${draftId}` };
    }
    if (existing.status === "sent") {
      return { ok: false, error: `Draft ${draftId} was already sent` };
    }
    if (existing.status === "discarded") {
      return { ok: false, error: `Draft ${draftId} was discarded` };
    }

    const chat = this.db.getChat(existing.chat_id);
    if (!chat) {
      return { ok: false, error: `Target chat no longer exists: ${existing.chat_id}` };
    }

    this.sendingDrafts.add(draftId);
    try {
      let attSummaries: AttachmentSummary[] = [];
      let sentTimestamp: number;
      let preparedForSend: ReturnType<DraftService["prepareRichSend"]> | null = null;
      try {
        this.assertCanWrite(chat);
        const attIds = this.parseAttachmentIds(existing.attachments_json);
        const attRecords = this.resolveAttachmentRecords(attIds);
        attSummaries = attRecords.map((a) => this.attachmentService.formatSummary(a));
        const dataUris = attRecords.map((a) => this.attachmentService.toSignalDataUri(a));

        this.db.updateDraft(draftId, { status: "approved" });
        const sendOpts = parseRichSendOptions(existing.send_options_json);
        if (sendOpts.poll) {
          const res = await this.signalClient.sendPollCreate({
            chatId: chat.id,
            question: sendOpts.poll.question,
            options: sendOpts.poll.options,
            noMulti: sendOpts.poll.noMulti,
          });
          sentTimestamp = res.timestamp;
        } else {
          preparedForSend = this.prepareRichSend(
            chat.id,
            existing.body,
            existing.quote_timestamp,
            existing.quote_author,
            sendOpts
          );
          const res = await this.signalClient.sendMessage({
            chatId: chat.id,
            message: preparedForSend.message,
            attachments: dataUris.length > 0 ? dataUris : undefined,
            quoteTimestamp: preparedForSend.quoteTimestamp,
            quoteAuthor: preparedForSend.quoteAuthor,
            quoteMessage: preparedForSend.quoteMessage,
            mentions: preparedForSend.mentions,
            textStyles: preparedForSend.textStyles,
            voiceNote: preparedForSend.voiceNote,
            viewOnce: preparedForSend.viewOnce,
            noUrgent: preparedForSend.noUrgent,
            notifySelf: preparedForSend.notifySelf,
            previewUrl: preparedForSend.previewUrl,
            previewTitle: preparedForSend.previewTitle,
            previewDescription: preparedForSend.previewDescription,
            previewImage: preparedForSend.previewImage,
            sticker: preparedForSend.sticker,
            username: preparedForSend.username,
          });
          sentTimestamp = res.timestamp;
        }
      } catch (err) {
        const msg = (err as Error).message;
        const failed = this.db.updateDraft(draftId, {
          status: "failed",
          error_message: msg,
        })!;
        await this.notifyDraftUpdated(failed, chat, attSummaries);
        return { ok: false, draft: failed, error: msg };
      }

      const sentDraft = this.db.updateDraft(draftId, {
        status: "sent",
        sent_signal_timestamp: sentTimestamp,
        error_message: null,
      })!;

      try {
        const sendOpts = parseRichSendOptions(existing.send_options_json);
        const prepared =
          preparedForSend ??
          (sendOpts.poll
            ? null
            : this.prepareRichSend(
                chat.id,
                existing.body,
                existing.quote_timestamp,
                existing.quote_author,
                sendOpts
              ));
        const extras: Record<string, unknown> = {};
        if (sendOpts.poll) extras.poll_create = sendOpts.poll;
        if (prepared?.textStyles?.length) extras.text_styles = prepared.textStyles;
        if (sendOpts.voiceNote) extras.is_voice_note = true;
        if (sendOpts.viewOnce) extras.view_once = true;
        if (sendOpts.sticker) extras.sticker = sendOpts.sticker;
        if (sendOpts.previewUrl) {
          extras.previews = [
            {
              url: sendOpts.previewUrl,
              title: sendOpts.previewTitle ?? undefined,
              description: sendOpts.previewDescription ?? undefined,
            },
          ];
        }
        this.db.insertMessage({
          chat_id: chat.id,
          signal_timestamp: sentTimestamp,
          sender_id: this.db.getSetting("signal_account") ?? "me",
          sender_name: "Me (Hub)",
          is_from_self: true,
          is_hub_sent: true,
          body: prepared ? prepared.displayMessage : existing.body,
          quote_timestamp: existing.quote_timestamp,
          quote_author: prepared?.quoteAuthor ?? existing.quote_author,
          mentions_json:
            prepared && prepared.archivedMentions.length > 0
              ? JSON.stringify(prepared.archivedMentions)
              : null,
          attachments_json:
            attSummaries.length > 0 ? JSON.stringify(attSummaries) : null,
          extras_json: Object.keys(extras).length > 0 ? JSON.stringify(extras) : null,
          raw_type: "hubSent",
        });
      } catch (err) {
        console.warn("[drafts] Could not archive a sent message:", err);
      }

      await this.notifyDraftUpdated(sentDraft, chat, attSummaries);
      return {
        ok: true,
        draft: sentDraft,
        sentTimestamp,
        attachmentCount: attSummaries.length,
        ...(preparedForSend?.resolvedMentions.length
          ? { resolvedMentions: preparedForSend.resolvedMentions }
          : {}),
        ...(preparedForSend?.mentionWarnings.length
          ? { mentionWarnings: preparedForSend.mentionWarnings }
          : {}),
      };
    } finally {
      this.sendingDrafts.delete(draftId);
    }
  }

  async sendOrDraftMessage(opts: {
    chatId: string;
    body?: string;
    attachmentIds?: string[];
    sendOptions?: RichSendOptions | null;
    quoteTimestamp?: number | null;
    quoteAuthor?: string | null;
    reason?: string | null;
    createdBy: string;
  }): Promise<
    | {
        mode: "sent";
        sent: true;
        chat: ChatRecord;
        timestamp: number;
        attachmentCount: number;
        resolvedMentions?: ResolvedMention[];
        mentionWarnings?: string[];
      }
    | {
        mode: "draft_created";
        sent: false;
        chat: ChatRecord;
        draft: DraftRecord;
        attachments: AttachmentSummary[];
        notifiedApprovalsChat: boolean;
        resolvedMentions?: ResolvedMention[];
        mentionWarnings?: string[];
      }
  > {
    const chat = this.resolveChatOrThrow(opts.chatId);
    this.assertCanWrite(chat);

    const body = opts.body ?? "";
    const attRecords = this.resolveAttachmentRecords(opts.attachmentIds);
    const hasSticker = Boolean(opts.sendOptions?.sticker);
    const hasPoll = Boolean(opts.sendOptions?.poll);
    if (!body.trim() && attRecords.length === 0 && !hasSticker && !hasPoll) {
      throw new Error("Message requires either non-empty body text, attachment_ids, sticker, or poll");
    }

    if (chat.policy === "draft_only") {
      const created = await this.createDraft(opts);
      return {
        mode: "draft_created",
        sent: false,
        chat: created.chat,
        draft: created.draft,
        attachments: created.attachments,
        notifiedApprovalsChat: created.notifiedApprovalsChat,
        ...(created.resolvedMentions ? { resolvedMentions: created.resolvedMentions } : {}),
        ...(created.mentionWarnings ? { mentionWarnings: created.mentionWarnings } : {}),
      };
    }

    // policy === "auto_send"
    return this.sendDirectNow(chat, {
      body,
      attachmentIds: opts.attachmentIds,
      sendOptions: opts.sendOptions,
      quoteTimestamp: opts.quoteTimestamp,
      quoteAuthor: opts.quoteAuthor,
    });
  }

  async sendDirectNow(
    chat: ChatRecord,
    opts: {
      body?: string;
      attachmentIds?: string[];
      sendOptions?: RichSendOptions | null;
      quoteTimestamp?: number | null;
      quoteAuthor?: string | null;
    }
  ): Promise<{
    mode: "sent";
    sent: true;
    chat: ChatRecord;
    timestamp: number;
    attachmentCount: number;
    resolvedMentions?: ResolvedMention[];
    mentionWarnings?: string[];
  }> {
    const body = opts.body ?? "";
    const attRecords = this.resolveAttachmentRecords(opts.attachmentIds);
    const dataUris = attRecords.map((a) =>
      this.attachmentService.toSignalDataUri(a)
    );
    const attSummaries = attRecords.map((a) =>
      this.attachmentService.formatSummary(a)
    );
    const sendOpts = opts.sendOptions ?? {};

    let timestamp: number;
    let archivedBody = body;
    let archivedQuoteAuthor = opts.quoteAuthor ?? null;
    let archivedMentions: StoredMentionObject[] = [];
    let resolvedMentions: ResolvedMention[] = [];
    let mentionWarnings: string[] = [];
    const extras: Record<string, unknown> = {};

    if (sendOpts.poll) {
      const res = await this.signalClient.sendPollCreate({
        chatId: chat.id,
        question: sendOpts.poll.question,
        options: sendOpts.poll.options,
        noMulti: sendOpts.poll.noMulti,
      });
      timestamp = res.timestamp;
      archivedBody = body || `[Poll] ${sendOpts.poll.question}`;
      extras.poll_create = sendOpts.poll;
    } else {
      const prepared = this.prepareRichSend(
        chat.id,
        body,
        opts.quoteTimestamp ?? null,
        opts.quoteAuthor ?? null,
        sendOpts
      );
      const res = await this.signalClient.sendMessage({
        chatId: chat.id,
        message: prepared.message,
        attachments: dataUris.length > 0 ? dataUris : undefined,
        quoteTimestamp: prepared.quoteTimestamp,
        quoteAuthor: prepared.quoteAuthor,
        quoteMessage: prepared.quoteMessage,
        mentions: prepared.mentions,
        textStyles: prepared.textStyles,
        voiceNote: prepared.voiceNote,
        viewOnce: prepared.viewOnce,
        noUrgent: prepared.noUrgent,
        notifySelf: prepared.notifySelf,
        previewUrl: prepared.previewUrl,
        previewTitle: prepared.previewTitle,
        previewDescription: prepared.previewDescription,
        previewImage: prepared.previewImage,
        sticker: prepared.sticker,
        username: prepared.username,
      });
      timestamp = res.timestamp;
      archivedBody = prepared.displayMessage;
      archivedQuoteAuthor = prepared.quoteAuthor ?? null;
      archivedMentions = prepared.archivedMentions;
      resolvedMentions = prepared.resolvedMentions;
      mentionWarnings = prepared.mentionWarnings;
      if (prepared.textStyles?.length) extras.text_styles = prepared.textStyles;
      if (sendOpts.voiceNote) extras.is_voice_note = true;
      if (sendOpts.viewOnce) extras.view_once = true;
      if (sendOpts.sticker) extras.sticker = sendOpts.sticker;
      if (sendOpts.previewUrl) {
        extras.previews = [
          {
            url: sendOpts.previewUrl,
            title: sendOpts.previewTitle ?? undefined,
            description: sendOpts.previewDescription ?? undefined,
          },
        ];
      }
    }

    const account = (await this.signalClient.getLinkedAccount()) ?? "me";
    this.db.insertMessage({
      chat_id: chat.id,
      signal_timestamp: timestamp,
      sender_id: account,
      sender_name: "Me (Hub)",
      is_from_self: true,
      is_hub_sent: true,
      body: archivedBody,
      quote_timestamp: opts.quoteTimestamp ?? null,
      quote_author: archivedQuoteAuthor,
      mentions_json:
        archivedMentions.length > 0
          ? JSON.stringify(archivedMentions)
          : null,
      attachments_json:
        attSummaries.length > 0 ? JSON.stringify(attSummaries) : null,
      extras_json: Object.keys(extras).length > 0 ? JSON.stringify(extras) : null,
      raw_type: "hubSent",
    });

    return {
      mode: "sent",
      sent: true,
      chat,
      timestamp,
      attachmentCount: attRecords.length,
      ...(resolvedMentions.length > 0 ? { resolvedMentions } : {}),
      ...(mentionWarnings.length > 0 ? { mentionWarnings } : {}),
    };
  }

  async replyInApprovalsChat(opts: {
    message?: string;
    attachmentIds?: string[];
    quoteTimestamp?: number | null;
    mentions?: string[];
    parseMentions?: boolean;
    parseMarkdown?: boolean;
  }): Promise<{
    ok: boolean;
    chatId: string;
    timestamp: number;
    attachmentCount: number;
    resolvedMentions?: ResolvedMention[];
    mentionWarnings?: string[];
  }> {
    const approvalsChatId = this.db.getSetting("approvals_chat_id");
    if (!approvalsChatId) {
      throw new Error(
        "No approvals_chat_id configured. Set it in /admin -> Setup & QR Link first."
      );
    }
    const body = opts.message ?? "";
    const attRecords = this.resolveAttachmentRecords(opts.attachmentIds);
    if (!body.trim() && attRecords.length === 0) {
      throw new Error("Reply requires message text or attachment_ids");
    }

    const account = (await this.signalClient.getLinkedAccount()) ?? "me";
    const dataUris = attRecords.map((a) =>
      this.attachmentService.toSignalDataUri(a)
    );
    const attSummaries = attRecords.map((a) =>
      this.attachmentService.formatSummary(a)
    );

    const prepared = this.prepareRichSend(
      approvalsChatId,
      body,
      opts.quoteTimestamp ?? null,
      opts.quoteTimestamp ? account : null,
      {
        mentions: opts.mentions,
        parseMentions: opts.parseMentions,
        parseMarkdown: opts.parseMarkdown ?? false,
      }
    );

    const sent = await this.signalClient.sendMessage({
      chatId: approvalsChatId,
      message: prepared.message,
      attachments: dataUris.length > 0 ? dataUris : undefined,
      quoteTimestamp: prepared.quoteTimestamp,
      quoteAuthor: prepared.quoteAuthor,
      quoteMessage: prepared.quoteMessage,
      mentions: prepared.mentions,
      textStyles: prepared.textStyles,
    });

    if (!this.db.getChat(approvalsChatId)) {
      const inferredType = approvalsChatId.startsWith("group:")
        ? "group"
        : approvalsChatId.startsWith("self:")
          ? "self"
          : "dm";
      this.db.upsertChat({
        id: approvalsChatId,
        chat_type: inferredType,
        display_name: inferredType === "self" ? "Note to Self" : "Agent Approvals",
        group_id: inferredType === "group" ? approvalsChatId.slice(6) : null,
        default_policy: "ignored",
      });
    }

    this.db.insertMessage({
      chat_id: approvalsChatId,
      signal_timestamp: sent.timestamp,
      sender_id: account,
      sender_name: "Hub Agent",
      is_from_self: true,
      is_hub_sent: true,
      body: prepared.displayMessage,
      quote_timestamp: prepared.quoteTimestamp ?? null,
      quote_author: prepared.quoteAuthor ?? null,
      mentions_json:
        prepared.archivedMentions.length > 0
          ? JSON.stringify(prepared.archivedMentions)
          : null,
      attachments_json:
        attSummaries.length > 0 ? JSON.stringify(attSummaries) : null,
      raw_type: "hubSent",
    });

    return {
      ok: true,
      chatId: approvalsChatId,
      timestamp: sent.timestamp,
      attachmentCount: attRecords.length,
      ...(prepared.resolvedMentions.length > 0
        ? { resolvedMentions: prepared.resolvedMentions }
        : {}),
      ...(prepared.mentionWarnings.length > 0
        ? { mentionWarnings: prepared.mentionWarnings }
        : {}),
    };
  }

  async postApprovalsGuide(opts?: {
    force?: boolean;
    pin?: boolean;
  }): Promise<{
    sent: boolean;
    pinned: boolean;
    alreadySent?: boolean;
    timestamp?: number;
    pinMethod?: string;
    pinError?: string;
  }> {
    const approvalsChatId = this.db.getSetting("approvals_chat_id");
    if (!approvalsChatId) {
      throw new Error(
        "No approvals_chat_id configured. Set it in /admin -> Setup & QR Link first."
      );
    }

    if (!opts?.force && this.db.getSetting("approvals_guide_chat_id") === approvalsChatId) {
      return { sent: false, pinned: false, alreadySent: true };
    }

    const account = (await this.signalClient.getLinkedAccount()) ?? "me";
    const guideText = buildApprovalsGuideMessage();
    const sent = await this.signalClient.sendMessage({
      chatId: approvalsChatId,
      message: guideText,
    });

    if (!this.db.getChat(approvalsChatId)) {
      const inferredType = approvalsChatId.startsWith("group:")
        ? "group"
        : approvalsChatId.startsWith("self:")
          ? "self"
          : "dm";
      this.db.upsertChat({
        id: approvalsChatId,
        chat_type: inferredType,
        display_name: inferredType === "self" ? "Note to Self" : "Agent Approvals",
        group_id: inferredType === "group" ? approvalsChatId.slice(6) : null,
        default_policy: "ignored",
      });
    }

    this.db.insertMessage({
      chat_id: approvalsChatId,
      signal_timestamp: sent.timestamp,
      sender_id: account,
      sender_name: "Hub Agent",
      is_from_self: true,
      is_hub_sent: true,
      body: guideText,
      raw_type: "hubSent",
    });

    this.db.setSetting("approvals_guide_chat_id", approvalsChatId);
    this.db.setSetting("approvals_guide_timestamp", String(sent.timestamp));

    let pinned = false;
    let pinMethod: string | undefined;
    let pinError: string | undefined;
    if (opts?.pin !== false) {
      const ownUuid = this.db.getSetting("signal_uuid");
      const pinRes = await this.signalClient.pinMessage({
        chatId: approvalsChatId,
        targetAuthor: ownUuid || account,
        targetTimestamp: sent.timestamp,
        pinDuration: -1,
      });
      pinned = pinRes.pinned;
      pinMethod = pinRes.method;
      pinError = pinRes.error;
    }

    return {
      sent: true,
      pinned,
      timestamp: sent.timestamp,
      ...(pinMethod ? { pinMethod } : {}),
      ...(pinError ? { pinError } : {}),
    };
  }

  private async notifyDraftUpdated(
    draft: DraftRecord,
    chat: ChatRecord,
    attachments: AttachmentSummary[]
  ): Promise<void> {
    await this.emitDraftEvent({
      draftId: draft.id,
      chatId: draft.chat_id,
      chatName: chat.display_name,
      status: draft.status,
      body: draft.body,
      attachments,
      createdBy: draft.created_by,
      reason: draft.reason,
      sentSignalTimestamp: draft.sent_signal_timestamp,
    }).catch((err) => {
      console.warn("[drafts] Failed emitting draft event:", err);
    });
  }

  getPolicyDescription(policy: ChatPolicy): string {
    switch (policy) {
      case "ignored":
        return "Messages are not stored or exposed to agents";
      case "read_only":
        return "Agents can read & trigger on messages, cannot draft or send";
      case "draft_only":
        return "Agents can read & create pending drafts, requires approval to send";
      case "auto_send":
        return "Agents can send messages directly without draft approval";
    }
  }
}
