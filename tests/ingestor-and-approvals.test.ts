import { describe, expect, it } from "vitest";
import { HubDatabase } from "../src/db/database.js";
import { AttachmentService } from "../src/services/attachments.js";
import { DraftService } from "../src/services/drafts.js";
import { SignalCliClient } from "../src/signal/client.js";
import {
  IngestorDispatcher,
  NormalizedApprovalsMessage,
  NormalizedSignalMessage,
  NormalizedSignalReaction,
  SignalIngestor,
} from "../src/signal/ingestor.js";

describe("SignalIngestor, Attachments & Natural-Language Approvals", () => {
  it("sends a draft once when approvals overlap and blocks edits during the send", async () => {
    const db = new HubDatabase(":memory:", true);
    try {
      db.upsertChat({
        id: "dm:+15550101001",
        chat_type: "dm",
        display_name: "Maya",
        phone_number: "+15550101001",
        default_policy: "draft_only",
      });
      db.setSetting("signal_account", "+15550000001");
      const rpcStarted = Promise.withResolvers<void>();
      const rpcResponse = Promise.withResolvers<Response>();
      let sends = 0;
      const signalClient = new SignalCliClient("http://signal-cli.test", db, async () => {
        sends++;
        rpcStarted.resolve();
        return rpcResponse.promise;
      });
      const attachments = new AttachmentService(db, {
        port: 8090,
        publicUrl: "https://signal-mcp.test",
        dataDir: ":memory:",
        signalCliUrl: "http://signal-cli.test",
        adminPassword: "pw",
        sessionSecret: "sec",
        localMcpApiKey: "key",
        deviceName: "Test",
        allowUnsafeLocalWebhooks: true,
      });
      const drafts = new DraftService(db, signalClient, attachments, async () => {});
      const { draft } = await drafts.createDraft({
        chatId: "dm:+15550101001",
        body: "Original text",
        createdBy: "test",
      });

      const firstApproval = drafts.approveAndSendDraft(draft.id, "admin");
      await rpcStarted.promise;
      const [secondApproval, edit, discard] = await Promise.all([
        drafts.approveAndSendDraft(draft.id, "signal"),
        drafts.updateDraft(draft.id, { body: "New text" }),
        drafts.discardDraft(draft.id, "admin"),
      ]);
      rpcResponse.resolve(Response.json({ jsonrpc: "2.0", result: { timestamp: 1700000000000 } }));

      expect(await firstApproval).toMatchObject({ ok: true, draft: { status: "sent", body: "Original text" } });
      expect([secondApproval.ok, edit.ok, discard.ok]).toEqual([false, false, false]);
      expect(sends).toBe(1);
    } finally {
      db.close();
    }
  });

  it("blocks ignored chats, prevents echo loops, downloads attachments, and routes Approvals natural language", async () => {
    const db = new HubDatabase(":memory:", true);
    db.setSetting("signal_account", "+15550000001");
    db.setSetting("approvals_chat_id", "group:approvals");

    let tsCounter = 1700000001000;
    const sentMessages: Array<{ params: Record<string, unknown>; timestamp: number }> = [];
    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/api/v1/rpc")) {
        const req = JSON.parse(String(init?.body ?? "{}")) as {
          id: string;
          method: string;
          params?: Record<string, unknown>;
        };
        if (req.method === "send") {
          const timestamp = ++tsCounter;
          sentMessages.push({ params: req.params ?? {}, timestamp });
          return new Response(
            JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { timestamp } }),
            { status: 200 }
          );
        }
        if (req.method === "getAttachment") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: req.id,
              result: pngBytes.toString("base64"),
            }),
            { status: 200 }
          );
        }
      }
      return new Response("OK", { status: 200 });
    }) as typeof fetch;

    const client = new SignalCliClient("http://signal-cli.test", db, mockFetch, {
      capacity: 100,
      refillPerSec: 1000,
    });
    const attachmentService = new AttachmentService(db, {
      port: 8090,
      publicUrl: "https://signal-mcp.test",
      dataDir: ":memory:",
      signalCliUrl: "http://signal-cli.test",
      adminPassword: "pw",
      sessionSecret: "sec",
      localMcpApiKey: "key",
      deviceName: "Test",
      allowUnsafeLocalWebhooks: true,
    });
    const draftService = new DraftService(
      db,
      client,
      attachmentService,
      async () => {}
    );

    const receivedMessages: NormalizedSignalMessage[] = [];
    const receivedReactions: NormalizedSignalReaction[] = [];
    const receivedApprovals: NormalizedApprovalsMessage[] = [];
    const dispatcher: IngestorDispatcher = {
      onMessage: async (msg) => {
        receivedMessages.push(msg);
      },
      onReaction: async (rxn) => {
        receivedReactions.push(rxn);
      },
      onApprovalsMessage: async (apr) => {
        receivedApprovals.push(apr);
      },
    };

    const ingestor = new SignalIngestor(
      "http://signal-cli.test",
      db,
      client,
      attachmentService,
      draftService,
      dispatcher,
      mockFetch
    );

    // 1. Unknown DM arrives -> auto-created as 'ignored' and NEVER stored or downloaded
    const r1 = await ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15551112222",
        sourceName: "Stranger",
        timestamp: 5000,
        dataMessage: {
          timestamp: 5000,
          message: "ignore me",
          attachments: [{ id: "sig_ign", filename: "secret.png", contentType: "image/png" }],
        },
      },
    });
    expect(r1).toEqual({ handled: false, reason: "chat_ignored" });
    expect(db.getMessages({})).toHaveLength(0);
    expect(db.listAttachments()).toHaveLength(0);

    // 2. Enable Mom DM as draft_only & Note to Self as read_only
    db.upsertChat({
      id: "dm:+15553334444",
      chat_type: "dm",
      display_name: "Mom",
      phone_number: "+15553334444",
      default_policy: "draft_only",
    });
    db.upsertChat({
      id: "self:+15550000001",
      chat_type: "self",
      display_name: "Note to Self",
      phone_number: "+15550000001",
      default_policy: "read_only",
    });

    // 3. Incoming DM with attachment from Mom -> stored, downloaded, and attached to event
    const r2 = await ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15553334444",
        sourceName: "Mom",
        timestamp: 6000,
        dataMessage: {
          timestamp: 6000,
          message: "Check this photo!",
          attachments: [{ id: "sig_att_1", filename: "dinner.png", contentType: "image/png" }],
        },
      },
    });
    expect(r2).toEqual({ handled: true, reason: "message_ingested" });
    expect(receivedMessages).toHaveLength(1);
    expect(receivedMessages[0].attachments).toHaveLength(1);
    const storedAtt = receivedMessages[0].attachments[0] as { id: string; filename: string };
    expect(storedAtt.id).toMatch(/^att_/);
    expect(storedAtt.filename).toBe("dinner.png");

    // 4. Note to Self via syncMessage.sentMessage -> stored as self chat
    const r3 = await ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15550000001",
        timestamp: 7000,
        syncMessage: {
          sentMessage: {
            destinationNumber: "+15550000001",
            timestamp: 7000,
            message: "Remind me about Mom dinner",
          },
        },
      },
    });
    expect(r3).toEqual({ handled: true, reason: "message_ingested" });
    expect(receivedMessages[1].chatId).toBe("self:+15550000001");

    // 5. Upload an attachment in Approvals chat + natural language request -> emits signal.approvals.message
    const rAprUpload = await ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15550000001",
        timestamp: 7500,
        syncMessage: {
          sentMessage: {
            groupInfo: { groupId: "approvals", groupName: "Agent Approvals" },
            timestamp: 7500,
            message: "Draft a message to Mom saying look at this photo",
            attachments: [{ id: "sig_apr_1", filename: "menu.png", contentType: "image/png" }],
          },
        },
      },
    });
    expect(rAprUpload).toEqual({ handled: true, reason: "approvals_message" });
    expect(receivedApprovals).toHaveLength(1);
    expect(receivedApprovals[0].isTrustedOwnerCommand).toBe(true);
    expect(receivedApprovals[0].attachments).toHaveLength(1);
    const aprAttId = (receivedApprovals[0].attachments[0] as { id: string }).id;
    expect(receivedApprovals[0].recentApprovalsAttachments.map((a) => a.id)).toContain(aprAttId);

    // 6. Create draft WITH that uploaded attachment -> preview in Approvals carries RFC 2397 data URI!
    const created1 = await draftService.createDraft({
      chatId: "dm:+15553334444",
      body: "Look at this menu!",
      attachmentIds: [aprAttId],
      createdBy: "claude-agent",
    });
    expect(created1.notifiedApprovalsChat).toBe(true);
    const previewTs = created1.draft.approval_msg_timestamp!;
    const previewSent = sentMessages.find((s) => s.timestamp === previewTs)!;
    expect(previewSent.params.attachments).toHaveLength(1);
    expect(String((previewSent.params.attachments as string[])[0])).toMatch(
      /^data:image\/png;filename=menu\.png;base64,/
    );

    // 7. Hub echo of that approval preview comes back as syncMessage -> blocked cleanly!
    const rEcho = await ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15550000001",
        timestamp: previewTs,
        syncMessage: {
          sentMessage: {
            groupInfo: { groupId: "approvals", groupName: "Agent Approvals" },
            timestamp: previewTs,
            message: "Draft preview echo",
          },
        },
      },
    });
    expect(rEcho).toEqual({ handled: false, reason: "hub_sent_echo" });

    // 8. Quote-replying to draft preview with natural language does NOT blindly send!
    //    Instead it emits signal.approvals.message with referencedDraft populated.
    const rQuoteFeedback = await ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15550000001",
        timestamp: 8001,
        syncMessage: {
          sentMessage: {
            groupInfo: { groupId: "approvals", groupName: "Agent Approvals" },
            timestamp: 8001,
            message: "Make it friendlier and mention 7pm",
            quote: { id: previewTs, authorNumber: "+15550000001" },
          },
        },
      },
    });
    expect(rQuoteFeedback).toEqual({ handled: true, reason: "approvals_message" });
    expect(db.getDraft(created1.draft.id)?.status).toBe("pending");
    expect(receivedApprovals).toHaveLength(2);
    expect(receivedApprovals[1].referencedDraft?.id).toBe(created1.draft.id);

    // 9. User reacts 👍 to preview in Approvals group -> draft + attachment sent!
    const rApprove = await ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15550000001",
        timestamp: 9001,
        syncMessage: {
          sentMessage: {
            groupInfo: { groupId: "approvals", groupName: "Agent Approvals" },
            timestamp: 9001,
            reaction: {
              emoji: "👍",
              targetAuthorNumber: "+15550000001",
              targetSentTimestamp: previewTs,
              isRemove: false,
            },
          },
        },
      },
    });
    expect(rApprove).toEqual({ handled: true, reason: "approvals_action" });
    expect(db.getDraft(created1.draft.id)?.status).toBe("sent");
    const realSent = sentMessages.find(
      (s) => s.params.message === "Look at this menu!"
    )!;
    expect(realSent.params.attachments).toHaveLength(1);

    // 10. `!files` and `!drop` commands work deterministically
    const rFiles = await ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15550000001",
        timestamp: 9002,
        syncMessage: {
          sentMessage: {
            groupInfo: { groupId: "approvals", groupName: "Agent Approvals" },
            timestamp: 9002,
            message: "!files",
          },
        },
      },
    });
    expect(rFiles).toEqual({ handled: true, reason: "approvals_action" });
    expect(
      sentMessages.some((s) => String(s.params.message).includes("Recent attachments"))
    ).toBe(true);

    const created2 = await draftService.createDraft({
      chatId: "dm:+15553334444",
      body: "Drop me",
      createdBy: "t3",
    });
    const rDrop = await ingestor.ingestEnvelope({
      account: "+15550000001",
      envelope: {
        sourceNumber: "+15550000001",
        timestamp: 9003,
        syncMessage: {
          sentMessage: {
            groupInfo: { groupId: "approvals", groupName: "Agent Approvals" },
            timestamp: 9003,
            message: `!drop ${created2.draft.id}`,
          },
        },
      },
    });
    expect(rDrop).toEqual({ handled: true, reason: "approvals_action" });
    expect(db.getDraft(created2.draft.id)?.status).toBe("discarded");

    db.close();
  });
});
