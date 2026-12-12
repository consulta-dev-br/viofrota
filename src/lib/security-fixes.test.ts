import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertSameOrigin, getClientIp } from "./request-security";
import { hashOtp } from "./security";
import { savePhoto } from "./photos";
import { db } from "./db";

const PNG_BASE64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64");

let dataDir: string;
const savedEnv = { ...process.env };

beforeAll(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-test-"));
  process.env.DATA_DIR = dataDir;
  process.env.DATA_ENCRYPTION_KEY = "test-encryption-key-at-least-32-characters!!";
});

afterAll(() => {
  process.env = savedEnv;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("IP confiável", () => {
  it("ignora X-Forwarded-For sem proxy confiável configurado", () => {
    delete process.env.TRUSTED_PROXY_HOPS;
    const req = new Request("http://localhost/api", { headers: { "x-forwarded-for": "203.0.113.9" } });
    expect(getClientIp(req)).toBe("127.0.0.1");
  });

  it("usa o salto confiável configurado", () => {
    process.env.TRUSTED_PROXY_HOPS = "1";
    try {
      const req = new Request("http://localhost/api", { headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" } });
      expect(getClientIp(req)).toBe("203.0.113.9");
    } finally {
      delete process.env.TRUSTED_PROXY_HOPS;
    }
  });
});

describe("origem em mutações", () => {
  it("rejeita Origin de outro host e aceita same-origin", () => {
    const evil = new Request("http://localhost:3000/api", { headers: { origin: "https://evil.example" } });
    expect(() => assertSameOrigin(evil)).toThrow();
    const ok = new Request("http://localhost:3000/api", { headers: { origin: "http://localhost:3000" } });
    expect(() => assertSameOrigin(ok)).not.toThrow();
  });
});

describe("segredo de OTP", () => {
  it("falha fechado em produção sem segredo configurado", () => {
    const env = process.env as Record<string, string | undefined>;
    const prevNodeEnv = env.NODE_ENV;
    const prevOtp = process.env.OTP_HASH_SECRET;
    const prevSession = process.env.SESSION_SECRET;
    env.NODE_ENV = "production";
    delete process.env.OTP_HASH_SECRET;
    delete process.env.SESSION_SECRET;
    try {
      expect(() => hashOtp("123456")).toThrow(/obrigatório em produção/);
    } finally {
      env.NODE_ENV = prevNodeEnv;
      if (prevOtp) process.env.OTP_HASH_SECRET = prevOtp;
      if (prevSession) process.env.SESSION_SECRET = prevSession;
    }
  });
});

describe("fotos", () => {
  it("só persiste PNG válido", () => {
    expect(savePhoto("usr_test", "hash1", Buffer.from("não é png").toString("base64"))).toBeUndefined();
    const name = savePhoto("usr_test", "hash1", PNG_BASE64);
    expect(name).toBe("usr_test_hash1.png");
    expect(fs.existsSync(path.join(dataDir, "photos", "usr_test_hash1.png"))).toBe(true);
  });
});

describe("persistência e exclusão em cascata", () => {
  it("banco corrompido não vira banco vazio silencioso", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-corrupt-"));
    process.env.DATA_DIR = dir;
    try {
      fs.writeFileSync(path.join(dir, "db.json"), "{ inválido", "utf8");
      await expect(db.listMotoristas("usr_qualquer")).rejects.toThrow();
    } finally {
      process.env.DATA_DIR = dataDir;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("excluir motorista remove consultas do payload e a foto órfã", async () => {
    const user = await db.createUser("teste@exemplo.com");
    const org = await db.getOrCreatePersonalOrg(user);
    const photoFile = savePhoto(user.id, "hashcascade", PNG_BASE64);
    expect(photoFile).toBeDefined();

    const motorista = await db.saveMotorista({
      orgId: org.id,
      userId: user.id,
      nome: "Maria Teste",
      cpf: "52998224725",
      dataNascimento: "15/03/1990",
      documento: "123",
      tipoDocumento: "cnh",
      payloadHash: "hashcascade",
      photoFile,
    });
    await db.saveConsulta({
      orgId: org.id,
      userId: user.id,
      fluxo: "motorista",
      sucesso: true,
      campos: { nome: "Maria Teste" },
      payloadHash: "hashcascade",
      photoFile,
    });

    expect(await db.deleteMotorista(org.id, motorista.id)).toBe(true);
    expect((await db.listConsultas(org.id)).some((c) => c.payloadHash === "hashcascade")).toBe(false);
    expect(fs.existsSync(path.join(dataDir, "photos", photoFile!))).toBe(false);
  });
});

describe("criptografia em repouso + SQLite", () => {
  it("roundtrip AES-GCM e fail-closed em produção sem chave", async () => {
    const { encryptString, decryptString } = await import("./encryption");
    const cipher = encryptString("valor secreto");
    expect(cipher).not.toContain("valor secreto");
    expect(decryptString(cipher)).toBe("valor secreto");
    expect(decryptString("texto puro legado")).toBe("texto puro legado");

    const env = process.env as Record<string, string | undefined>;
    const prevKey = env.DATA_ENCRYPTION_KEY;
    const prevNodeEnv = env.NODE_ENV;
    delete env.DATA_ENCRYPTION_KEY;
    env.NODE_ENV = "production";
    try {
      expect(() => encryptString("x")).toThrow(/obrigatória em produção/);
    } finally {
      env.DATA_ENCRYPTION_KEY = prevKey;
      env.NODE_ENV = prevNodeEnv;
    }
  });

  it("PII e foto não ficam em claro no disco; foto volta descriptografada", async () => {
    const { readPhoto } = await import("./photos");
    const user = await db.createUser("sigilo@exemplo.com");
    const org = await db.getOrCreatePersonalOrg(user);
    const photoFile = savePhoto(user.id, "hashsigilo", PNG_BASE64);
    expect(photoFile).toBeDefined();

    await db.saveMotorista({
      orgId: org.id,
      userId: user.id,
      nome: "Nome Sigiloso",
      cpf: "52998224725",
      dataNascimento: "15/03/1990",
      documento: "DOCSIGILO1",
      tipoDocumento: "cnh",
      payloadHash: "hashsigilo",
      photoFile,
    });

    const rawFiles = [path.join(dataDir, "db.sqlite"), path.join(dataDir, "db.sqlite-wal")]
      .filter((f) => fs.existsSync(f))
      .map((f) => fs.readFileSync(f).toString("latin1"))
      .join("");
    expect(rawFiles).not.toContain("Nome Sigiloso");
    expect(rawFiles).not.toContain("52998224725");
    expect(rawFiles).not.toContain("sigilo@exemplo.com");
    expect(fs.existsSync(path.join(dataDir, "db.sqlite"))).toBe(true);

    const photoRaw = fs.readFileSync(path.join(dataDir, "photos", photoFile!));
    expect(photoRaw.subarray(0, 4).equals(Buffer.from("VFEN"))).toBe(true);
    const restored = readPhoto(user.id, photoFile!);
    expect(restored?.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });

  it("migra db.json legado para SQLite e arquiva o legado", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-legacy-"));
    const legacy = {
      users: [{ id: "usr_legado", email: "legado@exemplo.com", createdAt: "2026-01-01T00:00:00.000Z" }],
      otps: [],
      sessions: [],
      rateLimits: {},
      motoristas: [{
        id: "moto_legado",
        userId: "usr_legado",
        nome: "Legado Silva",
        cpf: "52998224725",
        dataNascimento: "01/01/1980",
        documento: "999",
        tipoDocumento: "cnh",
        payloadHash: "hashlegado",
        createdAt: "2026-01-01T00:00:00.000Z",
      }],
      veiculos: [],
      checkins: [],
      consultas: [],
    };
    fs.writeFileSync(path.join(dir, "db.json"), JSON.stringify(legacy), "utf8");
    process.env.DATA_DIR = dir;
    try {
      const orgId = (await db.listOrgsForUser("usr_legado"))[0].org.id;
      const list = await db.listMotoristas(orgId);
      expect(list).toHaveLength(1);
      expect(list[0].nome).toBe("Legado Silva");
      expect(fs.existsSync(path.join(dir, "db.sqlite"))).toBe(true);
      expect(fs.existsSync(path.join(dir, "db.json"))).toBe(false);
      expect(fs.existsSync(path.join(dir, "db.json.migrated"))).toBe(true);
      expect((await db.getUserByEmail("legado@exemplo.com"))?.id).toBe("usr_legado");
    } finally {
      process.env.DATA_DIR = dataDir;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
