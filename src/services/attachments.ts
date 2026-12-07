import { createHash, createHmac, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { timingSafeEqualStr } from "../auth/session.js";
import { AppConfig } from "../config.js";
import {
  AttachmentRecord,
  AttachmentSource,
  HubDatabase,
} from "../db/database.js";
import { assertSafeExternalUrl } from "../routing/ssrf.js";

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_INLINE_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_INLINE_TEXT_BYTES = 256 * 1024;
export const MAX_TOOL_BASE64_BYTES = 5 * 1024 * 1024;

export interface AttachmentSummary {
  id: string;
  source: AttachmentSource;
  chatId: string | null;
  messageId: string | null;
  filename: string;
  contentType: string;
  sizeBytes: number;
  caption: string | null;
  createdBy: string;
  createdAt: string;
  downloadUrl: string;
}

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "application/pdf": ".pdf",
  "audio/aac": ".aac",
  "audio/mpeg": ".mp3",
  "audio/ogg": ".ogg",
  "audio/mp4": ".m4a",
  "video/mp4": ".mp4",
  "text/plain": ".txt",
  "text/markdown": ".md",
  "text/csv": ".csv",
  "application/json": ".json",
};

const EXT_TO_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
  ".aac": "audio/aac",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
};

const SAFE_INLINE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

const RASTER_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
]);

const TEXT_PREVIEW_MIMES = new Set([
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  "application/xml",
  "text/xml",
]);

export function isSafeInlineMime(contentType: string): boolean {
  return SAFE_INLINE_MIMES.has(normalizeMime(contentType));
}

export function isRasterImageMime(contentType: string): boolean {
  return RASTER_IMAGE_MIMES.has(normalizeMime(contentType));
}

export function isTextPreviewMime(contentType: string): boolean {
  const mime = normalizeMime(contentType);
  return TEXT_PREVIEW_MIMES.has(mime) || mime.startsWith("text/");
}

export function normalizeMime(raw: string | undefined | null): string {
  const base = String(raw ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  return base || "application/octet-stream";
}

export function inferMimeFromFilename(filename: string | undefined | null): string {
  if (!filename) return "application/octet-stream";
  const ext = extname(filename).toLowerCase();
  return EXT_TO_MIME[ext] ?? "application/octet-stream";
}

export function sanitizeFilename(
  rawName: string | undefined | null,
  contentType: string,
  fallbackBase = "attachment"
): string {
  const cleanBase = basename(String(rawName ?? ""))
    .replace(/[\x00-\x1f\x7f";,\\/\r\n]/g, "_")
    .trim();

  const normalizedMime = normalizeMime(contentType);
  const defaultExt = MIME_TO_EXT[normalizedMime] ?? "";

  if (!cleanBase || cleanBase === "." || cleanBase === "..") {
    return `${fallbackBase}${defaultExt}`;
  }

  if (!extname(cleanBase) && defaultExt) {
    return `${cleanBase}${defaultExt}`;
  }
  return cleanBase;
}

export class AttachmentService {
  private readonly memoryStore = new Map<string, Buffer>();
  private readonly attachmentsDir: string | null;

  constructor(
    private readonly db: HubDatabase,
    private readonly config: AppConfig,
    private readonly fetchImpl: typeof fetch = fetch
  ) {
    if (config.dataDir === ":memory:") {
      this.attachmentsDir = null;
    } else {
      this.attachmentsDir = join(config.dataDir, "attachments");
      mkdirSync(this.attachmentsDir, { recursive: true });
    }
  }

  saveBuffer(input: {
    buffer: Buffer;
    filename?: string | null;
    contentType?: string | null;
    source: AttachmentSource;
    chatId?: string | null;
    messageId?: string | null;
    signalAttachmentId?: string | null;
    caption?: string | null;
    createdBy: string;
  }): AttachmentSummary {
    if (!input.buffer || input.buffer.length === 0) {
      throw new Error("Attachment buffer is empty");
    }
    if (input.buffer.length > MAX_ATTACHMENT_BYTES) {
      throw new Error(
        `Attachment exceeds maximum size of ${MAX_ATTACHMENT_BYTES} bytes`
      );
    }

    const guessedMime =
      input.contentType && normalizeMime(input.contentType) !== "application/octet-stream"
        ? normalizeMime(input.contentType)
        : inferMimeFromFilename(input.filename);
    const filename = sanitizeFilename(input.filename, guessedMime, "file");
    const id = `att_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const sha256 = createHash("sha256").update(input.buffer).digest("hex");

    let storagePath: string;
    if (this.attachmentsDir) {
      storagePath = join(this.attachmentsDir, id);
      writeFileSync(storagePath, input.buffer);
    } else {
      storagePath = `memory://${id}`;
      this.memoryStore.set(storagePath, Buffer.from(input.buffer));
    }

    const rec = this.db.insertAttachment({
      id,
      source: input.source,
      chat_id: input.chatId ?? null,
      message_id: input.messageId ?? null,
      signal_attachment_id: input.signalAttachmentId ?? null,
      filename,
      content_type: guessedMime,
      size_bytes: input.buffer.length,
      sha256,
      storage_path: storagePath,
      caption: input.caption ?? null,
      created_by: input.createdBy,
    });

    return this.formatSummary(rec);
  }

  saveFromBase64(input: {
    dataBase64: string;
    filename: string;
    contentType?: string | null;
    source: AttachmentSource;
    caption?: string | null;
    createdBy: string;
    chatId?: string | null;
  }): AttachmentSummary {
    let rawB64 = input.dataBase64.trim();
    let inferredMime = input.contentType ?? null;

    const dataUriMatch = rawB64.match(/^data:([^;,\s]+)(?:;[^,]*)?;base64,([\s\S]+)$/i);
    if (dataUriMatch) {
      if (!inferredMime) inferredMime = dataUriMatch[1];
      rawB64 = dataUriMatch[2].trim();
    }

    // Validate base64 format loosely before decoding
    const cleaned = rawB64.replace(/\s+/g, "");
    if (!cleaned || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
      throw new Error("Invalid base64 attachment payload");
    }

    const buffer = Buffer.from(cleaned, "base64");
    return this.saveBuffer({
      buffer,
      filename: input.filename,
      contentType: inferredMime,
      source: input.source,
      caption: input.caption,
      createdBy: input.createdBy,
      chatId: input.chatId,
    });
  }

  saveFromText(input: {
    textContent: string;
    filename: string;
    contentType?: string | null;
    source: AttachmentSource;
    caption?: string | null;
    createdBy: string;
    chatId?: string | null;
  }): AttachmentSummary {
    const buffer = Buffer.from(input.textContent, "utf8");
    const contentType =
      input.contentType ??
      (inferMimeFromFilename(input.filename) !== "application/octet-stream"
        ? inferMimeFromFilename(input.filename)
        : "text/plain");
    return this.saveBuffer({
      buffer,
      filename: input.filename,
      contentType,
      source: input.source,
      caption: input.caption,
      createdBy: input.createdBy,
      chatId: input.chatId,
    });
  }

  async saveFromUrl(input: {
    sourceUrl: string;
    filename?: string | null;
    contentType?: string | null;
    source: AttachmentSource;
    caption?: string | null;
    createdBy: string;
    chatId?: string | null;
  }): Promise<AttachmentSummary> {
    const url = await assertSafeExternalUrl(
      input.sourceUrl,
      this.config.allowUnsafeLocalWebhooks
    );
    const res = await this.fetchImpl(url.toString(), {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      throw new Error(`Failed downloading source_url (HTTP ${res.status})`);
    }
    const contentLength = Number(res.headers.get("content-length") ?? "0");
    if (contentLength > MAX_ATTACHMENT_BYTES) {
      throw new Error(`Remote file exceeds ${MAX_ATTACHMENT_BYTES} bytes limit`);
    }

    const arrayBuf = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    const headerMime = res.headers.get("content-type");
    const resolvedFilename =
      input.filename?.trim() ||
      basename(url.pathname) ||
      "downloaded-file";

    return this.saveBuffer({
      buffer,
      filename: resolvedFilename,
      contentType: input.contentType ?? headerMime,
      source: input.source,
      caption: input.caption,
      createdBy: input.createdBy,
      chatId: input.chatId,
    });
  }

  readBuffer(att: AttachmentRecord): Buffer {
    if (att.storage_path.startsWith("memory://")) {
      const buf = this.memoryStore.get(att.storage_path);
      if (!buf) {
        throw new Error(`Attachment data missing from memory store: ${att.id}`);
      }
      return buf;
    }
    if (!existsSync(att.storage_path)) {
      throw new Error(`Attachment file missing on disk: ${att.id}`);
    }
    return readFileSync(att.storage_path);
  }

  deleteAttachment(id: string): boolean {
    const att = this.db.getAttachment(id);
    if (!att) return false;
    if (this.db.isAttachmentInActiveDraft(id)) {
      throw new Error("Remove this file from active drafts before deleting it.");
    }
    if (att.storage_path.startsWith("memory://")) {
      this.memoryStore.delete(att.storage_path);
    } else {
      try {
        rmSync(att.storage_path, { force: true });
      } catch {
        // Ignore file delete errors
      }
    }
    return this.db.deleteAttachment(id);
  }

  toSignalDataUri(att: AttachmentRecord): string {
    const buf = this.readBuffer(att);
    const mime = normalizeMime(att.content_type);
    const safeName = sanitizeFilename(att.filename, mime, "file").replace(
      /[;,\r\n"\\]/g,
      "_"
    );
    return `data:${mime};filename=${safeName};base64,${buf.toString("base64")}`;
  }

  signDownloadUrl(id: string, ttlSeconds = 3600): string {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const sig = createHmac("sha256", this.config.sessionSecret)
      .update(`${id}:${exp}`)
      .digest("base64url");
    return `${this.config.publicUrl}/files/${encodeURIComponent(id)}?exp=${exp}&sig=${encodeURIComponent(sig)}`;
  }

  verifyDownloadSignature(
    id: string,
    expParam: string | undefined,
    sigParam: string | undefined
  ): boolean {
    if (!expParam || !sigParam) return false;
    const exp = Number(expParam);
    if (!Number.isInteger(exp) || exp < Math.floor(Date.now() / 1000)) {
      return false;
    }
    const expected = createHmac("sha256", this.config.sessionSecret)
      .update(`${id}:${exp}`)
      .digest("base64url");
    return timingSafeEqualStr(sigParam, expected);
  }

  formatSummary(att: AttachmentRecord): AttachmentSummary {
    return {
      id: att.id,
      source: att.source,
      chatId: att.chat_id,
      messageId: att.message_id,
      filename: att.filename,
      contentType: att.content_type,
      sizeBytes: att.size_bytes,
      caption: att.caption,
      createdBy: att.created_by,
      createdAt: att.created_at,
      downloadUrl: this.signDownloadUrl(att.id),
    };
  }

  resolveDraftAttachmentSummaries(attachmentsJson: string | null): AttachmentSummary[] {
    if (!attachmentsJson) return [];
    try {
      const ids = JSON.parse(attachmentsJson) as unknown;
      if (!Array.isArray(ids)) return [];
      const stringIds = ids.map((x) => String(x)).filter(Boolean);
      return this.db
        .getAttachmentsByIds(stringIds)
        .map((att) => this.formatSummary(att));
    } catch {
      return [];
    }
  }
}
