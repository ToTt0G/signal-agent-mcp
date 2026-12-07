import {
  ChatRecord,
  ContactRecord,
  EntityContextRecord,
  GroupMemberRole,
  HubDatabase,
  MessageRecord,
} from "../db/database.js";
import { SignalCliClient } from "../signal/client.js";
import { AttachmentService, AttachmentSummary } from "./attachments.js";
import { normalizePhoneForMatch, parseMentionString } from "./formatting.js";
import { renderBodyWithMentions } from "./mentions.js";

export { normalizePhoneForMatch };

export interface FormattedContextNote {
  aliases: string[];
  relationship: string | null;
  tags: string[];
  preferred_language: string | null;
  tone: string | null;
  notes: string | null;
  updated_by: string;
  updated_at: string;
}

export interface GroupMemberView {
  member_key: string;
  contact_id: string | null;
  role: GroupMemberRole;
  display_name: string;
  phone_number: string | null;
  uuid: string | null;
  username: string | null;
  contact_name: string | null;
  nickname: string | null;
  profile_full_name: string | null;
  about: string | null;
  about_emoji: string | null;
  signal_note: string | null;
  has_avatar: boolean;
  is_blocked: boolean;
  is_self: boolean;
  label?: string | null;
  label_emoji?: string | null;
  context: FormattedContextNote | null;
}

export interface ChatMetadataParsed {
  description?: string | null;
  isMember?: boolean;
  isBlocked?: boolean;
  messageExpirationTime?: number;
  permissionAddMember?: string | null;
  permissionEditDetails?: string | null;
  permissionSendMessage?: string | null;
  groupInviteLink?: string | null;
  memberCount?: number | null;
  adminCount?: number | null;
  pendingCount?: number | null;
  requestingCount?: number | null;
  bannedCount?: number | null;
  blocked?: boolean;
  archived?: boolean;
  username?: string | null;
  about?: string | null;
  aboutEmoji?: string | null;
  hasAvatar?: boolean;
}

function parseJsonSafe<T>(json: string | null | undefined, fallback: T): T {
  if (!json) return fallback;
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}

export class DirectoryService {
  constructor(
    private readonly db: HubDatabase,
    private readonly signalClient: SignalCliClient,
    private readonly attachmentService: AttachmentService
  ) {}

  formatContext(rec: EntityContextRecord | null): FormattedContextNote | null {
    if (!rec) return null;
    return {
      aliases: parseJsonSafe<string[]>(rec.aliases_json, []),
      relationship: rec.relationship,
      tags: parseJsonSafe<string[]>(rec.tags_json, []),
      preferred_language: rec.preferred_language,
      tone: rec.tone,
      notes: rec.notes,
      updated_by: rec.updated_by,
      updated_at: rec.updated_at,
    };
  }

  private mergeContexts(
    primary: EntityContextRecord | null,
    secondary: EntityContextRecord | null
  ): FormattedContextNote | null {
    if (!primary && !secondary) return null;
    const p = this.formatContext(primary);
    const s = this.formatContext(secondary);
    if (!p) return s;
    if (!s) return p;

    const mergedNotes =
      [p.notes, s.notes]
        .filter((n): n is string => Boolean(n && n.trim()))
        .filter((v, idx, arr) => arr.indexOf(v) === idx)
        .join("\n\n") || null;

    return {
      aliases: [...new Set([...p.aliases, ...s.aliases])],
      relationship: p.relationship ?? s.relationship,
      tags: [...new Set([...p.tags, ...s.tags])],
      preferred_language: p.preferred_language ?? s.preferred_language,
      tone: p.tone ?? s.tone,
      notes: mergedNotes,
      updated_by: p.updated_at >= s.updated_at ? p.updated_by : s.updated_by,
      updated_at: p.updated_at >= s.updated_at ? p.updated_at : s.updated_at,
    };
  }

  findContactForChat(chat: ChatRecord): ContactRecord | null {
    if (chat.chat_type === "group") return null;
    if (chat.chat_type === "self") {
      const account = this.db.getSetting("signal_account");
      const ownUuid = this.db.getSetting("signal_uuid");
      return (
        (chat.uuid ? this.db.findContactByPhoneOrUuid(chat.uuid) : null) ??
        (chat.phone_number
          ? this.db.findContactByPhoneOrUuid(chat.phone_number)
          : null) ??
        (ownUuid ? this.db.findContactByPhoneOrUuid(ownUuid) : null) ??
        (account ? this.db.findContactByPhoneOrUuid(account) : null)
      );
    }
    return (
      (chat.uuid ? this.db.findContactByPhoneOrUuid(chat.uuid) : null) ??
      (chat.phone_number
        ? this.db.findContactByPhoneOrUuid(chat.phone_number)
        : null) ??
      this.db.findContactByPhoneOrUuid(chat.id)
    );
  }

  findDmChatForContact(contact: ContactRecord): ChatRecord | null {
    if (contact.is_self) {
      const account = this.db.getSetting("signal_account");
      if (account) {
        const selfChat = this.db.getChat(`self:${account}`);
        if (selfChat) return selfChat;
      }
    }
    if (contact.phone_number) {
      const c1 = this.db.getChat(`dm:${contact.phone_number}`);
      if (c1) return c1;
    }
    if (contact.uuid) {
      const c2 = this.db.getChat(`dm:${contact.uuid}`);
      if (c2) return c2;
    }
    const allChats = this.db.listChats({ include_ignored: true });
    for (const ch of allChats) {
      if (ch.chat_type !== "dm") continue;
      if (contact.uuid && ch.uuid && ch.uuid === contact.uuid) return ch;
      if (
        contact.phone_number &&
        ch.phone_number &&
        ch.phone_number === contact.phone_number
      ) {
        return ch;
      }
    }
    return null;
  }

  resolveContact(identifier: string): ContactRecord | null {
    const clean = identifier.trim();
    if (!clean) return null;

    const exactIdOrAddr = this.db.findContactByPhoneOrUuid(clean);
    if (exactIdOrAddr) return exactIdOrAddr;

    const allContacts = this.db.listContacts({ include_blocked: true, limit: 1000 });
    const normPhone = normalizePhoneForMatch(clean);
    if (normPhone) {
      const byNorm = allContacts.find(
        (c) => c.phone_number && normalizePhoneForMatch(c.phone_number) === normPhone
      );
      if (byNorm) return byNorm;
    }

    const lower = clean.toLowerCase();
    const contexts = new Map<string, EntityContextRecord>();
    for (const ctx of this.db.listEntityContexts("contact")) {
      contexts.set(ctx.entity_id, ctx);
    }

    // Exact case-insensitive match on names & aliases
    for (const c of allContacts) {
      const candidates = [
        c.display_name,
        c.contact_name,
        c.nickname,
        c.profile_full_name,
        c.username,
      ].filter((x): x is string => Boolean(x));
      const ctx = contexts.get(c.id);
      if (ctx) {
        candidates.push(...parseJsonSafe<string[]>(ctx.aliases_json, []));
      }
      if (candidates.some((name) => name.trim().toLowerCase() === lower)) {
        return c;
      }
    }

    // Unique substring match across names, aliases, username, or phone
    const substringHits = allContacts.filter((c) => {
      const fields = [
        c.display_name,
        c.contact_name,
        c.nickname,
        c.profile_full_name,
        c.username,
        c.phone_number,
      ].filter((x): x is string => Boolean(x));
      const ctx = contexts.get(c.id);
      if (ctx) {
        fields.push(...parseJsonSafe<string[]>(ctx.aliases_json, []));
      }
      return fields.some((f) => f.toLowerCase().includes(lower));
    });

    if (substringHits.length === 1) {
      return substringHits[0];
    }
    return null;
  }

  resolveChat(identifier: string): ChatRecord | null {
    const clean = identifier.trim();
    if (!clean) return null;

    const direct = this.db.findChatByIdentifier(clean);
    if (direct) return direct;

    const allChats = this.db.listChats({ include_ignored: true });
    const normPhone = normalizePhoneForMatch(clean);
    if (normPhone) {
      const byPhone = allChats.find(
        (c) =>
          c.id === `dm:${normPhone}` ||
          (c.phone_number && normalizePhoneForMatch(c.phone_number) === normPhone)
      );
      if (byPhone) return byPhone;
    }

    const lower = clean.toLowerCase();
    const chatContexts = new Map<string, EntityContextRecord>();
    for (const ctx of this.db.listEntityContexts("chat")) {
      chatContexts.set(ctx.entity_id, ctx);
    }

    // Exact match on chat custom aliases
    for (const ch of allChats) {
      const ctx = chatContexts.get(ch.id);
      if (!ctx) continue;
      const aliases = parseJsonSafe<string[]>(ctx.aliases_json, []);
      if (aliases.some((a) => a.trim().toLowerCase() === lower)) {
        return ch;
      }
    }

    // Resolve via Contact (allows matching DM chat by nickname, @username, profile name, or contact alias)
    const contact = this.resolveContact(clean);
    if (contact) {
      const dm = this.findDmChatForContact(contact);
      if (dm) return dm;
    }

    // Unique substring match on chat display_name or chat aliases
    const subHits = allChats.filter((ch) => {
      if (ch.display_name.toLowerCase().includes(lower)) return true;
      const ctx = chatContexts.get(ch.id);
      if (ctx) {
        const aliases = parseJsonSafe<string[]>(ctx.aliases_json, []);
        if (aliases.some((a) => a.toLowerCase().includes(lower))) return true;
      }
      return false;
    });
    if (subHits.length === 1) {
      return subHits[0];
    }

    return null;
  }

  resolveOrMaterializeChat(identifier: string): ChatRecord | null {
    const existing = this.resolveChat(identifier);
    if (existing) return existing;

    const contact = this.resolveContact(identifier);
    if (!contact) return null;

    const key = contact.phone_number || contact.uuid || contact.username;
    if (!key) return null;

    return this.db.upsertChat({
      id: `dm:${key}`,
      chat_type: "dm",
      display_name: contact.display_name,
      phone_number: contact.phone_number,
      uuid: contact.uuid,
      metadata_json: JSON.stringify({
        blocked: Boolean(contact.is_blocked),
        archived: Boolean(contact.is_archived),
        username: contact.username,
        about: contact.about,
        aboutEmoji: contact.about_emoji,
        hasAvatar: Boolean(contact.has_avatar),
        messageExpirationTime: contact.message_expiration_time,
      }),
      default_policy: "ignored",
    });
  }

  resolveChatOrThrow(identifier: string): ChatRecord {
    const chat = this.resolveChat(identifier);
    if (!chat) {
      throw new Error(
        `Chat not found: "${identifier}". Call list_chats, search_directory, or sync_contacts_and_groups first.`
      );
    }
    return chat;
  }

  buildGroupMemberViews(chatId: string): GroupMemberView[] {
    const rows = this.db.getGroupMembers(chatId);
    const seen = new Set<string>();
    const views: GroupMemberView[] = [];

    for (const r of rows) {
      const contact =
        (r.contact_id ? this.db.getContact(r.contact_id) : null) ??
        (r.uuid ? this.db.findContactByPhoneOrUuid(r.uuid) : null) ??
        (r.phone_number ? this.db.findContactByPhoneOrUuid(r.phone_number) : null);

      const dedupKey = `${contact?.id ?? r.member_key}|${r.role}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const ctx = contact
        ? this.formatContext(this.db.getEntityContext("contact", contact.id))
        : null;

      const phone = contact?.phone_number ?? r.phone_number ?? null;
      const uuid = contact?.uuid ?? r.uuid ?? null;
      const username = contact?.username ?? r.username ?? null;
      const displayName =
        contact?.display_name ??
        phone ??
        username ??
        uuid ??
        r.member_key;

      views.push({
        member_key: r.member_key,
        contact_id: contact?.id ?? r.contact_id ?? null,
        role: r.role,
        display_name: displayName,
        phone_number: phone,
        uuid,
        username,
        contact_name: contact?.contact_name ?? null,
        nickname: contact?.nickname ?? null,
        profile_full_name: contact?.profile_full_name ?? null,
        about: contact?.about ?? null,
        about_emoji: contact?.about_emoji ?? null,
        signal_note: contact?.signal_note ?? null,
        has_avatar: Boolean(contact?.has_avatar),
        is_blocked: Boolean(contact?.is_blocked),
        is_self: Boolean(contact?.is_self),
        ...(r.label ? { label: r.label } : {}),
        ...(r.label_emoji ? { label_emoji: r.label_emoji } : {}),
        context: ctx,
      });
    }

    const roleOrder: Record<GroupMemberRole, number> = {
      admin: 0,
      member: 1,
      pending: 2,
      requesting: 3,
      banned: 4,
    };

    views.sort((a, b) => {
      const ro = roleOrder[a.role] - roleOrder[b.role];
      if (ro !== 0) return ro;
      return a.display_name.localeCompare(b.display_name);
    });

    return views;
  }

  formatChatListItem(
    chat: ChatRecord,
    opts?: { includeMembers?: boolean }
  ): Record<string, unknown> {
    const meta = parseJsonSafe<ChatMetadataParsed>(chat.metadata_json, {});
    const approvalsChatId = this.db.getSetting("approvals_chat_id");
    const linkedContact = this.findContactForChat(chat);
    const chatCtx = this.db.getEntityContext("chat", chat.id);
    const contactCtx = linkedContact
      ? this.db.getEntityContext("contact", linkedContact.id)
      : null;
    const mergedContext = this.mergeContexts(chatCtx, contactCtx);

    let memberCount = meta.memberCount ?? null;
    let adminCount = meta.adminCount ?? null;
    let members: GroupMemberView[] | undefined;

    if (chat.chat_type === "group") {
      if (opts?.includeMembers || memberCount === null) {
        const allViews = this.buildGroupMemberViews(chat.id);
        const active = allViews.filter(
          (m) => m.role === "admin" || m.role === "member"
        );
        if (allViews.length > 0) {
          memberCount = active.length;
          adminCount = allViews.filter((m) => m.role === "admin").length;
        }
        if (opts?.includeMembers) {
          members = allViews;
        }
      }
    }

    const item: Record<string, unknown> = {
      id: chat.id,
      chat_type: chat.chat_type,
      display_name: chat.display_name,
      phone_number: chat.phone_number ?? linkedContact?.phone_number ?? null,
      uuid: chat.uuid ?? linkedContact?.uuid ?? null,
      username: linkedContact?.username ?? meta.username ?? null,
      group_id: chat.group_id,
      policy: chat.policy,
      is_approvals_chat: chat.id === approvalsChatId,
      last_message_at: chat.last_message_at,
      description: meta.description ?? null,
      member_count: memberCount,
      admin_count: adminCount,
      message_expiration_time:
        meta.messageExpirationTime ?? linkedContact?.message_expiration_time ?? 0,
      about: linkedContact?.about ?? meta.about ?? null,
      about_emoji: linkedContact?.about_emoji ?? meta.aboutEmoji ?? null,
      signal_note: linkedContact?.signal_note ?? null,
      contact_id: linkedContact?.id ?? null,
      context: mergedContext,
      updated_at: chat.updated_at,
    };

    if (members !== undefined) {
      item.members = members;
    }
    return item;
  }

  formatContact(
    contact: ContactRecord,
    opts?: { includeGroups?: boolean }
  ): Record<string, unknown> {
    const dmChat = this.findDmChatForContact(contact);
    const ctx = this.formatContext(
      this.db.getEntityContext("contact", contact.id)
    );

    const out: Record<string, unknown> = {
      id: contact.id,
      display_name: contact.display_name,
      phone_number: contact.phone_number,
      uuid: contact.uuid,
      username: contact.username,
      is_self: Boolean(contact.is_self),
      names: {
        contact_name: contact.contact_name,
        given_name: contact.given_name,
        family_name: contact.family_name,
        nickname: contact.nickname,
        nickname_given_name: contact.nickname_given_name,
        nickname_family_name: contact.nickname_family_name,
      },
      profile: {
        given_name: contact.profile_given_name,
        family_name: contact.profile_family_name,
        full_name: contact.profile_full_name,
        about: contact.about,
        about_emoji: contact.about_emoji,
        has_avatar: Boolean(contact.has_avatar),
        updated_at: contact.profile_updated_at,
      },
      signal_note: contact.signal_note,
      color: contact.color,
      flags: {
        is_blocked: Boolean(contact.is_blocked),
        is_archived: Boolean(contact.is_archived),
        is_hidden: Boolean(contact.is_hidden),
        is_unregistered: Boolean(contact.is_unregistered),
        profile_sharing: Boolean(contact.profile_sharing),
        message_expiration_time: contact.message_expiration_time,
      },
      dm_chat: dmChat
        ? {
            id: dmChat.id,
            policy: dmChat.policy,
            last_message_at: dmChat.last_message_at,
          }
        : null,
      context: ctx,
      updated_at: contact.updated_at,
    };

    if (opts?.includeGroups) {
      const memberships = this.db.getGroupsForContact(contact);
      out.groups = memberships.map((m) => {
        const meta = parseJsonSafe<ChatMetadataParsed>(m.chat.metadata_json, {});
        return {
          chat_id: m.chat.id,
          group_id: m.chat.group_id,
          name: m.chat.display_name,
          role: m.role,
          policy: m.chat.policy,
          description: meta.description ?? null,
          member_count: meta.memberCount ?? null,
        };
      });
    }

    return out;
  }

  enrichMessage(
    msg: MessageRecord & { chat_display_name?: string },
    attachments: unknown[] = []
  ): Record<string, unknown> {
    const senderContact = this.db.findContactByPhoneOrUuid(msg.sender_id);
    const quoteContact = msg.quote_author
      ? this.db.findContactByPhoneOrUuid(msg.quote_author)
      : null;

    const rawMentions = parseJsonSafe<unknown[]>(msg.mentions_json, []);
    const resolvedMentions = rawMentions.map((m) => {
      if (typeof m === "string") {
        const parsed = parseMentionString(m);
        if (!parsed) return m;
        const mc = this.db.findContactByPhoneOrUuid(parsed.author);
        return {
          start: parsed.start,
          length: parsed.length,
          uuid: mc?.uuid ?? null,
          phone_number: mc?.phone_number ?? (parsed.author.startsWith("+") ? parsed.author : null),
          display_name: mc?.display_name ?? parsed.author,
        };
      }
      if (!m || typeof m !== "object") return m;
      const obj = m as Record<string, unknown>;
      const uuid = typeof obj.uuid === "string" ? obj.uuid : null;
      const number = typeof obj.number === "string" ? obj.number : null;
      const mc =
        (uuid ? this.db.findContactByPhoneOrUuid(uuid) : null) ??
        (number ? this.db.findContactByPhoneOrUuid(number) : null);
      return {
        ...obj,
        display_name: mc?.display_name ?? obj.name ?? number ?? uuid ?? null,
        phone_number: mc?.phone_number ?? number,
        uuid: mc?.uuid ?? uuid,
      };
    });

    const renderedBody = renderBodyWithMentions(
      msg.body,
      resolvedMentions as Array<{
        start?: unknown;
        length?: unknown;
        display_name?: unknown;
        name?: unknown;
      }>
    );

    const isSelf = Boolean(msg.is_from_self || msg.is_hub_sent);
    const resolvedSenderName = isSelf
      ? msg.sender_name
      : senderContact?.display_name ?? msg.sender_name;

    const parsedExtras = parseJsonSafe<Record<string, unknown> | null>(
      msg.extras_json,
      null
    );

    return {
      ...msg,
      body: renderedBody,
      signal_timestamp_iso: new Date(msg.signal_timestamp).toISOString(),
      sender_display_name: resolvedSenderName,
      sender_phone: senderContact?.phone_number ?? null,
      sender_uuid: senderContact?.uuid ?? null,
      sender_username: senderContact?.username ?? null,
      quote_author_name: quoteContact?.display_name ?? null,
      mentions: resolvedMentions,
      attachments,
      ...(parsedExtras ? { extras: parsedExtras } : {}),
    };
  }

  private hydrateStoredAttachments(attachmentsJson: string | null): unknown[] {
    if (!attachmentsJson) return [];
    const parsed = parseJsonSafe<unknown[]>(attachmentsJson, []);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => {
      if (
        item &&
        typeof item === "object" &&
        "id" in item &&
        typeof (item as { id?: unknown }).id === "string"
      ) {
        const stored = this.db.getAttachment((item as { id: string }).id);
        if (stored) return this.attachmentService.formatSummary(stored);
      }
      return item;
    });
  }

  async getChatContext(
    chatIdentifier: string,
    opts?: {
      include_recent_messages?: boolean;
      message_limit?: number;
      include_attachments?: boolean;
      include_drafts?: boolean;
      refresh?: boolean;
    }
  ): Promise<Record<string, unknown>> {
    if (opts?.refresh) {
      await this.signalClient.syncDirectory();
    }

    const chat = this.resolveChat(chatIdentifier);
    if (!chat) {
      // Allow inspecting a group-only member as a virtual DM dossier
      const contact = this.resolveContact(chatIdentifier);
      if (contact) {
        const dmDossier = await this.getContactDossier(contact.id, {
          include_recent_messages: opts?.include_recent_messages,
          message_limit: opts?.message_limit,
          refresh: false,
        });
        return {
          chat: {
            id: `dm:${contact.phone_number ?? contact.uuid ?? contact.username ?? contact.id}`,
            virtual: true,
            chat_type: "dm",
            display_name: contact.display_name,
            phone_number: contact.phone_number,
            uuid: contact.uuid,
            username: contact.username,
            policy: "ignored",
            is_approvals_chat: false,
            note: "No standalone DM thread exists yet; this person appears via synced contacts/groups. Call set_chat_policy to materialize & enable DM permissions.",
          },
          contact: dmDossier.contact,
          shared_groups: (dmDossier.contact as { groups?: unknown[] }).groups ?? [],
          context: (dmDossier.contact as { context?: unknown }).context ?? null,
          messages_access: "blocked_ignored_policy",
          messages_access_note:
            "Virtual DM chat is not enabled ('ignored'). Metadata and group memberships are visible; DM messages cannot be read or sent until enabled.",
          recent_messages: [],
          recent_attachments: [],
          drafts: [],
        };
      }
      throw new Error(
        `Chat or contact not found: "${chatIdentifier}". Call list_chats, list_contacts, or sync_contacts_and_groups first.`
      );
    }

    const meta = parseJsonSafe<ChatMetadataParsed>(chat.metadata_json, {});
    const approvalsChatId = this.db.getSetting("approvals_chat_id");
    const isApprovalsChat = chat.id === approvalsChatId;
    const canReadMessages = chat.policy !== "ignored" || isApprovalsChat;

    const baseChatInfo = this.formatChatListItem(chat, { includeMembers: false });

    const response: Record<string, unknown> = {
      chat: {
        ...baseChatInfo,
        permissions:
          chat.chat_type === "group"
            ? {
                add_member: meta.permissionAddMember ?? null,
                edit_details: meta.permissionEditDetails ?? null,
                send_message: meta.permissionSendMessage ?? null,
              }
            : null,
        group_invite_link: meta.groupInviteLink ?? null,
        is_member: meta.isMember ?? null,
        is_blocked: meta.isBlocked ?? meta.blocked ?? false,
      },
      context: baseChatInfo.context,
    };

    if (chat.chat_type === "group") {
      const allMembers = this.buildGroupMemberViews(chat.id);
      const activeMembers = allMembers.filter(
        (m) => m.role === "admin" || m.role === "member"
      );
      const pendingMembers = allMembers.filter((m) => m.role === "pending");
      const requestingMembers = allMembers.filter((m) => m.role === "requesting");
      const bannedMembers = allMembers.filter((m) => m.role === "banned");
      const missingNumbersCount = allMembers.filter((m) => !m.phone_number).length;

      response.group_roster = {
        total_active: activeMembers.length,
        admin_count: allMembers.filter((m) => m.role === "admin").length,
        members: activeMembers,
        pending_members: pendingMembers,
        requesting_members: requestingMembers,
        banned_members: bannedMembers,
        ...(missingNumbersCount > 0
          ? {
              phone_number_privacy_note: `${missingNumbersCount} member(s) have phone_number=null due to Signal's phone number privacy setting (they are identified by UUID, profile name, and/or Signal username).`,
            }
          : {}),
      };
    } else {
      const contact = this.findContactForChat(chat);
      const formattedContact = contact
        ? this.formatContact(contact, { includeGroups: true })
        : null;
      response.contact = formattedContact;
      response.shared_groups =
        (formattedContact as { groups?: unknown[] } | null)?.groups ?? [];
    }

    if (canReadMessages) {
      response.messages_access = "allowed";
      response.stored_message_count = this.db.getChatMessageCount(chat.id);

      if (opts?.include_recent_messages !== false) {
        const limit = Math.min(Math.max(opts?.message_limit ?? 20, 1), 100);
        const rawMsgs = this.db.getMessages({ chat_id: chat.id, limit });
        response.recent_messages = rawMsgs.map((m) =>
          this.enrichMessage(m, this.hydrateStoredAttachments(m.attachments_json))
        );

        const participantMap = new Map<
          string,
          { sender_id: string; sender_name: string; message_count: number; last_seen: number }
        >();
        for (const m of rawMsgs) {
          const prev = participantMap.get(m.sender_id);
          const contact = this.db.findContactByPhoneOrUuid(m.sender_id);
          const bestName =
            m.is_from_self || m.is_hub_sent
              ? m.sender_name
              : contact?.display_name ?? m.sender_name;
          if (!prev) {
            participantMap.set(m.sender_id, {
              sender_id: m.sender_id,
              sender_name: bestName,
              message_count: 1,
              last_seen: m.signal_timestamp,
            });
          } else {
            prev.message_count++;
            prev.last_seen = Math.max(prev.last_seen, m.signal_timestamp);
          }
        }
        response.active_participants = [...participantMap.values()];
      } else {
        response.recent_messages = [];
      }

      if (opts?.include_attachments) {
        response.recent_attachments = this.db
          .listAttachments({ chat_id: chat.id, limit: 20 })
          .map((a) => this.attachmentService.formatSummary(a));
      }

      if (opts?.include_drafts) {
        response.drafts = this.db
          .listDrafts({ chat_id: chat.id, limit: 20 })
          .map((d) => ({
            ...d,
            attachments: this.attachmentService.resolveDraftAttachmentSummaries(
              d.attachments_json
            ),
          }));
      }
    } else {
      response.messages_access = "blocked_ignored_policy";
      response.messages_access_note =
        "Chat policy is 'ignored'. Full directory, profile, group member roster, and custom context notes are provided above, while message bodies remain blocked until policy is changed from 'ignored'.";
      response.recent_messages = [];
      response.recent_attachments = [];
      response.drafts = [];
    }

    return response;
  }

  async getContactDossier(
    contactIdentifier: string,
    opts?: {
      include_recent_messages?: boolean;
      message_limit?: number;
      include_identities?: boolean;
      refresh?: boolean;
    }
  ): Promise<Record<string, unknown>> {
    if (opts?.refresh) {
      await this.signalClient.syncDirectory();
    }

    const contact = this.resolveContact(contactIdentifier);
    if (!contact) {
      throw new Error(
        `Contact not found or ambiguous: "${contactIdentifier}". Call list_contacts or search_directory with a narrower query.`
      );
    }

    const formatted = this.formatContact(contact, { includeGroups: true });
    const dmChat = this.findDmChatForContact(contact);
    const approvalsChatId = this.db.getSetting("approvals_chat_id");
    const canReadDm =
      Boolean(dmChat) &&
      (dmChat!.policy !== "ignored" || dmChat!.id === approvalsChatId);

    const limit = Math.min(Math.max(opts?.message_limit ?? 15, 1), 100);
    let recentDmMessages: unknown[] = [];
    let dmMessagesAccess = dmChat ? "blocked_ignored_policy" : "no_dm_chat";

    if (canReadDm && dmChat) {
      dmMessagesAccess = "allowed";
      if (opts?.include_recent_messages !== false) {
        recentDmMessages = this.db
          .getMessages({ chat_id: dmChat.id, limit })
          .map((m) =>
            this.enrichMessage(m, this.hydrateStoredAttachments(m.attachments_json))
          );
      }
    }

    let recentGroupMessagesByContact: unknown[] = [];
    if (opts?.include_recent_messages !== false) {
      const senderIds = [
        contact.phone_number,
        contact.uuid,
        contact.username,
      ].filter((x): x is string => Boolean(x));
      recentGroupMessagesByContact = this.db
        .getMessagesBySender(senderIds, {
          limit,
          excludeChatId: dmChat?.id,
        })
        .map((m) =>
          this.enrichMessage(m, this.hydrateStoredAttachments(m.attachments_json))
        );
    }

    let identities: unknown[] | undefined;
    if (opts?.include_identities) {
      const targetId = contact.phone_number ?? contact.uuid ?? undefined;
      try {
        identities = await this.signalClient.listIdentities(targetId);
      } catch (err) {
        identities = [{ error: (err as Error).message }];
      }
    }

    return {
      contact: formatted,
      dm_messages_access: dmMessagesAccess,
      recent_dm_messages: recentDmMessages,
      recent_group_messages_by_contact: recentGroupMessagesByContact,
      ...(identities !== undefined ? { identities } : {}),
    };
  }

  async listContacts(filters?: {
    query?: string;
    group?: string;
    has_phone_number?: boolean;
    include_blocked?: boolean;
    refresh?: boolean;
    limit?: number;
  }): Promise<Record<string, unknown>> {
    if (filters?.refresh) {
      await this.signalClient.syncDirectory();
    }

    const roleByContactId = new Map<string, GroupMemberRole>();
    let allowedContactIds: Set<string> | null = null;
    let groupSummary: { id: string; display_name: string } | null = null;

    if (filters?.group) {
      const groupChat = this.resolveChat(filters.group);
      if (!groupChat || groupChat.chat_type !== "group") {
        throw new Error(`Group chat not found: "${filters.group}"`);
      }
      groupSummary = { id: groupChat.id, display_name: groupChat.display_name };
      allowedContactIds = new Set<string>();
      for (const m of this.buildGroupMemberViews(groupChat.id)) {
        if (m.contact_id) {
          allowedContactIds.add(m.contact_id);
          roleByContactId.set(m.contact_id, m.role);
        }
      }
    }

    let allContacts = this.db.listContacts({
      include_blocked: filters?.include_blocked,
      has_phone_number: filters?.has_phone_number,
      limit: 1000,
    });

    if (allowedContactIds) {
      allContacts = allContacts.filter((c) => allowedContactIds!.has(c.id));
    }

    if (filters?.query && filters.query.trim()) {
      const q = filters.query.trim().toLowerCase();
      const contexts = new Map<string, EntityContextRecord>();
      for (const ctx of this.db.listEntityContexts("contact")) {
        contexts.set(ctx.entity_id, ctx);
      }
      allContacts = allContacts.filter((c) => {
        const fields = [
          c.display_name,
          c.contact_name,
          c.given_name,
          c.family_name,
          c.nickname,
          c.profile_full_name,
          c.phone_number,
          c.uuid,
          c.username,
          c.about,
          c.signal_note,
        ].filter((x): x is string => Boolean(x));
        if (fields.some((f) => f.toLowerCase().includes(q))) return true;
        const ctx = contexts.get(c.id);
        if (ctx) {
          const ctxFields = [
            ctx.relationship,
            ctx.notes,
            ctx.preferred_language,
            ctx.tone,
            ...parseJsonSafe<string[]>(ctx.aliases_json, []),
            ...parseJsonSafe<string[]>(ctx.tags_json, []),
          ].filter((x): x is string => Boolean(x));
          if (ctxFields.some((f) => f.toLowerCase().includes(q))) return true;
        }
        return false;
      });
    }

    const limit = Math.min(Math.max(filters?.limit ?? 100, 1), 500);
    const sliced = allContacts.slice(0, limit);

    return {
      total_matching: allContacts.length,
      ...(groupSummary ? { group_filter: groupSummary } : {}),
      contacts: sliced.map((c) => {
        const formatted = this.formatContact(c, { includeGroups: true });
        if (roleByContactId.has(c.id)) {
          formatted.group_role = roleByContactId.get(c.id);
        }
        return formatted;
      }),
    };
  }

  listRichChats(filters?: {
    query?: string;
    policy?: "ignored" | "read_only" | "draft_only" | "auto_send";
    chat_type?: "dm" | "group" | "self";
    include_ignored?: boolean;
    include_approvals?: boolean;
    include_members?: boolean;
  }): Array<Record<string, unknown>> {
    const baseChats = this.db.listChats({
      policy: filters?.policy,
      chat_type: filters?.chat_type,
      include_ignored: filters?.include_ignored,
      include_approvals: filters?.include_approvals,
    });

    let matched = baseChats;
    if (filters?.query && filters.query.trim()) {
      const q = filters.query.trim().toLowerCase();
      const normPhone = normalizePhoneForMatch(q);

      matched = baseChats.filter((ch) => {
        const meta = parseJsonSafe<ChatMetadataParsed>(ch.metadata_json, {});
        const contact = this.findContactForChat(ch);
        const chatCtx = this.formatContext(this.db.getEntityContext("chat", ch.id));
        const contactCtx = contact
          ? this.formatContext(this.db.getEntityContext("contact", contact.id))
          : null;

        const directFields = [
          ch.display_name,
          ch.id,
          ch.phone_number,
          ch.uuid,
          meta.description,
          contact?.contact_name,
          contact?.nickname,
          contact?.profile_full_name,
          contact?.username,
          contact?.about,
          contact?.signal_note,
          ...(chatCtx?.aliases ?? []),
          ...(chatCtx?.tags ?? []),
          chatCtx?.notes,
          ...(contactCtx?.aliases ?? []),
          ...(contactCtx?.tags ?? []),
          contactCtx?.notes,
        ].filter((x): x is string => Boolean(x));

        if (directFields.some((f) => f.toLowerCase().includes(q))) return true;
        if (
          normPhone &&
          ch.phone_number &&
          normalizePhoneForMatch(ch.phone_number) === normPhone
        ) {
          return true;
        }
        if (ch.chat_type === "group") {
          const members = this.buildGroupMemberViews(ch.id);
          if (
            members.some((m) =>
              [
                m.display_name,
                m.phone_number,
                m.username,
                m.nickname,
                m.profile_full_name,
                ...(m.context?.aliases ?? []),
              ]
                .filter((x): x is string => Boolean(x))
                .some((f) => f.toLowerCase().includes(q))
            )
          ) {
            return true;
          }
        }
        return false;
      });
    }

    return matched.map((ch) =>
      this.formatChatListItem(ch, { includeMembers: Boolean(filters?.include_members) })
    );
  }

  searchDirectory(
    query: string,
    opts?: { include_messages?: boolean; limit?: number }
  ): Record<string, unknown> {
    const q = query.trim().toLowerCase();
    const limit = Math.min(Math.max(opts?.limit ?? 25, 1), 100);
    if (!q) {
      return { query, contacts: [], chats: [], messages: [] };
    }

    const normPhone = normalizePhoneForMatch(q);
    const contactContexts = new Map<string, FormattedContextNote>();
    for (const ctx of this.db.listEntityContexts("contact")) {
      const formatted = this.formatContext(ctx);
      if (formatted) contactContexts.set(ctx.entity_id, formatted);
    }

    const chatContexts = new Map<string, FormattedContextNote>();
    for (const ctx of this.db.listEntityContexts("chat")) {
      const formatted = this.formatContext(ctx);
      if (formatted) chatContexts.set(ctx.entity_id, formatted);
    }

    const allContacts = this.db.listContacts({ include_blocked: true, limit: 1000 });
    const matchingContacts: Array<{ contact: ContactRecord; reasons: string[] }> = [];

    for (const c of allContacts) {
      const reasons: string[] = [];
      const checkField = (label: string, val: string | null | undefined) => {
        if (val && val.toLowerCase().includes(q)) reasons.push(label);
      };
      checkField("display_name", c.display_name);
      checkField("contact_name", c.contact_name);
      checkField("nickname", c.nickname);
      checkField("profile_name", c.profile_full_name);
      checkField("phone_number", c.phone_number);
      if (normPhone && c.phone_number && normalizePhoneForMatch(c.phone_number) === normPhone) {
        if (!reasons.includes("phone_number")) reasons.push("phone_number");
      }
      checkField("uuid", c.uuid);
      checkField("username", c.username);
      checkField("about", c.about);
      checkField("signal_note", c.signal_note);

      const ctx = contactContexts.get(c.id);
      if (ctx) {
        if (ctx.aliases.some((a) => a.toLowerCase().includes(q))) reasons.push("alias");
        if (ctx.tags.some((t) => t.toLowerCase().includes(q))) reasons.push("tag");
        checkField("relationship", ctx.relationship);
        checkField("custom_notes", ctx.notes);
      }

      if (reasons.length > 0) {
        matchingContacts.push({ contact: c, reasons });
      }
    }

    const matchingContactIds = new Set(matchingContacts.map((m) => m.contact.id));
    const allChats = this.db.listChats({ include_ignored: true });
    const matchingChats: Array<{ chat: ChatRecord; reasons: string[] }> = [];

    for (const ch of allChats) {
      const reasons: string[] = [];
      const meta = parseJsonSafe<ChatMetadataParsed>(ch.metadata_json, {});
      if (ch.display_name.toLowerCase().includes(q)) reasons.push("name");
      if (ch.phone_number && ch.phone_number.toLowerCase().includes(q)) {
        reasons.push("phone_number");
      } else if (normPhone && ch.phone_number && normalizePhoneForMatch(ch.phone_number) === normPhone) {
        reasons.push("phone_number");
      }
      if (meta.description && meta.description.toLowerCase().includes(q)) {
        reasons.push("description");
      }
      const chatCtx = chatContexts.get(ch.id);
      if (chatCtx) {
        if (chatCtx.aliases.some((a) => a.toLowerCase().includes(q))) reasons.push("alias");
        if (chatCtx.tags.some((t) => t.toLowerCase().includes(q))) reasons.push("tag");
        if (chatCtx.relationship?.toLowerCase().includes(q)) reasons.push("relationship");
        if (chatCtx.notes?.toLowerCase().includes(q)) reasons.push("custom_notes");
      }

      const linkedContact = this.findContactForChat(ch);
      if (linkedContact && matchingContactIds.has(linkedContact.id)) {
        reasons.push("linked_contact");
      }

      if (ch.chat_type === "group") {
        const members = this.buildGroupMemberViews(ch.id);
        for (const m of members) {
          if (m.contact_id && matchingContactIds.has(m.contact_id)) {
            reasons.push(`member:${m.display_name}`);
          }
        }
      }

      if (reasons.length > 0) {
        matchingChats.push({
          chat: ch,
          reasons: [...new Set(reasons)],
        });
      }
    }

    const messages = opts?.include_messages
      ? this.db
          .searchMessages({ query: query.trim(), limit })
          .map((m) =>
            this.enrichMessage(m, this.hydrateStoredAttachments(m.attachments_json))
          )
      : [];

    return {
      query,
      contacts: matchingContacts.slice(0, limit).map((m) => ({
        ...this.formatContact(m.contact, { includeGroups: true }),
        matched_via: m.reasons,
      })),
      chats: matchingChats.slice(0, limit).map((m) => ({
        ...this.formatChatListItem(m.chat, {
          includeMembers: m.chat.chat_type === "group",
        }),
        matched_via: m.reasons,
      })),
      ...(opts?.include_messages ? { messages } : {}),
    };
  }

  setContextNote(input: {
    target: string;
    target_type?: "auto" | "contact" | "chat";
    aliases?: string[] | null;
    relationship?: string | null;
    tags?: string[] | null;
    preferred_language?: string | null;
    tone?: string | null;
    notes?: string | null;
    updated_by: string;
  }): {
    entity_type: "contact" | "chat";
    entity_id: string;
    display_name: string;
    context: FormattedContextNote;
  } {
    const mode = input.target_type ?? "auto";
    let entityType: "contact" | "chat";
    let entityId: string;
    let displayName: string;

    if (mode === "contact") {
      const contact = this.resolveContact(input.target);
      if (!contact) {
        throw new Error(`Contact not found: "${input.target}"`);
      }
      entityType = "contact";
      entityId = contact.id;
      displayName = contact.display_name;
    } else if (mode === "chat") {
      const chat = this.resolveOrMaterializeChat(input.target);
      if (!chat) {
        throw new Error(`Chat not found: "${input.target}"`);
      }
      entityType = "chat";
      entityId = chat.id;
      displayName = chat.display_name;
    } else {
      const explicitGroupOrSelf =
        input.target.startsWith("group:") || input.target.startsWith("self:");
      const chat = this.resolveChat(input.target);
      if (
        explicitGroupOrSelf ||
        (chat && (chat.chat_type === "group" || chat.chat_type === "self"))
      ) {
        if (!chat) {
          throw new Error(`Chat not found: "${input.target}"`);
        }
        entityType = "chat";
        entityId = chat.id;
        displayName = chat.display_name;
      } else {
        const contact = this.resolveContact(input.target);
        if (contact) {
          entityType = "contact";
          entityId = contact.id;
          displayName = contact.display_name;
        } else if (chat) {
          entityType = "chat";
          entityId = chat.id;
          displayName = chat.display_name;
        } else {
          throw new Error(
            `Target not found as a contact or chat: "${input.target}". Sync directory first.`
          );
        }
      }
    }

    const saved = this.db.upsertEntityContext({
      entity_type: entityType,
      entity_id: entityId,
      aliases: input.aliases,
      relationship: input.relationship,
      tags: input.tags,
      preferred_language: input.preferred_language,
      tone: input.tone,
      notes: input.notes,
      updated_by: input.updated_by,
    });

    return {
      entity_type: entityType,
      entity_id: entityId,
      display_name: displayName,
      context: this.formatContext(saved)!,
    };
  }

  getCompactEventContext(
    chatId: string,
    senderId: string,
    isFromSelf = false
  ): {
    senderContext: Record<string, unknown> | null;
    chatContext: Record<string, unknown> | null;
  } {
    const chat = this.db.getChat(chatId);
    const senderContact = !isFromSelf
      ? this.db.findContactByPhoneOrUuid(senderId)
      : null;

    let senderContext: Record<string, unknown> | null = null;
    if (senderContact) {
      const ctx = this.formatContext(
        this.db.getEntityContext("contact", senderContact.id)
      );
      const sharedGroups = this.db
        .getGroupsForContact(senderContact)
        .filter((g) => g.role === "admin" || g.role === "member")
        .map((g) => g.chat.display_name);

      senderContext = {
        contactId: senderContact.id,
        displayName: senderContact.display_name,
        ...(senderContact.nickname ? { nickname: senderContact.nickname } : {}),
        ...(senderContact.phone_number
          ? { phoneNumber: senderContact.phone_number }
          : {}),
        ...(senderContact.uuid ? { uuid: senderContact.uuid } : {}),
        ...(senderContact.username ? { username: senderContact.username } : {}),
        ...(senderContact.about ? { about: senderContact.about } : {}),
        ...(senderContact.signal_note
          ? { signalNote: senderContact.signal_note }
          : {}),
        ...(ctx?.relationship ? { relationship: ctx.relationship } : {}),
        ...(ctx?.tags.length ? { tags: ctx.tags } : {}),
        ...(ctx?.notes ? { notes: ctx.notes } : {}),
        ...(sharedGroups.length ? { sharedGroups } : {}),
      };
    }

    let chatContext: Record<string, unknown> | null = null;
    if (chat) {
      const meta = parseJsonSafe<ChatMetadataParsed>(chat.metadata_json, {});
      const chatCtx = this.formatContext(
        this.db.getEntityContext("chat", chat.id)
      );

      if (chat.chat_type === "group") {
        const members = this.buildGroupMemberViews(chat.id).filter(
          (m) => m.role === "admin" || m.role === "member"
        );
        chatContext = {
          ...(meta.description ? { description: meta.description } : {}),
          memberCount: members.length || meta.memberCount || 0,
          adminCount:
            members.filter((m) => m.role === "admin").length ||
            meta.adminCount ||
            0,
          ...(members.length > 0 && members.length <= 25
            ? {
                members: members.map((m) => ({
                  name: m.display_name,
                  role: m.role,
                  phone: m.phone_number,
                  uuid: m.uuid,
                  username: m.username,
                })),
              }
            : {}),
          ...(chatCtx?.aliases.length ? { aliases: chatCtx.aliases } : {}),
          ...(chatCtx?.relationship ? { relationship: chatCtx.relationship } : {}),
          ...(chatCtx?.tags.length ? { tags: chatCtx.tags } : {}),
          ...(chatCtx?.notes ? { notes: chatCtx.notes } : {}),
        };
      } else {
        const dmContact = this.findContactForChat(chat);
        const dmContactCtx = dmContact
          ? this.db.getEntityContext("contact", dmContact.id)
          : null;
        const merged = this.mergeContexts(
          this.db.getEntityContext("chat", chat.id),
          dmContactCtx
        );
        if (dmContact || merged) {
          chatContext = {
            ...(dmContact?.phone_number
              ? { phoneNumber: dmContact.phone_number }
              : {}),
            ...(dmContact?.uuid ? { uuid: dmContact.uuid } : {}),
            ...(dmContact?.username ? { username: dmContact.username } : {}),
            ...(dmContact?.about ? { about: dmContact.about } : {}),
            ...(merged?.aliases.length ? { aliases: merged.aliases } : {}),
            ...(merged?.relationship ? { relationship: merged.relationship } : {}),
            ...(merged?.tags.length ? { tags: merged.tags } : {}),
            ...(merged?.notes ? { notes: merged.notes } : {}),
          };
        }
      }
    }

    return { senderContext, chatContext };
  }
}
