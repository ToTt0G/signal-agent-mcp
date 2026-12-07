import { ChatType, RuleRecord } from "../db/database.js";
import { NormalizedSignalMessage, NormalizedSignalReaction } from "../signal/ingestor.js";

export interface RuleMatchResult {
  matched: boolean;
  matchedPrefix?: string;
  commandBody?: string;
}

export interface MessageSubscriptionArgs {
  chat_id?: string;
  chat_name?: string;
  chat_type?: ChatType;
  sender?: string;
  direction?: "incoming" | "self" | "both";
  prefix?: string;
  contains_text?: string;
  mentioned_only?: boolean;
}

export interface ReactionSubscriptionArgs {
  chat_id?: string;
  chat_name?: string;
  emoji?: string;
}

export interface DraftSubscriptionArgs {
  chat_id?: string;
  status?: string;
}

export interface ApprovalsSubscriptionArgs {
  contains_text?: string;
  prefix?: string;
  has_attachment?: boolean;
}

function parseStringArray(json: string | null): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed)
      ? parsed.map((v) => String(v).trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function matchesSenderEntry(
  entry: string,
  senderId: string,
  senderName: string
): boolean {
  const target = entry.trim().toLowerCase();
  return (
    senderId.toLowerCase() === target ||
    senderName.toLowerCase() === target ||
    senderName.toLowerCase().includes(target)
  );
}

function messageMentionsOwnAccount(
  msg: NormalizedSignalMessage,
  ownIds: string[]
): boolean {
  if (ownIds.length === 0) return false;
  for (const mention of msg.mentions) {
    if (mention && typeof mention === "object") {
      const m = mention as Record<string, unknown>;
      const uuid = typeof m.uuid === "string" ? m.uuid : "";
      const number = typeof m.number === "string" ? m.number : "";
      if (ownIds.some((id) => id && (id === uuid || id === number))) {
        return true;
      }
    }
  }
  return false;
}

export function matchRule(
  rule: RuleRecord,
  msg: NormalizedSignalMessage,
  ownIds: string[]
): RuleMatchResult {
  if (!rule.enabled) return { matched: false };

  if (rule.direction === "incoming" && msg.isFromSelf) return { matched: false };
  if (rule.direction === "self" && !msg.isFromSelf) return { matched: false };

  const chatIds = parseStringArray(rule.chat_ids_json);
  if (chatIds.length > 0) {
    const matchesChat = chatIds.some(
      (cid) =>
        cid === msg.chatId ||
        cid.toLowerCase() === msg.chatName.toLowerCase()
    );
    if (!matchesChat) return { matched: false };
  }

  const chatTypes = parseStringArray(rule.chat_types_json);
  if (chatTypes.length > 0 && !chatTypes.includes(msg.chatType)) {
    return { matched: false };
  }

  const allowlist = parseStringArray(rule.sender_allowlist_json);
  if (
    allowlist.length > 0 &&
    !allowlist.some((entry) => matchesSenderEntry(entry, msg.senderId, msg.senderName))
  ) {
    return { matched: false };
  }

  const blocklist = parseStringArray(rule.sender_blocklist_json);
  if (
    blocklist.some((entry) => matchesSenderEntry(entry, msg.senderId, msg.senderName))
  ) {
    return { matched: false };
  }

  if (rule.require_attachment && msg.attachments.length === 0) {
    return { matched: false };
  }

  if (rule.cooldown_seconds > 0 && rule.last_fired_at) {
    const elapsedMs = Date.now() - Date.parse(rule.last_fired_at);
    if (!Number.isNaN(elapsedMs) && elapsedMs < rule.cooldown_seconds * 1000) {
      return { matched: false };
    }
  }

  switch (rule.match_type) {
    case "all":
      return { matched: true, commandBody: msg.body };

    case "prefix": {
      const rawPrefixes = (rule.match_value ?? "")
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      if (rawPrefixes.length === 0) return { matched: false };

      const trimmedBody = msg.body.trimStart();
      for (const prefix of rawPrefixes) {
        if (trimmedBody.toLowerCase().startsWith(prefix.toLowerCase())) {
          const rest = trimmedBody.slice(prefix.length);
          // Require boundary if prefix ends with alphanumeric character
          if (
            rest.length === 0 ||
            /^\s/.test(rest) ||
            !/[a-z0-9]$/i.test(prefix)
          ) {
            return {
              matched: true,
              matchedPrefix: trimmedBody.slice(0, prefix.length),
              commandBody: rest.trim(),
            };
          }
        }
      }
      return { matched: false };
    }

    case "keywords": {
      const keywords = (rule.match_value ?? "")
        .split(",")
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean);
      if (keywords.length === 0) return { matched: false };
      const lower = msg.body.toLowerCase();
      const hit = keywords.some((kw) => lower.includes(kw));
      return hit ? { matched: true, commandBody: msg.body } : { matched: false };
    }

    case "regex": {
      const pattern = (rule.match_value ?? "").trim();
      if (!pattern || pattern.length > 256) return { matched: false };
      try {
        const re = new RegExp(pattern, "i");
        const hit = re.test(msg.body.slice(0, 4000));
        return hit ? { matched: true, commandBody: msg.body } : { matched: false };
      } catch {
        return { matched: false };
      }
    }

    case "mentioned_only": {
      const mentioned = messageMentionsOwnAccount(msg, ownIds);
      return mentioned ? { matched: true, commandBody: msg.body } : { matched: false };
    }

    default:
      return { matched: false };
  }
}

export function matchMessageSubscription(
  args: MessageSubscriptionArgs,
  msg: NormalizedSignalMessage,
  ownIds: string[]
): { matched: boolean; matchedPrefix?: string; commandBody?: string } {
  const dir = args.direction ?? "incoming";
  if (dir === "incoming" && msg.isFromSelf) return { matched: false };
  if (dir === "self" && !msg.isFromSelf) return { matched: false };

  if (args.chat_id && args.chat_id !== msg.chatId) {
    return { matched: false };
  }
  if (
    args.chat_name &&
    !msg.chatName.toLowerCase().includes(args.chat_name.trim().toLowerCase())
  ) {
    return { matched: false };
  }
  if (args.chat_type && args.chat_type !== msg.chatType) {
    return { matched: false };
  }
  if (
    args.sender &&
    !matchesSenderEntry(args.sender, msg.senderId, msg.senderName)
  ) {
    return { matched: false };
  }
  if (args.mentioned_only && !messageMentionsOwnAccount(msg, ownIds)) {
    return { matched: false };
  }
  if (args.contains_text) {
    if (!msg.body.toLowerCase().includes(args.contains_text.trim().toLowerCase())) {
      return { matched: false };
    }
  }
  if (args.prefix) {
    const prefix = args.prefix.trim();
    const trimmed = msg.body.trimStart();
    if (!trimmed.toLowerCase().startsWith(prefix.toLowerCase())) {
      return { matched: false };
    }
    const rest = trimmed.slice(prefix.length);
    if (rest.length > 0 && !/^\s/.test(rest) && /[a-z0-9]$/i.test(prefix)) {
      return { matched: false };
    }
    return {
      matched: true,
      matchedPrefix: trimmed.slice(0, prefix.length),
      commandBody: rest.trim(),
    };
  }
  return { matched: true, commandBody: msg.body };
}

export function matchReactionSubscription(
  args: ReactionSubscriptionArgs,
  rxn: NormalizedSignalReaction
): boolean {
  if (args.chat_id && args.chat_id !== rxn.chatId) return false;
  if (
    args.chat_name &&
    !rxn.chatName.toLowerCase().includes(args.chat_name.trim().toLowerCase())
  ) {
    return false;
  }
  if (args.emoji && args.emoji !== rxn.emoji) return false;
  return true;
}

export function matchDraftSubscription(
  args: DraftSubscriptionArgs,
  draftData: { chatId: string; status: string }
): boolean {
  if (args.chat_id && args.chat_id !== draftData.chatId) return false;
  if (args.status && args.status !== draftData.status) return false;
  return true;
}

export function matchApprovalsSubscription(
  args: ApprovalsSubscriptionArgs,
  msg: { body: string; attachments: unknown[] }
): { matched: boolean; matchedPrefix?: string; commandBody?: string } {
  if (args.has_attachment && (!msg.attachments || msg.attachments.length === 0)) {
    return { matched: false };
  }
  if (args.contains_text) {
    if (!msg.body.toLowerCase().includes(args.contains_text.trim().toLowerCase())) {
      return { matched: false };
    }
  }
  if (args.prefix) {
    const prefix = args.prefix.trim();
    const trimmed = msg.body.trimStart();
    if (!trimmed.toLowerCase().startsWith(prefix.toLowerCase())) {
      return { matched: false };
    }
    const rest = trimmed.slice(prefix.length);
    if (rest.length > 0 && !/^\s/.test(rest) && /[a-z0-9]$/i.test(prefix)) {
      return { matched: false };
    }
    return {
      matched: true,
      matchedPrefix: trimmed.slice(0, prefix.length),
      commandBody: rest.trim(),
    };
  }
  return { matched: true, commandBody: msg.body };
}

export function canonicalizeArgs(args: Record<string, unknown> | undefined): string {
  if (!args) return "{}";
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(args).sort()) {
    const val = args[key];
    if (val !== undefined && val !== null && val !== "") {
      sorted[key] = typeof val === "string" ? val.trim() : val;
    }
  }
  return JSON.stringify(sorted);
}
