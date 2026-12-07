import { ChatType, HubDatabase } from "../db/database.js";
import { DirectoryService } from "./directory.js";

export interface NormalizedImportMessage {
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
}

function parseTimestampMs(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    // Convert seconds epoch to milliseconds if < 10^11 (roughly year 1973-5138 threshold)
    return raw < 1e11 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n) && n > 0) {
        return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
      }
    }
    const ms = Date.parse(trimmed);
    if (!Number.isNaN(ms) && ms > 0) {
      return ms;
    }
  }
  return null;
}

function resolveImportChatTarget(
  rawChat: string | undefined,
  opts: {
    db?: HubDatabase;
    directoryService?: DirectoryService;
    fallbackDisplayName?: string;
    groupIdHint?: string;
  }
): {
  chat_id: string;
  chat_type?: ChatType;
  chat_display_name?: string;
  phone_number?: string | null;
  uuid?: string | null;
  group_id?: string | null;
} | null {
  const clean = rawChat?.trim();
  if (!clean) return null;

  const existing =
    opts.directoryService?.resolveChat(clean) ?? opts.db?.findChatByIdentifier(clean);
  if (existing) {
    return {
      chat_id: existing.id,
      chat_type: existing.chat_type,
      chat_display_name: existing.display_name,
      phone_number: existing.phone_number,
      uuid: existing.uuid,
      group_id: existing.group_id,
    };
  }

  const resolvedContact = opts.directoryService?.resolveContact(clean);
  if (resolvedContact) {
    const key =
      resolvedContact.phone_number ||
      resolvedContact.uuid ||
      resolvedContact.username ||
      resolvedContact.id;
    return {
      chat_id: `dm:${key}`,
      chat_type: "dm",
      chat_display_name: resolvedContact.display_name,
      phone_number: resolvedContact.phone_number,
      uuid: resolvedContact.uuid,
    };
  }

  if (clean.startsWith("group:")) {
    return {
      chat_id: clean,
      chat_type: "group",
      chat_display_name: opts.fallbackDisplayName || clean,
      group_id: clean.slice("group:".length),
    };
  }
  if (clean.startsWith("self:")) {
    const id = clean.slice("self:".length);
    return {
      chat_id: clean,
      chat_type: "self",
      chat_display_name: "Note to Self",
      phone_number: id.startsWith("+") ? id : null,
    };
  }
  if (clean.startsWith("dm:")) {
    const id = clean.slice("dm:".length);
    return {
      chat_id: clean,
      chat_type: "dm",
      chat_display_name: opts.fallbackDisplayName || id,
      phone_number: id.startsWith("+") ? id : null,
      uuid: /^[0-9a-f-]{36}$/i.test(id) ? id : null,
    };
  }
  if (opts.groupIdHint) {
    return {
      chat_id: `group:${opts.groupIdHint}`,
      chat_type: "group",
      chat_display_name: opts.fallbackDisplayName || clean,
      group_id: opts.groupIdHint,
    };
  }
  if (clean.startsWith("+")) {
    return {
      chat_id: `dm:${clean}`,
      chat_type: "dm",
      chat_display_name: opts.fallbackDisplayName || clean,
      phone_number: clean,
    };
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)) {
    return {
      chat_id: `dm:${clean}`,
      chat_type: "dm",
      chat_display_name: opts.fallbackDisplayName || clean,
      uuid: clean,
    };
  }

  return {
    chat_id: `group:${clean}`,
    chat_type: "group",
    chat_display_name: opts.fallbackDisplayName || clean,
    group_id: clean,
  };
}

function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && input[i + 1] === "\n") {
        i++;
      }
      row.push(field);
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }
  return rows;
}

function tryParseCsvImport(
  trimmed: string
): Array<{ msg: Record<string, unknown>; parentChat?: string; parentName?: string }> | null {
  const firstLineEnd = trimmed.search(/\r?\n/);
  const firstLine = firstLineEnd === -1 ? trimmed : trimmed.slice(0, firstLineEnd);
  if (!firstLine.includes(",") || firstLine.startsWith("{") || firstLine.startsWith("[")) {
    return null;
  }
  const rows = parseCsvRows(trimmed);
  if (rows.length < 2) return null;
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const hasTimestampCol = headers.some((h) =>
    ["signal_timestamp", "timestamp", "signal_timestamp_iso", "sent_at", "date", "date_sent"].includes(h)
  );
  const hasBodyCol = headers.some((h) =>
    ["body", "message", "text", "content"].includes(h)
  );
  if (!hasTimestampCol || !hasBodyCol) return null;

  const items: Array<{ msg: Record<string, unknown>; parentChat?: string; parentName?: string }> = [];
  for (let r = 1; r < rows.length; r++) {
    const values = rows[r];
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      const val = values[c] ?? "";
      if (key === "is_from_self" || key === "is_outgoing") {
        const lower = val.trim().toLowerCase();
        obj[key] = lower === "true" || lower === "1" || lower === "yes";
      } else {
        obj[key] = val;
      }
    }
    items.push({ msg: obj });
  }
  return items;
}

export function parseHistoryImportPayload(
  rawText: string,
  opts?: {
    defaultChatId?: string;
    ownAccount?: string | null;
    db?: HubDatabase;
    directoryService?: DirectoryService;
  }
): NormalizedImportMessage[] {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error("Empty history import payload");
  }

  let rawItems: Array<{ msg: Record<string, unknown>; parentChat?: string; parentName?: string }> =
    [];

  let parsedJson: unknown = undefined;
  try {
    parsedJson = JSON.parse(trimmed);
  } catch {
    parsedJson = undefined;
  }

  if (parsedJson !== undefined) {
    if (Array.isArray(parsedJson)) {
      for (const el of parsedJson) {
        if (el && typeof el === "object") {
          rawItems.push({ msg: el as Record<string, unknown> });
        }
      }
    } else if (parsedJson && typeof parsedJson === "object") {
      const root = parsedJson as Record<string, unknown>;
      const parentChat =
        typeof root.chat_id === "string"
          ? root.chat_id
          : typeof root.chatId === "string"
            ? root.chatId
            : typeof root.conversationId === "string"
              ? root.conversationId
              : typeof root.chat === "string"
                ? root.chat
                : undefined;
      const parentName =
        typeof root.chat_name === "string"
          ? root.chat_name
          : typeof root.name === "string"
            ? root.name
            : undefined;

      if (Array.isArray(root.messages)) {
        for (const el of root.messages) {
          if (el && typeof el === "object") {
            rawItems.push({
              msg: el as Record<string, unknown>,
              parentChat,
              parentName,
            });
          }
        }
      } else if (Array.isArray(root.conversations) || Array.isArray(root.chats)) {
        const list = (root.conversations ?? root.chats) as unknown[];
        for (const conv of list) {
          if (!conv || typeof conv !== "object") continue;
          const cObj = conv as Record<string, unknown>;
          const cId =
            typeof cObj.chat_id === "string"
              ? cObj.chat_id
              : typeof cObj.chatId === "string"
                ? cObj.chatId
                : typeof cObj.id === "string"
                  ? cObj.id
                  : typeof cObj.chat === "string"
                    ? cObj.chat
                    : undefined;
          const cName = typeof cObj.name === "string" ? cObj.name : undefined;
          if (Array.isArray(cObj.messages)) {
            for (const el of cObj.messages) {
              if (el && typeof el === "object") {
                rawItems.push({
                  msg: el as Record<string, unknown>,
                  parentChat: cId,
                  parentName: cName,
                });
              }
            }
          }
        }
      } else {
        // Support signal-export data.json format: { "<chatNameOrId>": [ { date, sender, body, ... }, ... ] }
        const keyedEntries = Object.entries(root).filter(
          ([, value]) =>
            Array.isArray(value) &&
            value.some((el) => el && typeof el === "object" && !Array.isArray(el))
        );
        if (keyedEntries.length > 0) {
          for (const [chatKey, value] of keyedEntries) {
            for (const el of value as unknown[]) {
              if (el && typeof el === "object") {
                rawItems.push({
                  msg: el as Record<string, unknown>,
                  parentChat: chatKey,
                  parentName: chatKey,
                });
              }
            }
          }
        } else {
          rawItems.push({ msg: root });
        }
      }
    }
  } else {
    const csvItems = tryParseCsvImport(trimmed);
    if (csvItems) {
      rawItems = csvItems;
    } else {
      // Parse NDJSON / JSONL
      const lines = trimmed.split(/\r?\n/);
      for (const line of lines) {
        const cleanLine = line.trim();
        if (!cleanLine) continue;
        let parsedLine: unknown;
        try {
          parsedLine = JSON.parse(cleanLine);
        } catch (err) {
          throw new Error(`Invalid JSON/JSONL line: ${(err as Error).message}`);
        }
        if (parsedLine && typeof parsedLine === "object" && !Array.isArray(parsedLine)) {
          rawItems.push({ msg: parsedLine as Record<string, unknown> });
        }
      }
    }
  }

  const normalized: NormalizedImportMessage[] = [];
  for (const { msg, parentChat, parentName } of rawItems) {
    const ts =
      parseTimestampMs(msg.signal_timestamp) ??
      parseTimestampMs(msg.signal_timestamp_iso) ??
      parseTimestampMs(msg.timestamp) ??
      parseTimestampMs(msg.sent_at) ??
      parseTimestampMs(msg.date_sent) ??
      parseTimestampMs(msg.date) ??
      parseTimestampMs(msg.created_at);
    if (!ts) continue;

    const rawBody = msg.body ?? msg.message ?? msg.text ?? msg.content ?? "";
    const body = typeof rawBody === "string" ? rawBody : String(rawBody ?? "");

    const quoteObj =
      msg.quote && typeof msg.quote === "object"
        ? (msg.quote as Record<string, unknown>)
        : null;
    const quoteTs =
      parseTimestampMs(msg.quote_timestamp) ??
      parseTimestampMs(msg.quoteTimestamp) ??
      parseTimestampMs(quoteObj?.id) ??
      parseTimestampMs(quoteObj?.timestamp);
    const quoteAuthorRaw =
      msg.quote_author ??
      msg.quoteAuthor ??
      quoteObj?.authorNumber ??
      quoteObj?.authorUuid ??
      quoteObj?.author;
    const quoteAuthor =
      typeof quoteAuthorRaw === "string" && quoteAuthorRaw.trim()
        ? quoteAuthorRaw.trim()
        : null;

    if (!body && !quoteTs) continue;

    const rawIsSelf =
      msg.is_from_self ??
      msg.isFromSelf ??
      msg.is_outgoing ??
      msg.isOutgoing ??
      (msg.type === "outgoing" || msg.direction === "self" || msg.direction === "outgoing"
        ? true
        : undefined);

    const rawSender =
      msg.sender_id ??
      msg.senderId ??
      msg.sourceNumber ??
      msg.sourceUuid ??
      msg.source ??
      msg.sender ??
      msg.author ??
      msg.from;
    const senderStr =
      typeof rawSender === "string" && rawSender.trim() ? rawSender.trim() : null;

    const isFromSelf = Boolean(
      rawIsSelf === true ||
        rawIsSelf === "true" ||
        (opts?.ownAccount && senderStr && senderStr === opts.ownAccount) ||
        senderStr === "Me"
    );
    const senderId =
      senderStr && senderStr !== "Me"
        ? senderStr
        : isFromSelf
          ? opts?.ownAccount || "me"
          : "unknown";

    const rawSenderName =
      msg.sender_name ?? msg.senderName ?? msg.sourceName ?? msg.author_name ?? msg.fromName;
    const contactFromDir =
      !isFromSelf && senderId !== "unknown"
        ? opts?.directoryService?.resolveContact(senderId) ??
          opts?.db?.findContactByPhoneOrUuid(senderId)
        : null;
    const senderName =
      (typeof rawSenderName === "string" && rawSenderName.trim()) ||
      contactFromDir?.display_name ||
      (isFromSelf ? "Me" : senderId);

    const rawChat =
      (typeof msg.chat_id === "string" && msg.chat_id) ||
      (typeof msg.chatId === "string" && msg.chatId) ||
      (typeof msg.conversationId === "string" && msg.conversationId) ||
      (typeof msg.chat === "string" && msg.chat) ||
      parentChat ||
      opts?.defaultChatId;
    const groupIdHint =
      typeof msg.groupId === "string" && msg.groupId.trim()
        ? msg.groupId.trim()
        : undefined;

    const resolvedTarget = resolveImportChatTarget(rawChat, {
      db: opts?.db,
      directoryService: opts?.directoryService,
      fallbackDisplayName:
        (typeof msg.chat_display_name === "string" && msg.chat_display_name) ||
        (typeof msg.chat_name === "string" && msg.chat_name) ||
        parentName,
      groupIdHint,
    });
    if (!resolvedTarget) {
      throw new Error(
        "Each imported message must include chat/chat_id or you must select a target chat."
      );
    }

    normalized.push({
      ...resolvedTarget,
      signal_timestamp: ts,
      sender_id: senderId,
      sender_name: senderName,
      is_from_self: isFromSelf,
      body,
      quote_timestamp: quoteTs,
      quote_author: quoteAuthor,
      raw_type: "importedHistory",
    });
  }

  return normalized;
}
