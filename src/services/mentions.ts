import type { ContactRecord, HubDatabase } from "../db/database.js";
import type { DirectoryService } from "./directory.js";
import { normalizePhoneForMatch, parseMentionString } from "./formatting.js";

export const MENTION_PLACEHOLDER = "\uFFFC";

export interface MentionCandidate {
  address: string;
  uuid: string | null;
  phone_number: string | null;
  display_name: string;
  contact_id: string | null;
  in_chat: boolean;
  matchNames: string[];
}

export interface ResolvedMention {
  start: number;
  length: number;
  address: string;
  display_name: string;
  uuid: string | null;
  phone_number: string | null;
}

export interface StoredMentionObject {
  start: number;
  length: number;
  uuid?: string;
  number?: string;
  name?: string;
}

export interface CompiledMentionPreMd {
  start: number;
  length: number;
  author: string;
  candidate?: MentionCandidate;
}

export interface CompiledMentionsPreMd {
  wirePreMd: string;
  displayPreMd: string;
  mentionsPreMd: CompiledMentionPreMd[];
  shiftedTextStyles?: string[];
  warnings: string[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const E164_RE = /^\+\d{5,20}$/;
const PREFIX_BLOCK_RE = /[\p{L}\p{N}._+-]/u;
const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;
const UUID_PREFIX_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const E164_PREFIX_RE = /^(\+\d{5,20})/;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value.trim());
}

export function isE164(value: string): boolean {
  return E164_RE.test(value.trim());
}

export function isDirectSignalAddress(value: string): boolean {
  return isUuid(value) || isE164(value);
}

function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.map((v) => String(v).trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function collectContactMatchNames(
  input: {
    display_name?: string | null;
    contact_name?: string | null;
    nickname?: string | null;
    profile_full_name?: string | null;
    given_name?: string | null;
    profile_given_name?: string | null;
    username?: string | null;
    phone_number?: string | null;
    uuid?: string | null;
  },
  aliases: string[] = []
): string[] {
  const names = new Set<string>();
  const add = (val: string | null | undefined) => {
    const clean = val?.trim();
    if (clean) names.add(clean);
  };

  add(input.display_name);
  add(input.contact_name);
  add(input.nickname);
  add(input.profile_full_name);
  add(input.given_name);
  add(input.profile_given_name);

  if (input.display_name) {
    const firstToken = input.display_name.trim().split(/\s+/)[0];
    if (firstToken && firstToken.length >= 2) {
      names.add(firstToken);
    }
  }

  if (input.username) {
    const uname = input.username.trim().replace(/^@/, "");
    add(uname);
    const dotIdx = uname.indexOf(".");
    if (dotIdx >= 2) {
      add(uname.slice(0, dotIdx));
    }
  }

  for (const alias of aliases) {
    add(alias);
  }
  add(input.phone_number);
  add(input.uuid);

  return [...names];
}

function contactToCandidate(
  c: ContactRecord,
  aliases: string[],
  inChat: boolean
): MentionCandidate | null {
  const uuid = c.uuid?.trim() || null;
  const phone = c.phone_number?.trim() || null;
  const address = uuid || phone;
  if (!address) return null;
  const displayName = c.display_name?.trim() || c.nickname?.trim() || c.username?.trim() || phone || uuid || address;
  return {
    address,
    uuid,
    phone_number: phone,
    display_name: displayName,
    contact_id: c.id,
    in_chat: inChat,
    matchNames: collectContactMatchNames(c, aliases),
  };
}

/**
 * Builds the ordered list of mentionable people for a Signal chat.
 * Active group members come from group_members (falling back to recent senders);
 * DMs include the partner and own linked account.
 */
export function buildChatMentionCandidates(
  db: HubDatabase,
  chatId: string,
  directoryService?: DirectoryService
): MentionCandidate[] {
  const chat = db.getChat(chatId);
  const allContacts = db.listContacts({ include_blocked: true, limit: 1000 });
  const contactsById = new Map<string, ContactRecord>();
  const contactsByUuid = new Map<string, ContactRecord>();
  const contactsByPhone = new Map<string, ContactRecord>();
  for (const c of allContacts) {
    contactsById.set(c.id, c);
    if (c.uuid) contactsByUuid.set(c.uuid.toLowerCase(), c);
    if (c.phone_number) {
      contactsByPhone.set(c.phone_number, c);
      const norm = normalizePhoneForMatch(c.phone_number);
      if (norm) contactsByPhone.set(norm, c);
    }
  }

  const aliasesByContactId = new Map<string, string[]>();
  for (const ctx of db.listEntityContexts("contact")) {
    const aliases = parseJsonStringArray(ctx.aliases_json);
    if (aliases.length > 0) aliasesByContactId.set(ctx.entity_id, aliases);
  }

  const findContact = (opts: {
    contact_id?: string | null;
    uuid?: string | null;
    phone_number?: string | null;
  }): ContactRecord | null => {
    if (opts.contact_id && contactsById.has(opts.contact_id)) {
      return contactsById.get(opts.contact_id)!;
    }
    if (opts.uuid && contactsByUuid.has(opts.uuid.toLowerCase())) {
      return contactsByUuid.get(opts.uuid.toLowerCase())!;
    }
    if (opts.phone_number) {
      if (contactsByPhone.has(opts.phone_number)) return contactsByPhone.get(opts.phone_number)!;
      const norm = normalizePhoneForMatch(opts.phone_number);
      if (norm && contactsByPhone.has(norm)) return contactsByPhone.get(norm)!;
    }
    return null;
  };

  const merged: MentionCandidate[] = [];
  const mergeCandidate = (info: {
    uuid?: string | null;
    phone_number?: string | null;
    contact_id?: string | null;
    display_name?: string | null;
    username?: string | null;
    in_chat: boolean;
  }) => {
    const linked = findContact(info);
    const uuid = info.uuid?.trim() || linked?.uuid?.trim() || null;
    const phone = info.phone_number?.trim() || linked?.phone_number?.trim() || null;
    const address = uuid || phone;
    if (!address) return;

    const contactId = linked?.id ?? info.contact_id ?? null;
    const aliases = contactId ? aliasesByContactId.get(contactId) ?? [] : [];
    const displayName =
      linked?.display_name?.trim() ||
      info.display_name?.trim() ||
      linked?.nickname?.trim() ||
      info.username?.trim() ||
      phone ||
      uuid ||
      address;
    const matchNames = collectContactMatchNames(
      {
        display_name: displayName,
        contact_name: linked?.contact_name,
        nickname: linked?.nickname,
        profile_full_name: linked?.profile_full_name,
        given_name: linked?.given_name,
        profile_given_name: linked?.profile_given_name,
        username: linked?.username ?? info.username,
        phone_number: phone,
        uuid,
      },
      aliases
    );

    const existing = merged.find(
      (c) =>
        (uuid && c.uuid?.toLowerCase() === uuid.toLowerCase()) ||
        (phone && c.phone_number === phone) ||
        (contactId && c.contact_id === contactId) ||
        c.address.toLowerCase() === address.toLowerCase()
    );
    if (existing) {
      if (!existing.uuid && uuid) existing.uuid = uuid;
      if (!existing.phone_number && phone) existing.phone_number = phone;
      if (!existing.contact_id && contactId) existing.contact_id = contactId;
      existing.address = existing.uuid || existing.phone_number || existing.address;
      if (info.in_chat) existing.in_chat = true;
      const set = new Set([...existing.matchNames, ...matchNames]);
      existing.matchNames = [...set];
      return;
    }

    merged.push({
      address,
      uuid,
      phone_number: phone,
      display_name: displayName,
      contact_id: contactId,
      in_chat: info.in_chat,
      matchNames,
    });
  };

  const addSelf = () => {
    const ownUuid = db.getSetting("signal_uuid");
    const ownPhone = db.getSetting("signal_account");
    if (ownUuid || ownPhone) {
      mergeCandidate({
        uuid: ownUuid,
        phone_number: ownPhone,
        in_chat: true,
      });
    }
  };

  if (!chat) return merged;

  if (chat.chat_type === "group") {
    const members = db
      .getGroupMembers(chat.id)
      .filter((m) => m.role === "admin" || m.role === "member");
    if (members.length > 0) {
      for (const m of members) {
        mergeCandidate({
          contact_id: m.contact_id,
          uuid: m.uuid,
          phone_number: m.phone_number,
          username: m.username,
          in_chat: true,
        });
      }
    } else {
      const recent = db.getMessages({ chat_id: chat.id, limit: 50 });
      for (const msg of recent) {
        const sender = msg.sender_id?.trim();
        if (!sender) continue;
        const c = db.findContactByPhoneOrUuid(sender);
        if (c || isDirectSignalAddress(sender)) {
          mergeCandidate({
            contact_id: c?.id ?? null,
            uuid: c?.uuid ?? (isUuid(sender) ? sender : null),
            phone_number: c?.phone_number ?? (isE164(sender) ? sender : null),
            display_name: msg.sender_name,
            in_chat: true,
          });
        }
      }
    }
  } else if (chat.chat_type === "dm") {
    const linked =
      directoryService?.findContactForChat(chat) ??
      (chat.uuid ? db.findContactByPhoneOrUuid(chat.uuid) : null) ??
      (chat.phone_number ? db.findContactByPhoneOrUuid(chat.phone_number) : null) ??
      db.findContactByPhoneOrUuid(chat.id);
    if (linked || chat.uuid || chat.phone_number) {
      mergeCandidate({
        contact_id: linked?.id ?? null,
        uuid: linked?.uuid ?? chat.uuid,
        phone_number: linked?.phone_number ?? chat.phone_number,
        display_name: linked?.display_name ?? chat.display_name,
        in_chat: true,
      });
    }
    addSelf();
  } else if (chat.chat_type === "self") {
    addSelf();
  }

  return merged;
}

type CandidateResolution =
  | { kind: "match"; candidate: MentionCandidate }
  | { kind: "ambiguous"; candidates: MentionCandidate[] }
  | { kind: "not_found" };

function matchInCandidatePool(
  target: string,
  pool: MentionCandidate[]
): CandidateResolution {
  const normPhone = normalizePhoneForMatch(target);
  const lower = target.toLowerCase();

  // 1. Exact identifier match (UUID, phone, normalized phone, contact_id)
  const exactIds = pool.filter(
    (c) =>
      (c.uuid && c.uuid.toLowerCase() === lower) ||
      (c.phone_number && c.phone_number === target) ||
      (normPhone &&
        c.phone_number &&
        normalizePhoneForMatch(c.phone_number) === normPhone) ||
      (c.contact_id && c.contact_id === target)
  );
  if (exactIds.length === 1) return { kind: "match", candidate: exactIds[0] };
  if (exactIds.length > 1) return { kind: "ambiguous", candidates: exactIds };

  // 2. Exact case-insensitive match across candidate names & aliases
  const exactNames = pool.filter((c) =>
    c.matchNames.some((n) => n.toLowerCase() === lower)
  );
  if (exactNames.length === 1) return { kind: "match", candidate: exactNames[0] };
  if (exactNames.length > 1) return { kind: "ambiguous", candidates: exactNames };

  // 3. Unique case-insensitive substring match within pool
  if (lower.length >= 2) {
    const subMatches = pool.filter((c) =>
      c.matchNames.some((n) => n.toLowerCase().includes(lower))
    );
    if (subMatches.length === 1) return { kind: "match", candidate: subMatches[0] };
  }

  return { kind: "not_found" };
}

export function resolveTargetCandidate(
  rawTarget: string,
  inChatCandidates: MentionCandidate[],
  db: HubDatabase,
  directoryService: DirectoryService | undefined,
  opts: { allowGlobal: boolean }
): CandidateResolution {
  const target = rawTarget.trim().replace(/^@+/, "").trim();
  if (!target) return { kind: "not_found" };

  const inChatResult = matchInCandidatePool(target, inChatCandidates);
  if (inChatResult.kind !== "not_found") return inChatResult;

  if (!opts.allowGlobal) return { kind: "not_found" };

  if (isDirectSignalAddress(target)) {
    const existing = db.findContactByPhoneOrUuid(target);
    const uuid = isUuid(target) ? target : existing?.uuid ?? null;
    const phone = isE164(target) ? target : existing?.phone_number ?? null;
    return {
      kind: "match",
      candidate: {
        address: uuid || phone || target,
        uuid,
        phone_number: phone,
        display_name: existing?.display_name ?? target,
        contact_id: existing?.id ?? null,
        in_chat: false,
        matchNames: existing
          ? collectContactMatchNames(existing)
          : [target],
      },
    };
  }

  const aliasesByContactId = new Map<string, string[]>();
  for (const ctx of db.listEntityContexts("contact")) {
    const aliases = parseJsonStringArray(ctx.aliases_json);
    if (aliases.length > 0) aliasesByContactId.set(ctx.entity_id, aliases);
  }

  const lower = target.toLowerCase();
  const normPhone = normalizePhoneForMatch(target);
  const allContacts = db.listContacts({ include_blocked: true, limit: 1000 });
  const globalPool: MentionCandidate[] = [];
  const exactUnaddressable: ContactRecord[] = [];

  for (const c of allContacts) {
    const aliases = aliasesByContactId.get(c.id) ?? [];
    const cand = contactToCandidate(c, aliases, false);
    if (!cand) {
      const names = collectContactMatchNames(c, aliases);
      if (names.some((n) => n.toLowerCase() === lower)) {
        exactUnaddressable.push(c);
      }
      continue;
    }
    globalPool.push(cand);
  }

  const globalExact = globalPool.filter(
    (c) =>
      (normPhone &&
        c.phone_number &&
        normalizePhoneForMatch(c.phone_number) === normPhone) ||
      c.matchNames.some((n) => n.toLowerCase() === lower)
  );
  if (globalExact.length === 1) return { kind: "match", candidate: globalExact[0] };
  if (globalExact.length > 1) return { kind: "ambiguous", candidates: globalExact };

  if (exactUnaddressable.length > 0 && globalExact.length === 0) {
    throw new Error(
      `Contact "${exactUnaddressable[0].display_name}" has no phone number or UUID and cannot be @mentioned.`
    );
  }

  const resolved = directoryService?.resolveContact(target);
  if (resolved) {
    const cand = contactToCandidate(
      resolved,
      aliasesByContactId.get(resolved.id) ?? [],
      false
    );
    if (!cand) {
      throw new Error(
        `Contact "${resolved.display_name}" has no phone number or UUID and cannot be @mentioned.`
      );
    }
    return { kind: "match", candidate: cand };
  }

  return { kind: "not_found" };
}

function formatCandidateChoices(candidates: MentionCandidate[]): string {
  return candidates
    .slice(0, 6)
    .map((c) => `${c.display_name} (${c.address})`)
    .join(", ");
}

function assertResolvedMatch(
  res: CandidateResolution,
  rawLabel: string
): MentionCandidate {
  if (res.kind === "match") return res.candidate;
  if (res.kind === "ambiguous") {
    throw new Error(
      `Mention "${rawLabel}" is ambiguous and matches multiple people: ${formatCandidateChoices(res.candidates)}. Use @[Full Name] or a UUID/phone number.`
    );
  }
  throw new Error(
    `Could not resolve mention "${rawLabel}". Call get_chat_context or list_contacts to find exact member names, phone numbers, or UUIDs.`
  );
}

interface Range {
  start: number;
  end: number;
}

function computeCodeSpanRanges(text: string): Range[] {
  const ranges: Range[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === "`") {
      let tickLen = 1;
      while (i + tickLen < text.length && text[i + tickLen] === "`") {
        tickLen++;
      }
      // Search for matching closing run of backticks (>= tickLen for fenced 3+ blocks, exact tickLen for inline)
      let j = i + tickLen;
      let closeEnd = -1;
      while (j < text.length) {
        if (text[j] === "`") {
          let closeLen = 1;
          while (j + closeLen < text.length && text[j + closeLen] === "`") {
            closeLen++;
          }
          if (tickLen >= 3 ? closeLen >= tickLen : closeLen === tickLen) {
            closeEnd = j + closeLen;
            break;
          }
          j += closeLen;
        } else {
          j++;
        }
      }
      if (closeEnd !== -1) {
        ranges.push({ start: i, end: closeEnd });
        i = closeEnd;
        continue;
      }
      i += tickLen;
      continue;
    }
    i++;
  }
  return ranges;
}

function findContainingRange(pos: number, ranges: Range[]): Range | null {
  for (const r of ranges) {
    if (pos >= r.start && pos < r.end) return r;
  }
  return null;
}

function rangesOverlap(a: Range, b: Range): boolean {
  return a.start < b.end && b.start < a.end;
}

function hasValidMentionPrefix(text: string, atIndex: number): boolean {
  if (atIndex === 0) return true;
  return !PREFIX_BLOCK_RE.test(text[atIndex - 1]);
}

function hasValidMentionSuffix(text: string, endIndex: number, includeHyphen = false): boolean {
  if (endIndex >= text.length) return true;
  const ch = text[endIndex];
  if (includeHyphen && ch === "-") return false;
  return !WORD_CHAR_RE.test(ch);
}

interface InlineReplacement {
  start: number;
  end: number;
  wireText: string;
  displayText: string;
  candidate: MentionCandidate;
}

/**
 * Compiles inline @Name / @[Full Name / phone / UUID] mentions, explicit mentions array entries,
 * and legacy 'start:length:author' entries into Signal wire text (\uFFFC) + human-readable display text.
 */
export function compileMentionsForSend(opts: {
  db: HubDatabase;
  chatId: string;
  rawBody: string;
  explicitMentions?: string[];
  explicitTextStyles?: string[];
  parseMentions?: boolean;
  directoryService?: DirectoryService;
}): CompiledMentionsPreMd {
  const {
    db,
    chatId,
    rawBody,
    explicitMentions,
    explicitTextStyles,
    directoryService,
  } = opts;
  const parseMentions = opts.parseMentions !== false;
  const warnings: string[] = [];

  const inChatCandidates = buildChatMentionCandidates(db, chatId, directoryService);
  const reservedRanges: Range[] = [];
  const rawMentions: Array<{
    start: number;
    length: number;
    author: string;
    candidate?: MentionCandidate;
  }> = [];
  const simpleExplicit: string[] = [];

  // Step A: Preserve legacy Form A ('start:length:author') mentions & reserve their ranges
  if (explicitMentions && explicitMentions.length > 0) {
    for (const raw of explicitMentions) {
      const parsed = parseMentionString(raw);
      if (parsed) {
        let author = parsed.author;
        let candidate: MentionCandidate | undefined;
        if (isDirectSignalAddress(author)) {
          const res = resolveTargetCandidate(
            author,
            inChatCandidates,
            db,
            directoryService,
            { allowGlobal: true }
          );
          if (res.kind === "match") candidate = res.candidate;
        } else {
          const res = resolveTargetCandidate(
            author,
            inChatCandidates,
            db,
            directoryService,
            { allowGlobal: true }
          );
          candidate = assertResolvedMatch(res, raw);
          author = candidate.address;
        }
        rawMentions.push({
          start: parsed.start,
          length: parsed.length,
          author,
          candidate,
        });
        if (parsed.start < rawBody.length) {
          reservedRanges.push({
            start: Math.max(0, parsed.start),
            end: Math.min(rawBody.length, parsed.start + parsed.length),
          });
        }
      } else if (raw.trim()) {
        simpleExplicit.push(raw.trim());
      }
    }
  }

  const codeRanges = computeCodeSpanRanges(rawBody);
  const inlineReplacements: InlineReplacement[] = [];

  // Pre-build longest-first (lowerName, candidate) pairs from in-chat candidates
  const sortedInChatNames: Array<{
    lower: string;
    len: number;
    candidate: MentionCandidate;
  }> = [];
  for (const cand of inChatCandidates) {
    for (const name of cand.matchNames) {
      if (!isDirectSignalAddress(name)) {
        sortedInChatNames.push({
          lower: name.toLowerCase(),
          len: name.length,
          candidate: cand,
        });
      }
    }
  }
  sortedInChatNames.sort((a, b) => b.len - a.len);

  // Step B: Inline @Name / @[target] / @+E164 / @uuid scanning
  if (parseMentions && rawBody.includes("@")) {
    const skipRanges = [...reservedRanges, ...codeRanges];
    let i = 0;
    while (i < rawBody.length) {
      const hitSkip = findContainingRange(i, skipRanges);
      if (hitSkip) {
        i = hitSkip.end;
        continue;
      }

      if (rawBody[i] === "@" && hasValidMentionPrefix(rawBody, i)) {
        // 1. Bracketed @[target]
        if (rawBody[i + 1] === "[") {
          const lineEnd = (() => {
            const rn = rawBody.indexOf("\n", i + 2);
            const rr = rawBody.indexOf("\r", i + 2);
            if (rn === -1 && rr === -1) return rawBody.length;
            if (rn === -1) return rr;
            if (rr === -1) return rn;
            return Math.min(rn, rr);
          })();
          const closeIdx = rawBody.indexOf("]", i + 2);
          if (closeIdx !== -1 && closeIdx < lineEnd) {
            const inner = rawBody.slice(i + 2, closeIdx).trim();
            if (inner) {
              const span = { start: i, end: closeIdx + 1 };
              if (!reservedRanges.some((r) => rangesOverlap(r, span))) {
                const res = resolveTargetCandidate(
                  inner,
                  inChatCandidates,
                  db,
                  directoryService,
                  { allowGlobal: true }
                );
                const cand = assertResolvedMatch(res, `@[${inner}]`);
                inlineReplacements.push({
                  start: span.start,
                  end: span.end,
                  wireText: MENTION_PLACEHOLDER,
                  displayText: `@${cand.display_name}`,
                  candidate: cand,
                });
                reservedRanges.push(span);
                i = span.end;
                continue;
              }
            }
          }
        }

        const afterAt = rawBody.slice(i + 1);

        // 2. Bare @<uuid>
        const uuidMatch = afterAt.match(UUID_PREFIX_RE);
        if (uuidMatch) {
          const endIdx = i + 1 + uuidMatch[1].length;
          const span = { start: i, end: endIdx };
          if (
            hasValidMentionSuffix(rawBody, endIdx, true) &&
            !reservedRanges.some((r) => rangesOverlap(r, span))
          ) {
            const res = resolveTargetCandidate(
              uuidMatch[1],
              inChatCandidates,
              db,
              directoryService,
              { allowGlobal: true }
            );
            if (res.kind === "match") {
              inlineReplacements.push({
                start: span.start,
                end: span.end,
                wireText: MENTION_PLACEHOLDER,
                displayText: `@${res.candidate.display_name}`,
                candidate: res.candidate,
              });
              reservedRanges.push(span);
              i = endIdx;
              continue;
            }
          }
        }

        // 3. Bare @+E164
        const phoneMatch = afterAt.match(E164_PREFIX_RE);
        if (phoneMatch) {
          const endIdx = i + 1 + phoneMatch[1].length;
          const span = { start: i, end: endIdx };
          if (
            hasValidMentionSuffix(rawBody, endIdx) &&
            !reservedRanges.some((r) => rangesOverlap(r, span))
          ) {
            const res = resolveTargetCandidate(
              phoneMatch[1],
              inChatCandidates,
              db,
              directoryService,
              { allowGlobal: true }
            );
            if (res.kind === "match") {
              inlineReplacements.push({
                start: span.start,
                end: span.end,
                wireText: MENTION_PLACEHOLDER,
                displayText: `@${res.candidate.display_name}`,
                candidate: res.candidate,
              });
              reservedRanges.push(span);
              i = endIdx;
              continue;
            }
          }
        }

        // 4. Bare @Name against in-chat candidates (longest match first)
        const lowerAfterAt = afterAt.toLowerCase();
        let bestLen = 0;
        const matchedCands = new Map<string, MentionCandidate>();
        for (const entry of sortedInChatNames) {
          if (bestLen > 0 && entry.len < bestLen) break;
          if (!lowerAfterAt.startsWith(entry.lower)) continue;
          const endIdx = i + 1 + entry.len;
          const span = { start: i, end: endIdx };
          if (
            !hasValidMentionSuffix(rawBody, endIdx) ||
            reservedRanges.some((r) => rangesOverlap(r, span))
          ) {
            continue;
          }
          bestLen = entry.len;
          matchedCands.set(entry.candidate.address, entry.candidate);
        }

        if (bestLen > 0 && matchedCands.size === 1) {
          const cand = [...matchedCands.values()][0];
          const span = { start: i, end: i + 1 + bestLen };
          inlineReplacements.push({
            start: span.start,
            end: span.end,
            wireText: MENTION_PLACEHOLDER,
            displayText: `@${cand.display_name}`,
            candidate: cand,
          });
          reservedRanges.push(span);
          i = span.end;
          continue;
        } else if (bestLen > 0 && matchedCands.size > 1) {
          const literal = rawBody.slice(i, i + 1 + bestLen);
          warnings.push(
            `Ambiguous ${literal} matched multiple members (${formatCandidateChoices([...matchedCands.values()])}). Use @[Full Name] or UUID to mention a specific person.`
          );
          i += 1 + bestLen;
          continue;
        }
      }
      i++;
    }
  }

  // Step C: Resolve simple Form C entries in `mentions` (e.g. ["Alice", "+46701234567"])
  const coveredAddresses = new Set<string>([
    ...rawMentions.map((m) => m.author),
    ...inlineReplacements.map((r) => r.candidate.address),
  ]);
  const prependedCandidates: MentionCandidate[] = [];

  for (const entry of simpleExplicit) {
    let cleaned = entry.replace(/^@+/, "").trim();
    if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
      cleaned = cleaned.slice(1, -1).trim();
    }
    const res = resolveTargetCandidate(
      cleaned,
      inChatCandidates,
      db,
      directoryService,
      { allowGlobal: true }
    );
    const cand = assertResolvedMatch(res, entry);
    if (coveredAddresses.has(cand.address)) {
      continue;
    }
    coveredAddresses.add(cand.address);

    // Check if @entry or @display_name sits unreserved & outside code in rawBody
    const searchLabels = [cleaned, cand.display_name].filter(Boolean);
    const skipRanges = [...reservedRanges, ...codeRanges];
    let boundInline = false;

    if (rawBody.includes("@")) {
      const lowerBody = rawBody.toLowerCase();
      for (const label of searchLabels) {
        const needle = label.toLowerCase();
        let searchFrom = 0;
        while (searchFrom < rawBody.length) {
          const atIdx = rawBody.indexOf("@", searchFrom);
          if (atIdx === -1) break;
          if (!hasValidMentionPrefix(rawBody, atIdx)) {
            searchFrom = atIdx + 1;
            continue;
          }
          const span: Range | null = (() => {
            const bracketStr = `@[${needle}]`;
            if (lowerBody.startsWith(bracketStr, atIdx)) {
              return { start: atIdx, end: atIdx + bracketStr.length };
            }
            if (lowerBody.startsWith(needle, atIdx + 1)) {
              const endIdx = atIdx + 1 + needle.length;
              if (hasValidMentionSuffix(rawBody, endIdx)) {
                return { start: atIdx, end: endIdx };
              }
            }
            return null;
          })();
          if (span && !skipRanges.some((r) => rangesOverlap(r, span))) {
            inlineReplacements.push({
              start: span.start,
              end: span.end,
              wireText: MENTION_PLACEHOLDER,
              displayText: `@${cand.display_name}`,
              candidate: cand,
            });
            reservedRanges.push(span);
            skipRanges.push(span);
            boundInline = true;
            break;
          }
          searchFrom = atIdx + 1;
        }
        if (boundInline) break;
      }
    }

    if (!boundInline) {
      prependedCandidates.push(cand);
    }
  }

  // Step D: Build wirePreMd, displayPreMd, origToWire offset table, mentionsPreMd, shiftedTextStyles
  inlineReplacements.sort((a, b) => a.start - b.start);

  const wirePrefix = prependedCandidates
    .map(() => `${MENTION_PLACEHOLDER} `)
    .join("");
  const displayPrefix = prependedCandidates
    .map((c) => `@${c.display_name} `)
    .join("");

  let wireOut = wirePrefix;
  let displayOut = displayPrefix;
  const origToWire = new Array<number>(rawBody.length + 1).fill(wirePrefix.length);

  let cursor = 0;
  const mentionsPreMd: CompiledMentionPreMd[] = [];

  for (let idx = 0; idx < prependedCandidates.length; idx++) {
    const cand = prependedCandidates[idx];
    mentionsPreMd.push({
      start: idx * (MENTION_PLACEHOLDER.length + 1),
      length: MENTION_PLACEHOLDER.length,
      author: cand.address,
      candidate: cand,
    });
  }

  for (const rep of inlineReplacements) {
    while (cursor < rep.start) {
      origToWire[cursor] = wireOut.length;
      wireOut += rawBody[cursor];
      displayOut += rawBody[cursor];
      cursor++;
    }
    const wireStart = wireOut.length;
    origToWire[rep.start] = wireStart;
    wireOut += rep.wireText;
    displayOut += rep.displayText;
    const wireEnd = wireOut.length;
    for (let k = rep.start + 1; k < rep.end; k++) {
      origToWire[k] = wireEnd;
    }
    cursor = rep.end;

    mentionsPreMd.push({
      start: wireStart,
      length: MENTION_PLACEHOLDER.length,
      author: rep.candidate.address,
      candidate: rep.candidate,
    });
  }

  while (cursor < rawBody.length) {
    origToWire[cursor] = wireOut.length;
    wireOut += rawBody[cursor];
    displayOut += rawBody[cursor];
    cursor++;
  }
  origToWire[rawBody.length] = wireOut.length;

  for (const rm of rawMentions) {
    const origStart = Math.min(Math.max(rm.start, 0), rawBody.length);
    const origEnd = Math.min(
      Math.max(rm.start + rm.length, origStart),
      rawBody.length
    );
    const mappedStart = origToWire[origStart];
    const mappedEnd = origToWire[origEnd];
    const mappedLen = mappedEnd > mappedStart ? mappedEnd - mappedStart : rm.length;
    mentionsPreMd.push({
      start: mappedStart,
      length: mappedLen,
      author: rm.author,
      candidate: rm.candidate,
    });
  }

  mentionsPreMd.sort((a, b) => a.start - b.start || a.length - b.length);

  let shiftedTextStyles = explicitTextStyles;
  if (
    explicitTextStyles &&
    explicitTextStyles.length > 0 &&
    (wirePrefix.length > 0 || inlineReplacements.length > 0)
  ) {
    shiftedTextStyles = explicitTextStyles.map((raw) => {
      const m = raw.trim().match(/^(\d+):(\d+):(.+)$/);
      if (!m) return raw;
      const s = Number(m[1]);
      const l = Number(m[2]);
      const style = m[3].trim();
      const origStart = Math.min(Math.max(s, 0), rawBody.length);
      const origEnd = Math.min(Math.max(s + l, origStart), rawBody.length);
      const mappedStart = origToWire[origStart];
      const mappedEnd = origToWire[origEnd];
      const mappedLen = mappedEnd > mappedStart ? mappedEnd - mappedStart : l;
      return `${mappedStart}:${mappedLen}:${style}`;
    });
  }

  return {
    wirePreMd: wireOut,
    displayPreMd: displayOut,
    mentionsPreMd,
    shiftedTextStyles,
    warnings,
  };
}

/**
 * Replaces Signal \uFFFC placeholder spans inside an incoming message body
 * with readable '@Display Name' labels using enriched mention metadata.
 */
export function renderBodyWithMentions(
  body: string,
  mentions: Array<{
    start?: unknown;
    length?: unknown;
    display_name?: unknown;
    name?: unknown;
  }>
): string {
  if (!body || !body.includes(MENTION_PLACEHOLDER) || !mentions.length) {
    return body;
  }

  const valid: Array<{ start: number; length: number; label: string }> = [];
  for (const m of mentions) {
    if (!m || typeof m !== "object") continue;
    const start = typeof m.start === "number" ? m.start : Number.NaN;
    const length = typeof m.length === "number" ? m.length : Number.NaN;
    const rawLabel =
      typeof m.display_name === "string" && m.display_name.trim()
        ? m.display_name.trim()
        : typeof m.name === "string" && m.name.trim()
          ? m.name.trim()
          : "";
    if (!rawLabel) continue;
    if (!Number.isInteger(start) || !Number.isInteger(length) || start < 0 || length <= 0) {
      continue;
    }
    if (start + length > body.length) continue;
    if (!body.slice(start, start + length).includes(MENTION_PLACEHOLDER)) continue;
    valid.push({ start, length, label: rawLabel });
  }

  if (valid.length === 0) return body;

  valid.sort((a, b) => b.start - a.start || b.length - a.length);

  let out = body;
  let lastStart = body.length + 1;
  for (const item of valid) {
    if (item.start + item.length > lastStart) continue;
    out =
      out.slice(0, item.start) +
      `@${item.label}` +
      out.slice(item.start + item.length);
    lastStart = item.start;
  }
  return out;
}
