import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "./db";
import { dispatchWebhooksForUser, processDueDeliveries, signWebhook } from "./webhook";

const SECRET = "whsec_test-secret-at-least-16-chars";
let dataDir: string;
let server: http.Server;
let baseUrl: string;
let hits: Array<{ headers: http.IncomingHttpHeaders; rawBody: string }> = [];
let failFirst = false;

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-wh-"));
  process.env.DATA_DIR = dataDir;
  process.env.DATA_ENCRYPTION_KEY = "test-encryption-key-at-least-32-characters!!";

  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c as Buffer));
    req.on("end", () => {
      hits.push({ headers: req.headers, rawBody: Buffer.concat(chunks).toString("utf8") });
      if (failFirst && hits.length === 1) {
        res.writeHead(500).end("erro proposital");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" }).end('{"ok":true}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("porta do servidor de teste indisponível");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function expectedSignature(secret: string, timestamp: string, rawBody: string): string {
  return "v1=" + crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

describe("webhook HMAC", () => {
  it("assina no formato v1=<hmac(timestamp.body)>", () => {
    const raw = '{"event":"document.decoded"}';
    expect(signWebhook(SECRET, 1700000000, raw)).toBe(expectedSignature(SECRET, "1700000000", raw));
  });

  it("entrega com headers corretos, valida a assinatura no receptor e registra a entrega", async () => {
    hits = [];
    failFirst = false;
    const user = await db.createUser("wh@exemplo.com");
    const org = await db.getOrCreatePersonalOrg(user);
    await db.createWebhook({
      orgId: org.id,
      userId: user.id,
      name: "Receptor de teste",
      url: `${baseUrl}/hook`,
      secret: SECRET,
      events: ["document.decoded"],
      includePhoto: false,
      active: true,
    });

    const result = await dispatchWebhooksForUser(org.id, user.id, "document.decoded", {
      fluxo: "motorista",
      campos: { nome: "Teste" },
      photo_base64: "NAO-DEVE-IR",
    });

    expect(result).toEqual({ attempted: 1, delivered: 1 });
    expect(hits).toHaveLength(1);
    const hit = hits[0];
    const ts = String(hit.headers["x-webhook-timestamp"]);
    expect(hit.headers["x-webhook-signature"]).toBe(expectedSignature(SECRET, ts, hit.rawBody));
    expect(hit.headers["x-webhook-event"]).toBe("document.decoded");
    expect(hit.headers["x-webhook-id"]).toBeTruthy();
    // includePhoto=false: a foto não viaja no payload
    expect(hit.rawBody).not.toContain("NAO-DEVE-IR");

    const deliveries = await db.listWebhookDeliveries(org.id);
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].ok).toBe(true);
    expect(deliveries[0].attempts).toBe(1);
  });

  it("falha vira pending durável com retry agendado; ao vencer, processDue entrega", async () => {
    hits = [];
    failFirst = true;
    const user = (await db.getUserByEmail("wh@exemplo.com"))!;
    const org = await db.getOrCreatePersonalOrg(user);
    const result = await dispatchWebhooksForUser(org.id, user.id, "document.decoded", { fluxo: "veiculo" });
    expect(result).toEqual({ attempted: 1, delivered: 0 });
    expect(hits).toHaveLength(1);

    const pending = (await db.listWebhookDeliveries(org.id))[0];
    expect(pending.status).toBe("pending");
    expect(pending.attempts).toBe(1);
    expect(pending.nextAttemptAt).toBeTruthy();

    // Simula a passagem do tempo e roda o worker oportunístico.
    await db.updateWebhookDelivery(org.id, pending.id, { nextAttemptAt: new Date(0).toISOString() });
    const processed = await processDueDeliveries(org.id);
    expect(processed).toEqual({ attempted: 1, delivered: 1 });
    expect(hits).toHaveLength(2);

    const last = (await db.listWebhookDeliveries(org.id))[0];
    expect(last.attempts).toBe(2);
    expect(last.ok).toBe(true);
    expect(last.status).toBe("delivered");
  });

  it("entrega persistida como pending de uma 'queda' é recuperada pela fila", async () => {
    hits = [];
    failFirst = false;
    const user = (await db.getUserByEmail("wh@exemplo.com"))!;
    const org = await db.getOrCreatePersonalOrg(user);
    const snapshot = JSON.stringify({ event: "document.decoded", delivery_id: "recovered-1", data: { fluxo: "decode" } });
    await db.saveWebhookDelivery({
      orgId: org.id,
      userId: user.id,
      webhookId: "whk_inexistente",
      event: "document.decoded",
      ok: false,
      status: "pending",
      nextAttemptAt: new Date(0).toISOString(),
      url: `${baseUrl}/hook`,
      secret: SECRET,
      attempts: 1,
      snapshot,
    } as never);
    const processed = await processDueDeliveries(org.id);
    expect(processed.delivered).toBe(1);
    expect(hits).toHaveLength(1);
  });

  it("URL e segredo do endpoint não ficam em claro no SQLite", () => {
    const raw = fs.readFileSync(path.join(dataDir, "db.sqlite")).toString("latin1");
    expect(raw).not.toContain(SECRET);
    expect(raw).not.toContain(`${baseUrl}/hook`);
  });

  it("não dispara para evento não inscrito", async () => {
    hits = [];
    failFirst = false;
    const user = (await db.getUserByEmail("wh@exemplo.com"))!;
    const org = await db.getOrCreatePersonalOrg(user);
    const result = await dispatchWebhooksForUser(org.id, user.id, "document.rejected", { fluxo: "motorista" });
    expect(result.attempted).toBe(0);
    expect(hits).toHaveLength(0);
  });
});
