import { randomUUID } from "node:crypto";
import { ChatType, HubDatabase } from "../db/database.js";
import { AttachmentService, AttachmentSummary } from "../services/attachments.js";
import { buildApprovalsGuideMessage } from "../services/drafts.js";
import { SignalCliClient } from "./client.js";

export type StoredOrFailedAttachment =
  | AttachmentSummary
  | {
      signalAttachmentId: string;
      filename: string;
      contentType: string;
      sizeBytes?: number;
      error: string;
    };

export interface NormalizedSignalMessage {
  eventId: string;
  chatId: string;
  chatType: ChatType;
  chatName: string;
  policy: string;
  signalTimestamp: number;
  senderId: string;
  senderName: string;
  isFromSelf: boolean;
  body: string;
  quoteTimestamp: number | null;
  quoteAuthor: string | null;
  mentions: unknown[];
  attachments: StoredOrFailedAttachment[];
}

export interface NormalizedSignalReaction {
  eventId: string;
  chatId: string;
  chatType: ChatType;
  chatName: string;
  signalTimestamp: number;
  senderId: string;
  senderName: string;
  isFromSelf: boolean;
  emoji: string;
  targetAuthor: string;
  targetTimestamp: number;
  remove: boolean;
}

export interface NormalizedApprovalsMessage {
  eventId: string;
  chatId: string;
  chatName: string;
  signalTimestamp: number;
  senderId: string;
  senderName: string;
  isTrustedOwnerCommand: true;
  body: string;
  quoteTimestamp: number | null;
  attachments: StoredOrFailedAttachment[];
  referencedDraft: {
    id: string;
    chatId: string;
    chatName: string;
    body: string;
    status: string;
    attachments: AttachmentSummary[];
  } | null;
  pendingDrafts: Array<{
    id: string;
    chatId: string;
    chatName: string;
    body: string;
    attachmentCount: number;
  }>;
  recentApprovalsAttachments: AttachmentSummary[];
}

export interface DraftApprovalHandler {
  approveAndSendDraft(
    draftId: string,
    actor: string
  ): Promise<{ ok: boolean; error?: string; sentTimestamp?: number }>;
  discardDraft(draftId: string, actor: string): Promise<{ ok: boolean; error?: string }>;
  updateDraftBody(
    draftId: string,
    body: string
  ): Promise<{ ok: boolean; error?: string }>;
}

export interface IngestorDispatcher {
  onMessage(msg: NormalizedSignalMessage): Promise<void>;
  onReaction(reaction: NormalizedSignalReaction): Promise<void>;
  onApprovalsMessage(
    approvalsMsg: NormalizedApprovalsMessage,
    ruleMessage: NormalizedSignalMessage,
    alsoEmitMessageReceived: boolean
  ): Promise<void>;
}

interface RawReaction {
  emoji?: string;
  targetAuthor?: string;
  targetAuthorNumber?: string;
  targetAuthorUuid?: string;
  targetSentTimestamp?: number;
  isRemove?: boolean;
}

interface RawQuote {
  id?: number;
  timestamp?: number;
  author?: string;
  authorNumber?: string;
  authorUuid?: string;
}

interface RawGroupInfo {
  groupId?: string;
  groupName?: string;
  name?: string;
}

interface RawAttachment {
  id?: string;
  filename?: string;
  contentType?: string;
  size?: number;
  voiceNote?: boolean;
  isVoiceNote?: boolean;
}

interface RawEditMessage {
  targetSentTimestamp?: number;
  dataMessage?: RawMessagePayload;
}

interface RawRemoteDelete {
  timestamp?: number;
  targetSentTimestamp?: number;
}

interface RawAdminDelete {
  targetSentTimestamp?: number;
  targetAuthor?: string;
  targetAuthorNumber?: string;
  targetAuthorUuid?: string;
}

interface RawPollCreate {
  question?: string;
  options?: string[];
  allowMultiple?: boolean;
}

interface RawPollVote {
  author?: string;
  authorNumber?: string;
  authorUuid?: string;
  targetSentTimestamp?: number;
  optionIndexes?: number[];
  voteCount?: number;
}

interface RawPollTerminate {
  targetSentTimestamp?: number;
}

interface RawPinMessage {
  targetAuthor?: string;
  targetAuthorNumber?: string;
  targetAuthorUuid?: string;
  targetSentTimestamp?: number;
  pinDurationSeconds?: number;
}

interface RawMessagePayload {
  timestamp?: number;
  message?: string | null;
  groupInfo?: RawGroupInfo;
  quote?: RawQuote;
  mentions?: unknown[];
  attachments?: unknown[];
  reaction?: RawReaction;
  destination?: string;
  destinationNumber?: string;
  destinationUuid?: string;
  editMessage?: RawEditMessage;
  remoteDelete?: RawRemoteDelete;
  adminDelete?: RawAdminDelete;
  pollCreate?: RawPollCreate;
  pollVote?: RawPollVote;
  pollTerminate?: RawPollTerminate;
  pinMessage?: RawPinMessage;
  unpinMessage?: RawPinMessage;
  previews?: unknown[];
  textStyles?: unknown[];
  sticker?: Record<string, unknown>;
  contacts?: unknown[];
  expiresInSeconds?: number;
  viewOnce?: boolean;
}

interface RawReadMessage {
  sender?: string;
  senderNumber?: string;
  senderUuid?: string;
  timestamp?: number;
}

interface RawReceiptMessage {
  when?: number;
  isDelivery?: boolean;
  isRead?: boolean;
  isViewed?: boolean;
  timestamps?: number[];
}

interface RawEnvelope {
  source?: string;
  sourceNumber?: string;
  sourceUuid?: string;
  sourceName?: string;
  timestamp?: number;
  dataMessage?: RawMessagePayload;
  editMessage?: RawEditMessage;
  receiptMessage?: RawReceiptMessage;
  syncMessage?: {
    sentMessage?: RawMessagePayload;
    reaction?: RawReaction;
    readMessages?: RawReadMessage[];
  };
}

const APPROVE_EMOJIS = ["👍", "✅", "❤️", "🚀"];
const REJECT_EMOJIS = ["❌", "👎", "🚫"];

export class SignalIngestor {
  private running = false;
  private abortController: AbortController | null = null;
  private loopPromise: Promise<void> | null = null;
  private lastEventId: string | null = null;
  private reconnectSignalResolve: (() => void) | null = null;

  constructor(
    private readonly signalCliUrl: string,
    private readonly db: HubDatabase,
    private readonly signalClient: SignalCliClient,
    private readonly attachmentService: AttachmentService,
    private readonly draftHandler: DraftApprovalHandler,
    private readonly dispatcher: IngestorDispatcher,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loopPromise = this.runLoop();
  }

  async stop(): Promise<void> {
    this.running = false;
    this.abortController?.abort();
    this.reconnectSignalResolve?.();
    if (this.loopPromise) {
      await this.loopPromise.catch(() => {});
      this.loopPromise = null;
    }
  }

  reconnect(): void {
    this.abortController?.abort();
    this.reconnectSignalResolve?.();
  }

  private async runLoop(): Promise<void> {
    let backoffMs = 1000;
    while (this.running) {
      try {
        const account = await this.signalClient.getLinkedAccount();
        if (!this.running) break;
        if (!account) {
          await this.sleepOrWake(3000);
          continue;
        }
        await this.consumeSseStream();
        backoffMs = 1000;
        if (this.running) await this.sleepOrWake(backoffMs);
      } catch (err) {
        if (!this.running) break;
        console.warn("[signal-ingestor] SSE disconnected, retrying:", (err as Error).message);
        await this.sleepOrWake(backoffMs);
        backoffMs = Math.min(backoffMs * 2, 30000);
      }
    }
  }

  private sleepOrWake(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.reconnectSignalResolve = null;
        resolve();
      }, ms);
      this.reconnectSignalResolve = () => {
        clearTimeout(timer);
        this.reconnectSignalResolve = null;
        resolve();
      };
    });
  }

  private async consumeSseStream(): Promise<void> {
    this.abortController = new AbortController();
    const headers: Record<string, string> = {
      accept: "text/event-stream",
    };
    if (this.lastEventId) {
      headers["last-event-id"] = this.lastEventId;
    }

    const res = await this.fetchImpl(`${this.signalCliUrl}/api/v1/events`, {
      method: "GET",
      headers,
      signal: this.abortController.signal,
    });

    if (!res.ok || !res.body) {
      throw new Error(`SSE HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let currentId: string | null = null;
    let dataLines: string[] = [];

    const dispatchBuffer = async () => {
      if (dataLines.length === 0) return;
      const rawData = dataLines.join("\n");
      if (currentId) {
        this.lastEventId = currentId;
      }
      dataLines = [];
      currentId = null;

      const trimmed = rawData.trim();
      if (!trimmed) return;
      try {
        const payload = JSON.parse(trimmed) as unknown;
        await this.ingestEnvelope(payload);
      } catch (err) {
        console.warn("[signal-ingestor] Failed to process SSE payload:", err);
      }
    };

    while (this.running) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let nlIndex: number;
      while ((nlIndex = buffer.indexOf("\n")) !== -1) {
        let line = buffer.slice(0, nlIndex);
        buffer = buffer.slice(nlIndex + 1);
        if (line.endsWith("\r")) {
          line = line.slice(0, -1);
        }

        if (line === "") {
          await dispatchBuffer();
        } else if (line.startsWith(":")) {
          // SSE comment / heartbeat
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).replace(/^ /, ""));
        } else if (line.startsWith("id:")) {
          currentId = line.slice(3).trim();
        }
      }
    }
  }

  private async persistSignalAttachments(
    rawAttachments: unknown[],
    chatId: string,
    source: "signal_incoming" | "approvals_upload",
    messageId: string,
    caption: string,
    createdBy: string
  ): Promise<StoredOrFailedAttachment[]> {
    const stored: StoredOrFailedAttachment[] = [];
    for (const item of rawAttachments) {
      if (!item || typeof item !== "object") continue;
      const raw = item as RawAttachment;
      if (!raw.id) continue;
      const contentType = raw.contentType ?? "application/octet-stream";
      const filename = raw.filename ?? raw.id;
      try {
        const buf = await this.signalClient.getAttachment({
          chatId,
          attachmentId: raw.id,
        });
        const summary = this.attachmentService.saveBuffer({
          buffer: buf,
          filename,
          contentType,
          source,
          chatId,
          messageId,
          signalAttachmentId: raw.id,
          caption: caption.trim() || null,
          createdBy,
        });
        stored.push(summary);
      } catch (err) {
        console.warn(
          `[signal-ingestor] Failed downloading attachment ${raw.id}:`,
          (err as Error).message
        );
        stored.push({
          signalAttachmentId: raw.id,
          filename,
          contentType,
          sizeBytes: raw.size,
          error: (err as Error).message,
        });
      }
    }
    return stored;
  }

  async ingestEnvelope(raw: unknown): Promise<{ handled: boolean; reason?: string }> {
    if (!raw || typeof raw !== "object") {
      return { handled: false, reason: "invalid_payload" };
    }

    const obj = raw as Record<string, unknown>;
    const root =
      (obj.params as { result?: Record<string, unknown> } | undefined)?.result ??
      (obj.result as Record<string, unknown> | undefined) ??
      obj;

    const envelope = (root.envelope ?? root) as RawEnvelope;
    if (!envelope || typeof envelope !== "object") {
      return { handled: false, reason: "missing_envelope" };
    }

    const account =
      (typeof root.account === "string" ? root.account : null) ??
      this.db.getSetting("signal_account");
    const ownUuid = this.db.getSetting("signal_uuid");

    // Handle read receipts (envelope.receiptMessage or syncMessage.readMessages)
    if (envelope.receiptMessage && (envelope.receiptMessage.isRead || envelope.receiptMessage.isViewed)) {
      const timestamps = Array.isArray(envelope.receiptMessage.timestamps)
        ? envelope.receiptMessage.timestamps.filter((t): t is number => typeof t === "number")
        : [];
      const receiptSender =
        envelope.sourceNumber || envelope.sourceUuid || envelope.source || "";
      if (timestamps.length > 0 && receiptSender) {
        const dmChat =
          this.db.getChat(`dm:${receiptSender}`) ??
          this.db.findChatByIdentifier(receiptSender);
        if (dmChat && this.db.isChatReadable(dmChat.id)) {
          this.db.markMessagesRead(dmChat.id, timestamps);
        }
      }
      return { handled: true, reason: "receipt_ingested" };
    }

    if (
      envelope.syncMessage?.readMessages &&
      Array.isArray(envelope.syncMessage.readMessages) &&
      envelope.syncMessage.readMessages.length > 0 &&
      !envelope.syncMessage.sentMessage
    ) {
      const entries = envelope.syncMessage.readMessages
        .map((r) => ({
          sender: r.senderNumber || r.senderUuid || r.sender || "",
          timestamp: typeof r.timestamp === "number" ? r.timestamp : NaN,
        }))
        .filter((e) => Boolean(e.sender) && Number.isFinite(e.timestamp));
      if (entries.length > 0) {
        this.db.markMessagesReadBySenderTimestamps(entries);
      }
      return { handled: true, reason: "read_sync_ingested" };
    }

    let isFromSelf = false;
    let msgPayload: RawMessagePayload | undefined;
    let rawType = "dataMessage";
    let editTargetTimestamp: number | null = null;

    if (envelope.editMessage?.dataMessage) {
      msgPayload = envelope.editMessage.dataMessage;
      editTargetTimestamp = envelope.editMessage.targetSentTimestamp ?? null;
      rawType = "editMessage";
      isFromSelf = false;
    } else if (envelope.dataMessage) {
      msgPayload = envelope.dataMessage;
      rawType = "dataMessage";
      isFromSelf = false;
    } else if (envelope.syncMessage?.sentMessage) {
      const sent = envelope.syncMessage.sentMessage;
      if (sent.editMessage?.dataMessage) {
        msgPayload = {
          ...sent.editMessage.dataMessage,
          groupInfo: sent.editMessage.dataMessage.groupInfo ?? sent.groupInfo,
          destination: sent.destination,
          destinationNumber: sent.destinationNumber,
          destinationUuid: sent.destinationUuid,
        };
        editTargetTimestamp = sent.editMessage.targetSentTimestamp ?? null;
        rawType = "syncMessage.editMessage";
      } else {
        msgPayload = sent;
        rawType = "syncMessage.sentMessage";
      }
      isFromSelf = true;
    } else {
      return { handled: false, reason: "non_message_envelope" };
    }

    const ts = msgPayload.timestamp ?? envelope.timestamp ?? Date.now();

    // Critical echo-loop protection for Hub-originated sends
    if (isFromSelf && this.db.isHubSentTimestamp(ts)) {
      return { handled: false, reason: "hub_sent_echo" };
    }

    const senderId =
      envelope.sourceNumber ||
      envelope.sourceUuid ||
      envelope.source ||
      account ||
      "unknown";

    if (!isFromSelf && senderId !== "unknown" && (envelope.sourceNumber || envelope.sourceUuid)) {
      this.db.upsertContact({
        phone_number: envelope.sourceNumber ?? null,
        uuid: envelope.sourceUuid ?? null,
        display_name: envelope.sourceName?.trim() || senderId,
        profile_full_name: envelope.sourceName?.trim() || null,
        replaceProfileFields: false,
      });
    }

    const senderContact = !isFromSelf
      ? this.db.findContactByPhoneOrUuid(senderId)
      : null;
    const senderName = isFromSelf
      ? "Me"
      : senderContact?.display_name || envelope.sourceName?.trim() || senderId;

    let chatId: string;
    let chatType: ChatType;
    let displayName: string;
    let phoneNumber: string | null = null;
    let uuid: string | null = null;
    let groupId: string | null = null;

    if (msgPayload.groupInfo?.groupId) {
      groupId = msgPayload.groupInfo.groupId;
      chatId = `group:${groupId}`;
      chatType = "group";
      const existingGroup = this.db.getChat(chatId);
      displayName =
        msgPayload.groupInfo.groupName ||
        msgPayload.groupInfo.name ||
        existingGroup?.display_name ||
        groupId;
    } else if (isFromSelf) {
      const dest =
        msgPayload.destinationNumber ||
        msgPayload.destinationUuid ||
        msgPayload.destination ||
        account ||
        senderId;
      const isSelfChat =
        !dest ||
        (account !== null && dest === account) ||
        (ownUuid !== null && dest === ownUuid) ||
        dest === envelope.sourceNumber ||
        dest === envelope.sourceUuid;

      if (isSelfChat) {
        const selfId = account || senderId;
        chatId = `self:${selfId}`;
        chatType = "self";
        displayName = "Note to Self";
        phoneNumber = selfId.startsWith("+") ? selfId : null;
      } else {
        const existingDest =
          (msgPayload.destinationNumber
            ? this.db.getChat(`dm:${msgPayload.destinationNumber}`)
            : null) ??
          (msgPayload.destinationUuid
            ? this.db.getChat(`dm:${msgPayload.destinationUuid}`)
            : null) ??
          this.db.findChatByIdentifier(dest);
        const destContact = this.db.findContactByPhoneOrUuid(dest);
        chatId = existingDest?.id ?? `dm:${dest}`;
        chatType = "dm";
        displayName =
          destContact?.display_name ?? existingDest?.display_name ?? dest;
        phoneNumber = msgPayload.destinationNumber ?? destContact?.phone_number ?? null;
        uuid = msgPayload.destinationUuid ?? destContact?.uuid ?? null;
      }
    } else {
      const existingDm =
        (envelope.sourceNumber
          ? this.db.getChat(`dm:${envelope.sourceNumber}`)
          : null) ??
        (envelope.sourceUuid
          ? this.db.getChat(`dm:${envelope.sourceUuid}`)
          : null) ??
        this.db.findChatByIdentifier(senderId);
      chatId = existingDm?.id ?? `dm:${senderId}`;
      chatType = "dm";
      displayName =
        senderContact?.display_name ||
        existingDm?.display_name ||
        envelope.sourceName?.trim() ||
        senderId;
      phoneNumber = envelope.sourceNumber ?? senderContact?.phone_number ?? null;
      uuid = envelope.sourceUuid ?? senderContact?.uuid ?? null;
    }

    // Upsert metadata without overriding existing policy (default: ignored)
    const chat = this.db.upsertChat({
      id: chatId,
      chat_type: chatType,
      display_name: displayName,
      phone_number: phoneNumber,
      uuid,
      group_id: groupId,
      last_message_at: ts,
      default_policy: "ignored",
    });

    const body = msgPayload.message ?? "";
    const quoteTs = msgPayload.quote?.id ?? msgPayload.quote?.timestamp ?? null;
    const quoteAuthor =
      msgPayload.quote?.authorNumber ??
      msgPayload.quote?.authorUuid ??
      msgPayload.quote?.author ??
      null;
    const mentions = Array.isArray(msgPayload.mentions) ? msgPayload.mentions : [];
    const rawAttachments = Array.isArray(msgPayload.attachments)
      ? msgPayload.attachments
      : [];
    const reaction = msgPayload.reaction;

    // Approvals chat interceptor runs BEFORE ignored gate for owner commands/reactions/natural language
    const approvalsChatId = this.db.getSetting("approvals_chat_id");
    if (approvalsChatId && chatId === approvalsChatId && isFromSelf) {
      const consumed = await this.handleApprovalsShortcuts({
        chatId,
        body,
        reaction,
      });
      if (consumed) {
        return { handled: true, reason: "approvals_action" };
      }

      if (!body && rawAttachments.length === 0 && !quoteTs) {
        return { handled: false, reason: "empty_message" };
      }
      if (reaction && !body && rawAttachments.length === 0) {
        return { handled: false, reason: "unmatched_approvals_reaction" };
      }

      const msgId = `msg_${randomUUID()}`;
      const stored = this.db.insertMessage({
        id: msgId,
        chat_id: chat.id,
        signal_timestamp: ts,
        sender_id: senderId,
        sender_name: senderName,
        is_from_self: true,
        is_hub_sent: false,
        body,
        quote_timestamp: quoteTs,
        quote_author: quoteAuthor,
        mentions_json: mentions.length > 0 ? JSON.stringify(mentions) : null,
        attachments_json: null,
        raw_type: rawType,
      });

      const savedAttachments = await this.persistSignalAttachments(
        rawAttachments,
        chat.id,
        "approvals_upload",
        stored.id,
        body,
        senderId
      );
      if (savedAttachments.length > 0) {
        this.db.updateMessageAttachments(stored.id, JSON.stringify(savedAttachments));
      }

      let refDraft = quoteTs ? this.db.findDraftByApprovalTimestamp(quoteTs) : null;
      if (!refDraft) {
        const draftIdMatch = body.match(/\b(drf_[a-f0-9]{8})\b/i);
        if (draftIdMatch) {
          refDraft = this.db.getDraft(draftIdMatch[1]);
        }
      }

      const pendingDrafts = this.db
        .listDrafts({ status: "pending", limit: 10 })
        .map((d) => ({
          id: d.id,
          chatId: d.chat_id,
          chatName: this.db.getChat(d.chat_id)?.display_name ?? d.chat_id,
          body: d.body,
          attachmentCount: this.attachmentService.resolveDraftAttachmentSummaries(
            d.attachments_json
          ).length,
        }));

      const recentApprovalsAttachments = this.db
        .listAttachments({ source: "approvals_upload", limit: 10 })
        .map((a) => this.attachmentService.formatSummary(a));

      const approvalsEvent: NormalizedApprovalsMessage = {
        eventId: `evt_apr_${stored.id}`,
        chatId: chat.id,
        chatName: chat.display_name,
        signalTimestamp: ts,
        senderId,
        senderName,
        isTrustedOwnerCommand: true,
        body,
        quoteTimestamp: quoteTs,
        attachments: savedAttachments,
        referencedDraft: refDraft
          ? {
              id: refDraft.id,
              chatId: refDraft.chat_id,
              chatName:
                this.db.getChat(refDraft.chat_id)?.display_name ?? refDraft.chat_id,
              body: refDraft.body,
              status: refDraft.status,
              attachments: this.attachmentService.resolveDraftAttachmentSummaries(
                refDraft.attachments_json
              ),
            }
          : null,
        pendingDrafts,
        recentApprovalsAttachments,
      };

      const ruleMsg: NormalizedSignalMessage = {
        eventId: `evt_msg_${stored.id}`,
        chatId: chat.id,
        chatType: chat.chat_type,
        chatName: chat.display_name,
        policy: chat.policy,
        signalTimestamp: ts,
        senderId,
        senderName,
        isFromSelf: true,
        body,
        quoteTimestamp: quoteTs,
        quoteAuthor,
        mentions,
        attachments: savedAttachments,
      };

      await this.dispatcher.onApprovalsMessage(
        approvalsEvent,
        ruleMsg,
        chat.policy !== "ignored"
      );
      return { handled: true, reason: "approvals_message" };
    }

    // Strict default-deny privacy gate
    if (chat.policy === "ignored") {
      return { handled: false, reason: "chat_ignored" };
    }

    // Handle incoming message edits
    if (editTargetTimestamp !== null) {
      const editExtras: Record<string, unknown> = {
        edit_timestamp: ts,
        edited_by: senderId,
      };
      if (Array.isArray(msgPayload.textStyles) && msgPayload.textStyles.length > 0) {
        editExtras.text_styles = msgPayload.textStyles;
      }
      const updated = this.db.updateMessageBodyAndExtras(
        chat.id,
        editTargetTimestamp,
        body,
        editExtras
      );
      if (updated) {
        return { handled: true, reason: "message_edited" };
      }
      // If original message was not in local DB, fall through and archive the edited text
    }

    // Handle remote delete (unsend) without erasing local audit body
    if (msgPayload.remoteDelete) {
      const targetTs =
        msgPayload.remoteDelete.targetSentTimestamp ?? msgPayload.remoteDelete.timestamp;
      if (targetTs) {
        this.db.mergeMessageExtras(chat.id, targetTs, {
          remote_deleted: true,
          remote_deleted_at: ts,
          remote_deleted_by: senderId,
        });
      }
      return { handled: true, reason: "remote_delete_ingested" };
    }

    // Handle group admin delete
    if (msgPayload.adminDelete) {
      const targetTs = msgPayload.adminDelete.targetSentTimestamp;
      if (targetTs) {
        this.db.mergeMessageExtras(chat.id, targetTs, {
          admin_deleted: true,
          admin_deleted_at: ts,
          admin_deleted_by: senderId,
          admin_deleted_target_author:
            msgPayload.adminDelete.targetAuthorNumber ||
            msgPayload.adminDelete.targetAuthorUuid ||
            msgPayload.adminDelete.targetAuthor ||
            null,
        });
      }
      return { handled: true, reason: "admin_delete_ingested" };
    }

    // Handle pin / unpin events
    if (msgPayload.pinMessage?.targetSentTimestamp) {
      this.db.mergeMessageExtras(chat.id, msgPayload.pinMessage.targetSentTimestamp, {
        pinned: true,
        pinned_at: ts,
        pinned_by: senderId,
        ...(msgPayload.pinMessage.pinDurationSeconds !== undefined
          ? { pin_duration_seconds: msgPayload.pinMessage.pinDurationSeconds }
          : {}),
      });
      return { handled: true, reason: "pin_ingested" };
    }

    if (msgPayload.unpinMessage?.targetSentTimestamp) {
      this.db.mergeMessageExtras(chat.id, msgPayload.unpinMessage.targetSentTimestamp, {
        pinned: false,
        unpinned_at: ts,
        unpinned_by: senderId,
      });
      return { handled: true, reason: "unpin_ingested" };
    }

    // Handle poll vote & terminate events (update target poll message extras as well)
    if (msgPayload.pollVote?.targetSentTimestamp) {
      const targetPoll = this.db.findMessageByTimestamp(
        chat.id,
        msgPayload.pollVote.targetSentTimestamp
      );
      if (targetPoll) {
        let existingExtras: Record<string, unknown> = {};
        if (targetPoll.extras_json) {
          try {
            existingExtras = JSON.parse(targetPoll.extras_json) as Record<string, unknown>;
          } catch {
            existingExtras = {};
          }
        }
        const votesMap =
          existingExtras.poll_votes &&
          typeof existingExtras.poll_votes === "object" &&
          !Array.isArray(existingExtras.poll_votes)
            ? { ...(existingExtras.poll_votes as Record<string, unknown>) }
            : {};
        votesMap[senderId] = {
          option_indexes: msgPayload.pollVote.optionIndexes ?? [],
          vote_count: msgPayload.pollVote.voteCount ?? 1,
          timestamp: ts,
        };
        this.db.mergeMessageExtras(chat.id, msgPayload.pollVote.targetSentTimestamp, {
          poll_votes: votesMap,
        });
      }
      return { handled: true, reason: "poll_vote_ingested" };
    }

    if (msgPayload.pollTerminate?.targetSentTimestamp) {
      this.db.mergeMessageExtras(chat.id, msgPayload.pollTerminate.targetSentTimestamp, {
        poll_terminated: true,
        poll_terminated_at: ts,
        poll_terminated_by: senderId,
      });
      return { handled: true, reason: "poll_terminate_ingested" };
    }

    if (reaction && reaction.emoji && reaction.targetSentTimestamp) {
      const targetAuthor =
        reaction.targetAuthorNumber ||
        reaction.targetAuthorUuid ||
        reaction.targetAuthor ||
        "";
      const remove = Boolean(reaction.isRemove);
      this.db.appendReactionToMessage(chat.id, reaction.targetSentTimestamp, {
        emoji: reaction.emoji,
        author: senderId,
        remove,
        timestamp: ts,
      });

      const eventPayload: NormalizedSignalReaction = {
        eventId: `evt_rxn_${ts}_${chat.id}`,
        chatId: chat.id,
        chatType: chat.chat_type,
        chatName: chat.display_name,
        signalTimestamp: ts,
        senderId,
        senderName,
        isFromSelf,
        emoji: reaction.emoji,
        targetAuthor,
        targetTimestamp: reaction.targetSentTimestamp,
        remove,
      };
      await this.dispatcher.onReaction(eventPayload);
      return { handled: true, reason: "reaction_ingested" };
    }

    // Collect rich metadata into extras_json so nothing signal-cli reports is lost
    const extras: Record<string, unknown> = {};
    if (msgPayload.pollCreate) {
      extras.poll_create = msgPayload.pollCreate;
    }
    if (Array.isArray(msgPayload.previews) && msgPayload.previews.length > 0) {
      extras.previews = msgPayload.previews;
    }
    if (Array.isArray(msgPayload.textStyles) && msgPayload.textStyles.length > 0) {
      extras.text_styles = msgPayload.textStyles;
    }
    if (msgPayload.sticker && typeof msgPayload.sticker === "object") {
      extras.sticker = msgPayload.sticker;
    }
    if (Array.isArray(msgPayload.contacts) && msgPayload.contacts.length > 0) {
      extras.shared_contacts = msgPayload.contacts;
    }
    if (typeof msgPayload.expiresInSeconds === "number" && msgPayload.expiresInSeconds > 0) {
      extras.expires_in_seconds = msgPayload.expiresInSeconds;
    }
    if (msgPayload.viewOnce) {
      extras.view_once = true;
    }
    const hasVoiceNote = rawAttachments.some((item) => {
      if (!item || typeof item !== "object") return false;
      const att = item as RawAttachment;
      return Boolean(att.voiceNote || att.isVoiceNote);
    });
    if (hasVoiceNote) {
      extras.is_voice_note = true;
    }

    const effectiveBody =
      body ||
      (msgPayload.pollCreate?.question
        ? `[Poll] ${msgPayload.pollCreate.question}`
        : "");
    const hasRichContent = Object.keys(extras).length > 0;

    if (!effectiveBody && rawAttachments.length === 0 && !quoteTs && !hasRichContent) {
      return { handled: false, reason: "empty_message" };
    }

    const stored = this.db.insertMessage({
      chat_id: chat.id,
      signal_timestamp: ts,
      sender_id: senderId,
      sender_name: senderName,
      is_from_self: isFromSelf,
      is_hub_sent: false,
      body: effectiveBody,
      quote_timestamp: quoteTs,
      quote_author: quoteAuthor,
      mentions_json: mentions.length > 0 ? JSON.stringify(mentions) : null,
      attachments_json: null,
      extras_json: hasRichContent ? JSON.stringify(extras) : null,
      raw_type: rawType,
    });

    const savedAttachments = await this.persistSignalAttachments(
      rawAttachments,
      chat.id,
      "signal_incoming",
      stored.id,
      effectiveBody,
      senderId
    );
    if (savedAttachments.length > 0) {
      this.db.updateMessageAttachments(stored.id, JSON.stringify(savedAttachments));
    }

    const normalized: NormalizedSignalMessage = {
      eventId: `evt_msg_${stored.id}`,
      chatId: chat.id,
      chatType: chat.chat_type,
      chatName: chat.display_name,
      policy: chat.policy,
      signalTimestamp: ts,
      senderId,
      senderName,
      isFromSelf,
      body: effectiveBody,
      quoteTimestamp: quoteTs,
      quoteAuthor,
      mentions,
      attachments: savedAttachments,
    };

    await this.dispatcher.onMessage(normalized);
    return { handled: true, reason: "message_ingested" };
  }

  private async handleApprovalsShortcuts(opts: {
    chatId: string;
    body: string;
    reaction?: RawReaction;
  }): Promise<boolean> {
    const safeReply = async (text: string) => {
      try {
        await this.signalClient.sendMessage({ chatId: opts.chatId, message: text });
      } catch (err) {
        console.warn("[approvals] Failed sending confirmation:", err);
      }
    };

    // 1. Reaction on a draft preview message
    if (
      opts.reaction &&
      opts.reaction.emoji &&
      opts.reaction.targetSentTimestamp &&
      !opts.reaction.isRemove
    ) {
      const draft = this.db.findDraftByApprovalTimestamp(
        opts.reaction.targetSentTimestamp
      );
      if (!draft || draft.status !== "pending") return false;
      const emoji = opts.reaction.emoji;
      if (APPROVE_EMOJIS.some((prefix) => emoji.startsWith(prefix))) {
        const res = await this.draftHandler.approveAndSendDraft(
          draft.id,
          "signal-reaction"
        );
        const targetChat =
          this.db.getChat(draft.chat_id)?.display_name ?? draft.chat_id;
        await safeReply(
          res.ok
            ? `Sent draft ${draft.id} to ${targetChat}.`
            : `Failed sending ${draft.id}: ${res.error}`
        );
        return true;
      }
      if (REJECT_EMOJIS.some((prefix) => emoji.startsWith(prefix))) {
        await this.draftHandler.discardDraft(draft.id, "signal-reaction");
        await safeReply(`Discarded draft ${draft.id}.`);
        return true;
      }
      return false;
    }

    // 2. Explicit ! commands (quote-replies & natural language flow to signal.approvals.message!)
    const trimmed = opts.body.trim();
    if (!trimmed.startsWith("!")) return false;

    const sendMatch = trimmed.match(/^!send\s+(\S+)$/i);
    if (sendMatch) {
      const draftId = sendMatch[1];
      const res = await this.draftHandler.approveAndSendDraft(
        draftId,
        "signal-command"
      );
      await safeReply(
        res.ok ? `Sent draft ${draftId}.` : `Could not send ${draftId}: ${res.error}`
      );
      return true;
    }

    const dropMatch = trimmed.match(/^!(?:drop|discard)\s+(\S+)$/i);
    if (dropMatch) {
      const draftId = dropMatch[1];
      const res = await this.draftHandler.discardDraft(draftId, "signal-command");
      await safeReply(
        res.ok
          ? `Discarded draft ${draftId}.`
          : `Could not discard ${draftId}: ${res.error}`
      );
      return true;
    }

    const editMatch = trimmed.match(/^!edit\s+(\S+)\s+([\s\S]+)$/i);
    if (editMatch) {
      const [, draftId, newText] = editMatch;
      const res = await this.draftHandler.updateDraftBody(draftId, newText.trim());
      await safeReply(
        res.ok
          ? `Updated draft ${draftId}. Run !send ${draftId} or react 👍 on its preview to send.`
          : `Could not update ${draftId}: ${res.error}`
      );
      return true;
    }

    if (/^!drafts$/i.test(trimmed)) {
      const pending = this.db.listDrafts({ status: "pending", limit: 10 });
      if (pending.length === 0) {
        await safeReply("No pending drafts.");
      } else {
        const lines = pending.map((d) => {
          const targetChat = this.db.getChat(d.chat_id)?.display_name ?? d.chat_id;
          let attCount = 0;
          if (d.attachments_json) {
            try {
              attCount = (JSON.parse(d.attachments_json) as unknown[]).length;
            } catch {
              attCount = 0;
            }
          }
          const attTag = attCount > 0 ? ` [${attCount} file${attCount > 1 ? "s" : ""}]` : "";
          return `• ${d.id} → ${targetChat}${attTag}: "${d.body.slice(0, 80)}${d.body.length > 80 ? "..." : ""}"`;
        });
        await safeReply(`Pending drafts (${pending.length}):\n${lines.join("\n")}`);
      }
      return true;
    }

    if (/^!(?:files|attachments)$/i.test(trimmed)) {
      const recent = this.db.listAttachments({ limit: 10 });
      if (recent.length === 0) {
        await safeReply("No attachments stored yet.");
      } else {
        const lines = recent.map(
          (a) =>
            `• ${a.id} · ${a.filename} (${Math.max(1, Math.round(a.size_bytes / 1024))} KB, ${a.source})`
        );
        await safeReply(`Recent attachments (${recent.length}):\n${lines.join("\n")}`);
      }
      return true;
    }

    if (/^!(?:help|guide)$/i.test(trimmed)) {
      await safeReply(buildApprovalsGuideMessage());
      return true;
    }

    return false;
  }
}
