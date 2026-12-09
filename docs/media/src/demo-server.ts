/**
 * Throwaway demo server for README screenshots.
 * Boots the real admin UI against a fresh temporary DATA_DIR seeded with
 * fictional data and a fake signal-cli. Never point this at a real DATA_DIR.
 *
 *   DEMO_DATA_DIR=/tmp/demo-hub DEMO_PORT=18791 npx tsx docs/media/src/demo-server.ts
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { serve } from "@hono/node-server";
import { createHubApp } from "../../../src/app.js";
import { HubDatabase } from "../../../src/db/database.js";

const dataDir = process.env.DEMO_DATA_DIR;
if (!dataDir) throw new Error("Set DEMO_DATA_DIR to an empty temporary directory");
const port = Number(process.env.DEMO_PORT ?? 18791);
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(join(dataDir, "attachments"), { recursive: true });

const OWN = "+15550100142";
const db = new HubDatabase(dataDir);
db.setSetting("signal_account", OWN);
db.setSetting("last_directory_sync_at", new Date(Date.now() - 6 * 60_000).toISOString());

const now = Date.now();
const min = 60_000;
const hr = 60 * min;

type Seed = {
  id: string;
  type: "dm" | "group" | "self";
  name: string;
  policy: "ignored" | "read_only" | "draft_only" | "auto_send";
  phone?: string;
  meta?: Record<string, unknown>;
  last: number;
};
const chats: Seed[] = [
  { id: "group:YXBwcm92YWxz", type: "group", name: "Agent Approvals", policy: "read_only", meta: { memberCount: 1, description: "Private review channel" }, last: now - 3 * min },
  { id: "group:b3BlcmF0aW9ucw", type: "group", name: "Operations", policy: "draft_only", meta: { memberCount: 12, description: "On-call and release coordination" }, last: now - 4 * min },
  { id: "group:c3R1ZGlvcGxhbg", type: "group", name: "Studio planning", policy: "draft_only", meta: { memberCount: 7, description: "Weekly planning and client reviews" }, last: now - 38 * min },
  { id: "dm:+15550100117", type: "dm", name: "Morgan Chen", policy: "read_only", phone: "+15550100117", meta: { username: "morgan.12" }, last: now - 52 * min },
  { id: "group:d2Vla2VuZA", type: "group", name: "Weekend plans", policy: "auto_send", meta: { memberCount: 5, description: "Hikes, food, logistics" }, last: now - 2 * hr },
  { id: "dm:+15550100163", type: "dm", name: "Riley Brooks", policy: "ignored", phone: "+15550100163", last: now - 3 * hr },
  { id: "dm:+15550100128", type: "dm", name: "Priya Nair", policy: "ignored", phone: "+15550100128", last: now - 5 * hr },
  { id: "group:Ym9va2NsdWI", type: "group", name: "Book club", policy: "ignored", meta: { memberCount: 9, description: "Monthly picks" }, last: now - 26 * hr },
  { id: "dm:+15550100185", type: "dm", name: "Sam Ortiz", policy: "ignored", phone: "+15550100185", last: now - 50 * hr },
];
for (const c of chats) {
  db.upsertChat({
    id: c.id,
    chat_type: c.type,
    display_name: c.name,
    phone_number: c.phone ?? null,
    group_id: c.type === "group" ? c.id.slice(6) : null,
    metadata_json: c.meta ? JSON.stringify(c.meta) : null,
    last_message_at: c.last,
  });
  db.setChatPolicy(c.id, c.policy);
  if (c.type === "dm") {
    const [given, family] = c.name.split(" ");
    db.upsertContact({ phone_number: c.phone, display_name: c.name, given_name: given, family_name: family, profile_sharing: true });
  }
}
db.setSetting("approvals_chat_id", "group:YXBwcm92YWxz");

const people = [
  ["Morgan Chen", "+15550100117"],
  ["Riley Brooks", "+15550100163"],
  ["Jordan Lee", "+15550100109"],
  ["Avery Patel", "+15550100151"],
  ["Casey Kim", "+15550100136"],
];
for (const [name, phone] of people) {
  const [given, family] = name.split(" ");
  db.upsertContact({ phone_number: phone, display_name: name, given_name: given, family_name: family, profile_sharing: true });
}

function msg(chat: string, ago: number, sender: string, body: string, self = false) {
  const ts = now - ago;
  db.insertMessage({
    chat_id: chat,
    signal_timestamp: ts,
    sender_id: self ? OWN : sender,
    sender_name: self ? "Me" : sender,
    is_from_self: self,
    is_hub_sent: false,
    body,
    is_read: self || ago > 30 * min,
    raw_type: "dataMessage",
  });
}
msg("group:b3BlcmF0aW9ucw", 9 * min, "Jordan Lee", "Can everyone make the rollout review Thursday at 2:30?");
msg("group:b3BlcmF0aW9ucw", 4 * min, "Avery Patel", "Works for me. Need a yes from you too!");
msg("group:c3R1ZGlvcGxhbg", 40 * min, "Casey Kim", "Client wants the revised timeline before Friday.");
msg("dm:+15550100117", 52 * min, "Morgan Chen", "Are you free for coffee next week?");
msg("group:d2Vla2VuZA", 2 * hr, "Riley Brooks", "Trailhead at 9? I can drive.");

function attachment(name: string, type: string, body: string, chat: string | null) {
  const buf = Buffer.from(body);
  const path = join(dataDir!, "attachments", name);
  writeFileSync(path, buf);
  return db.insertAttachment({
    source: "admin_upload",
    chat_id: chat,
    filename: name,
    content_type: type,
    size_bytes: buf.length * 180,
    sha256: createHash("sha256").update(buf).digest("hex"),
    storage_path: path,
    created_by: "admin",
  });
}
const csv = attachment("timeline.csv", "text/csv", "phase,date\nreview,Thu\nlaunch,Mon\n".repeat(40), null);
attachment("agenda.pdf", "application/pdf", "%PDF-1.4 demo\n".repeat(90), null);

db.createDraft({
  chat_id: "group:c3R1ZGlvcGxhbg",
  body: "Here's the revised timeline. Launch moves to Monday; everything else holds.",
  attachments_json: JSON.stringify([csv.id]),
  reason: "Send the revised timeline to Studio planning",
  created_by: "oauth:agent",
});
// Fictional images rendered by render.mjs from demo-media.html.
const mediaDir = process.env.DEMO_MEDIA_DIR;
if (mediaDir) {
  const media: Array<[string, string | null, string]> = [
    ["receipt.jpg", null, "admin_upload"],
    ["moodboard.jpg", "group:c3R1ZGlvcGxhbg", "signal_incoming"],
    ["studio-layout.png", "group:c3R1ZGlvcGxhbg", "signal_incoming"],
    ["trailhead.jpg", "group:d2Vla2VuZA", "signal_incoming"],
    ["q4-roadmap.png", "group:b3BlcmF0aW9ucw", "signal_incoming"],
    ["whiteboard.jpg", "group:b3BlcmF0aW9ucw", "signal_incoming"],
  ];
  for (const [name, chat, source] of media) {
    const buf = readFileSync(join(mediaDir, name));
    const path = join(dataDir, "attachments", name);
    writeFileSync(path, buf);
    db.insertAttachment({
      source: source as "admin_upload",
      chat_id: chat,
      filename: name,
      content_type: name.endsWith(".png") ? "image/png" : "image/jpeg",
      size_bytes: buf.length,
      sha256: createHash("sha256").update(buf).digest("hex"),
      storage_path: path,
      created_by: source === "signal_incoming" ? "signal" : "admin",
    });
  }
}

const d1 = db.createDraft({
  chat_id: "group:b3BlcmF0aW9ucw",
  body: "Confirmed: Thursday at 2:30 works. I'll bring the updated rollout checklist.",
  reason: "Reply to Ops confirming Thursday 2:30",
  created_by: "oauth:agent",
});
db.updateDraft(d1.id, { approval_msg_timestamp: now - 3 * min });
const d3 = db.createDraft({
  chat_id: "dm:+15550100117",
  body: "Coffee sounds great. Tuesday morning?",
  reason: "Reply to Morgan about coffee",
  created_by: "oauth:agent",
});
db.updateDraft(d3.id, { status: "sent", sent_signal_timestamp: now - 20 * min });

const target = db.upsertTarget({
  name: "Ops agent webhook",
  kind: "generic_webhook",
  url: "https://agents.example.com/hooks/signal",
  secret: "demo-secret",
});
db.createRule({
  name: "Outage mentions in Ops",
  description: "Wake the on-call agent when someone reports an outage",
  target_id: target.id,
  chat_ids: ["group:b3BlcmF0aW9ucw"],
  direction: "incoming",
  match_type: "keywords",
  match_value: "outage, down, incident",
  coalesce_seconds: 30,
  cooldown_seconds: 300,
});
db.createRule({
  name: "Approvals chat commands",
  description: "Forward owner requests from Agent Approvals",
  target_id: target.id,
  chat_ids: ["group:YXBwcm92YWxz"],
  direction: "self",
  match_type: "all",
  coalesce_seconds: 5,
});
db.createRule({
  name: "Files from Studio planning",
  target_id: target.id,
  chat_ids: ["group:c3R1ZGlvcGxhbg"],
  direction: "incoming",
  match_type: "all",
  require_attachment: true,
  enabled: false,
});
for (const [ago, status, code] of [[2, "delivered", 200], [14, "delivered", 200], [61, "delivered", 202]] as const) {
  db.recordDelivery({ kind: "webhook", destination_id: target.id, event_id: `evt_demo${ago}`, status, http_status: code });
}

for (const [event, principal] of [
  ["signal.message.received", "oauth:cloud-agent"],
  ["signal.approvals.message", "oauth:cloud-agent"],
  ["signal.draft.updated", "local:claude-code"],
]) {
  db.upsertSubscription({
    principal,
    event_name: event,
    arguments_json: "{}",
    canonical_key: `${principal}:${event}`,
    delivery_mode: "webhook",
    webhook_url: "https://agents.example.com/mcp/events",
    webhook_secret: "demo-secret",
    cursor: null,
    expires_at: new Date(now + 20 * hr).toISOString(),
  });
}

const ok = (id: unknown, result: unknown) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { status: 200 });
const fakeSignalCli = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.endsWith("/api/v1/check")) return new Response("OK");
  if (url.endsWith("/api/v1/rpc")) {
    const rpc = JSON.parse(String(init?.body ?? "{}"));
    if (rpc.method === "listAccounts") return ok(rpc.id, [{ number: OWN }]);
    if (rpc.method === "send") return ok(rpc.id, { timestamp: Date.now() });
    return ok(rpc.id, []);
  }
  return new Response("Not found", { status: 404 });
}) as typeof fetch;

const hub = createHubApp(
  {
    port,
    publicUrl: `http://localhost:${port}`,
    dataDir,
    signalCliUrl: "http://signal-cli.invalid",
    adminPassword: "demo-password",
    sessionSecret: "demo-session-secret",
    localMcpApiKey: "",
    deviceName: "Signal Agent Hub",
    allowUnsafeLocalWebhooks: false,
  },
  { db, fetchImpl: fakeSignalCli }
);
serve({ fetch: hub.app.fetch, port, hostname: "127.0.0.1" }, (info) =>
  console.log(`[demo] http://127.0.0.1:${info.port}/admin (password: demo-password)`)
);
