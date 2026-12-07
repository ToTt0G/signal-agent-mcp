import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vitest";
import { createHubApp } from "../src/app.js";
import { HubDatabase } from "../src/db/database.js";

it("uploads a Signal ZIP, matches existing chats, restores media and safely repeats an import", async () => {
  const db = new HubDatabase(":memory:", true);
  try {
    const uuid = "11111111-1111-4111-8111-111111111111";
    db.setSetting("signal_account", "+15550000001");
    db.upsertChat({
      id: "dm:+15550000002", chat_type: "dm", display_name: "Ari",
      uuid, phone_number: "+15550000002", default_policy: "read_only",
    });
    db.upsertChat({
      id: "group:field-notes", chat_type: "group", display_name: "Field notes",
      group_id: "field-notes", default_policy: "ignored",
    });
    db.replaceGroupMembers("group:field-notes", [{
      member_key: uuid, uuid, role: "member",
    }]);
    const { app, attachmentService } = createHubApp({
      port: 8090, publicUrl: "http://localhost:8090", dataDir: ":memory:",
      signalCliUrl: "http://signal-cli.test", adminPassword: "test-password",
      sessionSecret: "test-secret", localMcpApiKey: "test-key", deviceName: "Test",
      allowUnsafeLocalWebhooks: true,
    }, { db });
    const archive = await readFile(new URL("./fixtures/signal-export.zip", import.meta.url));
    const body = new Uint8Array(archive);
    expect((await app.request("/admin/api/history/archive", {
      method: "POST", body: JSON.stringify({ size: archive.length }),
    })).status).toBe(401);

    const login = await app.request("/admin/login", {
      method: "POST", body: new URLSearchParams({ password: "test-password" }),
    });
    const headers = { cookie: login.headers.get("set-cookie")!.split(";")[0] };
    const base = "/admin/api/history/archive";

    async function importArchive() {
      const start = await app.request(base, {
        method: "POST", headers, body: JSON.stringify({ size: archive.length }),
      });
      expect(start.status).toBe(201);
      const { id } = await start.json() as { id: string };
      const path = `${base}/${id}`;
      expect((await app.request(`${path}/finish`, { method: "POST", headers })).status).toBe(400);
      for (let attempt = 0; attempt < 2; attempt++) {
        const upload = await app.request(`${path}?offset=0`, { method: "PUT", headers, body });
        expect(upload.status).toBe(200);
        expect(await upload.json()).toMatchObject({ received: archive.length });
      }
      expect((await app.request(`${path}/finish`, { method: "POST", headers })).status).toBe(202);
      for (let attempt = 0; attempt < 100; attempt++) {
        const job = await (await app.request(path, { headers })).json() as { status: string; result: unknown; error?: string };
        if (job.status === "complete") return job.result;
        if (job.status === "failed") throw Error(job.error);
        await delay(15);
      }
      throw Error("ZIP import did not complete");
    }

    expect(await importArchive()).toMatchObject({
      messages: 2, chats: 2, newArchives: 0, attachments: 1, unavailableAttachments: 1,
    });
    expect(await importArchive()).toMatchObject({
      messages: 0, duplicates: 2, attachments: 0, existingAttachments: 1,
    });
    const message = db.getMessages({ chat_id: "dm:+15550000002" })[0];
    const records = db.listAttachments({ message_id: message.id });
    expect(records).toHaveLength(1);
    expect(attachmentService.readBuffer(records[0]).toString()).toBe("Fixture file from Signal");
    expect(JSON.parse(db.getMessage(message.id)!.attachments_json!)).toMatchObject([{ id: records[0].id }]);
    expect(db.getChat("dm:+15550000002")?.policy).toBe("read_only");
    expect(db.getChat("group:field-notes")?.policy).toBe("ignored");
    expect(db.isChatReadable("group:field-notes")).toBe(false);
    expect(db.getLatestEventSeq()).toBe(0);
  } finally {
    db.close();
  }
});
