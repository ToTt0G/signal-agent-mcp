import { z } from "zod";
import { AuthContext } from "../auth/oauth.js";
import { ChatRecord, HubDatabase } from "../db/database.js";
import { AttachmentService } from "../services/attachments.js";
import { DirectoryService } from "../services/directory.js";
import { DraftService } from "../services/drafts.js";
import { slimPayload } from "../services/formatting.js";
import { ScheduledMessageService } from "../services/scheduler.js";
import { SignalCliClient } from "../signal/client.js";

export type SignalScope = "signal:read" | "signal:draft" | "signal:write" | "signal:admin";

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    title?: string;
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
  scope: SignalScope;
  profile: "core" | "full";
  dangerous?: boolean;
  handler: (args: Record<string, unknown>, auth: AuthContext) => Promise<unknown>;
}

export interface ExtendedToolsContext {
  db: HubDatabase;
  signalClient: SignalCliClient;
  attachmentService: AttachmentService;
  draftService: DraftService;
  directoryService: DirectoryService;
  scheduler?: ScheduledMessageService;
  assertChatReadable: (chatIdentifier: string) => ChatRecord;
  parseDateOrTimestamp: (val: string | number | undefined, isUpperBound?: boolean) => number | undefined;
}

function csvEscape(val: unknown): string {
  const str = val === null || val === undefined ? "" : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function resolveRecipientAddress(
  directoryService: DirectoryService,
  identifier: string
): string {
  const clean = identifier.trim();
  const contact = directoryService.resolveContact(clean);
  if (contact) {
    return contact.phone_number || contact.uuid || contact.username || clean;
  }
  const chat = directoryService.resolveChat(clean);
  if (chat) {
    return chat.phone_number || chat.uuid || chat.id.replace(/^(dm|self|username):/, "");
  }
  return clean.replace(/^(dm|self|uuid|phone|username):/, "");
}

function resolveGroupIdOrThrow(
  directoryService: DirectoryService,
  identifier: string
): { groupId: string; chat: ChatRecord | null } {
  const chat = directoryService.resolveChat(identifier);
  if (chat) {
    if (chat.chat_type !== "group") {
      throw new Error(`"${chat.display_name}" (${chat.id}) is a ${chat.chat_type} chat, not a Signal group.`);
    }
    return { groupId: chat.group_id ?? chat.id.replace(/^group:/, ""), chat };
  }
  const clean = identifier.trim();
  if (clean.startsWith("group:")) {
    return { groupId: clean.slice("group:".length), chat: null };
  }
  throw new Error(
    `Signal group not found: "${identifier}". Call list_chats(chat_type="group") or sync_contacts_and_groups first.`
  );
}

export function buildExtendedTools(ctx: ExtendedToolsContext): McpToolDef[] {
  let lastPairingUri: string | null = null;
  let lastPairingStartedAt: string | null = null;

  const assertWritableChat = (chatIdentifier: string): ChatRecord => {
    const chat = ctx.draftService.resolveChatOrThrow(chatIdentifier);
    if (chat.policy === "ignored" || chat.policy === "read_only") {
      throw new Error(
        `Chat "${chat.display_name}" (${chat.id}) has policy "${chat.policy}", which blocks write operations.`
      );
    }
    return chat;
  };

  return [
    // --- Wave 1: High-Priority Messaging & Utility Tools ---
    {
      name: "pin_message",
      description:
        "Pin a message at the top of a Signal DM or group chat. Returns pin status and RPC method used; mutates remote Signal state and is reversible via unpin_message. Use on draft_only or auto_send chats with target_author and target_timestamp from get_messages.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Target chat ID, display name, or alias." },
          target_author: { type: "string", description: "Original message author phone number, UUID, or contact name." },
          target_timestamp: { type: "number", description: "signal_timestamp (epoch ms) of the message to pin." },
          pin_duration_seconds: {
            type: "integer",
            description: "Pin duration in seconds, or -1 to pin indefinitely (default -1).",
            default: -1,
          },
        },
        required: ["chat", "target_author", "target_timestamp"],
      },
      annotations: {
        title: "Pin Signal Message",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:write",
      profile: "full",
      handler: async (raw, auth) => {
        const args = z
          .object({
            chat: z.string().min(1),
            target_author: z.string().min(1),
            target_timestamp: z.number(),
            pin_duration_seconds: z.number().int().optional().default(-1),
          })
          .strict()
          .parse(raw);
        const chat = assertWritableChat(args.chat);
        const author = resolveRecipientAddress(ctx.directoryService, args.target_author);
        const res = await ctx.signalClient.pinMessage({
          chatId: chat.id,
          targetAuthor: author,
          targetTimestamp: args.target_timestamp,
          pinDuration: args.pin_duration_seconds,
        });
        if (!res.pinned) {
          throw new Error(res.error || "Failed to pin message");
        }
        ctx.db.mergeMessageExtras(chat.id, args.target_timestamp, {
          pinned: true,
          pinned_at: Date.now(),
          pinned_by: auth.principal,
        });
        return slimPayload({ ok: true, chat_id: chat.id, ...res });
      },
    },
    {
      name: "unpin_message",
      description:
        "Unpin a previously pinned message in a Signal DM or group chat. Returns confirmation; mutates remote Signal state and updates local message metadata. Use on draft_only or auto_send chats with target_author and target_timestamp from get_messages.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Target chat ID, display name, or alias." },
          target_author: { type: "string", description: "Original message author phone number, UUID, or contact name." },
          target_timestamp: { type: "number", description: "signal_timestamp (epoch ms) of the pinned message." },
        },
        required: ["chat", "target_author", "target_timestamp"],
      },
      annotations: {
        title: "Unpin Signal Message",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:write",
      profile: "full",
      handler: async (raw, auth) => {
        const args = z
          .object({
            chat: z.string().min(1),
            target_author: z.string().min(1),
            target_timestamp: z.number(),
          })
          .strict()
          .parse(raw);
        const chat = assertWritableChat(args.chat);
        const author = resolveRecipientAddress(ctx.directoryService, args.target_author);
        await ctx.signalClient.sendUnpinMessage({
          chatId: chat.id,
          targetAuthor: author,
          targetTimestamp: args.target_timestamp,
        });
        ctx.db.mergeMessageExtras(chat.id, args.target_timestamp, {
          pinned: false,
          unpinned_at: Date.now(),
          unpinned_by: auth.principal,
        });
        return { ok: true, chat_id: chat.id, target_timestamp: args.target_timestamp };
      },
    },
    {
      name: "send_typing",
      description:
        "Send a typing indicator (start or stop) to a Signal DM or group chat. Returns { ok, chat_id, stopped }; transient side effect that expires automatically or when stop=true. Use on draft_only or auto_send chats while composing a response.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Target chat ID, display name, or alias." },
          stop: {
            type: "boolean",
            default: false,
            description: "Set true to clear the typing indicator instead of starting it.",
          },
        },
        required: ["chat"],
      },
      annotations: {
        title: "Send Typing Indicator",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:write",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            chat: z.string().min(1),
            stop: z.boolean().optional().default(false),
          })
          .strict()
          .parse(raw);
        const chat = assertWritableChat(args.chat);
        await ctx.signalClient.sendTyping({ chatId: chat.id, stop: args.stop });
        return { ok: true, chat_id: chat.id, stopped: args.stop };
      },
    },
    {
      name: "list_identities",
      description:
        "List Signal identity keys, safety numbers, and trust verification levels for all contacts or a specific person. Returns an array of identity records with no side effects. Use before verifying safety numbers or calling trust_identity; contact identifiers come from list_contacts.",
      inputSchema: {
        type: "object",
        properties: {
          contact: {
            type: "string",
            description: "Optional contact name, phone number, UUID, or alias to filter identities.",
          },
        },
      },
      annotations: {
        title: "List Signal Identities",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      scope: "signal:read",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            contact: z.string().min(1).optional(),
          })
          .strict()
          .parse(raw);
        const recipient = args.contact
          ? resolveRecipientAddress(ctx.directoryService, args.contact)
          : undefined;
        const identities = await ctx.signalClient.listIdentities(recipient);
        return slimPayload({ identities }, new Set(["identities"]));
      },
    },
    {
      name: "edit_message",
      description:
        "Edit the text of a previously sent Signal message (with optional Markdown styles and @mentions) and update stored history and FTS5 search index. Sends a remote Signal edit (rate-limited, visible as edited to recipients); on draft_only chats requires confirmed_by_user=true. Obtain target_timestamp from get_messages or send_message.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Target chat ID, display name, or alias." },
          target_timestamp: { type: "number", description: "signal_timestamp (epoch ms) of the sent message to edit." },
          body: { type: "string", description: "Replacement non-empty message text (supports Markdown formatting)." },
          mentions: {
            type: "array",
            items: { type: "string" },
            description:
              "Optional @mentions: contact names, aliases, phone numbers, UUIDs, or UTF-16 'start:length:author'. Inline @Name and @[Full Name / phone / UUID] are also resolved automatically unless parse_mentions=false.",
          },
          parse_mentions: {
            type: "boolean",
            default: true,
            description:
              "Automatically resolve inline @Name and @[Full Name / phone / UUID] mentions into native Signal @mentions (default true).",
          },
          text_styles: {
            type: "array",
            items: { type: "string" },
            description: "Optional explicit Signal textStyle ranges ('start:length:STYLE').",
          },
          parse_markdown: {
            type: "boolean",
            default: true,
            description: "Parse Markdown (**bold**, *italic*, ~~strike~~, `mono`, ||spoiler||) into Signal textStyle.",
          },
          confirmed_by_user: {
            type: "boolean",
            default: false,
            description: "Required (true) when editing messages in a draft_only chat.",
          },
        },
        required: ["chat", "target_timestamp", "body"],
      },
      annotations: {
        title: "Edit Sent Signal Message",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:write",
      profile: "core",
      handler: async (raw, auth) => {
        const args = z
          .object({
            chat: z.string().min(1),
            target_timestamp: z.number(),
            body: z.string().min(1),
            mentions: z.array(z.string().min(1)).optional(),
            parse_mentions: z.boolean().optional().default(true),
            text_styles: z.array(z.string().min(1)).optional(),
            parse_markdown: z.boolean().optional().default(true),
            confirmed_by_user: z.boolean().optional().default(false),
          })
          .strict()
          .parse(raw);
        const chat = assertWritableChat(args.chat);
        if (chat.policy === "draft_only" && !args.confirmed_by_user) {
          throw new Error(
            `Chat "${chat.display_name}" has policy "draft_only". Ask the user to confirm and pass confirmed_by_user=true to edit.`
          );
        }
        const prepared = ctx.draftService.prepareRichSend(
          chat.id,
          args.body,
          null,
          null,
          {
            mentions: args.mentions,
            parseMentions: args.parse_mentions,
            textStyles: args.text_styles,
            parseMarkdown: args.parse_markdown,
          }
        );
        const sent = await ctx.signalClient.sendMessage({
          chatId: chat.id,
          message: prepared.message,
          editTimestamp: args.target_timestamp,
          mentions: prepared.mentions,
          textStyles: prepared.textStyles,
        });
        const updated = ctx.db.updateMessageBodyAndExtras(
          chat.id,
          args.target_timestamp,
          prepared.displayMessage,
          {
            edit_timestamp: sent.timestamp,
            edited_by: auth.principal,
            ...(prepared.textStyles?.length ? { text_styles: prepared.textStyles } : {}),
          },
          prepared.archivedMentions.length > 0
            ? JSON.stringify(prepared.archivedMentions)
            : null
        );
        return slimPayload({
          ok: true,
          chat_id: chat.id,
          target_timestamp: args.target_timestamp,
          edit_timestamp: sent.timestamp,
          body: prepared.displayMessage,
          resolved_mentions: prepared.resolvedMentions,
          mention_warnings: prepared.mentionWarnings,
          updated_local_record: Boolean(updated),
        });
      },
    },
    {
      name: "delete_message",
      description:
        "Remote-delete (unsend) a Signal message you previously sent in a DM, group, or Note to Self while marking remote_deleted=true in local audit metadata. Irreversible on remote Signal clients; requires auto_send policy or confirmed_by_user=true on draft_only chats. Obtain target_timestamp from get_messages.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Target chat ID, display name, or alias." },
          target_timestamp: { type: "number", description: "signal_timestamp (epoch ms) of the sent message to delete." },
          confirmed_by_user: {
            type: "boolean",
            default: false,
            description: "Required (true) when deleting a message on a draft_only chat.",
          },
        },
        required: ["chat", "target_timestamp"],
      },
      annotations: {
        title: "Remote-Delete Signal Message",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:write",
      profile: "core",
      handler: async (raw, auth) => {
        const args = z
          .object({
            chat: z.string().min(1),
            target_timestamp: z.number(),
            confirmed_by_user: z.boolean().optional().default(false),
          })
          .strict()
          .parse(raw);
        const chat = assertWritableChat(args.chat);
        if (chat.policy === "draft_only" && !args.confirmed_by_user) {
          throw new Error(
            `Chat "${chat.display_name}" has policy "draft_only". Ask the user to confirm and pass confirmed_by_user=true to remote-delete.`
          );
        }
        const res = await ctx.signalClient.remoteDelete({
          chatId: chat.id,
          targetTimestamp: args.target_timestamp,
        });
        ctx.db.mergeMessageExtras(chat.id, args.target_timestamp, {
          remote_deleted: true,
          remote_deleted_at: Date.now(),
          remote_deleted_by: auth.principal,
        });
        return slimPayload({
          ok: true,
          chat_id: chat.id,
          target_timestamp: args.target_timestamp,
          delete_timestamp: res.timestamp,
        });
      },
    },
    {
      name: "send_read_receipt",
      description:
        "Send Signal read or viewed receipts for one or more incoming message timestamps and mark those stored messages as read locally. Mutates remote Signal read-receipt state (blocked on ignored/read_only chats). Use with target_timestamps from get_messages or chat_activity.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "DM chat or group chat ID/name containing the messages." },
          recipient: {
            type: "string",
            description: "Optional explicit sender phone/UUID to send the receipt to (required for group chats if sender differs from chat).",
          },
          target_timestamps: {
            type: "array",
            items: { type: "number" },
            minItems: 1,
            description: "Non-empty list of incoming message signal_timestamps (epoch ms).",
          },
          type: {
            type: "string",
            enum: ["read", "viewed"],
            default: "read",
            description: "Receipt type: 'read' (default) or 'viewed' (for voice notes/view-once).",
          },
        },
        required: ["chat", "target_timestamps"],
      },
      annotations: {
        title: "Send Signal Read Receipt",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:write",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            chat: z.string().min(1),
            recipient: z.string().min(1).optional(),
            target_timestamps: z.array(z.number()).min(1),
            type: z.enum(["read", "viewed"]).optional().default("read"),
          })
          .strict()
          .parse(raw);
        const chat = assertWritableChat(args.chat);
        let recipientStr = args.recipient
          ? resolveRecipientAddress(ctx.directoryService, args.recipient)
          : chat.phone_number || chat.uuid || "";
        if (!recipientStr && chat.chat_type === "group") {
          const sample = ctx.db.findMessageByTimestamp(chat.id, args.target_timestamps[0]);
          if (sample?.sender_id) {
            recipientStr = sample.sender_id;
          }
        }
        if (!recipientStr) {
          throw new Error(
            `Could not determine single recipient address for read receipt in "${chat.display_name}". Pass explicit recipient.`
          );
        }
        await ctx.signalClient.sendReceipt({
          recipient: recipientStr,
          targetTimestamp: args.target_timestamps,
          type: args.type,
        });
        const localMarked = ctx.db.markMessagesRead(chat.id, args.target_timestamps);
        return {
          ok: true,
          chat_id: chat.id,
          recipient: recipientStr,
          type: args.type,
          receipt_count: args.target_timestamps.length,
          local_marked_read: localMarked,
        };
      },
    },
    {
      name: "chat_activity",
      description:
        "Rank enabled Signal chats by unanswered inbound messages and unread message counts. Returns per-chat unanswered_count, unread_count, last inbound/outbound timestamps, and latest message preview with no side effects. Use first when catching up or triaging messages instead of scanning every chat manually.",
      inputSchema: {
        type: "object",
        properties: {
          only_unanswered: {
            type: "boolean",
            default: false,
            description: "When true, only include chats with at least one unanswered inbound message.",
          },
          only_unread: {
            type: "boolean",
            default: false,
            description: "When true, only include chats with at least one unread inbound message.",
          },
          limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
        },
      },
      annotations: {
        title: "Get Signal Chat Activity & Unread Stats",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      scope: "signal:read",
      profile: "core",
      handler: async (raw) => {
        const args = z
          .object({
            only_unanswered: z.boolean().optional().default(false),
            only_unread: z.boolean().optional().default(false),
            limit: z.number().int().min(1).max(200).optional().default(50),
          })
          .strict()
          .parse(raw);
        const activity = ctx.db.getChatActivity(args);
        const totalUnanswered = activity.reduce((acc, a) => acc + a.unanswered_count, 0);
        const totalUnread = activity.reduce((acc, a) => acc + a.unread_count, 0);
        return slimPayload(
          {
            total_chats: activity.length,
            total_unanswered: totalUnanswered,
            total_unread: totalUnread,
            chats: activity,
          },
          new Set(["chats"])
        );
      },
    },
    {
      name: "export_messages",
      description:
        "Export stored Signal message history across enabled (non-ignored) chats as structured JSON or RFC 4180 CSV. Pure read-only query with date/chat filters and up to 5000 rows; ignored chats are always excluded. Use for backups, offline analysis, or portable history interop.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Optional chat ID, display name, or alias." },
          since: { type: ["string", "number"], description: "Inclusive start ISO date or epoch ms." },
          until: { type: ["string", "number"], description: "Inclusive end ISO date or epoch ms." },
          format: { type: "string", enum: ["json", "csv"], default: "json" },
          order: { type: "string", enum: ["asc", "desc"], default: "asc" },
          limit: { type: "integer", minimum: 1, maximum: 5000, default: 500 },
        },
      },
      annotations: {
        title: "Export Signal Messages (JSON/CSV)",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      scope: "signal:read",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            chat: z.string().min(1).optional(),
            since: z.union([z.string(), z.number()]).optional(),
            until: z.union([z.string(), z.number()]).optional(),
            format: z.enum(["json", "csv"]).optional().default("json"),
            order: z.enum(["asc", "desc"]).optional().default("asc"),
            limit: z.number().int().min(1).max(5000).optional().default(500),
          })
          .strict()
          .parse(raw);
        const chatId = args.chat ? ctx.assertChatReadable(args.chat).id : undefined;
        const rows = ctx.db.exportMessages({
          chat_id: chatId,
          after_timestamp: ctx.parseDateOrTimestamp(args.since, false),
          before_timestamp: ctx.parseDateOrTimestamp(args.until, true),
          limit: args.limit,
          order: args.order,
        });

        if (args.format === "csv") {
          const header = [
            "chat_id",
            "chat_display_name",
            "signal_timestamp",
            "signal_timestamp_iso",
            "sender_id",
            "sender_name",
            "is_from_self",
            "body",
            "quote_timestamp",
            "quote_author",
          ].join(",");
          const lines = rows.map((r) =>
            [
              csvEscape(r.chat_id),
              csvEscape(r.chat_display_name),
              csvEscape(r.signal_timestamp),
              csvEscape(new Date(r.signal_timestamp).toISOString()),
              csvEscape(r.sender_id),
              csvEscape(r.sender_name),
              csvEscape(Boolean(r.is_from_self)),
              csvEscape(r.body),
              csvEscape(r.quote_timestamp ?? ""),
              csvEscape(r.quote_author ?? ""),
            ].join(",")
          );
          return {
            format: "csv",
            count: rows.length,
            exported_at: new Date().toISOString(),
            csv: [header, ...lines].join("\n"),
          };
        }

        const exported = rows.map((r) =>
          slimPayload(
            {
              id: r.id,
              chat_id: r.chat_id,
              chat_display_name: r.chat_display_name,
              chat_type: r.chat_type,
              signal_timestamp: r.signal_timestamp,
              signal_timestamp_iso: new Date(r.signal_timestamp).toISOString(),
              sender_id: r.sender_id,
              sender_name: r.sender_name,
              is_from_self: Boolean(r.is_from_self),
              body: r.body,
              quote_timestamp: r.quote_timestamp,
              quote_author: r.quote_author,
            },
            new Set(["body"])
          )
        );
        return {
          format: "json",
          count: exported.length,
          exported_at: new Date().toISOString(),
          messages: exported,
        };
      },
    },
    {
      name: "prune_messages",
      description:
        "Permanently delete locally stored Signal messages older than a specified number of days from the hub SQLite database (and FTS5 index). Irreversible local storage cleanup — does NOT delete messages on Signal phones; requires confirm=true and signal:admin scope.",
      inputSchema: {
        type: "object",
        properties: {
          days: {
            type: "integer",
            minimum: 1,
            maximum: 36500,
            description: "Delete locally archived messages older than this many days.",
          },
          chat: {
            type: "string",
            description: "Optional chat ID or name to restrict pruning to a single chat.",
          },
          confirm: {
            type: "boolean",
            description: "Must be true to confirm irreversible local message deletion.",
          },
        },
        required: ["days", "confirm"],
      },
      annotations: {
        title: "Prune Old Local Messages",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            days: z.number().int().min(1).max(36500),
            chat: z.string().min(1).optional(),
            confirm: z.boolean(),
          })
          .strict()
          .parse(raw);
        if (!args.confirm) {
          throw new Error("Refusing to prune messages without confirm=true.");
        }
        const chatId = args.chat
          ? ctx.draftService.resolveChatOrThrow(args.chat).id
          : undefined;
        const cutoffMs = Date.now() - args.days * 86_400_000;
        const deletedCount = ctx.db.pruneMessages(cutoffMs, chatId);
        return {
          ok: true,
          deleted_count: deletedCount,
          cutoff_iso: new Date(cutoffMs).toISOString(),
          ...(chatId ? { chat_id: chatId } : {}),
        };
      },
    },

    // --- Wave 2: Polls ---
    {
      name: "create_poll",
      description:
        "Create a Signal poll in a group or DM obeying channel policy: sends immediately on auto_send chats, creates an approval draft on draft_only chats, and rejects ignored/read_only chats. Returns poll timestamp or pending draft details. Use instead of send_message when collecting structured votes.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Target chat ID, display name, or alias." },
          question: { type: "string", description: "Poll question shown to participants." },
          options: {
            type: "array",
            items: { type: "string" },
            minItems: 2,
            maxItems: 10,
            description: "Between 2 and 10 poll answer choices.",
          },
          allow_multiple: {
            type: "boolean",
            default: true,
            description: "Allow participants to select multiple options (default true).",
          },
          reason: { type: "string", description: "Optional explanation shown in Approvals if drafted." },
        },
        required: ["chat", "question", "options"],
      },
      annotations: {
        title: "Create Signal Poll",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      scope: "signal:write",
      profile: "full",
      handler: async (raw, auth) => {
        const args = z
          .object({
            chat: z.string().min(1),
            question: z.string().min(1),
            options: z.array(z.string().min(1)).min(2).max(10),
            allow_multiple: z.boolean().optional().default(true),
            reason: z.string().optional(),
          })
          .strict()
          .parse(raw);
        return ctx.draftService.sendOrDraftMessage({
          chatId: args.chat,
          body: `[Poll] ${args.question}\n${args.options.map((o, i) => `${i + 1}. ${o}`).join("\n")}`,
          sendOptions: {
            poll: {
              question: args.question,
              options: args.options,
              noMulti: !args.allow_multiple,
            },
          },
          reason: args.reason,
          createdBy: auth.principal,
        });
      },
    },
    {
      name: "vote_poll",
      description:
        "Cast or update a vote on an existing Signal poll, automatically tracking the strictly monotonic vote_count in SQLite per poll. Mutates remote poll state (blocked on ignored/read_only chats). Obtain poll_author and poll_timestamp from get_messages.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Target chat ID, display name, or alias." },
          poll_author: { type: "string", description: "Phone number, UUID, or name of the poll creator." },
          poll_timestamp: { type: "number", description: "signal_timestamp (epoch ms) of the poll creation message." },
          option_indexes: {
            type: "array",
            items: { type: "integer", minimum: 0 },
            description: "0-based option indexes to vote for (empty array retracts vote).",
          },
        },
        required: ["chat", "poll_author", "poll_timestamp", "option_indexes"],
      },
      annotations: {
        title: "Vote on Signal Poll",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:write",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            chat: z.string().min(1),
            poll_author: z.string().min(1),
            poll_timestamp: z.number(),
            option_indexes: z.array(z.number().int().min(0)),
          })
          .strict()
          .parse(raw);
        const chat = assertWritableChat(args.chat);
        const author = resolveRecipientAddress(ctx.directoryService, args.poll_author);
        const state = ctx.db.nextPollVoteCount(
          chat.id,
          author,
          args.poll_timestamp,
          args.option_indexes
        );
        await ctx.signalClient.sendPollVote({
          chatId: chat.id,
          pollAuthor: author,
          pollTimestamp: args.poll_timestamp,
          options: args.option_indexes,
          voteCount: state.vote_count,
        });
        return {
          ok: true,
          chat_id: chat.id,
          poll_author: author,
          poll_timestamp: args.poll_timestamp,
          option_indexes: args.option_indexes,
          vote_count: state.vote_count,
        };
      },
    },
    {
      name: "terminate_poll",
      description:
        "Close an active Signal poll so no further votes can be cast. Irreversible on Signal (blocked on ignored/read_only chats) and marks poll_terminated=true locally. Obtain poll_timestamp from get_messages or create_poll.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Target chat ID, display name, or alias." },
          poll_timestamp: { type: "number", description: "signal_timestamp (epoch ms) of the poll creation message." },
        },
        required: ["chat", "poll_timestamp"],
      },
      annotations: {
        title: "Terminate Signal Poll",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:write",
      profile: "full",
      handler: async (raw, auth) => {
        const args = z
          .object({
            chat: z.string().min(1),
            poll_timestamp: z.number(),
          })
          .strict()
          .parse(raw);
        const chat = assertWritableChat(args.chat);
        await ctx.signalClient.sendPollTerminate({
          chatId: chat.id,
          pollTimestamp: args.poll_timestamp,
        });
        ctx.db.mergeMessageExtras(chat.id, args.poll_timestamp, {
          poll_terminated: true,
          poll_terminated_at: Date.now(),
          poll_terminated_by: auth.principal,
        });
        return { ok: true, chat_id: chat.id, poll_timestamp: args.poll_timestamp };
      },
    },

    // --- Wave 2: Scheduled Messages ---
    {
      name: "schedule_message",
      description:
        "Schedule a Signal message for future delivery at an ISO 8601 timestamp using an atomic database claim worker so restarts never double-send. Respects channel policy: auto_send queues for automatic send at due time, draft_only creates a linked pending draft requiring approval, ignored/read_only are rejected. Manage queued messages via list_scheduled_messages and cancel_scheduled_message.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Target chat ID, display name, or alias." },
          scheduled_at: { type: "string", description: "ISO 8601 timestamp when the message should be sent (e.g. '2026-12-08T09:00:00Z')." },
          body: { type: "string", description: "Message text (supports Markdown formatting)." },
          attachment_ids: { type: "array", items: { type: "string" } },
          mentions: {
            type: "array",
            items: { type: "string" },
            description:
              "Optional @mentions: contact names, aliases, phone numbers, UUIDs, or UTF-16 'start:length:author'. Inline @Name and @[Full Name / phone / UUID] are also resolved automatically unless parse_mentions=false.",
          },
          parse_mentions: {
            type: "boolean",
            default: true,
            description:
              "Automatically resolve inline @Name and @[Full Name / phone / UUID] mentions into native Signal @mentions (default true).",
          },
          parse_markdown: { type: "boolean", default: true },
          quote_timestamp: { type: "number" },
          quote_author: { type: "string" },
          reason: { type: "string" },
        },
        required: ["chat", "scheduled_at"],
      },
      annotations: {
        title: "Schedule Signal Message",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      scope: "signal:draft",
      profile: "full",
      handler: async (raw, auth) => {
        if (!ctx.scheduler) {
          throw new Error("Scheduled message service is not enabled on this hub instance.");
        }
        const args = z
          .object({
            chat: z.string().min(1),
            scheduled_at: z.string().min(1),
            body: z.string().optional(),
            attachment_ids: z.array(z.string().min(1)).optional(),
            mentions: z.array(z.string().min(1)).optional(),
            parse_mentions: z.boolean().optional().default(true),
            parse_markdown: z.boolean().optional().default(true),
            quote_timestamp: z.number().optional(),
            quote_author: z.string().optional(),
            reason: z.string().optional(),
          })
          .strict()
          .parse(raw);
        return slimPayload(
          await ctx.scheduler.scheduleMessage({
            chatId: args.chat,
            body: args.body,
            attachmentIds: args.attachment_ids,
            sendOptions: {
              mentions: args.mentions,
              parseMentions: args.parse_mentions,
              parseMarkdown: args.parse_markdown,
            },
            quoteTimestamp: args.quote_timestamp,
            quoteAuthor: args.quote_author,
            scheduledAt: args.scheduled_at,
            reason: args.reason,
            createdBy: auth.principal,
          })
        );
      },
    },
    {
      name: "list_scheduled_messages",
      description:
        "List queued, sent, failed, or cancelled scheduled Signal messages across readable chats. Read-only query returning schedule IDs, target chats, due times, and statuses. Use to obtain scheduled_id values for cancel_scheduled_message.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Optional chat ID, display name, or alias." },
          status: {
            type: "string",
            enum: ["pending", "sending", "sent", "failed", "cancelled"],
          },
          limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
        },
      },
      annotations: {
        title: "List Scheduled Messages",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      scope: "signal:read",
      profile: "full",
      handler: async (raw) => {
        if (!ctx.scheduler) {
          return { scheduled_messages: [] };
        }
        const args = z
          .object({
            chat: z.string().min(1).optional(),
            status: z
              .enum(["pending", "sending", "sent", "failed", "cancelled"])
              .optional(),
            limit: z.number().int().min(1).max(200).optional().default(50),
          })
          .strict()
          .parse(raw);
        return slimPayload(
          { scheduled_messages: ctx.scheduler.listScheduledMessages(args) },
          new Set(["scheduled_messages"])
        );
      },
    },
    {
      name: "cancel_scheduled_message",
      description:
        "Cancel a pending scheduled Signal message (and discard any linked pending approval draft) before it is sent. Reversible only by creating a new schedule. Obtain scheduled_id from schedule_message or list_scheduled_messages.",
      inputSchema: {
        type: "object",
        properties: {
          scheduled_id: { type: "string", description: "Scheduled message ID (sch_...)." },
        },
        required: ["scheduled_id"],
      },
      annotations: {
        title: "Cancel Scheduled Message",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      scope: "signal:draft",
      profile: "full",
      handler: async (raw, auth) => {
        if (!ctx.scheduler) {
          throw new Error("Scheduled message service is not enabled on this hub instance.");
        }
        const args = z
          .object({ scheduled_id: z.string().min(1) })
          .strict()
          .parse(raw);
        return slimPayload(
          await ctx.scheduler.cancelScheduledMessage(args.scheduled_id, auth.principal)
        );
      },
    },

    // --- Wave 2: Group, Contact, Moderation, Device, Sticker & Pairing Tools ---
    {
      name: "create_group",
      description:
        "Create a new Signal group with a name, initial members, optional description, and optional staged avatar attachment. Creates a real Signal group visible to added members and registers it locally with default 'ignored' policy until enabled via set_chat_policy. Requires signal:admin scope.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Group display name." },
          members: {
            type: "array",
            items: { type: "string" },
            description: "Optional list of member phone numbers, UUIDs, or contact names.",
          },
          description: { type: "string" },
          avatar_attachment_id: {
            type: "string",
            description: "Optional stored attachment ID (att_...) to set as the group avatar.",
          },
        },
        required: ["name"],
      },
      annotations: {
        title: "Create Signal Group",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            name: z.string().min(1),
            members: z.array(z.string().min(1)).optional(),
            description: z.string().optional(),
            avatar_attachment_id: z.string().min(1).optional(),
          })
          .strict()
          .parse(raw);

        let avatarDataUri: string | undefined;
        if (args.avatar_attachment_id) {
          const att = ctx.db.getAttachment(args.avatar_attachment_id);
          if (!att) throw new Error(`Attachment not found: ${args.avatar_attachment_id}`);
          avatarDataUri = ctx.attachmentService.toSignalDataUri(att);
        }
        const resolvedMembers = args.members?.map((m) =>
          resolveRecipientAddress(ctx.directoryService, m)
        );
        const res = await ctx.signalClient.updateGroup({
          name: args.name,
          description: args.description,
          member: resolvedMembers,
          avatar: avatarDataUri,
        });
        if (res.groupId) {
          ctx.db.upsertChat({
            id: `group:${res.groupId}`,
            chat_type: "group",
            display_name: args.name,
            group_id: res.groupId,
            metadata_json: JSON.stringify({ description: args.description ?? null }),
            default_policy: "ignored",
          });
        }
        return slimPayload({
          ok: true,
          group_id: res.groupId,
          chat_id: res.groupId ? `group:${res.groupId}` : undefined,
          timestamp: res.timestamp,
        });
      },
    },
    {
      name: "update_group",
      description:
        "Update an existing Signal group's name, description, avatar, membership, admin roles, bans, permissions, invite link, expiration timer, or your own member label. Mutates live Signal group state and requires signal:admin scope. Identify the group via chat ID or name from list_chats.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Group chat ID or display name." },
          name: { type: "string" },
          description: { type: "string" },
          avatar_attachment_id: { type: "string" },
          add_members: { type: "array", items: { type: "string" } },
          remove_members: { type: "array", items: { type: "string" } },
          add_admins: { type: "array", items: { type: "string" } },
          remove_admins: { type: "array", items: { type: "string" } },
          ban_members: { type: "array", items: { type: "string" } },
          unban_members: { type: "array", items: { type: "string" } },
          expiration: { type: "integer", minimum: 0 },
          invite_link_mode: {
            type: "string",
            enum: ["disabled", "enabled", "enabled-with-approval"],
          },
          reset_link: { type: "boolean" },
          permission_add_member: { type: "string", enum: ["every-member", "only-admins"] },
          permission_edit_details: { type: "string", enum: ["every-member", "only-admins"] },
          permission_send_messages: { type: "string", enum: ["every-member", "only-admins"] },
          member_label: { type: "string" },
          member_label_emoji: { type: "string" },
        },
        required: ["chat"],
      },
      annotations: {
        title: "Update Signal Group",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            chat: z.string().min(1),
            name: z.string().optional(),
            description: z.string().optional(),
            avatar_attachment_id: z.string().min(1).optional(),
            add_members: z.array(z.string().min(1)).optional(),
            remove_members: z.array(z.string().min(1)).optional(),
            add_admins: z.array(z.string().min(1)).optional(),
            remove_admins: z.array(z.string().min(1)).optional(),
            ban_members: z.array(z.string().min(1)).optional(),
            unban_members: z.array(z.string().min(1)).optional(),
            expiration: z.number().int().min(0).optional(),
            invite_link_mode: z
              .enum(["disabled", "enabled", "enabled-with-approval"])
              .optional(),
            reset_link: z.boolean().optional(),
            permission_add_member: z.enum(["every-member", "only-admins"]).optional(),
            permission_edit_details: z.enum(["every-member", "only-admins"]).optional(),
            permission_send_messages: z.enum(["every-member", "only-admins"]).optional(),
            member_label: z.string().optional(),
            member_label_emoji: z.string().optional(),
          })
          .strict()
          .parse(raw);

        const { groupId, chat } = resolveGroupIdOrThrow(ctx.directoryService, args.chat);
        let avatarDataUri: string | undefined;
        if (args.avatar_attachment_id) {
          const att = ctx.db.getAttachment(args.avatar_attachment_id);
          if (!att) throw new Error(`Attachment not found: ${args.avatar_attachment_id}`);
          avatarDataUri = ctx.attachmentService.toSignalDataUri(att);
        }
        const mapAddrs = (arr?: string[]) =>
          arr?.map((m) => resolveRecipientAddress(ctx.directoryService, m));

        const res = await ctx.signalClient.updateGroup({
          groupId,
          name: args.name,
          description: args.description,
          avatar: avatarDataUri,
          member: mapAddrs(args.add_members),
          removeMember: mapAddrs(args.remove_members),
          admin: mapAddrs(args.add_admins),
          removeAdmin: mapAddrs(args.remove_admins),
          ban: mapAddrs(args.ban_members),
          unban: mapAddrs(args.unban_members),
          expiration: args.expiration,
          link: args.invite_link_mode,
          resetLink: args.reset_link,
          setPermissionAddMember: args.permission_add_member,
          setPermissionEditDetails: args.permission_edit_details,
          setPermissionSendMessages: args.permission_send_messages,
          memberLabel: args.member_label,
          memberLabelEmoji: args.member_label_emoji,
        });
        if (chat && args.name) {
          ctx.db.upsertChat({
            id: chat.id,
            chat_type: "group",
            display_name: args.name,
            group_id: groupId,
          });
        }
        return slimPayload({ ok: true, group_id: groupId, timestamp: res.timestamp });
      },
    },
    {
      name: "join_group",
      description:
        "Join a Signal group using a signal.group invite URI. Mutates Signal account membership and requires signal:admin scope. Run sync_contacts_and_groups and set_chat_policy afterward to enable agent access to the joined group.",
      inputSchema: {
        type: "object",
        properties: {
          uri: { type: "string", description: "Signal group invite link (https://signal.group/#...)." },
        },
        required: ["uri"],
      },
      annotations: {
        title: "Join Signal Group via Invite Link",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z.object({ uri: z.string().min(1) }).strict().parse(raw);
        const res = await ctx.signalClient.joinGroup({ uri: args.uri });
        return slimPayload({ ok: true, group_id: res.groupId, timestamp: res.timestamp });
      },
    },
    {
      name: "leave_group",
      description:
        "Leave a Signal group (optionally promoting replacement admins or deleting local group state). Removes your account from the group on Signal and requires signal:admin scope. Identify the group via chat ID or name from list_chats.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Group chat ID or display name." },
          new_admins: {
            type: "array",
            items: { type: "string" },
            description: "Optional replacement admin addresses if you are the sole admin.",
          },
          delete_local: {
            type: "boolean",
            default: false,
            description: "Also delete local signal-cli group data after leaving.",
          },
        },
        required: ["chat"],
      },
      annotations: {
        title: "Leave Signal Group",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            chat: z.string().min(1),
            new_admins: z.array(z.string().min(1)).optional(),
            delete_local: z.boolean().optional().default(false),
          })
          .strict()
          .parse(raw);
        const { groupId } = resolveGroupIdOrThrow(ctx.directoryService, args.chat);
        const res = await ctx.signalClient.quitGroup({
          groupId,
          admin: args.new_admins?.map((a) =>
            resolveRecipientAddress(ctx.directoryService, a)
          ),
          deleteGroup: args.delete_local,
        });
        return slimPayload({ ok: true, group_id: groupId, timestamp: res.timestamp });
      },
    },
    {
      name: "terminate_group",
      description:
        "Permanently terminate and disband a Signal group for all members (requires group admin permissions). Completely irreversible across all participants; requires confirm=true, signal:admin scope, and ENABLE_DANGEROUS_ACCOUNT_TOOLS=true.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Group chat ID or display name." },
          confirm: {
            type: "boolean",
            description: "Must be true to confirm permanent group termination.",
          },
        },
        required: ["chat", "confirm"],
      },
      annotations: {
        title: "Terminate Signal Group (Dangerous)",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      dangerous: true,
      handler: async (raw) => {
        const args = z
          .object({
            chat: z.string().min(1),
            confirm: z.boolean(),
          })
          .strict()
          .parse(raw);
        if (!args.confirm) {
          throw new Error("Refusing to terminate group without confirm=true.");
        }
        const { groupId } = resolveGroupIdOrThrow(ctx.directoryService, args.chat);
        const res = await ctx.signalClient.terminateGroup({ groupId });
        return slimPayload({ ok: true, group_id: groupId, timestamp: res.timestamp });
      },
    },
    {
      name: "admin_delete_message",
      description:
        "Delete any member's message in a Signal group as a group admin and flag admin_deleted=true locally. Irreversible on Signal clients; requires confirm=true, non-ignored group policy, and signal:admin scope. Obtain target_author and target_timestamp from get_messages.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Group chat ID or display name." },
          target_author: { type: "string", description: "Author phone number, UUID, or contact name." },
          target_timestamp: { type: "number", description: "signal_timestamp (epoch ms) of the message to delete." },
          confirm: { type: "boolean", description: "Must be true to confirm admin deletion." },
        },
        required: ["chat", "target_author", "target_timestamp", "confirm"],
      },
      annotations: {
        title: "Admin-Delete Group Message",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw, auth) => {
        const args = z
          .object({
            chat: z.string().min(1),
            target_author: z.string().min(1),
            target_timestamp: z.number(),
            confirm: z.boolean(),
          })
          .strict()
          .parse(raw);
        if (!args.confirm) {
          throw new Error("Refusing admin_delete_message without confirm=true.");
        }
        const { groupId, chat } = resolveGroupIdOrThrow(ctx.directoryService, args.chat);
        if (chat && chat.policy === "ignored") {
          throw new Error(`Group "${chat.display_name}" has policy "ignored".`);
        }
        const author = resolveRecipientAddress(ctx.directoryService, args.target_author);
        const res = await ctx.signalClient.sendAdminDelete({
          groupId,
          targetAuthor: author,
          targetTimestamp: args.target_timestamp,
        });
        if (chat) {
          ctx.db.mergeMessageExtras(chat.id, args.target_timestamp, {
            admin_deleted: true,
            admin_deleted_at: Date.now(),
            admin_deleted_by: auth.principal,
            admin_deleted_target_author: author,
          });
        }
        return slimPayload({
          ok: true,
          group_id: groupId,
          target_timestamp: args.target_timestamp,
          delete_timestamp: res.timestamp,
        });
      },
    },
    {
      name: "set_expiration_timer",
      description:
        "Set or disable the disappearing messages timer (in seconds; 0 disables) for a Signal DM or group. Mutates remote Signal chat settings (blocked on ignored chats) and requires signal:admin scope. Identify the chat via list_chats.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Target DM or group chat ID, display name, or alias." },
          seconds: {
            type: "integer",
            minimum: 0,
            description: "Disappearing message duration in seconds (0 disables).",
          },
        },
        required: ["chat", "seconds"],
      },
      annotations: {
        title: "Set Disappearing Message Timer",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            chat: z.string().min(1),
            seconds: z.number().int().min(0),
          })
          .strict()
          .parse(raw);
        const chat = ctx.assertChatReadable(args.chat);
        if (chat.chat_type === "group") {
          const groupId = chat.group_id ?? chat.id.replace(/^group:/, "");
          await ctx.signalClient.updateGroup({ groupId, expiration: args.seconds });
        } else {
          const recipient = resolveRecipientAddress(ctx.directoryService, chat.id);
          await ctx.signalClient.updateContact({ recipient, expiration: args.seconds });
        }
        return { ok: true, chat_id: chat.id, expiration_seconds: args.seconds };
      },
    },
    {
      name: "update_contact",
      description:
        "Update a contact's native Signal address-book name, nickname, Signal note, or disappearing timer. Mutates Signal account contact metadata (unlike set_context_note which stores hub-only notes) and requires signal:admin scope. Identify contacts via list_contacts.",
      inputSchema: {
        type: "object",
        properties: {
          contact: { type: "string", description: "Contact ID, name, phone number, UUID, or alias." },
          name: { type: "string" },
          given_name: { type: "string" },
          family_name: { type: "string" },
          nickname_given_name: { type: "string" },
          nickname_family_name: { type: "string" },
          note: { type: "string" },
          expiration: { type: "integer", minimum: 0 },
        },
        required: ["contact"],
      },
      annotations: {
        title: "Update Native Signal Contact",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            contact: z.string().min(1),
            name: z.string().optional(),
            given_name: z.string().optional(),
            family_name: z.string().optional(),
            nickname_given_name: z.string().optional(),
            nickname_family_name: z.string().optional(),
            note: z.string().optional(),
            expiration: z.number().int().min(0).optional(),
          })
          .strict()
          .parse(raw);
        const recipient = resolveRecipientAddress(ctx.directoryService, args.contact);
        await ctx.signalClient.updateContact({
          recipient,
          name: args.name,
          givenName: args.given_name,
          familyName: args.family_name,
          nickGivenName: args.nickname_given_name,
          nickFamilyName: args.nickname_family_name,
          note: args.note,
          expiration: args.expiration,
        });
        return { ok: true, recipient };
      },
    },
    {
      name: "block_contact",
      description:
        "Block a Signal user or Signal group so they can no longer message or call your account. Reversible via unblock_contact; requires signal:admin scope. Pass either contact (person) or chat (group or DM).",
      inputSchema: {
        type: "object",
        properties: {
          contact: { type: "string", description: "Contact name, phone number, or UUID to block." },
          chat: { type: "string", description: "Optional group or DM chat ID/name to block." },
        },
      },
      annotations: {
        title: "Block Signal Contact or Group",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            contact: z.string().min(1).optional(),
            chat: z.string().min(1).optional(),
          })
          .strict()
          .parse(raw);
        if (!args.contact && !args.chat) {
          throw new Error("Provide either contact or chat to block.");
        }
        if (args.chat) {
          const chat = ctx.directoryService.resolveChat(args.chat);
          if (chat?.chat_type === "group") {
            const gid = chat.group_id ?? chat.id.replace(/^group:/, "");
            await ctx.signalClient.block({ groupIds: [gid] });
            return { ok: true, blocked_group_id: gid };
          }
        }
        const recipient = resolveRecipientAddress(
          ctx.directoryService,
          args.contact ?? args.chat!
        );
        await ctx.signalClient.block({ recipients: [recipient] });
        return { ok: true, blocked_recipient: recipient };
      },
    },
    {
      name: "unblock_contact",
      description:
        "Unblock a previously blocked Signal user or Signal group. Reverses block_contact; requires signal:admin scope. Pass either contact (person) or chat (group or DM).",
      inputSchema: {
        type: "object",
        properties: {
          contact: { type: "string", description: "Contact name, phone number, or UUID to unblock." },
          chat: { type: "string", description: "Optional group or DM chat ID/name to unblock." },
        },
      },
      annotations: {
        title: "Unblock Signal Contact or Group",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            contact: z.string().min(1).optional(),
            chat: z.string().min(1).optional(),
          })
          .strict()
          .parse(raw);
        if (!args.contact && !args.chat) {
          throw new Error("Provide either contact or chat to unblock.");
        }
        if (args.chat) {
          const chat = ctx.directoryService.resolveChat(args.chat);
          if (chat?.chat_type === "group") {
            const gid = chat.group_id ?? chat.id.replace(/^group:/, "");
            await ctx.signalClient.unblock({ groupIds: [gid] });
            return { ok: true, unblocked_group_id: gid };
          }
        }
        const recipient = resolveRecipientAddress(
          ctx.directoryService,
          args.contact ?? args.chat!
        );
        await ctx.signalClient.unblock({ recipients: [recipient] });
        return { ok: true, unblocked_recipient: recipient };
      },
    },
    {
      name: "remove_contact",
      description:
        "Hide or forget a contact from your Signal address book. Mutates remote Signal contact list; requires confirm=true and signal:admin scope. Identify the contact via list_contacts.",
      inputSchema: {
        type: "object",
        properties: {
          contact: { type: "string", description: "Contact ID, name, phone number, or UUID." },
          forget: { type: "boolean", default: false, description: "Remove all stored data for this contact." },
          hide: { type: "boolean", default: true, description: "Hide the contact in Signal contact list." },
          confirm: { type: "boolean", description: "Must be true to confirm removing/hiding the contact." },
        },
        required: ["contact", "confirm"],
      },
      annotations: {
        title: "Remove or Hide Signal Contact",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            contact: z.string().min(1),
            forget: z.boolean().optional().default(false),
            hide: z.boolean().optional().default(true),
            confirm: z.boolean(),
          })
          .strict()
          .parse(raw);
        if (!args.confirm) {
          throw new Error("Refusing remove_contact without confirm=true.");
        }
        const recipient = resolveRecipientAddress(ctx.directoryService, args.contact);
        await ctx.signalClient.removeContact({
          recipient,
          forget: args.forget,
          hide: args.hide,
        });
        return { ok: true, recipient, forget: args.forget, hide: args.hide };
      },
    },
    {
      name: "send_message_request_response",
      description:
        "Accept or delete/decline an incoming Signal message request from a new contact or group. Mutates Signal message-request state (accept shares your profile key; delete declines) and requires signal:write scope.",
      inputSchema: {
        type: "object",
        properties: {
          target: { type: "string", description: "Sender phone/UUID, contact name, or group chat ID/name." },
          action: { type: "string", enum: ["accept", "delete"] },
        },
        required: ["target", "action"],
      },
      annotations: {
        title: "Respond to Signal Message Request",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:write",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            target: z.string().min(1),
            action: z.enum(["accept", "delete"]),
          })
          .strict()
          .parse(raw);
        const chat = ctx.directoryService.resolveChat(args.target);
        if (chat?.chat_type === "group") {
          const groupId = chat.group_id ?? chat.id.replace(/^group:/, "");
          await ctx.signalClient.sendMessageRequestResponse({
            groupId,
            type: args.action,
          });
          return { ok: true, group_id: groupId, action: args.action };
        }
        const recipient = resolveRecipientAddress(ctx.directoryService, args.target);
        await ctx.signalClient.sendMessageRequestResponse({
          recipient,
          type: args.action,
        });
        return { ok: true, recipient, action: args.action };
      },
    },
    {
      name: "trust_identity",
      description:
        "Mark a contact's Signal identity key / safety number as verified or trusted. Security-critical cryptographic trust operation; requires signal:admin scope and ENABLE_DANGEROUS_ACCOUNT_TOOLS=true. Inspect current keys with list_identities first.",
      inputSchema: {
        type: "object",
        properties: {
          contact: { type: "string", description: "Contact name, phone number, or UUID." },
          verified_safety_number: {
            type: "string",
            description: "Exact 60-digit safety number verified out-of-band.",
          },
          trust_all_known_keys: {
            type: "boolean",
            description: "Trust all known identity keys for this contact without safety number.",
          },
        },
        required: ["contact"],
      },
      annotations: {
        title: "Trust Signal Identity Key (Dangerous)",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      dangerous: true,
      handler: async (raw) => {
        const args = z
          .object({
            contact: z.string().min(1),
            verified_safety_number: z.string().min(1).optional(),
            trust_all_known_keys: z.boolean().optional(),
          })
          .strict()
          .parse(raw);
        if (!args.verified_safety_number && !args.trust_all_known_keys) {
          throw new Error(
            "Provide either verified_safety_number or trust_all_known_keys=true."
          );
        }
        const recipient = resolveRecipientAddress(ctx.directoryService, args.contact);
        await ctx.signalClient.trustIdentity({
          recipient,
          verifiedSafetyNumber: args.verified_safety_number,
          trustAllKnownKeys: args.trust_all_known_keys,
        });
        return { ok: true, recipient };
      },
    },
    {
      name: "list_devices",
      description:
        "List all linked Signal devices on the connected account including device IDs, names, creation timestamps, and last-seen timestamps. Pure read-only query; use device IDs with update_device.",
      inputSchema: { type: "object", properties: {} },
      annotations: {
        title: "List Linked Signal Devices",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:read",
      profile: "full",
      handler: async (raw) => {
        z.object({}).strict().parse(raw);
        const devices = await ctx.signalClient.listDevices();
        return slimPayload({ devices }, new Set(["devices"]));
      },
    },
    {
      name: "update_device",
      description:
        "Rename a linked Signal device by its numeric device ID. Mutates device display name in Signal settings; requires signal:admin scope. Obtain device_id from list_devices.",
      inputSchema: {
        type: "object",
        properties: {
          device_id: { type: "integer", minimum: 1 },
          device_name: { type: "string", minLength: 1 },
        },
        required: ["device_id", "device_name"],
      },
      annotations: {
        title: "Rename Linked Signal Device",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            device_id: z.number().int().min(1),
            device_name: z.string().min(1),
          })
          .strict()
          .parse(raw);
        await ctx.signalClient.updateDevice({
          deviceId: args.device_id,
          deviceName: args.device_name,
        });
        return { ok: true, device_id: args.device_id, device_name: args.device_name };
      },
    },
    {
      name: "update_profile",
      description:
        "Update your own Signal profile display name (given_name / family_name), about bio, emoji, or avatar. Mutates your public Signal profile visible to contacts and requires signal:admin scope. Stage avatar images first via upload_attachment.",
      inputSchema: {
        type: "object",
        properties: {
          given_name: { type: "string" },
          family_name: { type: "string" },
          about: { type: "string" },
          about_emoji: { type: "string" },
          avatar_attachment_id: { type: "string" },
          remove_avatar: { type: "boolean" },
        },
      },
      annotations: {
        title: "Update Own Signal Profile",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            given_name: z.string().optional(),
            family_name: z.string().optional(),
            about: z.string().optional(),
            about_emoji: z.string().optional(),
            avatar_attachment_id: z.string().min(1).optional(),
            remove_avatar: z.boolean().optional(),
          })
          .strict()
          .parse(raw);
        let avatarDataUri: string | undefined;
        if (args.avatar_attachment_id) {
          const att = ctx.db.getAttachment(args.avatar_attachment_id);
          if (!att) throw new Error(`Attachment not found: ${args.avatar_attachment_id}`);
          avatarDataUri = ctx.attachmentService.toSignalDataUri(att);
        }
        await ctx.signalClient.updateProfile({
          givenName: args.given_name,
          familyName: args.family_name,
          about: args.about,
          aboutEmoji: args.about_emoji,
          avatar: avatarDataUri,
          removeAvatar: args.remove_avatar,
        });
        return { ok: true };
      },
    },
    {
      name: "update_configuration",
      description:
        "Toggle account-wide Signal privacy and messaging settings (read receipts, typing indicators, link previews, unidentified delivery indicators). Mutates Signal account configuration across linked devices and requires signal:admin scope.",
      inputSchema: {
        type: "object",
        properties: {
          read_receipts: { type: "boolean" },
          typing_indicators: { type: "boolean" },
          link_previews: { type: "boolean" },
          unidentified_delivery_indicators: { type: "boolean" },
        },
      },
      annotations: {
        title: "Update Signal Account Configuration",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            read_receipts: z.boolean().optional(),
            typing_indicators: z.boolean().optional(),
            link_previews: z.boolean().optional(),
            unidentified_delivery_indicators: z.boolean().optional(),
          })
          .strict()
          .parse(raw);
        await ctx.signalClient.updateConfiguration({
          readReceipts: args.read_receipts,
          typingIndicators: args.typing_indicators,
          linkPreviews: args.link_previews,
          unidentifiedDeliveryIndicators: args.unidentified_delivery_indicators,
        });
        return { ok: true };
      },
    },
    {
      name: "list_sticker_packs",
      description:
        "List installed Signal sticker packs with their pack IDs, titles, authors, and sticker counts. Read-only query; use packId and stickerId ('packId:stickerId') with send_sticker.",
      inputSchema: { type: "object", properties: {} },
      annotations: {
        title: "List Signal Sticker Packs",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      scope: "signal:read",
      profile: "full",
      handler: async (raw) => {
        z.object({}).strict().parse(raw);
        const sticker_packs = await ctx.signalClient.listStickerPacks();
        return slimPayload({ sticker_packs }, new Set(["sticker_packs"]));
      },
    },
    {
      name: "send_sticker",
      description:
        "Send a Signal sticker ('packId:stickerId') obeying channel policy: sends immediately on auto_send chats, creates a pending draft on draft_only chats, and rejects ignored/read_only chats. Obtain packId and stickerId from list_sticker_packs.",
      inputSchema: {
        type: "object",
        properties: {
          chat: { type: "string", description: "Target chat ID, display name, or alias." },
          sticker: { type: "string", description: "Sticker reference formatted as 'packId:stickerId'." },
          quote_timestamp: { type: "number" },
          quote_author: { type: "string" },
          reason: { type: "string" },
        },
        required: ["chat", "sticker"],
      },
      annotations: {
        title: "Send Signal Sticker",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      scope: "signal:write",
      profile: "full",
      handler: async (raw, auth) => {
        const args = z
          .object({
            chat: z.string().min(1),
            sticker: z.string().regex(/^[^:\s]+:\d+$/, "sticker must be formatted as 'packId:stickerId'"),
            quote_timestamp: z.number().optional(),
            quote_author: z.string().optional(),
            reason: z.string().optional(),
          })
          .strict()
          .parse(raw);
        return ctx.draftService.sendOrDraftMessage({
          chatId: args.chat,
          body: "",
          sendOptions: { sticker: args.sticker },
          quoteTimestamp: args.quote_timestamp,
          quoteAuthor: args.quote_author,
          reason: args.reason,
          createdBy: auth.principal,
        });
      },
    },
    {
      name: "pairing_status",
      description:
        "Check Signal device linking status or generate a non-blocking sgnl://linkdevice QR payload when start_new=true for headless first-run pairing. Returns linked account info or linking URI; requires signal:admin scope.",
      inputSchema: {
        type: "object",
        properties: {
          start_new: {
            type: "boolean",
            default: false,
            description: "When true and no account is linked, call signal-cli startLink to generate a fresh sgnl://linkdevice URI.",
          },
        },
      },
      annotations: {
        title: "Check or Start Signal Device Pairing",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      scope: "signal:admin",
      profile: "full",
      handler: async (raw) => {
        const args = z
          .object({
            start_new: z.boolean().optional().default(false),
          })
          .strict()
          .parse(raw);
        const healthy = await ctx.signalClient.checkHealth();
        const linkedAccount = await ctx.signalClient.getLinkedAccount();
        if (linkedAccount) {
          return {
            signal_cli_healthy: healthy,
            linked: true,
            account: linkedAccount,
            uuid: ctx.db.getSetting("signal_uuid"),
          };
        }
        if (args.start_new) {
          const started = await ctx.signalClient.startLink();
          lastPairingUri = started.deviceLinkUri;
          lastPairingStartedAt = new Date().toISOString();
          return {
            signal_cli_healthy: healthy,
            linked: false,
            device_link_uri: lastPairingUri,
            started_at: lastPairingStartedAt,
          };
        }
        return slimPayload({
          signal_cli_healthy: healthy,
          linked: false,
          device_link_uri: lastPairingUri,
          started_at: lastPairingStartedAt,
        });
      },
    },
  ];
}
