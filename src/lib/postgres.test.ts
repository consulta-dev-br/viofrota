import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDatabase, db } from "./db";

// Só roda com DATABASE_URL configurado (CI job "postgres" ou PG local).
const TABLE = `viofrota_test_${process.pid}`;
let dataDir: string;

beforeAll(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-pg-"));
  process.env.DATA_DIR = dataDir;
  process.env.DATA_ENCRYPTION_KEY = "test-encryption-key-at-least-32-characters!!";
  process.env.VIOFROTA_PG_TABLE = TABLE;
});

afterAll(async () => {
  await closeDatabase();
  if (process.env.DATABASE_URL) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query(`DROP TABLE IF EXISTS ${TABLE}`).catch(() => undefined);
    await pool.end();
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe.skipIf(!process.env.DATABASE_URL)("Postgres (snapshot único)", () => {
  it("persiste no Postgres, sem plaintext no payload e sem criar SQLite", async () => {
    const user = await db.createUser("pg@exemplo.com");
    const org = await db.getOrCreatePersonalOrg(user);
    await db.saveMotorista({
      orgId: org.id,
      userId: user.id,
      nome: "Nome Postgres",
      cpf: "52998224725",
      dataNascimento: "15/03/1990",
      documento: "DOCPG1",
      tipoDocumento: "cnh",
      payloadHash: "hashpg",
    });

    const list = await db.listMotoristas(org.id);
    expect(list).toHaveLength(1);
    expect(list[0].nome).toBe("Nome Postgres");
    expect(fs.existsSync(path.join(dataDir, "db.sqlite"))).toBe(false);

    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    try {
      const { rows } = await pool.query<{ payload: string }>(`SELECT payload FROM ${TABLE} WHERE id = 1`);
      expect(rows).toHaveLength(1);
      expect(rows[0].payload).not.toContain("Nome Postgres");
      expect(rows[0].payload).not.toContain("52998224725");
      expect(rows[0].payload).not.toContain("pg@exemplo.com");
    } finally {
      await pool.end();
    }

    const orgs = await db.listOrgsForUser(user.id);
    expect(orgs[0].org.id).toBe(org.id);
  });
});
