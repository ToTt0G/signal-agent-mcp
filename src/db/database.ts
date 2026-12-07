import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_SQL } from "./schema.js";

export type ChatType = "dm" | "group" | "self";
export type ChatPolicy = "ignored" | "read_only" | "draft_only" | "auto_send";
export type DraftStatus = "pending" | "approved" | "sent" | "discarded" | "failed";
export type TargetKind = "t3_webhook" | "claude_routine" | "generic_webhook";
export type RuleDirection = "incoming" | "self" | "both";
export type RuleMatchType = "all" | "prefix" | "keywords" | "regex" | "mentioned_only";

export interface ChatRecord {
  id: string;
  chat_type: ChatType;
  display_name: string;
  phone_number: string | null;
  uuid: string | null;
  group_id: string | null;
  policy: ChatPolicy;
  metadata_json: string | null;
  last_message_at: number | null;
  updated_at: string;
}

export interface MessageRecord {
  id: string;
  chat_id: string;
  signal_timestamp: number;
  sender_id: string;
  sender_name: string;
  is_from_self: number;
  is_hub_sent: number;
  body: string;
  quote_timestamp: number | null;
  quote_author: string | null;
  mentions_json: string | null;
  attachments_json: string | null;
  reactions_json: string | null;
  extras_json: string | null;
  is_read: number;
  raw_type: string;
  created_at: string;
}

export type MessageSearchHit = MessageRecord & {
  chat_display_name: string;
  match_snippet?: string | null;
};

export interface ChatActivityEntry {
  chat_id: string;
  chat_type: ChatType;
  display_name: string;
  policy: ChatPolicy;
  is_approvals_chat: boolean;
  unanswered_count: number;
  unread_count: number;
  total_messages: number;
  last_inbound_at: number | null;
  last_inbound_iso: string | null;
  last_outbound_at: number | null;
  last_outbound_iso: string | null;
  last_message_at: number | null;
  last_message_iso: string | null;
  last_message_sender: string | null;
  last_message_preview: string | null;
}

export type AttachmentSource =
  | "signal_incoming"
  | "approvals_upload"
  | "agent_upload"
  | "admin_upload";

export type AttachmentScope = "all" | "uploaded" | "incoming";
export type AttachmentKind = "all" | "image" | "video" | "audio" | "document";
export type AttachmentSort = "newest" | "oldest" | "largest" | "name";

export interface AttachmentRecord {
  id: string;
  source: AttachmentSource;
  chat_id: string | null;
  message_id: string | null;
  signal_attachment_id: string | null;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  storage_path: string;
  caption: string | null;
  created_by: string;
  created_at: string;
}

export type AttachmentListRow = AttachmentRecord & {
  chat_display_name: string | null;
};

export interface AttachmentStats {
  allCount: number;
  allBytes: number;
  uploadedCount: number;
  incomingCount: number;
  imageCount: number;
  videoCount: number;
  audioCount: number;
  documentCount: number;
}

export interface AttachmentChatFacet {
  chatId: string;
  displayName: string;
  count: number;
}

export interface DraftRecord {
  id: string;
  chat_id: string;
  body: string;
  attachments_json: string | null;
  send_options_json: string | null;
  quote_timestamp: number | null;
  quote_author: string | null;
  reason: string | null;
  created_by: string;
  status: DraftStatus;
  approval_msg_timestamp: number | null;
  sent_signal_timestamp: number | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export type ScheduledMessageStatus =
  | "pending"
  | "sending"
  | "sent"
  | "failed"
  | "cancelled";

export interface ScheduledMessageRecord {
  id: string;
  chat_id: string;
  body: string;
  attachments_json: string | null;
  send_options_json: string | null;
  quote_timestamp: number | null;
  quote_author: string | null;
  draft_id: string | null;
  scheduled_at: string;
  status: ScheduledMessageStatus;
  sent_signal_timestamp: number | null;
  error_message: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface PollVoteRecord {
  chat_id: string;
  poll_author: string;
  poll_timestamp: number;
  vote_count: number;
  last_options_json: string | null;
  updated_at: string;
}

export interface TargetRecord {
  id: string;
  name: string;
  kind: TargetKind;
  url: string;
  secret: string | null;
  header_name: string | null;
  signature_prefix: string | null;
  signature_encoding: string | null;
  enabled: number;
  metadata_json: string | null;
  created_at: string;
  updated_at: string;
}

export interface RuleRecord {
  id: string;
  name: string;
  description: string | null;
  enabled: number;
  target_id: string;
  chat_ids_json: string | null;
  chat_types_json: string | null;
  sender_allowlist_json: string | null;
  sender_blocklist_json: string | null;
  direction: RuleDirection;
  match_type: RuleMatchType;
  match_value: string | null;
  require_attachment: number;
  coalesce_seconds: number;
  cooldown_seconds: number;
  extra_instructions: string | null;
  last_fired_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface McpSubscriptionRecord {
  id: string;
  principal: string;
  event_name: string;
  arguments_json: string;
  canonical_key: string;
  delivery_mode: "webhook" | "poll";
  webhook_url: string | null;
  webhook_secret: string | null;
  cursor: string | null;
  expires_at: string | null;
  last_delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventLogRecord {
  seq: number;
  event_id: string;
  event_name: string;
  chat_id: string | null;
  payload_json: string;
  created_at: string;
}

export type ContactSource = "sync" | "envelope" | "group_member" | "self";
export type GroupMemberRole = "admin" | "member" | "pending" | "requesting" | "banned";
export type EntityType = "contact" | "chat";

export interface ContactRecord {
  id: string;
  phone_number: string | null;
  uuid: string | null;
  username: string | null;
  display_name: string;
  contact_name: string | null;
  given_name: string | null;
  family_name: string | null;
  nickname: string | null;
  nickname_given_name: string | null;
  nickname_family_name: string | null;
  profile_given_name: string | null;
  profile_family_name: string | null;
  profile_full_name: string | null;
  about: string | null;
  about_emoji: string | null;
  signal_note: string | null;
  color: string | null;
  is_blocked: number;
  is_archived: number;
  is_hidden: number;
  is_unregistered: number;
  profile_sharing: number;
  message_expiration_time: number;
  has_avatar: number;
  is_self: number;
  profile_updated_at: number | null;
  raw_json: string | null;
  updated_at: string;
}

export interface GroupMemberRecord {
  chat_id: string;
  member_key: string;
  contact_id: string | null;
  phone_number: string | null;
  uuid: string | null;
  username: string | null;
  role: GroupMemberRole;
  label: string | null;
  label_emoji: string | null;
  updated_at: string;
}

export interface EntityContextRecord {
  entity_type: EntityType;
  entity_id: string;
  aliases_json: string | null;
  relationship: string | null;
  tags_json: string | null;
  preferred_language: string | null;
  tone: string | null;
  notes: string | null;
  updated_by: string;
  updated_at: string;
}

function cleanStr(val: string | null | undefined): string | null {
  if (val === undefined || val === null) return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isRawIdentifier(
  val: string | null | undefined,
  extraIds: Array<string | null | undefined> = []
): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  if (!trimmed) return true;
  for (const id of extraIds) {
    if (!id) continue;
    if (
      trimmed === id ||
      trimmed === `dm:${id}` ||
      trimmed === `group:${id}` ||
      trimmed === `self:${id}`
    ) {
      return true;
    }
  }
  if (/^\+[0-9]{5,}$/.test(trimmed)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    return true;
  }
  if (/^(dm|group|self|uuid|phone|user):/i.test(trimmed)) return true;
  return false;
}

export interface DeliveryLogRecord {
  id: string;
  kind: string;
  destination_id: string;
  event_id: string;
  status: string;
  http_status: number | null;
  error_message: string | null;
  created_at: string;
}

export class HubDatabase {
  public readonly db: DatabaseSync;

  constructor(dataDirOrPath: string, isDirectFilePath = false) {
    const dbPath = isDirectFilePath
      ? dataDirOrPath
      : join(dataDirOrPath, "signal-hub.db");
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(SCHEMA_SQL);
    this.runMigrations();
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.db
      .prepare(`PRAGMA table_info(${table})`)
      .all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  private runMigrations(): void {
    this.ensureColumn("drafts", "attachments_json", "TEXT");
    this.ensureColumn("drafts", "send_options_json", "TEXT");
    this.ensureColumn("messages", "extras_json", "TEXT");
    this.ensureColumn("messages", "is_read", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn("group_members", "label", "TEXT");
    this.ensureColumn("group_members", "label_emoji", "TEXT");

    // Safeguard: if messages exist but FTS5 index is empty, rebuild FTS5 index
    try {
      const msgCnt = (
        this.db.prepare("SELECT COUNT(*) AS cnt FROM messages").get() as { cnt: number }
      ).cnt;
      if (msgCnt > 0) {
        const ftsCnt = (
          this.db.prepare("SELECT COUNT(*) AS cnt FROM messages_fts").get() as {
            cnt: number;
          }
        ).cnt;
        if (ftsCnt === 0) {
          this.db.exec("INSERT INTO messages_fts(messages_fts) VALUES('rebuild')");
        }
      }
    } catch {
      // Non-fatal if FTS5 rebuild is unnecessary
    }
  }

  close(): void {
    this.db.close();
  }

  now(): string {
    return new Date().toISOString();
  }

  // Settings
  getSetting(key: string): string | null {
    const row = this.db
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get(key) as { value: string } | undefined;
    return row ? row.value : null;
  }

  setSetting(key: string, value: string): void {
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(key, value, now);
  }

  deleteSetting(key: string): void {
    this.db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  }

  // Chats
  upsertChat(input: {
    id: string;
    chat_type: ChatType;
    display_name: string;
    phone_number?: string | null;
    uuid?: string | null;
    group_id?: string | null;
    metadata_json?: string | null;
    last_message_at?: number | null;
    default_policy?: ChatPolicy;
  }): ChatRecord {
    const now = this.now();
    const defaultPolicy = input.default_policy ?? "ignored";
    const existing = this.getChat(input.id);

    const incomingName = input.display_name?.trim() || input.id;
    let resolvedDisplayName = incomingName;
    if (existing) {
      const extraIds = [
        input.id,
        input.phone_number,
        input.uuid,
        input.group_id,
        existing.id,
        existing.phone_number,
        existing.uuid,
        existing.group_id,
      ];
      if (
        !isRawIdentifier(existing.display_name, extraIds) &&
        isRawIdentifier(incomingName, extraIds)
      ) {
        resolvedDisplayName = existing.display_name;
      }
    }

    this.db
      .prepare(
        `INSERT INTO chats (id, chat_type, display_name, phone_number, uuid, group_id, policy, metadata_json, last_message_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           chat_type = excluded.chat_type,
           display_name = excluded.display_name,
           phone_number = COALESCE(excluded.phone_number, chats.phone_number),
           uuid = COALESCE(excluded.uuid, chats.uuid),
           group_id = COALESCE(excluded.group_id, chats.group_id),
           metadata_json = COALESCE(excluded.metadata_json, chats.metadata_json),
           last_message_at = COALESCE(
             CASE WHEN excluded.last_message_at IS NOT NULL AND (chats.last_message_at IS NULL OR excluded.last_message_at > chats.last_message_at)
               THEN excluded.last_message_at
               ELSE chats.last_message_at
             END,
             chats.last_message_at
           ),
           updated_at = excluded.updated_at`
      )
      .run(
        input.id,
        input.chat_type,
        resolvedDisplayName,
        input.phone_number ?? null,
        input.uuid ?? null,
        input.group_id ?? null,
        defaultPolicy,
        input.metadata_json ?? null,
        input.last_message_at ?? null,
        now
      );
    return this.getChat(input.id)!;
  }

  getChat(id: string): ChatRecord | null {
    const row = this.db.prepare("SELECT * FROM chats WHERE id = ?").get(id);
    return (row as unknown as ChatRecord) ?? null;
  }

  findChatByIdentifier(identifier: string): ChatRecord | null {
    const byId = this.getChat(identifier);
    if (byId) return byId;

    const clean = identifier.trim();
    const row = this.db
      .prepare(
        `SELECT * FROM chats
         WHERE phone_number = ? OR uuid = ? OR group_id = ? OR LOWER(display_name) = LOWER(?)
         LIMIT 1`
      )
      .get(clean, clean, clean, clean);
    return (row as unknown as ChatRecord) ?? null;
  }

  listChats(filters?: {
    policy?: ChatPolicy;
    chat_type?: ChatType;
    query?: string;
    include_ignored?: boolean;
    include_approvals?: boolean;
  }): ChatRecord[] {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (filters?.policy) {
      clauses.push("policy = ?");
      params.push(filters.policy);
    } else if (filters?.include_ignored === false) {
      if (filters.include_approvals) {
        clauses.push("(policy != 'ignored' OR id = ?)");
        params.push(this.getSetting("approvals_chat_id") ?? "");
      } else {
        clauses.push("policy != 'ignored'");
      }
    }

    if (filters?.chat_type) {
      clauses.push("chat_type = ?");
      params.push(filters.chat_type);
    }

    if (filters?.query && filters.query.trim()) {
      const q = `%${filters.query.trim().toLowerCase()}%`;
      clauses.push(
        "(LOWER(display_name) LIKE ? OR LOWER(COALESCE(phone_number, '')) LIKE ? OR LOWER(id) LIKE ?)"
      );
      params.push(q, q, q);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const sql = `SELECT * FROM chats ${where} ORDER BY COALESCE(last_message_at, 0) DESC, display_name ASC`;
    return this.db.prepare(sql).all(...params) as unknown as ChatRecord[];
  }

  setChatPolicy(id: string, policy: ChatPolicy): ChatRecord | null {
    const existing = this.getChat(id);
    if (!existing) return null;
    this.db
      .prepare("UPDATE chats SET policy = ?, updated_at = ? WHERE id = ?")
      .run(policy, this.now(), id);
    return this.getChat(id);
  }

  // Hub-sent timestamps for echo prevention
  recordHubSentTimestamp(signalTimestamp: number, chatId: string): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO hub_sent_timestamps (signal_timestamp, chat_id, created_at) VALUES (?, ?, ?)`
      )
      .run(signalTimestamp, chatId, this.now());
  }

  isHubSentTimestamp(signalTimestamp: number): boolean {
    const row = this.db
      .prepare("SELECT 1 FROM hub_sent_timestamps WHERE signal_timestamp = ?")
      .get(signalTimestamp);
    return Boolean(row);
  }

  // Messages
  insertMessage(input: {
    id?: string;
    chat_id: string;
    signal_timestamp: number;
    sender_id: string;
    sender_name: string;
    is_from_self: boolean;
    is_hub_sent: boolean;
    body: string;
    quote_timestamp?: number | null;
    quote_author?: string | null;
    mentions_json?: string | null;
    attachments_json?: string | null;
    reactions_json?: string | null;
    extras_json?: string | null;
    is_read?: boolean;
    raw_type: string;
  }): MessageRecord {
    const id = input.id ?? `msg_${randomUUID()}`;
    const now = this.now();
    const isRead =
      input.is_read !== undefined
        ? input.is_read
          ? 1
          : 0
        : input.is_from_self || input.is_hub_sent
          ? 1
          : 0;
    this.db
      .prepare(
        `INSERT INTO messages (
          id, chat_id, signal_timestamp, sender_id, sender_name,
          is_from_self, is_hub_sent, body, quote_timestamp, quote_author,
          mentions_json, attachments_json, reactions_json, extras_json, is_read, raw_type, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.chat_id,
        input.signal_timestamp,
        input.sender_id,
        input.sender_name,
        input.is_from_self ? 1 : 0,
        input.is_hub_sent ? 1 : 0,
        input.body,
        input.quote_timestamp ?? null,
        input.quote_author ?? null,
        input.mentions_json ?? null,
        input.attachments_json ?? null,
        input.reactions_json ?? null,
        input.extras_json ?? null,
        isRead,
        input.raw_type,
        now
      );

    this.db
      .prepare(
        `UPDATE chats SET last_message_at = MAX(COALESCE(last_message_at, 0), ?), updated_at = ? WHERE id = ?`
      )
      .run(input.signal_timestamp, now, input.chat_id);

    return this.getMessage(id)!;
  }

  getMessage(id: string): MessageRecord | null {
    const row = this.db.prepare("SELECT * FROM messages WHERE id = ?").get(id);
    return (row as unknown as MessageRecord) ?? null;
  }

  findMessageByTimestamp(chatId: string, signalTimestamp: number): MessageRecord | null {
    const row = this.db
      .prepare(
        "SELECT * FROM messages WHERE chat_id = ? AND signal_timestamp = ? ORDER BY rowid ASC LIMIT 1"
      )
      .get(chatId, signalTimestamp);
    return (row as unknown as MessageRecord) ?? null;
  }

  private parseExtras(json: string | null | undefined): Record<string, unknown> {
    if (!json) return {};
    try {
      const parsed = JSON.parse(json) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  updateMessageBodyAndExtras(
    chatId: string,
    signalTimestamp: number,
    newBody: string,
    extrasPatch?: Record<string, unknown>,
    mentionsJson?: string | null
  ): MessageRecord | null {
    const existing = this.findMessageByTimestamp(chatId, signalTimestamp);
    if (!existing) return null;
    const prevExtras = this.parseExtras(existing.extras_json);
    const history = Array.isArray(prevExtras.edit_history)
      ? [...(prevExtras.edit_history as Array<Record<string, unknown>>)]
      : [];
    if (existing.body !== newBody) {
      history.push({
        previous_body: existing.body,
        edited_at: this.now(),
      });
    }
    const merged: Record<string, unknown> = {
      ...prevExtras,
      edited: true,
      edit_history: history,
      ...(extrasPatch ?? {}),
    };
    if (mentionsJson !== undefined) {
      this.db
        .prepare("UPDATE messages SET body = ?, extras_json = ?, mentions_json = ? WHERE id = ?")
        .run(newBody, JSON.stringify(merged), mentionsJson, existing.id);
    } else {
      this.db
        .prepare("UPDATE messages SET body = ?, extras_json = ? WHERE id = ?")
        .run(newBody, JSON.stringify(merged), existing.id);
    }
    return this.getMessage(existing.id);
  }

  mergeMessageExtras(
    chatId: string,
    signalTimestamp: number,
    extrasPatch: Record<string, unknown>
  ): MessageRecord | null {
    const existing = this.findMessageByTimestamp(chatId, signalTimestamp);
    if (!existing) return null;
    const prevExtras = this.parseExtras(existing.extras_json);
    const merged = { ...prevExtras, ...extrasPatch };
    this.db
      .prepare("UPDATE messages SET extras_json = ? WHERE id = ?")
      .run(JSON.stringify(merged), existing.id);
    return this.getMessage(existing.id);
  }

  markMessagesRead(chatId: string, timestamps?: number[]): number {
    if (timestamps && timestamps.length > 0) {
      const unique = [...new Set(timestamps.filter((t) => Number.isFinite(t)))];
      if (unique.length === 0) return 0;
      const placeholders = unique.map(() => "?").join(", ");
      const res = this.db
        .prepare(
          `UPDATE messages SET is_read = 1 WHERE chat_id = ? AND signal_timestamp IN (${placeholders})`
        )
        .run(chatId, ...unique);
      return Number(res.changes);
    }
    const res = this.db
      .prepare("UPDATE messages SET is_read = 1 WHERE chat_id = ? AND is_read = 0")
      .run(chatId);
    return Number(res.changes);
  }

  markMessagesReadBySenderTimestamps(
    entries: Array<{ sender: string; timestamp: number }>
  ): number {
    let total = 0;
    const stmt = this.db.prepare(
      `UPDATE messages SET is_read = 1
       WHERE signal_timestamp = ? AND (sender_id = ? OR chat_id = ? OR chat_id = ?)`
    );
    for (const entry of entries) {
      if (!entry.sender || !Number.isFinite(entry.timestamp)) continue;
      const res = stmt.run(
        entry.timestamp,
        entry.sender,
        `dm:${entry.sender}`,
        entry.sender
      );
      total += Number(res.changes);
    }
    return total;
  }

  getChatActivity(opts?: {
    only_unanswered?: boolean;
    only_unread?: boolean;
    limit?: number;
  }): ChatActivityEntry[] {
    const approvalsId = this.getSetting("approvals_chat_id") ?? "";
    const chats = this.db
      .prepare(
        `SELECT * FROM chats
         WHERE policy != 'ignored' OR id = ?
         ORDER BY COALESCE(last_message_at, 0) DESC, display_name ASC`
      )
      .all(approvalsId) as unknown as ChatRecord[];

    const entries: ChatActivityEntry[] = [];
    for (const chat of chats) {
      const stats = this.db
        .prepare(
          `SELECT
            COUNT(*) AS total_messages,
            MAX(CASE WHEN is_from_self = 0 AND is_hub_sent = 0 THEN signal_timestamp ELSE NULL END) AS last_inbound_at,
            MAX(CASE WHEN is_from_self = 1 OR is_hub_sent = 1 THEN signal_timestamp ELSE NULL END) AS last_outbound_at,
            SUM(CASE WHEN is_from_self = 0 AND is_hub_sent = 0 AND is_read = 0 THEN 1 ELSE 0 END) AS unread_count
           FROM messages
           WHERE chat_id = ?`
        )
        .get(chat.id) as {
        total_messages: number;
        last_inbound_at: number | null;
        last_outbound_at: number | null;
        unread_count: number | null;
      };

      const lastOutbound = stats.last_outbound_at ?? 0;
      const unansweredRow = this.db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM messages
           WHERE chat_id = ? AND is_from_self = 0 AND is_hub_sent = 0 AND signal_timestamp > ?`
        )
        .get(chat.id, lastOutbound) as { cnt: number };

      const lastMsg = this.db
        .prepare(
          `SELECT signal_timestamp, sender_name, body FROM messages
           WHERE chat_id = ?
           ORDER BY signal_timestamp DESC, rowid DESC
           LIMIT 1`
        )
        .get(chat.id) as
        | { signal_timestamp: number; sender_name: string; body: string }
        | undefined;

      const unansweredCount = Number(unansweredRow.cnt ?? 0);
      const unreadCount = Number(stats.unread_count ?? 0);

      if (opts?.only_unanswered && unansweredCount === 0) continue;
      if (opts?.only_unread && unreadCount === 0) continue;

      const lastMsgAt = lastMsg?.signal_timestamp ?? chat.last_message_at ?? null;
      entries.push({
        chat_id: chat.id,
        chat_type: chat.chat_type,
        display_name: chat.display_name,
        policy: chat.policy,
        is_approvals_chat: chat.id === approvalsId,
        unanswered_count: unansweredCount,
        unread_count: unreadCount,
        total_messages: Number(stats.total_messages ?? 0),
        last_inbound_at: stats.last_inbound_at ?? null,
        last_inbound_iso: stats.last_inbound_at
          ? new Date(stats.last_inbound_at).toISOString()
          : null,
        last_outbound_at: stats.last_outbound_at ?? null,
        last_outbound_iso: stats.last_outbound_at
          ? new Date(stats.last_outbound_at).toISOString()
          : null,
        last_message_at: lastMsgAt,
        last_message_iso: lastMsgAt ? new Date(lastMsgAt).toISOString() : null,
        last_message_sender: lastMsg?.sender_name ?? null,
        last_message_preview: lastMsg?.body ? lastMsg.body.slice(0, 140) : null,
      });
    }

    entries.sort((a, b) => {
      if (b.unanswered_count !== a.unanswered_count) {
        return b.unanswered_count - a.unanswered_count;
      }
      if (b.unread_count !== a.unread_count) {
        return b.unread_count - a.unread_count;
      }
      return (b.last_message_at ?? 0) - (a.last_message_at ?? 0);
    });

    const limit = Math.min(Math.max(opts?.limit ?? 50, 1), 200);
    return entries.slice(0, limit);
  }

  exportMessages(options: {
    chat_id?: string;
    after_timestamp?: number;
    before_timestamp?: number;
    limit?: number;
    order?: "asc" | "desc";
  }): Array<MessageRecord & { chat_display_name: string; chat_type: ChatType }> {
    const approvalsId = this.getSetting("approvals_chat_id");
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (approvalsId) {
      clauses.push("(c.policy != 'ignored' OR m.chat_id = ?)");
      params.push(approvalsId);
    } else {
      clauses.push("c.policy != 'ignored'");
    }
    if (options.chat_id) {
      clauses.push("m.chat_id = ?");
      params.push(options.chat_id);
    }
    if (options.after_timestamp !== undefined) {
      clauses.push("m.signal_timestamp >= ?");
      params.push(options.after_timestamp);
    }
    if (options.before_timestamp !== undefined) {
      clauses.push("m.signal_timestamp <= ?");
      params.push(options.before_timestamp);
    }

    const dir = options.order === "desc" ? "DESC" : "ASC";
    const limit = Math.min(Math.max(options.limit ?? 1000, 1), 10000);
    params.push(limit);

    const sql = `
      SELECT m.*, c.display_name AS chat_display_name, c.chat_type AS chat_type
      FROM messages m
      JOIN chats c ON c.id = m.chat_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY m.signal_timestamp ${dir}, m.rowid ${dir}
      LIMIT ?
    `;
    return this.db.prepare(sql).all(...params) as unknown as Array<
      MessageRecord & { chat_display_name: string; chat_type: ChatType }
    >;
  }

  pruneMessages(olderThanTimestampMs: number, chatId?: string): number {
    if (chatId) {
      const res = this.db
        .prepare("DELETE FROM messages WHERE chat_id = ? AND signal_timestamp < ?")
        .run(chatId, olderThanTimestampMs);
      return Number(res.changes);
    }
    const res = this.db
      .prepare("DELETE FROM messages WHERE signal_timestamp < ?")
      .run(olderThanTimestampMs);
    return Number(res.changes);
  }

  updateMessageAttachments(id: string, attachmentsJson: string): void {
    this.db
      .prepare("UPDATE messages SET attachments_json = ? WHERE id = ?")
      .run(attachmentsJson, id);
  }

  private buildMessageWhereClause(options: {
    chat_id?: string;
    sender_ids?: string[];
    before_timestamp?: number;
    before_inclusive?: boolean;
    after_timestamp?: number;
    after_inclusive?: boolean;
    has_attachment?: boolean;
    include_ignored?: boolean;
  }): { where: string; params: (string | number)[] } {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (!options.include_ignored) {
      const approvalsId = this.getSetting("approvals_chat_id");
      if (approvalsId) {
        clauses.push("(c.policy != 'ignored' OR m.chat_id = ?)");
        params.push(approvalsId);
      } else {
        clauses.push("c.policy != 'ignored'");
      }
    }
    if (options.chat_id) {
      clauses.push("m.chat_id = ?");
      params.push(options.chat_id);
    }
    if (options.sender_ids && options.sender_ids.length > 0) {
      const cleanIds = [...new Set(options.sender_ids.map((s) => s.trim()).filter(Boolean))];
      if (cleanIds.length > 0) {
        clauses.push(`m.sender_id IN (${cleanIds.map(() => "?").join(", ")})`);
        params.push(...cleanIds);
      }
    }
    if (options.before_timestamp !== undefined) {
      clauses.push(
        options.before_inclusive ? "m.signal_timestamp <= ?" : "m.signal_timestamp < ?"
      );
      params.push(options.before_timestamp);
    }
    if (options.after_timestamp !== undefined) {
      clauses.push(
        options.after_inclusive ? "m.signal_timestamp >= ?" : "m.signal_timestamp > ?"
      );
      params.push(options.after_timestamp);
    }
    if (options.has_attachment === true) {
      clauses.push(
        "(m.attachments_json IS NOT NULL AND m.attachments_json != '' AND m.attachments_json != '[]')"
      );
    } else if (options.has_attachment === false) {
      clauses.push(
        "(m.attachments_json IS NULL OR m.attachments_json = '' OR m.attachments_json = '[]')"
      );
    }

    return {
      where: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
      params,
    };
  }

  getMessages(options: {
    chat_id?: string;
    sender_ids?: string[];
    limit?: number;
    before_timestamp?: number;
    before_inclusive?: boolean;
    after_timestamp?: number;
    after_inclusive?: boolean;
    has_attachment?: boolean;
    order?: "asc" | "desc";
    include_ignored?: boolean;
  }): MessageRecord[] {
    const { where, params } = this.buildMessageWhereClause(options);
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
    const dir = options.order === "asc" ? "ASC" : "DESC";
    params.push(limit);

    const sql = `
      SELECT m.* FROM messages m
      JOIN chats c ON c.id = m.chat_id
      ${where}
      ORDER BY m.signal_timestamp ${dir}, m.rowid ${dir}
      LIMIT ?
    `;
    return this.db.prepare(sql).all(...params) as unknown as MessageRecord[];
  }

  countMessages(options: {
    chat_id?: string;
    sender_ids?: string[];
    before_timestamp?: number;
    before_inclusive?: boolean;
    after_timestamp?: number;
    after_inclusive?: boolean;
    has_attachment?: boolean;
    include_ignored?: boolean;
  }): number {
    const { where, params } = this.buildMessageWhereClause(options);
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM messages m
         JOIN chats c ON c.id = m.chat_id
         ${where}`
      )
      .get(...params) as { cnt: number };
    return Number(row.cnt ?? 0);
  }

  getMessagesAround(
    chatId: string,
    anchorTimestamp: number,
    beforeCount = 10,
    afterCount = 10
  ): MessageRecord[] {
    const beforeLim = Math.min(Math.max(beforeCount, 0), 100);
    const afterLim = Math.min(Math.max(afterCount, 0), 100);

    const older =
      beforeLim > 0
        ? (this.db
            .prepare(
              `SELECT * FROM messages WHERE chat_id = ? AND signal_timestamp < ?
               ORDER BY signal_timestamp DESC, rowid DESC LIMIT ?`
            )
            .all(chatId, anchorTimestamp, beforeLim) as unknown as MessageRecord[])
        : [];
    older.reverse();

    const exact = this.db
      .prepare(
        `SELECT * FROM messages WHERE chat_id = ? AND signal_timestamp = ?
         ORDER BY rowid ASC`
      )
      .all(chatId, anchorTimestamp) as unknown as MessageRecord[];

    const newer =
      afterLim > 0
        ? (this.db
            .prepare(
              `SELECT * FROM messages WHERE chat_id = ? AND signal_timestamp > ?
               ORDER BY signal_timestamp ASC, rowid ASC LIMIT ?`
            )
            .all(chatId, anchorTimestamp, afterLim) as unknown as MessageRecord[])
        : [];

    return [...older, ...exact, ...newer];
  }

  getQuoteThread(
    chatId: string,
    anchor: { messageId?: string; timestamp?: number },
    opts?: { contextBefore?: number; contextAfter?: number }
  ): {
    anchor: MessageRecord;
    root: MessageRecord;
    threadMessages: MessageRecord[];
    surroundingMessages: MessageRecord[];
  } | null {
    let anchorMsg: MessageRecord | null = null;
    if (anchor.messageId) {
      anchorMsg =
        ((this.db
          .prepare("SELECT * FROM messages WHERE chat_id = ? AND id = ? LIMIT 1")
          .get(chatId, anchor.messageId) as unknown as MessageRecord | undefined) ??
          null);
    } else if (anchor.timestamp !== undefined) {
      anchorMsg =
        ((this.db
          .prepare(
            "SELECT * FROM messages WHERE chat_id = ? AND signal_timestamp = ? ORDER BY rowid ASC LIMIT 1"
          )
          .get(chatId, anchor.timestamp) as unknown as MessageRecord | undefined) ??
          null);
    }
    if (!anchorMsg) return null;

    // Walk up quote chain safely to root
    const seenUpIds = new Set<string>([anchorMsg.id]);
    let root = anchorMsg;
    for (let hop = 0; hop < 50; hop++) {
      if (!root.quote_timestamp) break;
      const parent =
        ((this.db
          .prepare(
            "SELECT * FROM messages WHERE chat_id = ? AND signal_timestamp = ? ORDER BY rowid ASC LIMIT 1"
          )
          .get(chatId, root.quote_timestamp) as unknown as MessageRecord | undefined) ??
          null);
      if (!parent || seenUpIds.has(parent.id)) break;
      seenUpIds.add(parent.id);
      root = parent;
    }

    // BFS downward from root for all replies referencing any message in thread
    const visited = new Map<string, MessageRecord>();
    visited.set(root.id, root);
    const queue: MessageRecord[] = [root];
    const childStmt = this.db.prepare(
      "SELECT * FROM messages WHERE chat_id = ? AND quote_timestamp = ? ORDER BY signal_timestamp ASC, rowid ASC"
    );

    while (queue.length > 0 && visited.size < 200) {
      const curr = queue.shift()!;
      const children = childStmt.all(
        chatId,
        curr.signal_timestamp
      ) as unknown as MessageRecord[];
      for (const ch of children) {
        if (!visited.has(ch.id)) {
          visited.set(ch.id, ch);
          queue.push(ch);
          if (visited.size >= 200) break;
        }
      }
    }

    if (!visited.has(anchorMsg.id)) {
      visited.set(anchorMsg.id, anchorMsg);
    }

    const threadMessages = [...visited.values()].sort(
      (a, b) => a.signal_timestamp - b.signal_timestamp
    );

    const surroundingMessages = this.getMessagesAround(
      chatId,
      anchorMsg.signal_timestamp,
      opts?.contextBefore ?? 10,
      opts?.contextAfter ?? 10
    );

    return {
      anchor: anchorMsg,
      root,
      threadMessages,
      surroundingMessages,
    };
  }

  getChatTimeline(
    chatId: string,
    granularity: "day" | "week" | "month" = "day",
    limit = 60
  ): {
    total_messages: number;
    earliest_timestamp: number | null;
    earliest_iso: string | null;
    latest_timestamp: number | null;
    latest_iso: string | null;
    top_participants: Array<{ sender_id: string; sender_name: string; count: number }>;
    buckets: Array<{
      period: string;
      count: number;
      first_timestamp: number;
      first_iso: string;
      last_timestamp: number;
      last_iso: string;
      senders: string[];
      sample_preview: string;
    }>;
  } {
    const rows = this.db
      .prepare(
        `SELECT signal_timestamp, sender_id, sender_name, body
         FROM messages
         WHERE chat_id = ?
         ORDER BY signal_timestamp ASC, rowid ASC`
      )
      .all(chatId) as Array<{
      signal_timestamp: number;
      sender_id: string;
      sender_name: string;
      body: string;
    }>;

    if (rows.length === 0) {
      return {
        total_messages: 0,
        earliest_timestamp: null,
        earliest_iso: null,
        latest_timestamp: null,
        latest_iso: null,
        top_participants: [],
        buckets: [],
      };
    }

    const formatPeriod = (ts: number): string => {
      const d = new Date(ts);
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, "0");
      const day = String(d.getUTCDate()).padStart(2, "0");
      if (granularity === "day") return `${y}-${m}-${day}`;
      if (granularity === "month") return `${y}-${m}`;

      // ISO week in UTC
      const tmp = new Date(Date.UTC(y, d.getUTCMonth(), d.getUTCDate()));
      const dayNum = tmp.getUTCDay() || 7;
      tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
      const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
      const weekNo = Math.ceil(
        ((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7
      );
      return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
    };

    const participantCounts = new Map<
      string,
      { sender_id: string; sender_name: string; count: number }
    >();
    const bucketMap = new Map<
      string,
      {
        period: string;
        count: number;
        first_timestamp: number;
        last_timestamp: number;
        senders: Set<string>;
        sample_preview: string;
      }
    >();

    for (const r of rows) {
      const prevP = participantCounts.get(r.sender_id);
      if (prevP) {
        prevP.count++;
        if (r.sender_name && r.sender_name !== r.sender_id) {
          prevP.sender_name = r.sender_name;
        }
      } else {
        participantCounts.set(r.sender_id, {
          sender_id: r.sender_id,
          sender_name: r.sender_name,
          count: 1,
        });
      }

      const period = formatPeriod(r.signal_timestamp);
      const existing = bucketMap.get(period);
      if (!existing) {
        const snippet = r.body.trim().slice(0, 100);
        bucketMap.set(period, {
          period,
          count: 1,
          first_timestamp: r.signal_timestamp,
          last_timestamp: r.signal_timestamp,
          senders: new Set([r.sender_name || r.sender_id]),
          sample_preview: snippet,
        });
      } else {
        existing.count++;
        existing.last_timestamp = r.signal_timestamp;
        existing.senders.add(r.sender_name || r.sender_id);
        if (!existing.sample_preview && r.body.trim()) {
          existing.sample_preview = r.body.trim().slice(0, 100);
        }
      }
    }

    const lim = Math.min(Math.max(limit, 1), 200);
    const allBuckets = [...bucketMap.values()].slice(-lim).map((b) => ({
      period: b.period,
      count: b.count,
      first_timestamp: b.first_timestamp,
      first_iso: new Date(b.first_timestamp).toISOString(),
      last_timestamp: b.last_timestamp,
      last_iso: new Date(b.last_timestamp).toISOString(),
      senders: [...b.senders].slice(0, 12),
      sample_preview: b.sample_preview,
    }));

    const topParticipants = [...participantCounts.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 20);

    const earliest = rows[0].signal_timestamp;
    const latest = rows[rows.length - 1].signal_timestamp;

    return {
      total_messages: rows.length,
      earliest_timestamp: earliest,
      earliest_iso: new Date(earliest).toISOString(),
      latest_timestamp: latest,
      latest_iso: new Date(latest).toISOString(),
      top_participants: topParticipants,
      buckets: allBuckets,
    };
  }

  bulkSetChatPolicies(fromPolicy: ChatPolicy, toPolicy: ChatPolicy): number {
    const res = this.db
      .prepare("UPDATE chats SET policy = ?, updated_at = ? WHERE policy = ?")
      .run(toPolicy, this.now(), fromPolicy);
    return Number(res.changes);
  }

  importHistoricalMessages(
    records: Array<{
      chat_id: string;
      chat_type?: ChatType;
      chat_display_name?: string;
      phone_number?: string | null;
      uuid?: string | null;
      group_id?: string | null;
      signal_timestamp: number;
      sender_id: string;
      sender_name: string;
      is_from_self: boolean;
      body: string;
      quote_timestamp?: number | null;
      quote_author?: string | null;
      raw_type?: string;
    }>,
    opts?: { defaultPolicyForNewChats?: ChatPolicy; includeMessageIds?: boolean }
  ): {
    importedCount: number;
    skippedDuplicates: number;
    chatsTouched: string[];
    messageIds?: string[];
  } {
    if (records.length === 0) {
      return { importedCount: 0, skippedDuplicates: 0, chatsTouched: [] };
    }

    const now = this.now();
    const defaultPolicy = opts?.defaultPolicyForNewChats ?? "read_only";
    let importedCount = 0;
    let skippedDuplicates = 0;
    const messageIds = opts?.includeMessageIds ? [] as string[] : undefined;
    const chatsMaxTs = new Map<string, number>();

    this.db.exec("BEGIN");
    try {
      const checkDupStmt = this.db.prepare(
        `SELECT id FROM messages
         WHERE chat_id = ? AND signal_timestamp = ? AND sender_id = ? AND body = ?
         LIMIT 1`
      );
      const insertStmt = this.db.prepare(
        `INSERT INTO messages (
          id, chat_id, signal_timestamp, sender_id, sender_name,
          is_from_self, is_hub_sent, body, quote_timestamp, quote_author,
          mentions_json, attachments_json, reactions_json, raw_type, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, NULL, NULL, NULL, ?, ?)`
      );

      for (const r of records) {
        if (!this.getChat(r.chat_id)) {
          const inferredType: ChatType =
            r.chat_type ??
            (r.chat_id.startsWith("group:")
              ? "group"
              : r.chat_id.startsWith("self:")
                ? "self"
                : "dm");
          const inferredGroupId =
            r.group_id ??
            (inferredType === "group" && r.chat_id.startsWith("group:")
              ? r.chat_id.slice(6)
              : null);
          const inferredPhone =
            r.phone_number ??
            (inferredType !== "group" && r.chat_id.includes("+")
              ? r.chat_id.replace(/^(dm|self):/, "")
              : null);

          this.upsertChat({
            id: r.chat_id,
            chat_type: inferredType,
            display_name: r.chat_display_name || r.chat_id,
            phone_number: inferredPhone,
            uuid: r.uuid ?? null,
            group_id: inferredGroupId,
            last_message_at: r.signal_timestamp,
            default_policy: defaultPolicy,
          });
        }

        const exists = checkDupStmt.get(
          r.chat_id,
          r.signal_timestamp,
          r.sender_id,
          r.body
        ) as { id: string } | undefined;
        if (exists) {
          messageIds?.push(exists.id);
          skippedDuplicates++;
          continue;
        }

        const messageId = `msg_${randomUUID()}`;
        insertStmt.run(
          messageId,
          r.chat_id,
          r.signal_timestamp,
          r.sender_id,
          r.sender_name || r.sender_id,
          r.is_from_self ? 1 : 0,
          r.body,
          r.quote_timestamp ?? null,
          r.quote_author ?? null,
          r.raw_type ?? "importedHistory",
          now
        );
        messageIds?.push(messageId);
        importedCount++;
        const prevMax = chatsMaxTs.get(r.chat_id) ?? 0;
        if (r.signal_timestamp > prevMax) {
          chatsMaxTs.set(r.chat_id, r.signal_timestamp);
        }
      }

      const updateChatStmt = this.db.prepare(
        `UPDATE chats SET last_message_at = MAX(COALESCE(last_message_at, 0), ?), updated_at = ? WHERE id = ?`
      );
      for (const [chatId, maxTs] of chatsMaxTs.entries()) {
        updateChatStmt.run(maxTs, now, chatId);
      }

      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    return {
      importedCount,
      skippedDuplicates,
      chatsTouched: [...chatsMaxTs.keys()],
      ...(messageIds ? { messageIds } : {}),
    };
  }

  private buildFtsQuery(rawQuery: string, forcePrefix = false): string {
    return rawQuery
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((rawTerm) => {
        const hasWildcard = rawTerm.endsWith("*") && rawTerm.length > 1;
        const clean = hasWildcard ? rawTerm.slice(0, -1) : rawTerm;
        const escaped = clean.replace(/"/g, '""');
        if (!escaped) return "";
        return hasWildcard || forcePrefix ? `"${escaped}"*` : `"${escaped}"`;
      })
      .filter(Boolean)
      .join(" ");
  }

  searchMessagesPaginated(options: {
    query: string;
    chat_id?: string;
    sender_ids?: string[];
    after_timestamp?: number;
    before_timestamp?: number;
    limit?: number;
    offset?: number;
    sort?: "recent" | "relevance";
  }): {
    results: MessageSearchHit[];
    total_matching: number;
    search_mode: "fts5" | "fts5_prefix" | "like_fallback";
  } {
    const rawQuery = options.query.trim();
    if (!rawQuery) {
      return { results: [], total_matching: 0, search_mode: "fts5" };
    }

    const limit = Math.min(Math.max(options.limit ?? 30, 1), 100);
    const offset = Math.max(options.offset ?? 0, 0);
    const sort = options.sort ?? "recent";
    const approvalsId = this.getSetting("approvals_chat_id");

    const buildFilterClauses = (): { clauses: string[]; params: (string | number)[] } => {
      const clauses: string[] = [];
      const params: (string | number)[] = [];
      if (approvalsId) {
        clauses.push("(c.policy != 'ignored' OR m.chat_id = ?)");
        params.push(approvalsId);
      } else {
        clauses.push("c.policy != 'ignored'");
      }
      if (options.chat_id) {
        clauses.push("m.chat_id = ?");
        params.push(options.chat_id);
      }
      if (options.sender_ids && options.sender_ids.length > 0) {
        const cleanIds = [...new Set(options.sender_ids.map((s) => s.trim()).filter(Boolean))];
        if (cleanIds.length > 0) {
          clauses.push(`m.sender_id IN (${cleanIds.map(() => "?").join(", ")})`);
          params.push(...cleanIds);
        }
      }
      if (options.after_timestamp !== undefined) {
        clauses.push("m.signal_timestamp >= ?");
        params.push(options.after_timestamp);
      }
      if (options.before_timestamp !== undefined) {
        clauses.push("m.signal_timestamp <= ?");
        params.push(options.before_timestamp);
      }
      return { clauses, params };
    };

    const runFts = (ftsExpr: string): { results: MessageSearchHit[]; total_matching: number } => {
      const base = buildFilterClauses();
      const clauses = ["messages_fts MATCH ?", ...base.clauses];
      const baseParams: (string | number)[] = [ftsExpr, ...base.params];

      const countRow = this.db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM messages_fts f
           JOIN messages m ON m.rowid = f.rowid
           JOIN chats c ON c.id = m.chat_id
           WHERE ${clauses.join(" AND ")}`
        )
        .get(...baseParams) as { cnt: number };
      const total = Number(countRow.cnt ?? 0);
      if (total === 0) {
        return { results: [], total_matching: 0 };
      }

      const orderBy =
        sort === "relevance"
          ? "bm25(messages_fts) ASC, m.signal_timestamp DESC"
          : "m.signal_timestamp DESC, m.rowid DESC";

      const sql = `
        SELECT m.*, c.display_name AS chat_display_name,
               snippet(messages_fts, 0, '[', ']', '…', 20) AS match_snippet
        FROM messages_fts f
        JOIN messages m ON m.rowid = f.rowid
        JOIN chats c ON c.id = m.chat_id
        WHERE ${clauses.join(" AND ")}
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?
      `;
      const results = this.db
        .prepare(sql)
        .all(...baseParams, limit, offset) as unknown as MessageSearchHit[];
      return { results, total_matching: total };
    };

    // 1. Primary FTS5 query (respects explicit trailing * wildcards)
    const primaryExpr = this.buildFtsQuery(rawQuery, false);
    if (primaryExpr) {
      try {
        const res = runFts(primaryExpr);
        if (res.total_matching > 0) {
          return { ...res, search_mode: "fts5" };
        }
      } catch {
        // Fall through to prefix / LIKE fallback
      }

      // 2. Prefix FTS5 retry when exact tokens yielded 0 hits
      const prefixExpr = this.buildFtsQuery(rawQuery, true);
      if (prefixExpr && prefixExpr !== primaryExpr) {
        try {
          const res = runFts(prefixExpr);
          if (res.total_matching > 0) {
            return { ...res, search_mode: "fts5_prefix" };
          }
        } catch {
          // Fall through to LIKE fallback
        }
      }
    }

    // 3. Escaped LIKE fallback (matches substrings, URLs, punctuation, attachment filenames)
    const escapedLike = rawQuery.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    const likePattern = `%${escapedLike}%`;
    const base = buildFilterClauses();
    const likeClauses = [
      "(m.body LIKE ? ESCAPE '\\' OR m.sender_name LIKE ? ESCAPE '\\' OR COALESCE(m.attachments_json, '') LIKE ? ESCAPE '\\')",
      ...base.clauses,
    ];
    const likeParams: (string | number)[] = [
      likePattern,
      likePattern,
      likePattern,
      ...base.params,
    ];

    const countRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM messages m
         JOIN chats c ON c.id = m.chat_id
         WHERE ${likeClauses.join(" AND ")}`
      )
      .get(...likeParams) as { cnt: number };
    const total = Number(countRow.cnt ?? 0);
    if (total === 0) {
      return { results: [], total_matching: 0, search_mode: "like_fallback" };
    }

    const rows = this.db
      .prepare(
        `SELECT m.*, c.display_name AS chat_display_name
         FROM messages m
         JOIN chats c ON c.id = m.chat_id
         WHERE ${likeClauses.join(" AND ")}
         ORDER BY m.signal_timestamp DESC, m.rowid DESC
         LIMIT ? OFFSET ?`
      )
      .all(...likeParams, limit, offset) as unknown as MessageSearchHit[];

    const lowerQuery = rawQuery.toLowerCase();
    for (const r of rows) {
      const idx = r.body.toLowerCase().indexOf(lowerQuery);
      if (idx >= 0) {
        const start = Math.max(0, idx - 40);
        const end = Math.min(r.body.length, idx + rawQuery.length + 40);
        const prefix = start > 0 ? "…" : "";
        const suffix = end < r.body.length ? "…" : "";
        r.match_snippet =
          prefix +
          r.body.slice(start, idx) +
          "[" +
          r.body.slice(idx, idx + rawQuery.length) +
          "]" +
          r.body.slice(idx + rawQuery.length, end) +
          suffix;
      } else {
        r.match_snippet = r.body.slice(0, 120);
      }
    }

    return { results: rows, total_matching: total, search_mode: "like_fallback" };
  }

  searchMessages(options: {
    query: string;
    chat_id?: string;
    sender_ids?: string[];
    after_timestamp?: number;
    before_timestamp?: number;
    limit?: number;
    offset?: number;
    sort?: "recent" | "relevance";
  }): MessageSearchHit[] {
    return this.searchMessagesPaginated(options).results;
  }

  getChatMessageCount(chatId: string): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM messages WHERE chat_id = ?")
      .get(chatId) as { cnt: number };
    return Number(row.cnt ?? 0);
  }

  getMessagesBySender(
    senderIds: string[],
    opts?: { limit?: number; excludeChatId?: string }
  ): Array<MessageRecord & { chat_display_name: string }> {
    const cleanIds = [...new Set(senderIds.map((s) => s.trim()).filter(Boolean))];
    if (cleanIds.length === 0) return [];

    const approvalsId = this.getSetting("approvals_chat_id");
    const placeholders = cleanIds.map(() => "?").join(", ");
    const clauses: string[] = [`m.sender_id IN (${placeholders})`];
    const params: (string | number)[] = [...cleanIds];

    if (approvalsId) {
      clauses.push("(c.policy != 'ignored' OR m.chat_id = ?)");
      params.push(approvalsId);
    } else {
      clauses.push("c.policy != 'ignored'");
    }

    if (opts?.excludeChatId) {
      clauses.push("m.chat_id != ?");
      params.push(opts.excludeChatId);
    }

    const limit = Math.min(Math.max(opts?.limit ?? 15, 1), 100);
    params.push(limit);

    const sql = `
      SELECT m.*, c.display_name AS chat_display_name
      FROM messages m
      JOIN chats c ON c.id = m.chat_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY m.signal_timestamp DESC
      LIMIT ?
    `;
    return this.db.prepare(sql).all(...params) as unknown as Array<
      MessageRecord & { chat_display_name: string }
    >;
  }

  appendReactionToMessage(
    chatId: string,
    targetTimestamp: number,
    reaction: { emoji: string; author: string; remove?: boolean; timestamp: number }
  ): void {
    const msg = this.db
      .prepare("SELECT id, reactions_json FROM messages WHERE chat_id = ? AND signal_timestamp = ? LIMIT 1")
      .get(chatId, targetTimestamp) as { id: string; reactions_json: string | null } | undefined;
    if (!msg) return;

    let reactions: Array<{ emoji: string; author: string; timestamp: number }> = [];
    if (msg.reactions_json) {
      try {
        reactions = JSON.parse(msg.reactions_json);
      } catch {
        reactions = [];
      }
    }
    reactions = reactions.filter((r) => r.author !== reaction.author);
    if (!reaction.remove) {
      reactions.push({
        emoji: reaction.emoji,
        author: reaction.author,
        timestamp: reaction.timestamp,
      });
    }
    this.db
      .prepare("UPDATE messages SET reactions_json = ? WHERE id = ?")
      .run(JSON.stringify(reactions), msg.id);
  }

  isChatReadable(chatId: string): boolean {
    const chat = this.getChat(chatId);
    return Boolean(chat && (chat.policy !== "ignored" || chatId === this.getSetting("approvals_chat_id")));
  }

  // Drafts
  createDraft(input: {
    chat_id: string;
    body: string;
    attachments_json?: string | null;
    send_options_json?: string | null;
    quote_timestamp?: number | null;
    quote_author?: string | null;
    reason?: string | null;
    created_by: string;
  }): DraftRecord {
    const id = `drf_${randomUUID().slice(0, 8)}`;
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO drafts (
          id, chat_id, body, attachments_json, send_options_json, quote_timestamp, quote_author, reason, created_by, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      )
      .run(
        id,
        input.chat_id,
        input.body,
        input.attachments_json ?? null,
        input.send_options_json ?? null,
        input.quote_timestamp ?? null,
        input.quote_author ?? null,
        input.reason ?? null,
        input.created_by,
        now,
        now
      );
    return this.getDraft(id)!;
  }

  getDraft(id: string): DraftRecord | null {
    const row = this.db.prepare("SELECT * FROM drafts WHERE id = ?").get(id);
    return (row as unknown as DraftRecord) ?? null;
  }

  findDraftByApprovalTimestamp(ts: number): DraftRecord | null {
    const row = this.db
      .prepare("SELECT * FROM drafts WHERE approval_msg_timestamp = ? LIMIT 1")
      .get(ts);
    return (row as unknown as DraftRecord) ?? null;
  }

  listDrafts(options?: { status?: DraftStatus; chat_id?: string; limit?: number; readable_only?: boolean }): DraftRecord[] {
    const clauses: string[] = [];
    const params: (string | number)[] = [];
    if (options?.status) {
      clauses.push("status = ?");
      params.push(options.status);
    }
    if (options?.chat_id) {
      clauses.push("chat_id = ?");
      params.push(options.chat_id);
    }
    if (options?.readable_only) {
      clauses.push(`chat_id IN (
        SELECT id FROM chats WHERE policy != 'ignored' OR id = ?
      )`);
      params.push(this.getSetting("approvals_chat_id") ?? "");
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
    params.push(limit);
    return this.db
      .prepare(`SELECT * FROM drafts ${where} ORDER BY updated_at DESC LIMIT ?`)
      .all(...params) as unknown as DraftRecord[];
  }

  listDraftsForReview(): DraftRecord[] {
    return this.db.prepare(
      "SELECT * FROM drafts WHERE status IN ('pending', 'failed') ORDER BY updated_at DESC"
    ).all() as unknown as DraftRecord[];
  }

  countDraftsForReview(): number {
    const row = this.db.prepare(
      "SELECT COUNT(*) AS count FROM drafts WHERE status IN ('pending', 'failed')"
    ).get() as { count: number };
    return row.count;
  }

  listDraftHistory(limit: number): DraftRecord[] {
    return this.db.prepare(
      "SELECT * FROM drafts WHERE status NOT IN ('pending', 'failed') ORDER BY updated_at DESC LIMIT ?"
    ).all(limit) as unknown as DraftRecord[];
  }

  updateDraft(
    id: string,
    patch: Partial<{
      body: string;
      attachments_json: string | null;
      send_options_json: string | null;
      status: DraftStatus;
      approval_msg_timestamp: number | null;
      sent_signal_timestamp: number | null;
      error_message: string | null;
      reason: string | null;
    }>
  ): DraftRecord | null {
    const existing = this.getDraft(id);
    if (!existing) return null;
    const now = this.now();
    this.db
      .prepare(
        `UPDATE drafts SET
          body = ?,
          attachments_json = ?,
          send_options_json = ?,
          status = ?,
          approval_msg_timestamp = ?,
          sent_signal_timestamp = ?,
          error_message = ?,
          reason = ?,
          updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.body ?? existing.body,
        patch.attachments_json !== undefined
          ? patch.attachments_json
          : existing.attachments_json,
        patch.send_options_json !== undefined
          ? patch.send_options_json
          : existing.send_options_json,
        patch.status ?? existing.status,
        patch.approval_msg_timestamp !== undefined
          ? patch.approval_msg_timestamp
          : existing.approval_msg_timestamp,
        patch.sent_signal_timestamp !== undefined
          ? patch.sent_signal_timestamp
          : existing.sent_signal_timestamp,
        patch.error_message !== undefined ? patch.error_message : existing.error_message,
        patch.reason !== undefined ? patch.reason : existing.reason,
        now,
        id
      );
    return this.getDraft(id);
  }

  // Attachments
  insertAttachment(input: {
    id?: string;
    source: AttachmentSource;
    chat_id?: string | null;
    message_id?: string | null;
    signal_attachment_id?: string | null;
    filename: string;
    content_type: string;
    size_bytes: number;
    sha256: string;
    storage_path: string;
    caption?: string | null;
    created_by: string;
  }): AttachmentRecord {
    const id = input.id ?? `att_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO attachments (
          id, source, chat_id, message_id, signal_attachment_id,
          filename, content_type, size_bytes, sha256, storage_path,
          caption, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.source,
        input.chat_id ?? null,
        input.message_id ?? null,
        input.signal_attachment_id ?? null,
        input.filename,
        input.content_type,
        input.size_bytes,
        input.sha256,
        input.storage_path,
        input.caption ?? null,
        input.created_by,
        now
      );
    return this.getAttachment(id)!;
  }

  getAttachment(id: string): AttachmentRecord | null {
    const row = this.db.prepare("SELECT * FROM attachments WHERE id = ?").get(id);
    return (row as unknown as AttachmentRecord) ?? null;
  }

  getAttachmentsByIds(ids: string[]): AttachmentRecord[] {
    if (ids.length === 0) return [];
    const results: AttachmentRecord[] = [];
    for (const id of ids) {
      const row = this.getAttachment(id);
      if (row) results.push(row);
    }
    return results;
  }

  listAttachments(filters?: {
    chat_id?: string;
    source?: AttachmentSource;
    message_id?: string;
    query?: string;
    limit?: number;
    readable_only?: boolean;
  }): AttachmentRecord[] {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (filters?.chat_id) {
      clauses.push("chat_id = ?");
      params.push(filters.chat_id);
    }
    if (filters?.source) {
      clauses.push("source = ?");
      params.push(filters.source);
    }
    if (filters?.message_id) {
      clauses.push("message_id = ?");
      params.push(filters.message_id);
    }
    if (filters?.query && filters.query.trim()) {
      const q = `%${filters.query.trim().toLowerCase()}%`;
      clauses.push(
        "(LOWER(filename) LIKE ? OR LOWER(COALESCE(caption, '')) LIKE ? OR LOWER(content_type) LIKE ?)"
      );
      params.push(q, q, q);
    }

    if (filters?.readable_only) {
      clauses.push(`(chat_id IS NULL OR chat_id IN (
        SELECT id FROM chats WHERE policy != 'ignored' OR id = ?
      ))`);
      params.push(this.getSetting("approvals_chat_id") ?? "");
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.min(Math.max(filters?.limit ?? 50, 1), 200);
    params.push(limit);

    return this.db
      .prepare(`SELECT * FROM attachments ${where} ORDER BY created_at DESC LIMIT ?`)
      .all(...params) as unknown as AttachmentRecord[];
  }

  /**
   * Paginated, filterable attachment query with optional library-wide facets.
   */
  queryAttachments(options?: {
    query?: string;
    scope?: AttachmentScope;
    source?: AttachmentSource;
    kind?: AttachmentKind;
    chat_id?: string;
    sort?: AttachmentSort;
    limit?: number;
    offset?: number;
    includeMeta?: boolean;
  }): {
    items: AttachmentListRow[];
    total: number;
    totalBytes: number;
    hasMore: boolean;
    nextOffset: number;
    stats?: AttachmentStats;
    chats?: AttachmentChatFacet[];
  } {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (options?.scope === "uploaded") {
      clauses.push("a.source IN ('admin_upload', 'approvals_upload', 'agent_upload')");
    } else if (options?.scope === "incoming") {
      clauses.push("a.source = 'signal_incoming'");
    }

    if (options?.source) {
      clauses.push("a.source = ?");
      params.push(options.source);
    }

    if (options?.chat_id) {
      clauses.push("a.chat_id = ?");
      params.push(options.chat_id);
    }

    if (options?.kind === "image") {
      clauses.push("LOWER(a.content_type) LIKE 'image/%'");
    } else if (options?.kind === "video") {
      clauses.push("LOWER(a.content_type) LIKE 'video/%'");
    } else if (options?.kind === "audio") {
      clauses.push("LOWER(a.content_type) LIKE 'audio/%'");
    } else if (options?.kind === "document") {
      clauses.push(
        "(LOWER(a.content_type) NOT LIKE 'image/%' AND LOWER(a.content_type) NOT LIKE 'video/%' AND LOWER(a.content_type) NOT LIKE 'audio/%')"
      );
    }

    const trimmedQuery = options?.query?.trim();
    if (trimmedQuery) {
      const escaped = trimmedQuery.toLowerCase().replace(/[\\%_]/g, "\\$&");
      const q = `%${escaped}%`;
      clauses.push(
        "(LOWER(a.filename) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(a.caption, '')) LIKE ? ESCAPE '\\' OR LOWER(a.content_type) LIKE ? ESCAPE '\\' OR LOWER(a.id) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(c.display_name, '')) LIKE ? ESCAPE '\\')"
      );
      params.push(q, q, q, q, q);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const orderBy =
      options?.sort === "oldest"
        ? "a.created_at ASC, a.rowid ASC"
        : options?.sort === "largest"
          ? "a.size_bytes DESC, a.created_at DESC, a.rowid DESC"
          : options?.sort === "name"
            ? "LOWER(a.filename) ASC, a.created_at DESC, a.rowid DESC"
            : "a.created_at DESC, a.rowid DESC";

    const rawLimit = Number.isFinite(options?.limit) ? Math.trunc(options!.limit!) : 48;
    const limit = Math.min(Math.max(rawLimit, 1), 200);
    const rawOffset = Number.isFinite(options?.offset) ? Math.trunc(options!.offset!) : 0;
    const offset = Math.max(rawOffset, 0);

    const countRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(a.size_bytes), 0) AS bytes
         FROM attachments a
         LEFT JOIN chats c ON c.id = a.chat_id
         ${where}`
      )
      .get(...params) as { cnt: number; bytes: number };
    const total = Number(countRow.cnt ?? 0);
    const totalBytes = Number(countRow.bytes ?? 0);

    const items = this.db
      .prepare(
        `SELECT a.*, COALESCE(c.display_name, a.chat_id) AS chat_display_name
         FROM attachments a
         LEFT JOIN chats c ON c.id = a.chat_id
         ${where}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as unknown as AttachmentListRow[];

    const nextOffset = offset + items.length;
    const hasMore = nextOffset < total;

    if (options?.includeMeta === false) {
      return { items, total, totalBytes, hasMore, nextOffset };
    }

    const statsRow = this.db
      .prepare(
        `SELECT
          COUNT(*) AS allCount,
          COALESCE(SUM(size_bytes), 0) AS allBytes,
          COALESCE(SUM(CASE WHEN source IN ('admin_upload', 'approvals_upload', 'agent_upload') THEN 1 ELSE 0 END), 0) AS uploadedCount,
          COALESCE(SUM(CASE WHEN source = 'signal_incoming' THEN 1 ELSE 0 END), 0) AS incomingCount,
          COALESCE(SUM(CASE WHEN LOWER(content_type) LIKE 'image/%' THEN 1 ELSE 0 END), 0) AS imageCount,
          COALESCE(SUM(CASE WHEN LOWER(content_type) LIKE 'video/%' THEN 1 ELSE 0 END), 0) AS videoCount,
          COALESCE(SUM(CASE WHEN LOWER(content_type) LIKE 'audio/%' THEN 1 ELSE 0 END), 0) AS audioCount,
          COALESCE(SUM(CASE WHEN LOWER(content_type) NOT LIKE 'image/%' AND LOWER(content_type) NOT LIKE 'video/%' AND LOWER(content_type) NOT LIKE 'audio/%' THEN 1 ELSE 0 END), 0) AS documentCount
         FROM attachments`
      )
      .get() as Record<string, number>;

    const stats: AttachmentStats = {
      allCount: Number(statsRow.allCount ?? 0),
      allBytes: Number(statsRow.allBytes ?? 0),
      uploadedCount: Number(statsRow.uploadedCount ?? 0),
      incomingCount: Number(statsRow.incomingCount ?? 0),
      imageCount: Number(statsRow.imageCount ?? 0),
      videoCount: Number(statsRow.videoCount ?? 0),
      audioCount: Number(statsRow.audioCount ?? 0),
      documentCount: Number(statsRow.documentCount ?? 0),
    };

    const chats = (
      this.db
        .prepare(
          `SELECT
            a.chat_id AS chatId,
            COALESCE(c.display_name, a.chat_id) AS displayName,
            COUNT(*) AS count
           FROM attachments a
           LEFT JOIN chats c ON c.id = a.chat_id
           WHERE a.chat_id IS NOT NULL
           GROUP BY a.chat_id
           ORDER BY count DESC, LOWER(COALESCE(c.display_name, a.chat_id)) ASC
           LIMIT 100`
        )
        .all() as Array<{ chatId: string; displayName: string; count: number }>
    ).map((row) => ({
      chatId: row.chatId,
      displayName: row.displayName,
      count: Number(row.count ?? 0),
    }));

    return { items, total, totalBytes, hasMore, nextOffset, stats, chats };
  }

  countAttachmentsByChat(chatId: string): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM attachments WHERE chat_id = ?")
      .get(chatId) as { cnt: number };
    return Number(row.cnt ?? 0);
  }

  isAttachmentInActiveDraft(id: string): boolean {
    const row = this.db.prepare(`
      SELECT 1 FROM drafts
      JOIN json_each(CASE WHEN json_valid(attachments_json) THEN attachments_json ELSE NULL END) AS attachment
      WHERE drafts.status IN ('pending', 'failed', 'approved') AND attachment.value = ?
      LIMIT 1
    `).get(id);
    return Boolean(row);
  }

  deleteAttachment(id: string): boolean {
    const res = this.db.prepare("DELETE FROM attachments WHERE id = ?").run(id);
    return Number(res.changes) > 0;
  }

  // Targets
  upsertTarget(input: {
    id?: string;
    name: string;
    kind: TargetKind;
    url: string;
    secret?: string | null;
    header_name?: string | null;
    signature_prefix?: string | null;
    signature_encoding?: string | null;
    enabled?: boolean;
    metadata_json?: string | null;
  }): TargetRecord {
    const now = this.now();
    const existingById = input.id ? this.getTarget(input.id) : null;
    const existingByName = this.getTargetByName(input.name);
    const existing = existingById ?? existingByName;
    const id = existing?.id ?? input.id ?? `tgt_${randomUUID().slice(0, 8)}`;

    if (existing) {
      this.db
        .prepare(
          `UPDATE targets SET
            name = ?,
            kind = ?,
            url = ?,
            secret = ?,
            header_name = ?,
            signature_prefix = ?,
            signature_encoding = ?,
            enabled = ?,
            metadata_json = ?,
            updated_at = ?
           WHERE id = ?`
        )
        .run(
          input.name,
          input.kind,
          input.url,
          input.secret !== undefined ? input.secret : existing.secret,
          input.header_name !== undefined ? input.header_name : existing.header_name,
          input.signature_prefix !== undefined
            ? input.signature_prefix
            : existing.signature_prefix,
          input.signature_encoding !== undefined
            ? input.signature_encoding
            : existing.signature_encoding,
          input.enabled !== undefined ? (input.enabled ? 1 : 0) : existing.enabled,
          input.metadata_json !== undefined ? input.metadata_json : existing.metadata_json,
          now,
          id
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO targets (
            id, name, kind, url, secret, header_name, signature_prefix, signature_encoding,
            enabled, metadata_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.name,
          input.kind,
          input.url,
          input.secret ?? null,
          input.header_name ?? null,
          input.signature_prefix ?? null,
          input.signature_encoding ?? null,
          input.enabled === false ? 0 : 1,
          input.metadata_json ?? null,
          now,
          now
        );
    }
    return this.getTarget(id)!;
  }

  getTarget(id: string): TargetRecord | null {
    const row = this.db.prepare("SELECT * FROM targets WHERE id = ?").get(id);
    return (row as unknown as TargetRecord) ?? null;
  }

  getTargetByName(name: string): TargetRecord | null {
    const row = this.db.prepare("SELECT * FROM targets WHERE name = ?").get(name);
    return (row as unknown as TargetRecord) ?? null;
  }

  listTargets(): TargetRecord[] {
    return this.db
      .prepare("SELECT * FROM targets ORDER BY name ASC")
      .all() as unknown as TargetRecord[];
  }

  deleteTarget(id: string): boolean {
    const res = this.db.prepare("DELETE FROM targets WHERE id = ?").run(id);
    return Number(res.changes) > 0;
  }

  // Rules
  createRule(input: {
    name: string;
    description?: string | null;
    enabled?: boolean;
    target_id: string;
    chat_ids?: string[] | null;
    chat_types?: ChatType[] | null;
    sender_allowlist?: string[] | null;
    sender_blocklist?: string[] | null;
    direction?: RuleDirection;
    match_type?: RuleMatchType;
    match_value?: string | null;
    require_attachment?: boolean;
    coalesce_seconds?: number;
    cooldown_seconds?: number;
    extra_instructions?: string | null;
  }): RuleRecord {
    const id = `rul_${randomUUID().slice(0, 8)}`;
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO rules (
          id, name, description, enabled, target_id,
          chat_ids_json, chat_types_json, sender_allowlist_json, sender_blocklist_json,
          direction, match_type, match_value, require_attachment,
          coalesce_seconds, cooldown_seconds, extra_instructions, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.name,
        input.description ?? null,
        input.enabled === false ? 0 : 1,
        input.target_id,
        input.chat_ids ? JSON.stringify(input.chat_ids) : null,
        input.chat_types ? JSON.stringify(input.chat_types) : null,
        input.sender_allowlist ? JSON.stringify(input.sender_allowlist) : null,
        input.sender_blocklist ? JSON.stringify(input.sender_blocklist) : null,
        input.direction ?? "incoming",
        input.match_type ?? "all",
        input.match_value ?? null,
        input.require_attachment ? 1 : 0,
        input.coalesce_seconds ?? 15,
        input.cooldown_seconds ?? 0,
        input.extra_instructions ?? null,
        now,
        now
      );
    return this.getRule(id)!;
  }

  getRule(id: string): RuleRecord | null {
    const row = this.db.prepare("SELECT * FROM rules WHERE id = ?").get(id);
    return (row as unknown as RuleRecord) ?? null;
  }

  listRules(enabledOnly = false): RuleRecord[] {
    const sql = enabledOnly
      ? "SELECT * FROM rules WHERE enabled = 1 ORDER BY created_at ASC"
      : "SELECT * FROM rules ORDER BY created_at ASC";
    return this.db.prepare(sql).all() as unknown as RuleRecord[];
  }

  updateRule(
    id: string,
    patch: Partial<{
      name: string;
      description: string | null;
      enabled: boolean;
      target_id: string;
      chat_ids: string[] | null;
      chat_types: ChatType[] | null;
      sender_allowlist: string[] | null;
      sender_blocklist: string[] | null;
      direction: RuleDirection;
      match_type: RuleMatchType;
      match_value: string | null;
      require_attachment: boolean;
      coalesce_seconds: number;
      cooldown_seconds: number;
      extra_instructions: string | null;
      last_fired_at: string | null;
    }>
  ): RuleRecord | null {
    const existing = this.getRule(id);
    if (!existing) return null;
    const now = this.now();
    this.db
      .prepare(
        `UPDATE rules SET
          name = ?,
          description = ?,
          enabled = ?,
          target_id = ?,
          chat_ids_json = ?,
          chat_types_json = ?,
          sender_allowlist_json = ?,
          sender_blocklist_json = ?,
          direction = ?,
          match_type = ?,
          match_value = ?,
          require_attachment = ?,
          coalesce_seconds = ?,
          cooldown_seconds = ?,
          extra_instructions = ?,
          last_fired_at = ?,
          updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.name ?? existing.name,
        patch.description !== undefined ? patch.description : existing.description,
        patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled,
        patch.target_id ?? existing.target_id,
        patch.chat_ids !== undefined
          ? patch.chat_ids
            ? JSON.stringify(patch.chat_ids)
            : null
          : existing.chat_ids_json,
        patch.chat_types !== undefined
          ? patch.chat_types
            ? JSON.stringify(patch.chat_types)
            : null
          : existing.chat_types_json,
        patch.sender_allowlist !== undefined
          ? patch.sender_allowlist
            ? JSON.stringify(patch.sender_allowlist)
            : null
          : existing.sender_allowlist_json,
        patch.sender_blocklist !== undefined
          ? patch.sender_blocklist
            ? JSON.stringify(patch.sender_blocklist)
            : null
          : existing.sender_blocklist_json,
        patch.direction ?? existing.direction,
        patch.match_type ?? existing.match_type,
        patch.match_value !== undefined ? patch.match_value : existing.match_value,
        patch.require_attachment !== undefined
          ? patch.require_attachment
            ? 1
            : 0
          : existing.require_attachment,
        patch.coalesce_seconds ?? existing.coalesce_seconds,
        patch.cooldown_seconds ?? existing.cooldown_seconds,
        patch.extra_instructions !== undefined
          ? patch.extra_instructions
          : existing.extra_instructions,
        patch.last_fired_at !== undefined ? patch.last_fired_at : existing.last_fired_at,
        now,
        id
      );
    return this.getRule(id);
  }

  deleteRule(id: string): boolean {
    const res = this.db.prepare("DELETE FROM rules WHERE id = ?").run(id);
    return Number(res.changes) > 0;
  }

  // Event Log
  appendEventLog(input: {
    event_id?: string;
    event_name: string;
    chat_id?: string | null;
    payload: unknown;
  }): EventLogRecord {
    const eventId = input.event_id ?? `evt_${randomUUID()}`;
    const now = this.now();
    const res = this.db
      .prepare(
        `INSERT INTO event_log (event_id, event_name, chat_id, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(eventId, input.event_name, input.chat_id ?? null, JSON.stringify(input.payload), now);
    const seq = Number(res.lastInsertRowid);
    return this.db
      .prepare("SELECT * FROM event_log WHERE seq = ?")
      .get(seq) as unknown as EventLogRecord;
  }

  getEventsAfterSeq(eventName: string, afterSeq: number, limit = 50): EventLogRecord[] {
    return this.db
      .prepare(
        `SELECT * FROM event_log WHERE event_name = ? AND seq > ? ORDER BY seq ASC LIMIT ?`
      )
      .all(eventName, afterSeq, limit) as unknown as EventLogRecord[];
  }

  getLatestEventSeq(): number {
    const row = this.db
      .prepare("SELECT COALESCE(MAX(seq), 0) AS max_seq FROM event_log")
      .get() as { max_seq: number };
    return Number(row.max_seq ?? 0);
  }

  // MCP Subscriptions
  upsertSubscription(input: {
    id?: string;
    principal: string;
    event_name: string;
    arguments_json: string;
    canonical_key: string;
    delivery_mode: "webhook" | "poll";
    webhook_url: string | null;
    webhook_secret: string | null;
    cursor: string | null;
    expires_at: string | null;
  }): McpSubscriptionRecord {
    const now = this.now();
    const existing = this.db
      .prepare("SELECT * FROM mcp_subscriptions WHERE canonical_key = ?")
      .get(input.canonical_key) as unknown as McpSubscriptionRecord | undefined;

    if (existing) {
      this.db
        .prepare(
          `UPDATE mcp_subscriptions SET
            delivery_mode = ?,
            webhook_url = ?,
            webhook_secret = ?,
            cursor = COALESCE(?, cursor),
            expires_at = ?,
            updated_at = ?
           WHERE id = ?`
        )
        .run(
          input.delivery_mode,
          input.webhook_url,
          input.webhook_secret,
          input.cursor,
          input.expires_at,
          now,
          existing.id
        );
      return this.getSubscription(existing.id)!;
    }

    const id = input.id ?? `sub_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    this.db
      .prepare(
        `INSERT INTO mcp_subscriptions (
          id, principal, event_name, arguments_json, canonical_key,
          delivery_mode, webhook_url, webhook_secret, cursor, expires_at,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.principal,
        input.event_name,
        input.arguments_json,
        input.canonical_key,
        input.delivery_mode,
        input.webhook_url,
        input.webhook_secret,
        input.cursor,
        input.expires_at,
        now,
        now
      );
    return this.getSubscription(id)!;
  }

  getSubscription(id: string): McpSubscriptionRecord | null {
    const row = this.db.prepare("SELECT * FROM mcp_subscriptions WHERE id = ?").get(id);
    return (row as unknown as McpSubscriptionRecord) ?? null;
  }

  listSubscriptions(eventName?: string): McpSubscriptionRecord[] {
    const now = this.now();
    if (eventName) {
      return this.db
        .prepare(
          `SELECT * FROM mcp_subscriptions
           WHERE event_name = ? AND (expires_at IS NULL OR expires_at > ?)
           ORDER BY created_at DESC`
        )
        .all(eventName, now) as unknown as McpSubscriptionRecord[];
    }
    return this.db
      .prepare(
        `SELECT * FROM mcp_subscriptions
         WHERE expires_at IS NULL OR expires_at > ?
         ORDER BY created_at DESC`
      )
      .all(now) as unknown as McpSubscriptionRecord[];
  }

  updateSubscriptionDelivery(id: string, cursor: string): void {
    const now = this.now();
    this.db
      .prepare(
        `UPDATE mcp_subscriptions SET cursor = ?, last_delivered_at = ?, updated_at = ? WHERE id = ?`
      )
      .run(cursor, now, now, id);
  }

  deleteSubscription(id: string): boolean {
    const res = this.db.prepare("DELETE FROM mcp_subscriptions WHERE id = ?").run(id);
    return Number(res.changes) > 0;
  }

  // Delivery Log
  recordDelivery(input: {
    kind: string;
    destination_id: string;
    event_id: string;
    status: string;
    http_status?: number | null;
    error_message?: string | null;
  }): DeliveryLogRecord {
    const id = `dlv_${randomUUID().slice(0, 8)}`;
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO delivery_log (id, kind, destination_id, event_id, status, http_status, error_message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.kind,
        input.destination_id,
        input.event_id,
        input.status,
        input.http_status ?? null,
        input.error_message ?? null,
        now
      );
    return this.db
      .prepare("SELECT * FROM delivery_log WHERE id = ?")
      .get(id) as unknown as DeliveryLogRecord;
  }

  listDeliveries(limit = 50): DeliveryLogRecord[] {
    return this.db
      .prepare("SELECT * FROM delivery_log ORDER BY created_at DESC LIMIT ?")
      .all(Math.min(Math.max(limit, 1), 200)) as unknown as DeliveryLogRecord[];
  }

  // Contacts, Group Members & Custom Entity Context
  upsertContact(input: {
    id?: string;
    phone_number?: string | null;
    uuid?: string | null;
    username?: string | null;
    display_name?: string | null;
    contact_name?: string | null;
    given_name?: string | null;
    family_name?: string | null;
    nickname?: string | null;
    nickname_given_name?: string | null;
    nickname_family_name?: string | null;
    profile_given_name?: string | null;
    profile_family_name?: string | null;
    profile_full_name?: string | null;
    about?: string | null;
    about_emoji?: string | null;
    signal_note?: string | null;
    color?: string | null;
    is_blocked?: boolean;
    is_archived?: boolean;
    is_hidden?: boolean;
    is_unregistered?: boolean;
    profile_sharing?: boolean;
    message_expiration_time?: number;
    has_avatar?: boolean;
    is_self?: boolean;
    profile_updated_at?: number | null;
    raw_json?: string | null;
    replaceProfileFields?: boolean;
  }): ContactRecord {
    const now = this.now();
    const uuid = cleanStr(input.uuid);
    const phone = cleanStr(input.phone_number);
    const username = cleanStr(input.username);

    const byId = input.id ? this.getContact(input.id) : null;
    const byUuid = uuid
      ? ((this.db
          .prepare("SELECT * FROM contacts WHERE uuid = ? LIMIT 1")
          .get(uuid) as unknown as ContactRecord | undefined) ?? null)
      : null;
    const byPhone = phone
      ? ((this.db
          .prepare("SELECT * FROM contacts WHERE phone_number = ? LIMIT 1")
          .get(phone) as unknown as ContactRecord | undefined) ?? null)
      : null;
    const byUsername = username
      ? ((this.db
          .prepare("SELECT * FROM contacts WHERE LOWER(username) = LOWER(?) LIMIT 1")
          .get(username) as unknown as ContactRecord | undefined) ?? null)
      : null;

    // Choose canonical primary contact (UUID record takes precedence when distinct rows collide)
    const candidates = [byUuid, byId, byPhone, byUsername].filter(
      (c): c is ContactRecord => c !== null
    );
    const uniqueMap = new Map<string, ContactRecord>();
    for (const c of candidates) {
      if (!uniqueMap.has(c.id)) uniqueMap.set(c.id, c);
    }
    const distinct = [...uniqueMap.values()];
    let primary: ContactRecord | null = distinct[0] ?? null;

    if (primary && distinct.length > 1) {
      this.db.exec("BEGIN");
      try {
        for (const sec of distinct.slice(1)) {
          this.mergeSecondaryContactIntoPrimary(primary.id, sec.id);
        }
        this.db.exec("COMMIT");
      } catch (err) {
        this.db.exec("ROLLBACK");
        throw err;
      }
      primary = this.getContact(primary.id);
    }

    const newId =
      primary?.id ??
      input.id ??
      (uuid
        ? `uuid:${uuid}`
        : phone
          ? `phone:${phone}`
          : username
            ? `user:${username.toLowerCase()}`
            : `contact_${randomUUID().slice(0, 8)}`);

    const replace = Boolean(input.replaceProfileFields);
    const pickStr = (
      incoming: string | null | undefined,
      existingVal: string | null
    ): string | null => {
      if (replace) {
        return incoming !== undefined ? cleanStr(incoming) : existingVal;
      }
      return cleanStr(incoming) ?? existingVal;
    };
    const pickFlag = (
      incoming: boolean | undefined,
      existingVal: number
    ): number => {
      if (incoming === undefined) return existingVal;
      if (replace) return incoming ? 1 : 0;
      return incoming ? 1 : existingVal;
    };

    const nextPhone = phone ?? primary?.phone_number ?? null;
    const nextUuid = uuid ?? primary?.uuid ?? null;
    const nextUsername = username ?? primary?.username ?? null;

    const rawCandidate = cleanStr(input.display_name);
    const fallbackName = nextPhone ?? nextUuid ?? nextUsername ?? newId;
    let nextDisplayName = rawCandidate ?? primary?.display_name ?? fallbackName;
    if (primary) {
      const extraIds = [
        primary.id,
        nextPhone,
        nextUuid,
        nextUsername,
        primary.phone_number,
        primary.uuid,
        primary.username,
      ];
      if (
        !isRawIdentifier(primary.display_name, extraIds) &&
        (!replace || isRawIdentifier(nextDisplayName, extraIds))
      ) {
        nextDisplayName = primary.display_name;
      }
    }

    if (primary) {
      this.db
        .prepare(
          `UPDATE contacts SET
            phone_number = ?,
            uuid = ?,
            username = ?,
            display_name = ?,
            contact_name = ?,
            given_name = ?,
            family_name = ?,
            nickname = ?,
            nickname_given_name = ?,
            nickname_family_name = ?,
            profile_given_name = ?,
            profile_family_name = ?,
            profile_full_name = ?,
            about = ?,
            about_emoji = ?,
            signal_note = ?,
            color = ?,
            is_blocked = ?,
            is_archived = ?,
            is_hidden = ?,
            is_unregistered = ?,
            profile_sharing = ?,
            message_expiration_time = ?,
            has_avatar = ?,
            is_self = ?,
            profile_updated_at = ?,
            raw_json = ?,
            updated_at = ?
           WHERE id = ?`
        )
        .run(
          nextPhone,
          nextUuid,
          nextUsername,
          nextDisplayName,
          pickStr(input.contact_name, primary.contact_name),
          pickStr(input.given_name, primary.given_name),
          pickStr(input.family_name, primary.family_name),
          pickStr(input.nickname, primary.nickname),
          pickStr(input.nickname_given_name, primary.nickname_given_name),
          pickStr(input.nickname_family_name, primary.nickname_family_name),
          pickStr(input.profile_given_name, primary.profile_given_name),
          pickStr(input.profile_family_name, primary.profile_family_name),
          pickStr(input.profile_full_name, primary.profile_full_name),
          pickStr(input.about, primary.about),
          pickStr(input.about_emoji, primary.about_emoji),
          pickStr(input.signal_note, primary.signal_note),
          pickStr(input.color, primary.color),
          pickFlag(input.is_blocked, primary.is_blocked),
          pickFlag(input.is_archived, primary.is_archived),
          pickFlag(input.is_hidden, primary.is_hidden),
          pickFlag(input.is_unregistered, primary.is_unregistered),
          pickFlag(input.profile_sharing, primary.profile_sharing),
          input.message_expiration_time !== undefined
            ? input.message_expiration_time
            : primary.message_expiration_time,
          pickFlag(input.has_avatar, primary.has_avatar),
          input.is_self ? 1 : primary.is_self,
          input.profile_updated_at !== undefined
            ? input.profile_updated_at
            : primary.profile_updated_at,
          input.raw_json !== undefined ? input.raw_json : primary.raw_json,
          now,
          primary.id
        );
      return this.getContact(primary.id)!;
    }

    this.db
      .prepare(
        `INSERT INTO contacts (
          id, phone_number, uuid, username, display_name,
          contact_name, given_name, family_name,
          nickname, nickname_given_name, nickname_family_name,
          profile_given_name, profile_family_name, profile_full_name,
          about, about_emoji, signal_note, color,
          is_blocked, is_archived, is_hidden, is_unregistered, profile_sharing,
          message_expiration_time, has_avatar, is_self, profile_updated_at,
          raw_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        newId,
        nextPhone,
        nextUuid,
        nextUsername,
        nextDisplayName,
        cleanStr(input.contact_name),
        cleanStr(input.given_name),
        cleanStr(input.family_name),
        cleanStr(input.nickname),
        cleanStr(input.nickname_given_name),
        cleanStr(input.nickname_family_name),
        cleanStr(input.profile_given_name),
        cleanStr(input.profile_family_name),
        cleanStr(input.profile_full_name),
        cleanStr(input.about),
        cleanStr(input.about_emoji),
        cleanStr(input.signal_note),
        cleanStr(input.color),
        input.is_blocked ? 1 : 0,
        input.is_archived ? 1 : 0,
        input.is_hidden ? 1 : 0,
        input.is_unregistered ? 1 : 0,
        input.profile_sharing ? 1 : 0,
        input.message_expiration_time ?? 0,
        input.has_avatar ? 1 : 0,
        input.is_self ? 1 : 0,
        input.profile_updated_at ?? null,
        input.raw_json ?? null,
        now
      );
    return this.getContact(newId)!;
  }

  private mergeSecondaryContactIntoPrimary(primaryId: string, secondaryId: string): void {
    const primary = this.getContact(primaryId);
    const secondary = this.getContact(secondaryId);
    if (!primary || !secondary || primary.id === secondary.id) return;

    const extraIds = [
      primary.id,
      primary.phone_number,
      primary.uuid,
      primary.username,
      secondary.id,
      secondary.phone_number,
      secondary.uuid,
      secondary.username,
    ];
    const bestDisplayName =
      isRawIdentifier(primary.display_name, extraIds) &&
      !isRawIdentifier(secondary.display_name, extraIds)
        ? secondary.display_name
        : primary.display_name;

    this.db
      .prepare(
        `UPDATE contacts SET
          phone_number = COALESCE(phone_number, ?),
          uuid = COALESCE(uuid, ?),
          username = COALESCE(username, ?),
          display_name = ?,
          contact_name = COALESCE(contact_name, ?),
          given_name = COALESCE(given_name, ?),
          family_name = COALESCE(family_name, ?),
          nickname = COALESCE(nickname, ?),
          nickname_given_name = COALESCE(nickname_given_name, ?),
          nickname_family_name = COALESCE(nickname_family_name, ?),
          profile_given_name = COALESCE(profile_given_name, ?),
          profile_family_name = COALESCE(profile_family_name, ?),
          profile_full_name = COALESCE(profile_full_name, ?),
          about = COALESCE(about, ?),
          about_emoji = COALESCE(about_emoji, ?),
          signal_note = COALESCE(signal_note, ?),
          color = COALESCE(color, ?),
          is_blocked = MAX(is_blocked, ?),
          is_archived = MAX(is_archived, ?),
          is_hidden = MAX(is_hidden, ?),
          is_unregistered = MAX(is_unregistered, ?),
          profile_sharing = MAX(profile_sharing, ?),
          message_expiration_time = CASE WHEN message_expiration_time > 0 THEN message_expiration_time ELSE ? END,
          has_avatar = MAX(has_avatar, ?),
          is_self = MAX(is_self, ?),
          profile_updated_at = COALESCE(profile_updated_at, ?),
          raw_json = COALESCE(raw_json, ?)
         WHERE id = ?`
      )
      .run(
        secondary.phone_number,
        secondary.uuid,
        secondary.username,
        bestDisplayName,
        secondary.contact_name,
        secondary.given_name,
        secondary.family_name,
        secondary.nickname,
        secondary.nickname_given_name,
        secondary.nickname_family_name,
        secondary.profile_given_name,
        secondary.profile_family_name,
        secondary.profile_full_name,
        secondary.about,
        secondary.about_emoji,
        secondary.signal_note,
        secondary.color,
        secondary.is_blocked,
        secondary.is_archived,
        secondary.is_hidden,
        secondary.is_unregistered,
        secondary.profile_sharing,
        secondary.message_expiration_time,
        secondary.has_avatar,
        secondary.is_self,
        secondary.profile_updated_at,
        secondary.raw_json,
        primary.id
      );

    // Re-point group memberships BEFORE deleting secondary row (ON DELETE SET NULL guard)
    this.db
      .prepare("UPDATE group_members SET contact_id = ? WHERE contact_id = ?")
      .run(primary.id, secondary.id);

    // Merge entity_context if secondary had custom notes
    const secCtx = this.getEntityContext("contact", secondary.id);
    if (secCtx) {
      const priCtx = this.getEntityContext("contact", primary.id);
      if (!priCtx) {
        this.db
          .prepare(
            "UPDATE entity_context SET entity_id = ? WHERE entity_type = 'contact' AND entity_id = ?"
          )
          .run(primary.id, secondary.id);
      } else {
        const parseArr = (j: string | null): string[] => {
          if (!j) return [];
          try {
            const p = JSON.parse(j);
            return Array.isArray(p) ? p.map(String).filter(Boolean) : [];
          } catch {
            return [];
          }
        };
        const mergedAliases = [...new Set([...parseArr(priCtx.aliases_json), ...parseArr(secCtx.aliases_json)])];
        const mergedTags = [...new Set([...parseArr(priCtx.tags_json), ...parseArr(secCtx.tags_json)])];
        const mergedNotes = [priCtx.notes, secCtx.notes]
          .filter((n): n is string => Boolean(n && n.trim()))
          .filter((v, idx, arr) => arr.indexOf(v) === idx)
          .join("\n\n") || null;

        this.upsertEntityContext({
          entity_type: "contact",
          entity_id: primary.id,
          aliases: mergedAliases,
          relationship: priCtx.relationship ?? secCtx.relationship,
          tags: mergedTags,
          preferred_language: priCtx.preferred_language ?? secCtx.preferred_language,
          tone: priCtx.tone ?? secCtx.tone,
          notes: mergedNotes,
          updated_by: priCtx.updated_by,
        });
        this.db
          .prepare("DELETE FROM entity_context WHERE entity_type = 'contact' AND entity_id = ?")
          .run(secondary.id);
      }
    }

    this.db.prepare("DELETE FROM contacts WHERE id = ?").run(secondary.id);
  }

  getContact(id: string): ContactRecord | null {
    const row = this.db.prepare("SELECT * FROM contacts WHERE id = ?").get(id);
    return (row as unknown as ContactRecord) ?? null;
  }

  findContactByPhoneOrUuid(identifier: string): ContactRecord | null {
    const raw = identifier.trim();
    const clean = raw.startsWith("dm:")
      ? raw.slice(3)
      : raw.startsWith("self:")
        ? raw.slice(5)
        : raw.startsWith("uuid:")
          ? raw.slice(5)
          : raw.startsWith("phone:")
            ? raw.slice(6)
            : raw;
    if (!clean) return null;

    const row = this.db
      .prepare(
        `SELECT * FROM contacts
         WHERE id = ? OR uuid = ? OR phone_number = ? OR LOWER(username) = LOWER(?)
         LIMIT 1`
      )
      .get(raw, clean, clean, clean.replace(/^@/, ""));
    return (row as unknown as ContactRecord) ?? null;
  }

  listContacts(filters?: {
    query?: string;
    include_blocked?: boolean;
    has_phone_number?: boolean;
    limit?: number;
  }): ContactRecord[] {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (!filters?.include_blocked) {
      clauses.push("is_blocked = 0");
    }
    if (filters?.has_phone_number === true) {
      clauses.push("phone_number IS NOT NULL AND phone_number != ''");
    } else if (filters?.has_phone_number === false) {
      clauses.push("(phone_number IS NULL OR phone_number = '')");
    }
    if (filters?.query && filters.query.trim()) {
      const q = `%${filters.query.trim().toLowerCase()}%`;
      clauses.push(
        `(LOWER(display_name) LIKE ?
          OR LOWER(COALESCE(contact_name, '')) LIKE ?
          OR LOWER(COALESCE(nickname, '')) LIKE ?
          OR LOWER(COALESCE(profile_full_name, '')) LIKE ?
          OR LOWER(COALESCE(phone_number, '')) LIKE ?
          OR LOWER(COALESCE(uuid, '')) LIKE ?
          OR LOWER(COALESCE(username, '')) LIKE ?
          OR LOWER(COALESCE(about, '')) LIKE ?
          OR LOWER(COALESCE(signal_note, '')) LIKE ?)`
      );
      params.push(q, q, q, q, q, q, q, q, q);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.min(Math.max(filters?.limit ?? 500, 1), 1000);
    params.push(limit);

    return this.db
      .prepare(
        `SELECT * FROM contacts ${where}
         ORDER BY is_self DESC,
           CASE WHEN phone_number IS NOT NULL AND phone_number != '' THEN 0 ELSE 1 END ASC,
           LOWER(display_name) ASC
         LIMIT ?`
      )
      .all(...params) as unknown as ContactRecord[];
  }

  countContacts(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS cnt FROM contacts").get() as {
      cnt: number;
    };
    return Number(row.cnt ?? 0);
  }

  // Group Memberships
  replaceGroupMembers(
    chatId: string,
    members: Array<{
      member_key: string;
      contact_id: string | null;
      phone_number?: string | null;
      uuid?: string | null;
      username?: string | null;
      role: GroupMemberRole;
      label?: string | null;
      label_emoji?: string | null;
    }>
  ): void {
    const now = this.now();
    this.db.exec("BEGIN");
    try {
      this.db.prepare("DELETE FROM group_members WHERE chat_id = ?").run(chatId);
      const stmt = this.db.prepare(
        `INSERT OR REPLACE INTO group_members (
          chat_id, member_key, contact_id, phone_number, uuid, username, role, label, label_emoji, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const m of members) {
        stmt.run(
          chatId,
          m.member_key,
          m.contact_id ?? null,
          m.phone_number ?? null,
          m.uuid ?? null,
          m.username ?? null,
          m.role,
          m.label ?? null,
          m.label_emoji ?? null,
          now
        );
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  getGroupMembers(chatId: string): GroupMemberRecord[] {
    return this.db
      .prepare(
        `SELECT * FROM group_members
         WHERE chat_id = ?
         ORDER BY CASE role
           WHEN 'admin' THEN 0
           WHEN 'member' THEN 1
           WHEN 'pending' THEN 2
           WHEN 'requesting' THEN 3
           ELSE 4
         END ASC, member_key ASC`
      )
      .all(chatId) as unknown as GroupMemberRecord[];
  }

  getGroupsForContact(contact: {
    id?: string;
    phone_number?: string | null;
    uuid?: string | null;
    username?: string | null;
  }): Array<GroupMemberRecord & { chat: ChatRecord }> {
    const clauses: string[] = [];
    const params: string[] = [];
    if (contact.id) {
      clauses.push("gm.contact_id = ?");
      params.push(contact.id);
    }
    if (contact.uuid) {
      clauses.push("gm.uuid = ?");
      params.push(contact.uuid);
    }
    if (contact.phone_number) {
      clauses.push("gm.phone_number = ?");
      params.push(contact.phone_number);
    }
    if (contact.username) {
      clauses.push("LOWER(gm.username) = LOWER(?)");
      params.push(contact.username);
    }
    if (clauses.length === 0) return [];

    const rows = this.db
      .prepare(
        `SELECT gm.*,
          c.id AS c_id, c.chat_type AS c_chat_type, c.display_name AS c_display_name,
          c.phone_number AS c_phone_number, c.uuid AS c_uuid, c.group_id AS c_group_id,
          c.policy AS c_policy, c.metadata_json AS c_metadata_json,
          c.last_message_at AS c_last_message_at, c.updated_at AS c_updated_at
         FROM group_members gm
         JOIN chats c ON c.id = gm.chat_id
         WHERE ${clauses.join(" OR ")}
         ORDER BY c.display_name ASC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const seenChatRole = new Set<string>();
    const result: Array<GroupMemberRecord & { chat: ChatRecord }> = [];
    for (const r of rows) {
      const key = `${String(r.chat_id)}|${String(r.role)}`;
      if (seenChatRole.has(key)) continue;
      seenChatRole.add(key);
      result.push({
        chat_id: String(r.chat_id),
        member_key: String(r.member_key),
        contact_id: r.contact_id ? String(r.contact_id) : null,
        phone_number: r.phone_number ? String(r.phone_number) : null,
        uuid: r.uuid ? String(r.uuid) : null,
        username: r.username ? String(r.username) : null,
        role: r.role as GroupMemberRole,
        label: r.label ? String(r.label) : null,
        label_emoji: r.label_emoji ? String(r.label_emoji) : null,
        updated_at: String(r.updated_at),
        chat: {
          id: String(r.c_id),
          chat_type: r.c_chat_type as ChatType,
          display_name: String(r.c_display_name),
          phone_number: r.c_phone_number ? String(r.c_phone_number) : null,
          uuid: r.c_uuid ? String(r.c_uuid) : null,
          group_id: r.c_group_id ? String(r.c_group_id) : null,
          policy: r.c_policy as ChatPolicy,
          metadata_json: r.c_metadata_json ? String(r.c_metadata_json) : null,
          last_message_at:
            typeof r.c_last_message_at === "number" ? r.c_last_message_at : null,
          updated_at: String(r.c_updated_at),
        },
      });
    }
    return result;
  }

  countGroupMemberships(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM group_members")
      .get() as { cnt: number };
    return Number(row.cnt ?? 0);
  }

  // Custom Entity Context
  getEntityContext(
    entityType: EntityType,
    entityId: string
  ): EntityContextRecord | null {
    const row = this.db
      .prepare(
        "SELECT * FROM entity_context WHERE entity_type = ? AND entity_id = ?"
      )
      .get(entityType, entityId);
    return (row as unknown as EntityContextRecord) ?? null;
  }

  upsertEntityContext(input: {
    entity_type: EntityType;
    entity_id: string;
    aliases?: string[] | null;
    relationship?: string | null;
    tags?: string[] | null;
    preferred_language?: string | null;
    tone?: string | null;
    notes?: string | null;
    updated_by: string;
  }): EntityContextRecord {
    const now = this.now();
    const existing = this.getEntityContext(input.entity_type, input.entity_id);

    const nextAliasesJson =
      input.aliases !== undefined
        ? input.aliases && input.aliases.length > 0
          ? JSON.stringify(
              [...new Set(input.aliases.map((a) => a.trim()).filter(Boolean))]
            )
          : null
        : (existing?.aliases_json ?? null);

    const nextTagsJson =
      input.tags !== undefined
        ? input.tags && input.tags.length > 0
          ? JSON.stringify(
              [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))]
            )
          : null
        : (existing?.tags_json ?? null);

    const nextRelationship =
      input.relationship !== undefined
        ? cleanStr(input.relationship)
        : (existing?.relationship ?? null);
    const nextLang =
      input.preferred_language !== undefined
        ? cleanStr(input.preferred_language)
        : (existing?.preferred_language ?? null);
    const nextTone =
      input.tone !== undefined ? cleanStr(input.tone) : (existing?.tone ?? null);
    const nextNotes =
      input.notes !== undefined
        ? cleanStr(input.notes)
        : (existing?.notes ?? null);

    this.db
      .prepare(
        `INSERT INTO entity_context (
          entity_type, entity_id, aliases_json, relationship, tags_json,
          preferred_language, tone, notes, updated_by, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(entity_type, entity_id) DO UPDATE SET
          aliases_json = excluded.aliases_json,
          relationship = excluded.relationship,
          tags_json = excluded.tags_json,
          preferred_language = excluded.preferred_language,
          tone = excluded.tone,
          notes = excluded.notes,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at`
      )
      .run(
        input.entity_type,
        input.entity_id,
        nextAliasesJson,
        nextRelationship,
        nextTagsJson,
        nextLang,
        nextTone,
        nextNotes,
        input.updated_by,
        now
      );
    return this.getEntityContext(input.entity_type, input.entity_id)!;
  }

  listEntityContexts(entityType?: EntityType): EntityContextRecord[] {
    if (entityType) {
      return this.db
        .prepare("SELECT * FROM entity_context WHERE entity_type = ? ORDER BY updated_at DESC")
        .all(entityType) as unknown as EntityContextRecord[];
    }
    return this.db
      .prepare("SELECT * FROM entity_context ORDER BY updated_at DESC")
      .all() as unknown as EntityContextRecord[];
  }

  // Poll Votes (monotonic vote_count tracking per poll)
  getPollVoteState(
    chatId: string,
    pollAuthor: string,
    pollTimestamp: number
  ): PollVoteRecord | null {
    const row = this.db
      .prepare(
        "SELECT * FROM poll_votes WHERE chat_id = ? AND poll_author = ? AND poll_timestamp = ?"
      )
      .get(chatId, pollAuthor, pollTimestamp);
    return (row as unknown as PollVoteRecord) ?? null;
  }

  nextPollVoteCount(
    chatId: string,
    pollAuthor: string,
    pollTimestamp: number,
    optionIndexes: number[],
    minVoteCount?: number
  ): PollVoteRecord {
    const now = this.now();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const existing = this.getPollVoteState(chatId, pollAuthor, pollTimestamp);
      const nextCount = Math.max((existing?.vote_count ?? 0) + 1, minVoteCount ?? 1);
      this.db
        .prepare(
          `INSERT INTO poll_votes (chat_id, poll_author, poll_timestamp, vote_count, last_options_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(chat_id, poll_author, poll_timestamp) DO UPDATE SET
             vote_count = excluded.vote_count,
             last_options_json = excluded.last_options_json,
             updated_at = excluded.updated_at`
        )
        .run(
          chatId,
          pollAuthor,
          pollTimestamp,
          nextCount,
          JSON.stringify(optionIndexes),
          now
        );
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    return this.getPollVoteState(chatId, pollAuthor, pollTimestamp)!;
  }

  // Scheduled Messages
  createScheduledMessage(input: {
    chat_id: string;
    body: string;
    attachments_json?: string | null;
    send_options_json?: string | null;
    quote_timestamp?: number | null;
    quote_author?: string | null;
    draft_id?: string | null;
    scheduled_at: string;
    created_by: string;
  }): ScheduledMessageRecord {
    const id = `sch_${randomUUID().slice(0, 8)}`;
    const now = this.now();
    this.db
      .prepare(
        `INSERT INTO scheduled_messages (
          id, chat_id, body, attachments_json, send_options_json,
          quote_timestamp, quote_author, draft_id, scheduled_at,
          status, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
      )
      .run(
        id,
        input.chat_id,
        input.body,
        input.attachments_json ?? null,
        input.send_options_json ?? null,
        input.quote_timestamp ?? null,
        input.quote_author ?? null,
        input.draft_id ?? null,
        input.scheduled_at,
        input.created_by,
        now,
        now
      );
    return this.getScheduledMessage(id)!;
  }

  getScheduledMessage(id: string): ScheduledMessageRecord | null {
    const row = this.db
      .prepare("SELECT * FROM scheduled_messages WHERE id = ?")
      .get(id);
    return (row as unknown as ScheduledMessageRecord) ?? null;
  }

  listScheduledMessages(options?: {
    chat_id?: string;
    status?: ScheduledMessageStatus;
    limit?: number;
    readable_only?: boolean;
  }): ScheduledMessageRecord[] {
    const clauses: string[] = [];
    const params: (string | number)[] = [];
    if (options?.chat_id) {
      clauses.push("chat_id = ?");
      params.push(options.chat_id);
    }
    if (options?.status) {
      clauses.push("status = ?");
      params.push(options.status);
    }
    if (options?.readable_only) {
      clauses.push(
        `chat_id IN (SELECT id FROM chats WHERE policy != 'ignored' OR id = ?)`
      );
      params.push(this.getSetting("approvals_chat_id") ?? "");
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
    params.push(limit);
    return this.db
      .prepare(
        `SELECT * FROM scheduled_messages ${where} ORDER BY scheduled_at ASC LIMIT ?`
      )
      .all(...params) as unknown as ScheduledMessageRecord[];
  }

  cancelScheduledMessage(id: string): ScheduledMessageRecord | null {
    const existing = this.getScheduledMessage(id);
    if (!existing) return null;
    if (existing.status !== "pending") {
      throw new Error(
        `Cannot cancel scheduled message ${id} in status "${existing.status}"`
      );
    }
    this.db
      .prepare(
        "UPDATE scheduled_messages SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'pending'"
      )
      .run(this.now(), id);
    return this.getScheduledMessage(id);
  }

  claimDueScheduledMessages(
    nowIso: string = this.now(),
    limit = 20
  ): ScheduledMessageRecord[] {
    const claimed: ScheduledMessageRecord[] = [];
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const due = this.db
        .prepare(
          `SELECT * FROM scheduled_messages
           WHERE status = 'pending' AND scheduled_at <= ?
           ORDER BY scheduled_at ASC
           LIMIT ?`
        )
        .all(nowIso, Math.min(Math.max(limit, 1), 100)) as unknown as ScheduledMessageRecord[];

      const claimStmt = this.db.prepare(
        `UPDATE scheduled_messages
         SET status = 'sending', updated_at = ?
         WHERE id = ? AND status = 'pending'`
      );
      const ts = this.now();
      for (const row of due) {
        const res = claimStmt.run(ts, row.id);
        if (Number(res.changes) === 1) {
          claimed.push({ ...row, status: "sending", updated_at: ts });
        }
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    return claimed;
  }

  markScheduledMessageSent(id: string, sentSignalTimestamp: number | null): void {
    this.db
      .prepare(
        `UPDATE scheduled_messages
         SET status = 'sent', sent_signal_timestamp = ?, error_message = NULL, updated_at = ?
         WHERE id = ?`
      )
      .run(sentSignalTimestamp, this.now(), id);
  }

  markScheduledMessageFailed(id: string, errorMessage: string, draftId?: string | null): void {
    this.db
      .prepare(
        `UPDATE scheduled_messages
         SET status = 'failed', error_message = ?, draft_id = COALESCE(?, draft_id), updated_at = ?
         WHERE id = ?`
      )
      .run(errorMessage, draftId ?? null, this.now(), id);
  }

  markScheduledMessageCancelled(id: string, reason?: string): void {
    this.db
      .prepare(
        `UPDATE scheduled_messages
         SET status = 'cancelled', error_message = COALESCE(?, error_message), updated_at = ?
         WHERE id = ?`
      )
      .run(reason ?? null, this.now(), id);
  }
}
