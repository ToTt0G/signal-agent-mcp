import { createHash, createHmac } from "node:crypto";
import { basename } from "node:path";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import yauzl, { Entry, ZipFile } from "yauzl";
import { ChatRecord, HubDatabase } from "../db/database.js";
import { AttachmentService, MAX_ATTACHMENT_BYTES } from "./attachments.js";
import type { NormalizedImportMessage } from "./history-import.js";

export const MAX_ARCHIVE_BYTES = 4 * 1024 ** 3;
export const ARCHIVE_CHUNK_BYTES = 8 * 1024 ** 2;
const MAX_MANIFEST_BYTES = 256 * 1024 ** 2;
const MAX_ARCHIVE_ENTRIES = 150_000;
const GROUP_LABEL = "Signal_ZKGroup_20200424_GroupMasterKey_GroupSecretParams_DeriveFromMasterKey";

export class ArchiveImportError extends Error {}

type Json = Record<string, unknown>;
interface Recipient {
  id: string;
  type: "dm" | "group" | "self";
  address?: string;
  uuid?: string;
  name?: string;
  chat?: ChatRecord;
  groupId?: string;
}
interface MediaReference {
  digest?: string;
  filename?: string;
  contentType?: string;
}
interface HistoricalItem {
  message: NormalizedImportMessage;
  media: MediaReference[];
}
export interface SignalArchiveResult {
  messages: number;
  duplicates: number;
  chats: number;
  newArchives: number;
  attachments: number;
  existingAttachments: number;
  unavailableAttachments: number;
  unlinkedFiles: number;
  skipped: number;
}

function object(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};
}
function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function string(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}
function bytes(value: unknown, length: number): Buffer | undefined {
  if (typeof value !== "string") return undefined;
  if (new RegExp(`^[a-f0-9]{${length * 2}}$`, "i").test(value)) return Buffer.from(value, "hex");
  if (!/^[\w+/-]+={0,2}$/.test(value)) return undefined;
  const decoded = Buffer.from(value, "base64");
  return decoded.length === length ? decoded : undefined;
}
function aci(value: unknown): string | undefined {
  if (typeof value === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)) {
    return value.toLowerCase();
  }
  return bytes(value, 16)?.toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

function groupIdentifier(group: Json): string | undefined {
  const identifier = bytes(group.groupId ?? group.id, 32);
  if (identifier) return identifier.toString("base64");
  const key = bytes(group.masterKey, 32);
  if (!key) return undefined;
  // First group identifier from libsignal's SHO-HMAC-SHA256 derivation.
  const labelKey = createHmac("sha256", Buffer.alloc(32)).update(GROUP_LABEL).update(Buffer.of(0)).digest();
  const groupKey = createHmac("sha256", labelKey).update(key).update(Buffer.of(0)).digest();
  return createHmac("sha256", groupKey).update(Buffer.of(0, 0, 0, 0, 0, 0, 0, 0, 1)).digest("base64");
}

function recipientsFor(db: HubDatabase, account: string) {
  const chats = db.listChats();
  const groups = new Map<string, Array<{ chat: ChatRecord; members: Set<string> }>>();
  const byUuid = new Map<string, ChatRecord>();
  const byPhone = new Map<string, ChatRecord>();
  const byId = new Map(chats.map(chat => [chat.id, chat]));
  for (const chat of chats) {
    if (chat.chat_type === "dm") {
      if (chat.uuid) byUuid.set(chat.uuid.toLowerCase(), chat);
      if (chat.phone_number) byPhone.set(chat.phone_number, chat);
    }
    if (chat.chat_type !== "group") continue;
    const active = db.getGroupMembers(chat.id).filter(m => m.role === "admin" || m.role === "member");
    if (active.length === 0 || active.some(member => !member.uuid)) continue;
    const candidates = groups.get(chat.display_name) ?? [];
    candidates.push({ chat, members: new Set(active.map(m => m.uuid!.toLowerCase())) });
    groups.set(chat.display_name, candidates);
  }

  return (record: Json): Recipient | undefined => {
    const id = String(record.id);
    if (record.self) return { id, type: "self", address: account, name: "Me", chat: byId.get(`self:${account}`) };
    if (record.contact) {
      const contact = object(record.contact);
      const e164 = String(contact.e164 ?? "").replace(/^\+/, "");
      const phone = /^\d{7,15}$/.test(e164) ? `+${e164}` : undefined;
      const uuid = aci(contact.aci);
      const byNumber = phone ? byPhone.get(phone) : undefined;
      const current = (uuid ? byUuid.get(uuid) : undefined) ??
        (byNumber && (!uuid || !byNumber.uuid || byNumber.uuid.toLowerCase() === uuid) ? byNumber : undefined);
      const known = (uuid ?? phone) ? db.findContactByPhoneOrUuid((uuid ?? phone)!) : null;
      const nickname = object(contact.nickname);
      const name = current?.display_name || known?.display_name || [
        [contact.systemGivenName, contact.systemFamilyName],
        [nickname.given, nickname.family],
        [contact.profileGivenName, contact.profileFamilyName],
      ].map(parts => parts.map(string).filter(Boolean).join(" ")).find(Boolean) || string(contact.username);
      return {
        id,
        type: "dm",
        address: current?.phone_number ?? known?.phone_number ?? phone ?? uuid,
        uuid,
        name,
        chat: current,
      };
    }
    if (record.group) {
      const group = object(record.group);
      const snapshot = object(group.snapshot);
      const name = string(object(snapshot.title).title) ?? string(snapshot.title) ?? "Signal group";
      const groupId = groupIdentifier(group);
      const snapshotMembers = array(snapshot.members);
      const exported = new Set(snapshotMembers.map(member => aci(object(member).userId)).filter(Boolean));
      const matches = !groupId && exported.size > 0 && exported.size === snapshotMembers.length
        ? (groups.get(name) ?? []).filter(({ members }) =>
          members.size === exported.size && [...members].every(member => exported.has(member))
        )
        : [];
      const current = groupId ? byId.get(`group:${groupId}`) : matches.length === 1 ? matches[0].chat : undefined;
      return { id, type: "group", name, groupId, chat: current };
    }
    if (record.releaseNotes) return { id, type: "dm", name: "Signal release notes" };
    return undefined;
  };
}

function openZip(path: string): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(path, { lazyEntries: true, autoClose: false, validateEntrySizes: true }, (error, zip) => {
      if (error || !zip) reject(new ArchiveImportError("Choose a valid Signal export ZIP."));
      else resolve(zip);
    });
  });
}

function indexZip(zip: ZipFile): Promise<Entry[]> {
  return new Promise((resolve, reject) => {
    if (zip.entryCount > MAX_ARCHIVE_ENTRIES) {
      reject(new ArchiveImportError("The ZIP contains too many entries."));
      return;
    }
    const entries: Entry[] = [];
    const names = new Set<string>();
    const fail = () => reject(new ArchiveImportError("The ZIP directory could not be read."));
    zip.once("error", fail);
    zip.once("end", () => {
      zip.removeListener("error", fail);
      resolve(entries);
    });
    zip.on("entry", (entry: Entry) => {
      if (!entry.fileName.endsWith("/")) {
        if (names.has(entry.fileName)) {
          reject(new ArchiveImportError("The ZIP contains duplicate file paths."));
          return;
        }
        names.add(entry.fileName);
        entries.push(entry);
      }
      zip.readEntry();
    });
    zip.readEntry();
  });
}

function readEntry(zip: ZipFile, entry: Entry): Promise<Readable> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error || !stream) reject(new ArchiveImportError("A file in the ZIP could not be opened."));
      else resolve(stream);
    });
  });
}

function readMedia(zip: ZipFile, entry: Entry): Promise<Buffer> {
  return readEntry(zip, entry).then(async stream => {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
      size += (chunk as Buffer).length;
      if (size > MAX_ATTACHMENT_BYTES) throw new ArchiveImportError("A media file exceeds the Hub's attachment limit.");
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks, size);
  });
}

function messageMedia(item: Json): MediaReference[] {
  const media: MediaReference[] = [];
  const seen = new Set<string>();
  function visit(value: unknown) {
    if (Array.isArray(value)) {
      for (const child of value) visit(child);
      return;
    }
    const pointer = object(value);
    const locator = object(pointer.locatorInfo);
    if ("locatorInfo" in pointer) {
      const digest = bytes(locator.plaintextHash, 32)?.toString("hex");
      const key = digest ?? string(locator.encryptedDigest) ?? string(locator.transitCdnKey);
      if (key && seen.has(key)) return;
      if (key) seen.add(key);
      media.push({ digest, filename: string(pointer.fileName), contentType: string(pointer.contentType) });
      return;
    }
    for (const child of Object.values(pointer)) visit(child);
  }
  // Message, quote, preview and revision media all live under the same archive files folder.
  visit(item);
  return media;
}

function messageBody(item: Json): string {
  const standard = object(item.standardMessage);
  const poll = object(item.poll);
  const story = object(item.directStoryReplyMessage);
  const text = object(standard.text).body;
  if (typeof text === "string" && text.length > 0) return text;
  if (typeof poll.question === "string") {
    const options = array(poll.options).map(option => string(object(option).option ?? object(option).text)).filter(Boolean);
    return [`[Poll] ${poll.question}`, ...options.map(option => `- ${option}`)].join("\n");
  }
  const storyReply = string(object(object(story.textReply).text).body) ?? string(story.emoji);
  if (storyReply) return storyReply;
  if (item.contactMessage) return "[Shared contact]";
  if (item.stickerMessage) return "[Sticker]";
  if (item.remoteDeletedMessage || item.adminDeletedMessage) return "[Deleted message]";
  if (item.updateMessage) return "[Signal chat update]";
  return "";
}

export async function importSignalArchive(
  path: string,
  db: HubDatabase,
  attachments: AttachmentService,
  account: string,
  update: (result: SignalArchiveResult) => void = () => {},
): Promise<SignalArchiveResult> {
  const zip = await openZip(path);
  try {
    const entries = await indexZip(zip);
    const manifests = entries.filter(entry => basename(entry.fileName) === "main.jsonl");
    if (manifests.length !== 1 || manifests[0].uncompressedSize > MAX_MANIFEST_BYTES) {
      throw new ArchiveImportError("The ZIP must contain one Signal main.jsonl file up to 256 MiB.");
    }
    const manifest = manifests[0];
    const root = manifest.fileName.slice(0, -"main.jsonl".length);
    const mediaPrefix = root + "files/";
    const files = new Map<string, Entry>();
    for (const entry of entries) {
      if (!entry.fileName.startsWith(mediaPrefix)) continue;
      const hash = /^([a-f0-9]{64})(?:\.|$)/i.exec(basename(entry.fileName))?.[1].toLowerCase();
      if (hash && !files.has(hash)) files.set(hash, entry);
    }

    const result: SignalArchiveResult = {
      messages: 0, duplicates: 0, chats: 0, newArchives: 0, attachments: 0,
      existingAttachments: 0, unavailableAttachments: 0, unlinkedFiles: 0, skipped: 0,
    };
    const seenChats = new Set<string>();
    const archived = new Set<string>();
    const linkedFiles = new Set<string>();
    const recipients = new Map<string, Recipient>();
    const chats = new Map<string, string>();
    const resolve = recipientsFor(db, account);
    const pending: HistoricalItem[] = [];
    let archiveKey: string | undefined;

    function historyId(recipient: Recipient): string {
      const key = createHash("sha256").update(`${archiveKey}:${recipient.id}`).digest("hex").slice(0, 24);
      const id = `${recipient.type}:history-${key}`;
      archived.add(id);
      return id;
    }

    async function flush() {
      if (!pending.length) return;
      const batch = pending.splice(0);
      const imported = db.importHistoricalMessages(batch.map(item => item.message), {
        defaultPolicyForNewChats: "ignored", includeMessageIds: true,
      });
      result.messages += imported.importedCount;
      result.duplicates += imported.skippedDuplicates;
      for (const [index, item] of batch.entries()) {
        seenChats.add(item.message.chat_id);
        if (!item.media.length) continue;
        const messageId = imported.messageIds![index];
        const stored = db.listAttachments({ message_id: messageId, limit: 200 });
        const hashes = new Set(stored.map(file => file.sha256));
        for (const ref of item.media) {
          const entry = ref.digest ? files.get(ref.digest) : undefined;
          if (ref.digest && hashes.has(ref.digest)) {
            linkedFiles.add(ref.digest);
            result.existingAttachments++;
          } else if (entry && entry.uncompressedSize > 0 && entry.uncompressedSize <= MAX_ATTACHMENT_BYTES) {
            const buffer = await readMedia(zip, entry);
            if (createHash("sha256").update(buffer).digest("hex") !== ref.digest) {
              result.unavailableAttachments++;
              continue;
            }
            attachments.saveBuffer({
              buffer,
              filename: ref.filename ?? basename(entry.fileName),
              contentType: ref.contentType,
              source: "signal_incoming",
              chatId: item.message.chat_id,
              messageId,
              createdBy: "history-import",
            });
            hashes.add(ref.digest!);
            linkedFiles.add(ref.digest!);
            result.attachments++;
          } else {
            result.unavailableAttachments++;
          }
        }
        const storedMessage = db.getMessage(messageId)!;
        const oldMedia = array(storedMessage.attachments_json ? JSON.parse(storedMessage.attachments_json) : null);
        const alreadyLinked = new Set(oldMedia.map(ref => object(ref).id));
        const newMedia = db.listAttachments({ message_id: messageId, limit: 200 })
          .filter(file => !alreadyLinked.has(file.id))
          .map(file => attachments.formatSummary(file));
        if (newMedia.length) db.updateMessageAttachments(messageId, JSON.stringify([...oldMedia, ...newMedia]));
      }
      result.chats = seenChats.size;
      result.newArchives = archived.size;
      update({ ...result });
    }

    const lines = createInterface({ input: await readEntry(zip, manifest), crlfDelay: Infinity });
    let lineNumber = 0;
    for await (const line of lines) {
      lineNumber++;
      if (!line.trim()) continue;
      let frame: Json;
      try {
        frame = object(JSON.parse(line));
      } catch {
        throw new ArchiveImportError(`Signal's main.jsonl contains invalid JSON on line ${lineNumber}.`);
      }
      if (!archiveKey) {
        if (String(frame.version) !== "1" || !/^\d+$/.test(String(frame.backupTimeMs))) {
          throw new ArchiveImportError("This ZIP does not contain a supported Signal chat history export.");
        }
        archiveKey = String(frame.backupTimeMs);
        continue;
      }
      if (frame.recipient) {
        const recipient = resolve(object(frame.recipient));
        if (recipient) recipients.set(recipient.id, recipient);
      } else if (frame.chat) {
        const chat = object(frame.chat);
        chats.set(String(chat.id), String(chat.recipientId));
      } else if (frame.chatItem) {
        const item = object(frame.chatItem);
        const recipient = recipients.get(chats.get(String(item.chatId)) ?? "");
        const timestamp = Number(item.dateSent);
        const media = messageMedia(item);
        const body = messageBody(item);
        const quote = object(object(item.standardMessage).quote);
        const quoteTimestamp = Number(quote.targetSentTimestamp);
        if (!recipient || !Number.isSafeInteger(timestamp) || timestamp <= 0 || (!body && !quoteTimestamp && !media.length)) {
          result.skipped++;
          continue;
        }
        const author = recipients.get(String(item.authorId));
        const isFromSelf = Boolean(item.outgoing) || author?.type === "self";
        const chatId = recipient.chat?.id ?? (recipient.groupId ? `group:${recipient.groupId}` : undefined) ??
          (recipient.address ? `${recipient.type}:${recipient.address}` : historyId(recipient));
        const name = recipient.chat?.display_name ?? (chatId.includes(":history-")
          ? `${recipient.name ?? "Signal chat"} (history archive)` : recipient.name);
        pending.push({
          message: {
            chat_id: chatId, chat_type: recipient.type, chat_display_name: name,
            phone_number: recipient.address?.startsWith("+") ? recipient.address : null,
            uuid: recipient.uuid ?? null,
            signal_timestamp: timestamp, body,
            sender_id: isFromSelf ? account : author?.address ?? `history-sender:${item.authorId}`,
            sender_name: isFromSelf ? "Me" : author?.name ?? "Unknown sender",
            is_from_self: isFromSelf,
            quote_timestamp: Number.isSafeInteger(quoteTimestamp) && quoteTimestamp > 0 ? quoteTimestamp : null,
            quote_author: recipients.get(String(quote.authorId))?.address,
            raw_type: "importedHistory",
          },
          media,
        });
        if (pending.length >= 100) await flush();
      }
    }
    await flush();
    if (!result.messages && !result.duplicates) throw new ArchiveImportError("The Signal export contains no importable messages.");
    result.unlinkedFiles = Math.max(0, files.size - [...linkedFiles].filter(hash => files.has(hash)).length);
    return result;
  } finally {
    zip.close();
  }
}
