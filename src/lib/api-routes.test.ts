import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { cookies } from "next/headers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "./db";

vi.mock("next/headers", () => {
  const store = new Map<string, string>();
  return {
    cookies: async () => ({
      get: (name: string) => (store.has(name) ? { name, value: store.get(name)! } : undefined),
      set: (name: string, value: string) => void store.set(name, value),
      delete: (name: string) => void store.delete(name),
    }),
  };
});

// Rotas sob teste (importadas após o mock de next/headers)
import { GET as listMotoristas, POST as createMotorista } from "@/app/api/v1/motoristas/route";
import { POST as createVeiculo } from "@/app/api/v1/veiculos/route";
import { POST as createCheckin } from "@/app/api/v1/checkin/route";
import { POST as decodeDemo } from "@/app/api/v1/decode/route";
import { GET as listConsultas } from "@/app/api/v1/consultas/route";
import { GET as getFoto } from "@/app/api/v1/foto/route";
import { POST as createWebhook, GET as listWebhooks } from "@/app/api/v1/webhooks/route";
import { POST as requestOtp } from "@/app/api/v1/auth/request-otp/route";
import { POST as verifyOtp } from "@/app/api/v1/auth/verify-otp/route";
import { decodePayload, VioClientError } from "./vio-client";

const PNG_BASE64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9]).toString("base64");
const WH_SECRET = "whsec_integracao-secret-123456";

let dataDir: string;
let server: http.Server;
let baseUrl: string;
let hookHits: Array<{ headers: http.IncomingHttpHeaders; rawBody: string }> = [];
let vioMode: "ok" | "http500" = "ok";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

function vioResponse(marker: string, includePhoto: boolean) {
  if (marker.includes("BAD")) return { success: false, error: "QR inválido" };
  if (marker.includes("VEICULO")) {
    return {
      success: true,
      data: {
        placa: "ABC1D23",
        renavam: "00123456789",
        chassi: "9BWZZZ377VT004251",
        marca_modelo: "FIAT / ARGO",
        ano_fabricacao: "2022",
        cor: "BRANCA",
        proprietario: "CARLOS SOUZA",
      },
      metadata: { template_id: "crlv", template_name: "CRLV Digital" },
    };
  }
  return {
    success: true,
    data: {
      nome: "Maria Integração",
      cpf: "529.982.247-25",
      data_nascimento: marker.includes("MENOR") ? "01/01/2015" : "15/03/1990",
      registro: "12345678900",
      categoria: "B",
      validade: "15/03/2030",
    },
    metadata: { template_id: "cnh", template_name: "CNH Digital" },
    photo_base64: includePhoto ? PNG_BASE64 : null,
  };
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-api-"));
  process.env.DATA_DIR = dataDir;
  process.env.DATA_ENCRYPTION_KEY = "test-encryption-key-at-least-32-characters!!";

  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c as Buffer));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (req.url === "/hook") {
        hookHits.push({ headers: req.headers, rawBody: raw });
        res.writeHead(200, { "Content-Type": "application/json" }).end('{"ok":true}');
        return;
      }
      if (vioMode === "http500") {
        res.writeHead(500).end("upstream fora");
        return;
      }
      const body = JSON.parse(raw) as { payload_base64: string; include_photo_base64?: boolean };
      const marker = Buffer.from(body.payload_base64, "base64").toString("utf8");
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(vioResponse(marker, !!body.include_photo_base64)));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("porta indisponível");
  baseUrl = `http://127.0.0.1:${address.port}`;
  process.env.VIO_API_URL = baseUrl;
  process.env.VIO_API_KEY = "cvio_test_key";
});

afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function loginAs(email: string) {
  const user = (await db.getUserByEmail(email)) ?? (await db.createUser(email));
  const token = await db.createSession(user.id);
  const jar = await cookies();
  jar.set("vf_session", token);
  return user;
}

async function logout() {
  const jar = await cookies();
  jar.delete("vf_session");
  jar.delete("__Host-vf_session");
}

function req(url: string, body?: unknown, method = "POST"): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json", origin: "http://localhost" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function poll<T>(fn: () => T | undefined, timeoutMs = 3000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = fn();
    if (v !== undefined) return v;
    if (Date.now() > deadline) throw new Error("poll timeout");
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("cliente VIO (vio-client)", () => {
  it("decodifica via HTTP e mapeia campos/foto", async () => {
    const result = await decodePayload(b64("CNH-FOTO-XXXX"), true);
    expect(result.success).toBe(true);
    expect(result.data?.nome).toBe("Maria Integração");
    expect(result.metadata?.template_name).toBe("CNH Digital");
    expect(result.photo_base64).toBe(PNG_BASE64);
  });

  it("upstream 500 vira VioClientError tipado", async () => {
    vioMode = "http500";
    try {
      await expect(decodePayload(b64("CNH"), false)).rejects.toMatchObject({ code: "UPSTREAM_ERROR" });
    } finally {
      vioMode = "ok";
    }
  });

  it("sem VIO_API_KEY falha com NOT_CONFIGURED", async () => {
    const prev = process.env.VIO_API_KEY;
    delete process.env.VIO_API_KEY;
    try {
      await expect(decodePayload(b64("CNH"), false)).rejects.toBeInstanceOf(VioClientError);
    } finally {
      process.env.VIO_API_KEY = prev;
    }
  });
});

describe("rotas autenticadas", () => {
  it("sem sessão retorna 401", async () => {
    await logout();
    const res = await listMotoristas(req("/api/v1/motoristas", undefined, "GET"));
    expect(res.status).toBe(401);
  });

  it("motorista menor de idade: 422 com problema e consulta registrada como falha", async () => {
    const user = await loginAs("rotas@exemplo.com");
    const res = await createMotorista(req("/api/v1/motoristas", { payload_base64: b64("CNH-MENOR-XXXX") }));
    const data = await res.json();
    expect(res.status).toBe(422);
    expect(data.code).toBe("VALIDATION_FAILED");
    expect(data.problemas.some((p: string) => p.includes("Idade mínima"))).toBe(true);

    const hist = await (await listConsultas(req("/api/v1/consultas", undefined, "GET"))).json();
    expect(hist.consultas.some((c: { userId: string; sucesso: boolean }) => c.userId === user.id && c.sucesso === false)).toBe(true);
  });

  it("motorista com foto: salva, serve a foto só para o dono", async () => {
    const owner = await loginAs("dono@exemplo.com");
    const res = await createMotorista(req("/api/v1/motoristas", { payload_base64: b64("CNH-FOTO-XXXX") }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.motorista.photoFile).toBeTruthy();

    const foto = await getFoto(new Request(`http://localhost/api/v1/foto?nome=${encodeURIComponent(data.motorista.photoFile)}`));
    expect(foto.status).toBe(200);
    expect(foto.headers.get("content-type")).toBe("image/png");
    const bytes = Buffer.from(await foto.arrayBuffer());
    expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    await loginAs("outro@exemplo.com");
    const denied = await getFoto(new Request(`http://localhost/api/v1/foto?nome=${encodeURIComponent(data.motorista.photoFile)}`));
    expect(denied.status).toBe(404);

    await loginAs(owner.email);
  });

  it("veículo: placa divergente recusa (422), placa igual cadastra", async () => {
    await loginAs("frota@exemplo.com");
    const divergente = await createVeiculo(req("/api/v1/veiculos", { payload_base64: b64("VEICULO-OK"), placa_informada: "XYZ9Z99" }));
    expect(divergente.status).toBe(422);

    const okRes = await createVeiculo(req("/api/v1/veiculos", { payload_base64: b64("VEICULO-OK"), placa_informada: "ABC1D23" }));
    const okData = await okRes.json();
    expect(okRes.status).toBe(200);
    expect(okData.veiculo.placa).toBe("ABC1D23");
    expect(okData.veiculo.placaConfere).toBe(true);
  });

  it("check-in adulto: sucesso com sugestão de liberar", async () => {
    await loginAs("portaria@exemplo.com");
    const res = await createCheckin(req("/api/v1/checkin", { payload_base64: b64("CNH-ADULTO") }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.sugestao).toBe("liberar");
    expect(data.checkin.liberado).toBe(true);
  });

  it("demo decode: payload inválido retorna 400 sem quebrar", async () => {
    await loginAs("demo@exemplo.com");
    const res = await decodeDemo(req("/api/v1/decode", { payload_base64: b64("BAD") }));
    expect(res.status).toBe(400);
    const ok = await decodeDemo(req("/api/v1/decode", { payload_base64: b64("CNH-OK-XXXXX") }));
    const okData = await ok.json();
    expect(ok.status).toBe(200);
    expect(okData.payload_hash).toBeTruthy();
  });
});

describe("OTP ponta a ponta", () => {
  it("pede código, erra uma vez, acerta e ganha sessão utilizável", async () => {
    await logout();
    const logged: string[] = [];
    const spy = vi.spyOn(console, "info").mockImplementation((...args: unknown[]) => void logged.push(args.join(" ")));
    let res: Response;
    try {
      res = await requestOtp(req("/api/v1/auth/request-otp", { email: "otp@exemplo.com" }));
    } finally {
      spy.mockRestore();
    }
    expect(res!.status).toBe(200);
    const code = /código de acesso[^\d]*(\d{6})/i.exec(logged.join("\n"))?.[1];
    expect(code).toBeTruthy();

    const wrong = await verifyOtp(req("/api/v1/auth/verify-otp", { email: "otp@exemplo.com", code: "000000" }));
    expect(wrong.status).toBe(400);

    const okRes = await verifyOtp(req("/api/v1/auth/verify-otp", { email: "otp@exemplo.com", code }));
    expect(okRes.status).toBe(200);

    const list = await listMotoristas(req("/api/v1/motoristas", undefined, "GET"));
    expect(list.status).toBe(200);
  });

  it("bloqueia após 5 tentativas erradas mesmo com o código certo depois", async () => {
    await logout();
    const logged: string[] = [];
    const spy = vi.spyOn(console, "info").mockImplementation((...args: unknown[]) => void logged.push(args.join(" ")));
    try {
      await requestOtp(req("/api/v1/auth/request-otp", { email: "lock@exemplo.com" }));
    } finally {
      spy.mockRestore();
    }
    const code = /código de acesso[^\d]*(\d{6})/i.exec(logged.join("\n"))?.[1];
    for (let i = 0; i < 5; i++) {
      const r = await verifyOtp(req("/api/v1/auth/verify-otp", { email: "lock@exemplo.com", code: "111111" }));
      expect(r.status).toBe(400);
    }
    // A 6ª chamada pela rota cai primeiro no rate-limit por e-mail (5/15min);
    // o bloqueio por tentativas fica na camada de dados:
    expect(await db.verifyOtp("lock@exemplo.com", code!)).toBe("locked");
  });
});

describe("webhook via rota", () => {
  it("criar endpoint, consultar motorista e receber entrega assinada", async () => {
    hookHits = [];
    const user = await loginAs("whrotas@exemplo.com");
    const created = await createWebhook(req("/api/v1/webhooks", {
      name: "CRM teste",
      url: `${baseUrl}/hook`,
      secret: WH_SECRET,
      events: ["document.decoded"],
      include_photo: false,
    }));
    const createdData = await created.json();
    expect(created.status).toBe(201);
    expect(createdData.webhook.secretLastFour).toBe(WH_SECRET.slice(-4));
    expect(createdData.webhook.secret).toBeUndefined();

    const res = await createMotorista(req("/api/v1/motoristas", { payload_base64: b64("CNH-WH-XXXXX") }));
    expect(res.status).toBe(200);

    const hit = await poll(() => hookHits.find((h) => h.headers["x-webhook-event"] === "document.decoded"));
    const ts = String(hit.headers["x-webhook-timestamp"]);
    const expected = "v1=" + crypto.createHmac("sha256", WH_SECRET).update(`${ts}.${hit.rawBody}`).digest("hex");
    expect(hit.headers["x-webhook-signature"]).toBe(expected);
    expect(user.id).toBeTruthy();

    const list = await (await listWebhooks(req("/api/v1/webhooks", undefined, "GET"))).json();
    const delivery = await poll(() => list.deliveries.find((d: { ok: boolean }) => d.ok));
    expect(delivery).toBeTruthy();
  });
});
