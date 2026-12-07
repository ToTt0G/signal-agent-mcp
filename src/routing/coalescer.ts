import { NormalizedSignalMessage } from "../signal/ingestor.js";

export interface CoalescedItem {
  message: NormalizedSignalMessage;
  matchedPrefix?: string;
  commandBody: string;
}

export interface CoalescedBatch {
  ruleId: string;
  chatId: string;
  chatName: string;
  chatType: string;
  policy: string;
  sender: string;
  senderName: string;
  direction: "incoming" | "self";
  matchedPrefix?: string;
  text: string;
  rawText: string;
  messageCount: number;
  firstTimestamp: number;
  lastTimestamp: number;
  items: CoalescedItem[];
}

interface PendingBucket {
  ruleId: string;
  chatId: string;
  items: CoalescedItem[];
  timer: NodeJS.Timeout;
}

export class MessageCoalescer {
  private readonly buckets = new Map<string, PendingBucket>();
  private readonly maxBatchSize = 25;

  constructor(
    private readonly onFlush: (batch: CoalescedBatch) => Promise<void> | void
  ) {}

  async enqueue(
    ruleId: string,
    coalesceSeconds: number,
    item: CoalescedItem
  ): Promise<void> {
    if (coalesceSeconds <= 0) {
      await this.onFlush(this.buildBatch(ruleId, [item]));
      return;
    }

    const key = `${ruleId}::${item.message.chatId}`;
    const existing = this.buckets.get(key);
    if (existing) {
      existing.items.push(item);
      if (existing.items.length >= this.maxBatchSize) {
        clearTimeout(existing.timer);
        this.buckets.delete(key);
        await this.onFlush(this.buildBatch(ruleId, existing.items));
      }
      return;
    }

    const bucket: PendingBucket = {
      ruleId,
      chatId: item.message.chatId,
      items: [item],
      timer: setTimeout(() => {
        void this.flushKey(key);
      }, coalesceSeconds * 1000),
    };
    this.buckets.set(key, bucket);
  }

  async flushKey(key: string): Promise<void> {
    const bucket = this.buckets.get(key);
    if (!bucket) return;
    clearTimeout(bucket.timer);
    this.buckets.delete(key);
    if (bucket.items.length === 0) return;
    await this.onFlush(this.buildBatch(bucket.ruleId, bucket.items));
  }

  async flushAll(): Promise<void> {
    const keys = Array.from(this.buckets.keys());
    for (const key of keys) {
      await this.flushKey(key);
    }
  }

  clear(): void {
    for (const bucket of this.buckets.values()) {
      clearTimeout(bucket.timer);
    }
    this.buckets.clear();
  }

  private buildBatch(ruleId: string, items: CoalescedItem[]): CoalescedBatch {
    const first = items[0].message;
    const last = items[items.length - 1].message;
    const commandLines = items.map((it) =>
      items.length > 1
        ? `[${it.message.senderName}]: ${it.commandBody}`
        : it.commandBody
    );
    const rawLines = items.map((it) =>
      items.length > 1
        ? `[${it.message.senderName}]: ${it.message.body}`
        : it.message.body
    );

    return {
      ruleId,
      chatId: first.chatId,
      chatName: first.chatName,
      chatType: first.chatType,
      policy: first.policy,
      sender: last.senderId,
      senderName: last.senderName,
      direction: last.isFromSelf ? "self" : "incoming",
      matchedPrefix: items[0].matchedPrefix,
      text: commandLines.join("\n"),
      rawText: rawLines.join("\n"),
      messageCount: items.length,
      firstTimestamp: first.signalTimestamp,
      lastTimestamp: last.signalTimestamp,
      items,
    };
  }
}
