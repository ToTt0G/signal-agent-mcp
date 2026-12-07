import { randomUUID } from "node:crypto";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ArchiveImportError, ARCHIVE_CHUNK_BYTES, MAX_ARCHIVE_BYTES, SignalArchiveResult } from "../services/signal-archive.js";

const UPLOAD_IDLE_MS = 15 * 60 * 1000;
const RESULT_TTL_MS = 60 * 60 * 1000;
const MAX_PENDING_UPLOADS = 2;

interface ArchiveJob {
  id: string;
  total: number;
  received: number;
  status: "uploading" | "importing" | "complete" | "failed";
  writing: boolean;
  directory: string;
  result?: SignalArchiveResult;
  error?: string;
  timer?: NodeJS.Timeout;
}

export class ArchiveJobs {
  private readonly jobs = new Map<string, ArchiveJob>();
  private starting = 0;

  constructor(
    private readonly runImport: (path: string, update: (result: SignalArchiveResult) => void) => Promise<SignalArchiveResult>,
  ) {}

  async start(size: number) {
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_ARCHIVE_BYTES) {
      throw new ArchiveImportError("Choose a Signal export ZIP up to 4 GiB.");
    }
    const active = [...this.jobs.values()].filter(job => job.status === "uploading" || job.status === "importing");
    if (active.length + this.starting >= MAX_PENDING_UPLOADS) {
      throw new ArchiveImportError("Too many archive imports are in progress. Try again after an upload finishes.");
    }
    this.starting++;
    try {
      const directory = await mkdtemp(join(tmpdir(), "signal-hub-archive-"));
      const job: ArchiveJob = {
        id: randomUUID(), total: size, received: 0,
        status: "uploading", writing: false, directory,
      };
      this.jobs.set(job.id, job);
      this.expireAfter(job, UPLOAD_IDLE_MS);
      return { ...this.describe(job.id), chunkBytes: ARCHIVE_CHUNK_BYTES };
    } finally {
      this.starting--;
    }
  }

  describe(id: string) {
    const { received, total, status, result, error } = this.requireJob(id);
    return { id, received, total, status, result, error };
  }

  async put(id: string, offset: number, body: ReadableStream<Uint8Array> | null) {
    const job = this.requireJob(id);
    if (job.status !== "uploading" || job.writing) {
      throw new ArchiveImportError("This upload is busy or has already finished.");
    }
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > job.received || !body) {
      throw new ArchiveImportError("The upload chunk is out of order.");
    }
    job.writing = true;
    clearTimeout(job.timer);
    try {
      const expected = Math.min(ARCHIVE_CHUNK_BYTES, job.total - offset);
      if (expected <= 0) throw new ArchiveImportError("The ZIP upload is already complete.");
      const reader = body.getReader();
      const chunk = Buffer.allocUnsafe(expected);
      let length = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (length + value.length > expected) {
            await reader.cancel();
            throw new ArchiveImportError("The archive chunk is too large.");
          }
          chunk.set(value, length);
          length += value.length;
        }
      } finally {
        reader.releaseLock();
      }
      if (length !== expected) throw new ArchiveImportError("The archive chunk is incomplete.");

      const path = join(job.directory, "export.zip");
      const file = await open(path, job.received === 0 ? "w+" : "r+", 0o600);
      try {
        if (offset < job.received) {
          const prior = Buffer.alloc(length);
          const { bytesRead } = await file.read(prior, 0, length, offset);
          if (offset + length > job.received || bytesRead !== length || !prior.equals(chunk)) {
            throw new ArchiveImportError("The repeated upload chunk differs from the original.");
          }
          return this.describe(id);
        }
        try {
          let written = 0;
          while (written < length) {
            const { bytesWritten } = await file.write(chunk, written, length - written, offset + written);
            if (!bytesWritten) throw new ArchiveImportError("The Hub could not store the upload chunk.");
            written += bytesWritten;
          }
        } catch (error) {
          await file.truncate(offset);
          throw error;
        }
        job.received += length;
      } finally {
        await file.close();
      }
      return this.describe(id);
    } finally {
      job.writing = false;
      this.expireAfter(job, UPLOAD_IDLE_MS);
    }
  }

  finish(id: string) {
    const job = this.requireJob(id);
    if (job.status !== "uploading") return this.describe(id);
    if (job.writing || job.received !== job.total) {
      throw new ArchiveImportError("Finish uploading the ZIP before importing it.");
    }
    clearTimeout(job.timer);
    job.status = "importing";
    void this.process(job);
    return this.describe(id);
  }

  private async process(job: ArchiveJob) {
    try {
      job.result = await this.runImport(join(job.directory, "export.zip"), result => { job.result = result; });
      job.status = "complete";
    } catch (error) {
      job.error = error instanceof ArchiveImportError ? error.message : "The Hub could not import this Signal ZIP.";
      job.status = "failed";
    } finally {
      await this.discardArchive(job);
      this.expireAfter(job, RESULT_TTL_MS);
    }
  }

  private requireJob(id: string) {
    const job = this.jobs.get(id);
    if (!job) throw new ArchiveImportError("This archive upload expired. Select the ZIP again to retry.");
    return job;
  }

  private expireAfter(job: ArchiveJob, ms: number) {
    clearTimeout(job.timer);
    job.timer = setTimeout(() => {
      this.jobs.delete(job.id);
      if (job.status === "uploading") void this.discardArchive(job);
    }, ms);
    job.timer.unref();
  }

  private async discardArchive(job: ArchiveJob) {
    try {
      await rm(job.directory, { recursive: true, force: true });
    } catch {
      console.warn("Could not remove a staged Signal export.");
    }
  }
}
