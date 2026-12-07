import { randomUUID } from "node:crypto";
import { ChatType, GroupMemberRole, HubDatabase } from "../db/database.js";

export interface SignalAccountInfo {
  number?: string;
  uuid?: string;
}

export interface SignalGroupInfo {
  id: string;
  name?: string;
  description?: string;
  isMember?: boolean;
  isBlocked?: boolean;
  messageExpirationTime?: number;
  members?: unknown[];
  admins?: unknown[];
  pendingMembers?: unknown[];
  requestingMembers?: unknown[];
  banned?: unknown[];
  permissionAddMember?: string;
  permissionEditDetails?: string;
  permissionSendMessage?: string;
  groupInviteLink?: string | null;
}

export interface SignalProfileInfo {
  lastUpdateTimestamp?: number;
  givenName?: string;
  familyName?: string;
  about?: string;
  aboutEmoji?: string;
  hasAvatar?: boolean;
}

export interface SignalContactInfo {
  number?: string;
  uuid?: string;
  username?: string;
  name?: string;
  profileName?: string;
  givenName?: string;
  familyName?: string;
  nickName?: string;
  nickNameGivenName?: string;
  nickNameFamilyName?: string;
  note?: string;
  color?: string;
  blocked?: boolean;
  isBlocked?: boolean;
  isArchived?: boolean;
  isHidden?: boolean;
  unregistered?: boolean;
  profileSharing?: boolean;
  messageExpirationTime?: number;
  profile?: SignalProfileInfo;
}

export interface NormalizedMemberRef {
  memberKey: string;
  phone_number: string | null;
  uuid: string | null;
  username: string | null;
  label?: string | null;
  label_emoji?: string | null;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeMemberRef(ref: unknown): NormalizedMemberRef | null {
  if (!ref) return null;
  if (typeof ref === "string") {
    const s = ref.trim();
    if (!s) return null;
    if (s.startsWith("+")) {
      return { memberKey: s, phone_number: s, uuid: null, username: null, label: null, label_emoji: null };
    }
    if (UUID_REGEX.test(s)) {
      return { memberKey: s, phone_number: null, uuid: s, username: null, label: null, label_emoji: null };
    }
    return { memberKey: s, phone_number: null, uuid: null, username: s, label: null, label_emoji: null };
  }
  if (typeof ref === "object") {
    const obj = ref as Record<string, unknown>;
    const number =
      typeof obj.number === "string" && obj.number.trim() ? obj.number.trim() : null;
    const uuid =
      typeof obj.uuid === "string" && obj.uuid.trim() ? obj.uuid.trim() : null;
    const username =
      typeof obj.username === "string" && obj.username.trim()
        ? obj.username.trim()
        : null;
    const label =
      typeof obj.label === "string" && obj.label.trim() ? obj.label.trim() : null;
    const label_emoji =
      typeof obj.labelEmoji === "string" && obj.labelEmoji.trim()
        ? obj.labelEmoji.trim()
        : null;
    const memberKey = uuid ?? number ?? username;
    if (!memberKey) return null;
    return { memberKey, phone_number: number, uuid, username, label, label_emoji };
  }
  return null;
}

export function computeContactDisplayName(
  c: SignalContactInfo,
  fallback: string
): string {
  const clean = (v?: string | null): string | null => {
    const t = v?.trim();
    return t && t.length > 0 ? t : null;
  };
  const addressFullName = [clean(c.givenName), clean(c.familyName)]
    .filter(Boolean)
    .join(" ")
    .trim();
  const nickFullName = [clean(c.nickNameGivenName), clean(c.nickNameFamilyName)]
    .filter(Boolean)
    .join(" ")
    .trim();
  const profileFullName = [clean(c.profile?.givenName), clean(c.profile?.familyName)]
    .filter(Boolean)
    .join(" ")
    .trim();

  return (
    clean(c.name) ||
    (addressFullName || null) ||
    clean(c.nickName) ||
    (nickFullName || null) ||
    (profileFullName || null) ||
    clean(c.profileName) ||
    clean(c.username) ||
    clean(c.number) ||
    clean(c.uuid) ||
    fallback
  );
}

function detectImageMime(buf: Buffer): string {
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png";
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString("ascii") === "GIF8") {
    return "image/gif";
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return "image/jpeg";
}

interface JsonRpcResponse<T> {
  jsonrpc: string;
  id?: string | number | null;
  result?: T;
  error?: { code?: number; message?: string; data?: unknown };
}

/**
 * Token bucket rate limiter to prevent triggering Signal anti-spam limits.
 * Refills at 1 token/second with a small burst of 3.
 */
class TokenBucketLimiter {
  private tokens: number;
  private lastRefillMs: number;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly capacity = 3,
    private readonly refillPerSec = 1
  ) {
    this.tokens = capacity;
    this.lastRefillMs = Date.now();
  }

  async acquire(): Promise<void> {
    const next = this.queue.then(() => this.waitForToken());
    this.queue = next.catch(() => {});
    return next;
  }

  private async waitForToken(): Promise<void> {
    while (true) {
      const now = Date.now();
      const elapsedSec = (now - this.lastRefillMs) / 1000;
      if (elapsedSec > 0) {
        this.tokens = Math.min(this.capacity, this.tokens + elapsedSec * this.refillPerSec);
        this.lastRefillMs = now;
      }
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      const waitMs = Math.ceil(((1 - this.tokens) / this.refillPerSec) * 1000);
      await new Promise((resolve) => setTimeout(resolve, Math.max(waitMs, 50)));
    }
  }
}

export class SignalCliClient {
  private readonly limiter: TokenBucketLimiter;
  private onLinkedCallback?: () => void;

  constructor(
    private readonly baseUrl: string,
    private readonly db: HubDatabase,
    private readonly fetchImpl: typeof fetch = fetch,
    rateLimit?: { capacity?: number; refillPerSec?: number }
  ) {
    this.limiter = new TokenBucketLimiter(
      rateLimit?.capacity ?? 3,
      rateLimit?.refillPerSec ?? 1
    );
  }

  setOnLinked(cb: () => void): void {
    this.onLinkedCallback = cb;
  }

  async checkHealth(): Promise<boolean> {
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/v1/check`, {
        method: "GET",
        signal: AbortSignal.timeout(5000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async rpc<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs = 15000
  ): Promise<T> {
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: randomUUID(),
      method,
      ...(params !== undefined ? { params } : {}),
    });

    const res = await this.fetchImpl(`${this.baseUrl}/api/v1/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`signal-cli HTTP ${res.status}: ${text || res.statusText}`);
    }

    const text = await res.text();
    if (!text.trim()) {
      return undefined as T;
    }

    const parsed = JSON.parse(text) as JsonRpcResponse<T>;
    if (parsed.error) {
      throw new Error(parsed.error.message || JSON.stringify(parsed.error));
    }
    return parsed.result as T;
  }

  async listAccounts(): Promise<SignalAccountInfo[]> {
    const raw = await this.rpc<unknown>("listAccounts");
    if (!Array.isArray(raw)) return [];
    return raw
      .map((entry): SignalAccountInfo | null => {
        if (typeof entry === "string") {
          return { number: entry };
        }
        if (entry && typeof entry === "object") {
          const obj = entry as Record<string, unknown>;
          return {
            number: typeof obj.number === "string" ? obj.number : undefined,
            uuid: typeof obj.uuid === "string" ? obj.uuid : undefined,
          };
        }
        return null;
      })
      .filter((x): x is SignalAccountInfo => x !== null && Boolean(x.number || x.uuid));
  }

  async getLinkedAccount(): Promise<string | null> {
    const saved = this.db.getSetting("signal_account");
    if (saved) return saved;
    try {
      const accounts = await this.listAccounts();
      const first = accounts[0]?.number ?? accounts[0]?.uuid ?? null;
      if (first) {
        this.db.setSetting("signal_account", first);
        if (accounts[0]?.uuid) {
          this.db.setSetting("signal_uuid", accounts[0].uuid);
        }
      }
      return first;
    } catch {
      return null;
    }
  }

  async startLink(): Promise<{ deviceLinkUri: string }> {
    const result = await this.rpc<{ deviceLinkUri?: string }>("startLink", undefined, 15000);
    if (!result?.deviceLinkUri) {
      throw new Error("signal-cli startLink did not return deviceLinkUri");
    }
    return { deviceLinkUri: result.deviceLinkUri };
  }

  async finishLink(
    deviceLinkUri: string,
    deviceName: string
  ): Promise<{ account: string }> {
    const result = await this.rpc<{
      number?: string;
      account?: string;
      uuid?: string;
    }>(
      "finishLink",
      {
        deviceLinkUri,
        deviceName,
      },
      180000
    );

    const account = result?.number ?? result?.account;
    if (!account) {
      const accounts = await this.listAccounts();
      const fallback = accounts[0]?.number ?? accounts[0]?.uuid;
      if (!fallback) {
        throw new Error("finishLink succeeded but no account number was returned");
      }
      this.db.setSetting("signal_account", fallback);
      if (accounts[0]?.uuid) {
        this.db.setSetting("signal_uuid", accounts[0].uuid);
      }
      await this.syncDirectory(fallback).catch(() => {});
      this.onLinkedCallback?.();
      return { account: fallback };
    }

    this.db.setSetting("signal_account", account);
    if (result?.uuid) {
      this.db.setSetting("signal_uuid", result.uuid);
    }
    await this.syncDirectory(account).catch(() => {});
    this.onLinkedCallback?.();
    return { account };
  }

  async sendSyncRequest(explicitAccount?: string): Promise<void> {
    const account = explicitAccount ?? (await this.getLinkedAccount());
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.rpc("sendSyncRequest", { account }, 20000);
  }

  async syncDirectory(
    explicitAccount?: string,
    opts?: { requestPhoneSync?: boolean; phoneSyncDelayMs?: number }
  ): Promise<{
    account: string;
    groupsCount: number;
    contactsCount: number;
    groupMembershipsCount: number;
    phoneSyncRequested: boolean;
  }> {
    const account = explicitAccount ?? (await this.getLinkedAccount());
    if (!account) {
      throw new Error("No Signal account linked yet");
    }

    let phoneSyncRequested = false;
    if (opts?.requestPhoneSync) {
      try {
        await this.sendSyncRequest(account);
        phoneSyncRequested = true;
        const delayMs = opts.phoneSyncDelayMs ?? 2000;
        if (delayMs > 0) {
          await new Promise((r) => setTimeout(r, delayMs));
        }
      } catch (err) {
        console.warn("[signal-cli] sendSyncRequest failed:", (err as Error).message);
      }
    }

    // Ensure own signal_uuid is captured if missing
    let ownUuid = this.db.getSetting("signal_uuid");
    if (!ownUuid) {
      try {
        const accounts = await this.listAccounts();
        const match =
          accounts.find((a) => a.number === account || a.uuid === account) ??
          accounts[0];
        if (match?.uuid) {
          this.db.setSetting("signal_uuid", match.uuid);
          ownUuid = match.uuid;
        }
      } catch {
        // ignore account lookup errors during sync
      }
    }

    this.db.upsertChat({
      id: `self:${account}`,
      chat_type: "self",
      display_name: "Note to Self",
      phone_number: account.startsWith("+") ? account : null,
      uuid: ownUuid ?? (account.startsWith("+") ? null : account),
      default_policy: "ignored",
    });

    this.db.upsertContact({
      phone_number: account.startsWith("+") ? account : null,
      uuid: ownUuid ?? (account.startsWith("+") ? null : account),
      display_name: "Me",
      is_self: true,
    });

    const parseContactList = (raw: unknown): SignalContactInfo[] =>
      Array.isArray(raw)
        ? (raw as SignalContactInfo[])
        : ((raw as { contacts?: SignalContactInfo[] })?.contacts ?? []);

    let contacts: SignalContactInfo[] = [];
    const directContactKeys = new Set<string>();
    let usedAllRecipients = false;

    try {
      const allRaw = await this.rpc<unknown>(
        "listContacts",
        { account, allRecipients: true },
        25000
      );
      contacts = parseContactList(allRaw);
      usedAllRecipients = true;
    } catch (err) {
      console.warn(
        "[signal-cli] listContacts(allRecipients=true) failed, falling back:",
        (err as Error).message
      );
      const fallbackRaw = await this.rpc<unknown>("listContacts", { account }, 25000);
      contacts = parseContactList(fallbackRaw);
    }

    if (usedAllRecipients && contacts.length > 0) {
      try {
        const directRaw = await this.rpc<unknown>("listContacts", { account }, 20000);
        for (const dc of parseContactList(directRaw)) {
          if (dc.uuid) directContactKeys.add(dc.uuid);
          if (dc.number) directContactKeys.add(dc.number);
          if (dc.username) directContactKeys.add(dc.username);
        }
      } catch {
        // non-fatal
      }
    }

    let contactsCount = 0;
    for (const c of contacts) {
      const identifier = c.number || c.uuid || c.username;
      if (!identifier) continue;

      const clean = (v?: string | null): string | null => {
        const t = v?.trim();
        return t && t.length > 0 ? t : null;
      };
      const contactFullName = [clean(c.givenName), clean(c.familyName)]
        .filter(Boolean)
        .join(" ")
        .trim();
      const nickFullName = [clean(c.nickNameGivenName), clean(c.nickNameFamilyName)]
        .filter(Boolean)
        .join(" ")
        .trim();
      const profileFullName = [clean(c.profile?.givenName), clean(c.profile?.familyName)]
        .filter(Boolean)
        .join(" ")
        .trim();
      const displayName = computeContactDisplayName(c, identifier);
      const isSelf = Boolean(
        (c.number && c.number === account) || (c.uuid && ownUuid && c.uuid === ownUuid)
      );

      this.db.upsertContact({
        phone_number: clean(c.number),
        uuid: clean(c.uuid),
        username: clean(c.username),
        display_name: displayName,
        contact_name: clean(c.name) ?? (contactFullName || null),
        given_name: clean(c.givenName),
        family_name: clean(c.familyName),
        nickname: clean(c.nickName) ?? (nickFullName || null),
        nickname_given_name: clean(c.nickNameGivenName),
        nickname_family_name: clean(c.nickNameFamilyName),
        profile_given_name: clean(c.profile?.givenName),
        profile_family_name: clean(c.profile?.familyName),
        profile_full_name: profileFullName || clean(c.profileName),
        about: clean(c.profile?.about),
        about_emoji: clean(c.profile?.aboutEmoji),
        signal_note: clean(c.note),
        color: clean(c.color),
        is_blocked: Boolean(c.blocked ?? c.isBlocked),
        is_archived: Boolean(c.isArchived),
        is_hidden: Boolean(c.isHidden),
        is_unregistered: Boolean(c.unregistered),
        profile_sharing: Boolean(c.profileSharing),
        message_expiration_time: c.messageExpirationTime ?? 0,
        has_avatar: Boolean(c.profile?.hasAvatar),
        is_self: isSelf,
        profile_updated_at: c.profile?.lastUpdateTimestamp ?? null,
        raw_json: JSON.stringify(c),
        replaceProfileFields: true,
      });
      contactsCount++;

      // Materialize/update DM chat row for direct contacts or existing DM chats
      const existingDm =
        (c.number ? this.db.getChat(`dm:${c.number}`) : null) ??
        (c.uuid ? this.db.getChat(`dm:${c.uuid}`) : null) ??
        this.db.findChatByIdentifier(c.number ?? c.uuid ?? "");

      const isDirectContact =
        (c.uuid && directContactKeys.has(c.uuid)) ||
        (c.number && directContactKeys.has(c.number)) ||
        (c.username && directContactKeys.has(c.username)) ||
        (directContactKeys.size === 0 &&
          (Boolean(c.number) || Boolean(c.name?.trim()) || Boolean(contactFullName) || Boolean(c.nickName?.trim())));

      if (!isSelf && (existingDm || isDirectContact)) {
        const dmChatId = existingDm?.id ?? `dm:${c.number || c.uuid || c.username}`;
        this.db.upsertChat({
          id: dmChatId,
          chat_type: "dm",
          display_name: displayName,
          phone_number: clean(c.number),
          uuid: clean(c.uuid),
          metadata_json: JSON.stringify({
            blocked: Boolean(c.blocked ?? c.isBlocked),
            archived: Boolean(c.isArchived),
            username: clean(c.username),
            about: clean(c.profile?.about),
            aboutEmoji: clean(c.profile?.aboutEmoji),
            hasAvatar: Boolean(c.profile?.hasAvatar),
            messageExpirationTime: c.messageExpirationTime ?? 0,
          }),
          default_policy: "ignored",
        });
      }
    }

    let groupsCount = 0;
    let groupMembershipsCount = 0;

    const groupsRaw = await this.rpc<unknown>("listGroups", { account }, 25000);
    const groups = Array.isArray(groupsRaw)
      ? (groupsRaw as SignalGroupInfo[])
      : ((groupsRaw as { groups?: SignalGroupInfo[] })?.groups ?? []);

    for (const g of groups) {
      if (!g?.id) continue;
      const chatId = `group:${g.id}`;

      const seenActiveKeys = new Set<string>();
      const seenRoleKeys = new Set<string>();
      const memberRows: Array<{
        member_key: string;
        contact_id: string | null;
        phone_number: string | null;
        uuid: string | null;
        username: string | null;
        role: GroupMemberRole;
        label?: string | null;
        label_emoji?: string | null;
      }> = [];

      const pushMember = (rawRef: unknown, role: GroupMemberRole) => {
        const norm = normalizeMemberRef(rawRef);
        if (!norm) return;
        const roleKey = `${norm.memberKey}|${role}`;
        if (seenRoleKeys.has(roleKey)) return;
        if (role === "admin") {
          seenActiveKeys.add(norm.memberKey);
        } else if (role === "member" && seenActiveKeys.has(norm.memberKey)) {
          return;
        }
        if (role === "member") {
          seenActiveKeys.add(norm.memberKey);
        }
        seenRoleKeys.add(roleKey);

        const isSelf = Boolean(
          (norm.phone_number && norm.phone_number === account) ||
            (norm.uuid && ownUuid && norm.uuid === ownUuid)
        );
        const contact = this.db.upsertContact({
          uuid: norm.uuid,
          phone_number: norm.phone_number,
          username: norm.username,
          display_name: isSelf
            ? "Me"
            : norm.phone_number ?? norm.username ?? norm.uuid ?? norm.memberKey,
          is_self: isSelf,
          replaceProfileFields: false,
        });

        memberRows.push({
          member_key: norm.memberKey,
          contact_id: contact.id,
          phone_number: norm.phone_number,
          uuid: norm.uuid,
          username: norm.username,
          role,
          label: norm.label ?? null,
          label_emoji: norm.label_emoji ?? null,
        });
      };

      const rawAdmins = Array.isArray(g.admins) ? g.admins : [];
      const rawMembers = Array.isArray(g.members) ? g.members : [];
      const rawPending = Array.isArray(g.pendingMembers) ? g.pendingMembers : [];
      const rawRequesting = Array.isArray(g.requestingMembers) ? g.requestingMembers : [];
      const rawBanned = Array.isArray(g.banned) ? g.banned : [];

      for (const m of rawAdmins) pushMember(m, "admin");
      for (const m of rawMembers) pushMember(m, "member");
      for (const m of rawPending) pushMember(m, "pending");
      for (const m of rawRequesting) pushMember(m, "requesting");
      for (const m of rawBanned) pushMember(m, "banned");

      const adminCount = memberRows.filter((m) => m.role === "admin").length;
      const activeMemberCount = memberRows.filter(
        (m) => m.role === "admin" || m.role === "member"
      ).length;
      const pendingCount = memberRows.filter((m) => m.role === "pending").length;
      const requestingCount = memberRows.filter((m) => m.role === "requesting").length;
      const bannedCount = memberRows.filter((m) => m.role === "banned").length;

      this.db.upsertChat({
        id: chatId,
        chat_type: "group",
        display_name: g.name?.trim() || g.id,
        group_id: g.id,
        metadata_json: JSON.stringify({
          description: g.description ?? null,
          isMember: g.isMember ?? true,
          isBlocked: Boolean(g.isBlocked),
          messageExpirationTime: g.messageExpirationTime ?? 0,
          permissionAddMember: g.permissionAddMember ?? null,
          permissionEditDetails: g.permissionEditDetails ?? null,
          permissionSendMessage: g.permissionSendMessage ?? null,
          groupInviteLink: g.groupInviteLink ?? null,
          memberCount: activeMemberCount,
          adminCount,
          pendingCount,
          requestingCount,
          bannedCount,
        }),
        default_policy: "ignored",
      });

      this.db.replaceGroupMembers(chatId, memberRows);
      groupsCount++;
      groupMembershipsCount += memberRows.length;
    }

    this.db.setSetting("last_directory_sync_at", new Date().toISOString());
    return {
      account,
      groupsCount,
      contactsCount,
      groupMembershipsCount,
      phoneSyncRequested,
    };
  }

  async getAvatar(opts: {
    groupId?: string;
    recipient?: string;
  }): Promise<{ buffer: Buffer; mimeType: string } | null> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }

    const decodeAvatar = (res: unknown): { buffer: Buffer; mimeType: string } | null => {
      const b64 =
        typeof res === "string"
          ? res
          : res && typeof res === "object"
            ? (res as { data?: string }).data
            : null;
      if (!b64 || typeof b64 !== "string" || !b64.trim()) return null;
      const buf = Buffer.from(b64.trim(), "base64");
      if (buf.length === 0) return null;
      return { buffer: buf, mimeType: detectImageMime(buf) };
    };

    if (opts.groupId) {
      const groupId = opts.groupId.startsWith("group:")
        ? opts.groupId.slice("group:".length)
        : opts.groupId;
      try {
        const res = await this.rpc<unknown>("getAvatar", { account, groupId }, 20000);
        return decodeAvatar(res);
      } catch {
        return null;
      }
    }

    if (opts.recipient) {
      const recipient = opts.recipient.startsWith("dm:")
        ? opts.recipient.slice("dm:".length)
        : opts.recipient.startsWith("self:")
          ? opts.recipient.slice("self:".length)
          : opts.recipient;
      try {
        const res = await this.rpc<unknown>(
          "getAvatar",
          { account, profile: recipient },
          20000
        );
        const decoded = decodeAvatar(res);
        if (decoded) return decoded;
      } catch {
        // Fallback to contact param below
      }
      try {
        const res = await this.rpc<unknown>(
          "getAvatar",
          { account, contact: recipient },
          20000
        );
        return decodeAvatar(res);
      } catch {
        return null;
      }
    }

    return null;
  }

  async listIdentities(recipient?: string): Promise<unknown[]> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    const params: Record<string, unknown> = { account };
    if (recipient) {
      params.number = recipient;
    }
    const res = await this.rpc<unknown>("listIdentities", params, 20000);
    return Array.isArray(res) ? res : [];
  }

  async getUserStatus(opts: {
    recipients?: string[];
    usernames?: string[];
  }): Promise<unknown[]> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    const params: Record<string, unknown> = { account };
    if (opts.recipients && opts.recipients.length > 0) {
      params.recipients = opts.recipients;
    }
    if (opts.usernames && opts.usernames.length > 0) {
      params.usernames = opts.usernames;
    }
    const res = await this.rpc<unknown>("getUserStatus", params, 20000);
    return Array.isArray(res) ? res : [];
  }

  private resolveTargetParams(
    account: string,
    chatId: string
  ): {
    account: string;
    groupId?: string;
    recipient?: string[];
    username?: string[];
    noteToSelf?: boolean;
    chatType: ChatType;
  } {
    if (chatId.startsWith("group:")) {
      return { account, groupId: chatId.slice("group:".length), chatType: "group" };
    }
    if (chatId.startsWith("self:")) {
      return {
        account,
        recipient: [chatId.slice("self:".length)],
        noteToSelf: true,
        chatType: "self",
      };
    }
    if (chatId.startsWith("username:")) {
      return { account, username: [chatId.slice("username:".length)], chatType: "dm" };
    }
    if (chatId.startsWith("dm:")) {
      return { account, recipient: [chatId.slice("dm:".length)], chatType: "dm" };
    }

    const chat = this.db.getChat(chatId);
    if (chat?.chat_type === "group" && chat.group_id) {
      return { account, groupId: chat.group_id, chatType: "group" };
    }
    if (chat?.chat_type === "self") {
      return {
        account,
        recipient: [chat.phone_number || chat.uuid || account],
        noteToSelf: true,
        chatType: "self",
      };
    }
    const target = chat?.phone_number || chat?.uuid || chatId;
    return { account, recipient: [target], chatType: chat?.chat_type ?? "dm" };
  }

  async getAttachment(opts: {
    chatId: string;
    attachmentId: string;
  }): Promise<Buffer> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }

    const target = this.resolveTargetParams(account, opts.chatId);
    const params: Record<string, unknown> = {
      account: target.account,
      id: opts.attachmentId,
    };
    if (target.groupId) {
      params.groupId = target.groupId;
    } else if (target.recipient && target.recipient.length > 0) {
      params.recipient = target.recipient[0];
    }

    const result = await this.rpc<string | { data?: string }>(
      "getAttachment",
      params,
      30000
    );
    const b64 = typeof result === "string" ? result : result?.data;
    if (!b64 || typeof b64 !== "string") {
      throw new Error(
        `signal-cli getAttachment returned no data for ${opts.attachmentId}`
      );
    }
    return Buffer.from(b64, "base64");
  }

  async sendMessage(opts: {
    chatId: string;
    message?: string;
    attachments?: string[];
    quoteTimestamp?: number | null;
    quoteAuthor?: string | null;
    quoteMessage?: string | null;
    mentions?: string[];
    textStyles?: string[];
    editTimestamp?: number | null;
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
  }): Promise<{ timestamp: number }> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }

    await this.limiter.acquire();
    const target = this.resolveTargetParams(account, opts.chatId);

    const params: Record<string, unknown> = {
      account: target.account,
      message: opts.message ?? "",
    };
    if (opts.username && opts.username.trim()) {
      params.username = [opts.username.trim()];
    } else if (target.groupId) {
      params.groupId = target.groupId;
    } else if (target.username) {
      params.username = target.username;
    } else if (target.recipient) {
      params.recipient = target.recipient;
    }
    if (opts.attachments && opts.attachments.length > 0) {
      params.attachments = opts.attachments;
    }
    if (opts.quoteTimestamp && opts.quoteAuthor) {
      params.quoteTimestamp = opts.quoteTimestamp;
      params.quoteAuthor = opts.quoteAuthor;
      if (opts.quoteMessage) {
        params.quoteMessage = opts.quoteMessage;
      }
    }
    if (opts.mentions && opts.mentions.length > 0) {
      params.mention = opts.mentions;
    }
    if (opts.textStyles && opts.textStyles.length > 0) {
      params.textStyle = opts.textStyles;
    }
    if (opts.editTimestamp) {
      params.editTimestamp = opts.editTimestamp;
    }
    if (opts.voiceNote) {
      params.voiceNote = true;
    }
    if (opts.viewOnce) {
      params.viewOnce = true;
    }
    if (opts.noUrgent) {
      params.noUrgent = true;
    }
    if (opts.notifySelf) {
      params.notifySelf = true;
    }
    if (opts.previewUrl) {
      params.previewUrl = opts.previewUrl;
      if (opts.previewTitle) params.previewTitle = opts.previewTitle;
      if (opts.previewDescription) params.previewDescription = opts.previewDescription;
      if (opts.previewImage) params.previewImage = opts.previewImage;
    }
    if (opts.sticker) {
      params.sticker = opts.sticker;
    }

    const timeoutMs =
      (opts.attachments && opts.attachments.length > 0) || opts.previewImage ? 60000 : 20000;
    const result = await this.rpc<{
      timestamp?: number;
      results?: Array<{ timestamp?: number }>;
    }>("send", params, timeoutMs);

    const timestamp =
      result?.timestamp ?? result?.results?.[0]?.timestamp ?? Date.now();
    this.db.recordHubSentTimestamp(timestamp, opts.chatId);
    return { timestamp };
  }

  async sendReaction(opts: {
    chatId: string;
    emoji: string;
    targetAuthor: string;
    targetTimestamp: number;
    remove?: boolean;
  }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }

    await this.limiter.acquire();
    const target = this.resolveTargetParams(account, opts.chatId);
    const params: Record<string, unknown> = {
      account: target.account,
      emoji: opts.emoji,
      targetAuthor: opts.targetAuthor,
      targetTimestamp: opts.targetTimestamp,
      ...(opts.remove ? { remove: true } : {}),
    };
    if (target.groupId) {
      params.groupId = target.groupId;
    } else if (target.recipient) {
      params.recipient = target.recipient;
    }

    await this.rpc("sendReaction", params, 15000);
  }

  async pinMessage(opts: {
    chatId: string;
    targetAuthor: string;
    targetTimestamp: number;
    pinDuration?: number;
  }): Promise<{ pinned: boolean; method?: string; error?: string }> {
    const account = await this.getLinkedAccount();
    if (!account) {
      return { pinned: false, error: "No Signal account linked yet" };
    }

    const target = this.resolveTargetParams(account, opts.chatId);
    const params: Record<string, unknown> = {
      account: target.account,
      targetAuthor: opts.targetAuthor,
      targetTimestamp: opts.targetTimestamp,
      pinDuration: opts.pinDuration ?? -1,
    };
    if (target.groupId) {
      params.groupId = target.groupId;
    } else if (target.recipient) {
      params.recipient = target.recipient;
    }

    try {
      await this.rpc("sendPinMessage", params, 15000);
      return { pinned: true, method: "sendPinMessage" };
    } catch (firstErr) {
      try {
        await this.rpc("pinMessage", params, 15000);
        return { pinned: true, method: "pinMessage" };
      } catch (secondErr) {
        return {
          pinned: false,
          error: (secondErr as Error).message || (firstErr as Error).message,
        };
      }
    }
  }

  async sendTyping(opts: { chatId: string; stop?: boolean }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) return;
    const target = this.resolveTargetParams(account, opts.chatId);
    const params: Record<string, unknown> = {
      account: target.account,
      stop: Boolean(opts.stop),
    };
    if (target.groupId) {
      params.groupId = target.groupId;
    } else if (target.recipient) {
      params.recipient = target.recipient;
    }
    await this.rpc("sendTyping", params, 10000);
  }

  async sendUnpinMessage(opts: {
    chatId: string;
    targetAuthor: string;
    targetTimestamp: number;
  }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const target = this.resolveTargetParams(account, opts.chatId);
    const params: Record<string, unknown> = {
      account: target.account,
      targetAuthor: opts.targetAuthor,
      targetTimestamp: opts.targetTimestamp,
    };
    if (target.groupId) {
      params.groupId = target.groupId;
    } else if (target.recipient) {
      params.recipient = target.recipient;
    }
    await this.rpc("sendUnpinMessage", params, 15000);
  }

  async remoteDelete(opts: {
    chatId: string;
    targetTimestamp: number;
  }): Promise<{ timestamp?: number }> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const target = this.resolveTargetParams(account, opts.chatId);
    const params: Record<string, unknown> = {
      account: target.account,
      targetTimestamp: opts.targetTimestamp,
    };
    if (target.noteToSelf) {
      params.noteToSelf = true;
    } else if (target.groupId) {
      params.groupId = target.groupId;
    } else if (target.recipient) {
      params.recipient = target.recipient;
    }
    const res = await this.rpc<{ timestamp?: number }>("remoteDelete", params, 15000);
    return res ?? {};
  }

  async sendReceipt(opts: {
    recipient: string;
    targetTimestamp: number[];
    type?: "read" | "viewed";
  }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    if (!opts.targetTimestamp || opts.targetTimestamp.length === 0) {
      throw new Error("targetTimestamp must be a non-empty array");
    }
    await this.limiter.acquire();
    await this.rpc(
      "sendReceipt",
      {
        account,
        recipient: opts.recipient,
        targetTimestamp: opts.targetTimestamp,
        type: opts.type ?? "read",
      },
      15000
    );
  }

  async sendPollCreate(opts: {
    chatId: string;
    question: string;
    options: string[];
    noMulti?: boolean;
  }): Promise<{ timestamp: number }> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const target = this.resolveTargetParams(account, opts.chatId);
    const params: Record<string, unknown> = {
      account: target.account,
      question: opts.question,
      option: opts.options,
      noMulti: Boolean(opts.noMulti),
    };
    if (target.groupId) {
      params.groupId = target.groupId;
    } else if (target.recipient) {
      params.recipient = target.recipient;
    }
    const res = await this.rpc<{ timestamp?: number }>("sendPollCreate", params, 20000);
    const timestamp = res?.timestamp ?? Date.now();
    this.db.recordHubSentTimestamp(timestamp, opts.chatId);
    return { timestamp };
  }

  async sendPollVote(opts: {
    chatId: string;
    pollAuthor: string;
    pollTimestamp: number;
    options: number[];
    voteCount: number;
  }): Promise<{ timestamp?: number }> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const target = this.resolveTargetParams(account, opts.chatId);
    const params: Record<string, unknown> = {
      account: target.account,
      pollAuthor: opts.pollAuthor,
      pollTimestamp: opts.pollTimestamp,
      option: opts.options,
      voteCount: opts.voteCount,
    };
    if (target.groupId) {
      params.groupId = target.groupId;
    } else if (target.recipient) {
      params.recipient = target.recipient;
    }
    const res = await this.rpc<{ timestamp?: number }>("sendPollVote", params, 20000);
    return res ?? {};
  }

  async sendPollTerminate(opts: {
    chatId: string;
    pollTimestamp: number;
  }): Promise<{ timestamp?: number }> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const target = this.resolveTargetParams(account, opts.chatId);
    const params: Record<string, unknown> = {
      account: target.account,
      pollTimestamp: opts.pollTimestamp,
    };
    if (target.groupId) {
      params.groupId = target.groupId;
    } else if (target.recipient) {
      params.recipient = target.recipient;
    }
    const res = await this.rpc<{ timestamp?: number }>("sendPollTerminate", params, 20000);
    return res ?? {};
  }

  async updateGroup(opts: {
    groupId?: string;
    name?: string;
    description?: string;
    avatar?: string;
    member?: string[];
    removeMember?: string[];
    admin?: string[];
    removeAdmin?: string[];
    ban?: string[];
    unban?: string[];
    expiration?: number;
    link?: "disabled" | "enabled" | "enabled-with-approval";
    resetLink?: boolean;
    setPermissionAddMember?: "every-member" | "only-admins";
    setPermissionEditDetails?: "every-member" | "only-admins";
    setPermissionSendMessages?: "every-member" | "only-admins";
    memberLabel?: string;
    memberLabelEmoji?: string;
  }): Promise<{ groupId?: string; timestamp?: number }> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const params: Record<string, unknown> = { account };
    if (opts.groupId) params.groupId = opts.groupId;
    if (opts.name !== undefined) params.name = opts.name;
    if (opts.description !== undefined) params.description = opts.description;
    if (opts.avatar !== undefined) params.avatar = opts.avatar;
    if (opts.member?.length) params.member = opts.member;
    if (opts.removeMember?.length) params.removeMember = opts.removeMember;
    if (opts.admin?.length) params.admin = opts.admin;
    if (opts.removeAdmin?.length) params.removeAdmin = opts.removeAdmin;
    if (opts.ban?.length) params.ban = opts.ban;
    if (opts.unban?.length) params.unban = opts.unban;
    if (opts.expiration !== undefined) params.expiration = opts.expiration;
    if (opts.link !== undefined) params.link = opts.link;
    if (opts.resetLink) params.resetLink = true;
    if (opts.setPermissionAddMember !== undefined) {
      params.setPermissionAddMember = opts.setPermissionAddMember;
    }
    if (opts.setPermissionEditDetails !== undefined) {
      params.setPermissionEditDetails = opts.setPermissionEditDetails;
    }
    if (opts.setPermissionSendMessages !== undefined) {
      params.setPermissionSendMessages = opts.setPermissionSendMessages;
    }
    if (opts.memberLabel !== undefined) params.memberLabel = opts.memberLabel;
    if (opts.memberLabelEmoji !== undefined) params.memberLabelEmoji = opts.memberLabelEmoji;

    const res = await this.rpc<{ groupId?: string; timestamp?: number }>(
      "updateGroup",
      params,
      30000
    );
    return res ?? {};
  }

  async joinGroup(opts: { uri: string }): Promise<{ groupId?: string; timestamp?: number }> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const res = await this.rpc<{ groupId?: string; timestamp?: number }>(
      "joinGroup",
      { account, uri: opts.uri },
      25000
    );
    return res ?? {};
  }

  async quitGroup(opts: {
    groupId: string;
    admin?: string[];
    deleteGroup?: boolean;
  }): Promise<{ timestamp?: number }> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const params: Record<string, unknown> = { account, groupId: opts.groupId };
    if (opts.admin?.length) params.admin = opts.admin;
    if (opts.deleteGroup) params.delete = true;
    const res = await this.rpc<{ timestamp?: number }>("quitGroup", params, 25000);
    return res ?? {};
  }

  async terminateGroup(opts: { groupId: string }): Promise<{ timestamp?: number }> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const res = await this.rpc<{ timestamp?: number }>(
      "terminateGroup",
      { account, groupId: opts.groupId },
      25000
    );
    return res ?? {};
  }

  async sendAdminDelete(opts: {
    groupId: string;
    targetAuthor: string;
    targetTimestamp: number;
  }): Promise<{ timestamp?: number }> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const res = await this.rpc<{ timestamp?: number }>(
      "sendAdminDelete",
      {
        account,
        groupId: opts.groupId,
        targetAuthor: opts.targetAuthor,
        targetTimestamp: opts.targetTimestamp,
      },
      20000
    );
    return res ?? {};
  }

  async updateContact(opts: {
    recipient: string;
    name?: string;
    givenName?: string;
    familyName?: string;
    nickGivenName?: string;
    nickFamilyName?: string;
    note?: string;
    expiration?: number;
  }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const params: Record<string, unknown> = {
      account,
      recipient: opts.recipient,
    };
    if (opts.name !== undefined) params.name = opts.name;
    if (opts.givenName !== undefined) params.givenName = opts.givenName;
    if (opts.familyName !== undefined) params.familyName = opts.familyName;
    if (opts.nickGivenName !== undefined) params.nickGivenName = opts.nickGivenName;
    if (opts.nickFamilyName !== undefined) params.nickFamilyName = opts.nickFamilyName;
    if (opts.note !== undefined) params.note = opts.note;
    if (opts.expiration !== undefined) params.expiration = opts.expiration;
    await this.rpc("updateContact", params, 20000);
  }

  async block(opts: { recipients?: string[]; groupIds?: string[] }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const params: Record<string, unknown> = { account };
    if (opts.recipients?.length) params.recipient = opts.recipients;
    if (opts.groupIds?.length) params.groupId = opts.groupIds;
    await this.rpc("block", params, 20000);
  }

  async unblock(opts: { recipients?: string[]; groupIds?: string[] }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const params: Record<string, unknown> = { account };
    if (opts.recipients?.length) params.recipient = opts.recipients;
    if (opts.groupIds?.length) params.groupId = opts.groupIds;
    await this.rpc("unblock", params, 20000);
  }

  async removeContact(opts: {
    recipient: string;
    forget?: boolean;
    hide?: boolean;
  }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const params: Record<string, unknown> = {
      account,
      recipient: opts.recipient,
    };
    if (opts.forget) params.forget = true;
    if (opts.hide) params.hide = true;
    await this.rpc("removeContact", params, 20000);
  }

  async sendMessageRequestResponse(opts: {
    recipient?: string;
    groupId?: string;
    type: "accept" | "delete";
  }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const params: Record<string, unknown> = {
      account,
      type: opts.type,
    };
    if (opts.groupId) {
      params.groupId = opts.groupId;
    } else if (opts.recipient) {
      params.recipient = [opts.recipient];
    }
    await this.rpc("sendMessageRequestResponse", params, 20000);
  }

  async trustIdentity(opts: {
    recipient: string;
    verifiedSafetyNumber?: string;
    trustAllKnownKeys?: boolean;
  }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const params: Record<string, unknown> = {
      account,
      recipient: opts.recipient,
    };
    if (opts.verifiedSafetyNumber) {
      params.verifiedSafetyNumber = opts.verifiedSafetyNumber;
    } else if (opts.trustAllKnownKeys) {
      params.trustAllKnownKeys = true;
    }
    await this.rpc("trust", params, 20000);
  }

  async listDevices(): Promise<unknown[]> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    const res = await this.rpc<unknown>("listDevices", { account }, 20000);
    return Array.isArray(res) ? res : [];
  }

  async updateDevice(opts: { deviceId: number; deviceName: string }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    await this.rpc(
      "updateDevice",
      { account, deviceId: opts.deviceId, deviceName: opts.deviceName },
      20000
    );
  }

  async updateProfile(opts: {
    givenName?: string;
    familyName?: string;
    about?: string;
    aboutEmoji?: string;
    avatar?: string;
    removeAvatar?: boolean;
  }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const params: Record<string, unknown> = { account };
    if (opts.givenName !== undefined) params.givenName = opts.givenName;
    if (opts.familyName !== undefined) params.familyName = opts.familyName;
    if (opts.about !== undefined) params.about = opts.about;
    if (opts.aboutEmoji !== undefined) params.aboutEmoji = opts.aboutEmoji;
    if (opts.avatar !== undefined) params.avatar = opts.avatar;
    if (opts.removeAvatar) params.removeAvatar = true;
    await this.rpc("updateProfile", params, 25000);
  }

  async updateConfiguration(opts: {
    readReceipts?: boolean;
    typingIndicators?: boolean;
    linkPreviews?: boolean;
    unidentifiedDeliveryIndicators?: boolean;
  }): Promise<void> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    await this.limiter.acquire();
    const params: Record<string, unknown> = { account };
    if (opts.readReceipts !== undefined) params.readReceipts = opts.readReceipts;
    if (opts.typingIndicators !== undefined) params.typingIndicators = opts.typingIndicators;
    if (opts.linkPreviews !== undefined) params.linkPreviews = opts.linkPreviews;
    if (opts.unidentifiedDeliveryIndicators !== undefined) {
      params.unidentifiedDeliveryIndicators = opts.unidentifiedDeliveryIndicators;
    }
    await this.rpc("updateConfiguration", params, 20000);
  }

  async listStickerPacks(): Promise<unknown[]> {
    const account = await this.getLinkedAccount();
    if (!account) {
      throw new Error("No Signal account linked yet");
    }
    const res = await this.rpc<unknown>("listStickerPacks", { account }, 20000);
    return Array.isArray(res) ? res : [];
  }
}
