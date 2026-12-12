import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "./db";
import { expiryLevel, expirySummary, getExpiringItems } from "./expiry";

let dataDir: string;

beforeAll(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-exp-"));
  process.env.DATA_DIR = dataDir;
  process.env.DATA_ENCRYPTION_KEY = "test-encryption-key-at-least-32-characters!!";
});

afterAll(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function fmt(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

function daysFromNow(days: number): string {
  return fmt(new Date(Date.now() + days * 86_400_000));
}

describe("vencimentos", () => {
  it("classifica os níveis", () => {
    expect(expiryLevel(-1)).toBe("overdue");
    expect(expiryLevel(0)).toBe("critical");
    expect(expiryLevel(30)).toBe("critical");
    expect(expiryLevel(31)).toBe("warning");
    expect(expiryLevel(90)).toBe("warning");
    expect(expiryLevel(91)).toBe("ok");
  });

  it("lista só a janela, ordena pelo mais urgente e resume", async () => {
    const user = await db.createUser("exp@exemplo.com");
    const org = await db.getOrCreatePersonalOrg(user);
    const base = {
      orgId: org.id,
      userId: user.id,
      cpf: "52998224725",
      dataNascimento: "15/03/1990",
      tipoDocumento: "cnh",
      payloadHash: "h",
    };
    await db.saveMotorista({ ...base, nome: "Vencido", documento: "1", validade: daysFromNow(-5) });
    await db.saveMotorista({ ...base, nome: "Crítico", documento: "2", validade: daysFromNow(10) });
    await db.saveMotorista({ ...base, nome: "Atenção", documento: "3", validade: daysFromNow(60) });
    await db.saveMotorista({ ...base, nome: "Longe", documento: "4", validade: daysFromNow(200) });
    await db.saveMotorista({ ...base, nome: "Sem validade", documento: "5" });

    const items = await getExpiringItems(org.id, 90);
    expect(items.map((i) => i.nome)).toEqual(["Vencido", "Crítico", "Atenção"]);
    expect(items[0].level).toBe("overdue");
    expect(expirySummary(items)).toEqual({ overdue: 1, critical: 1, warning: 1 });

    const narrow = await getExpiringItems(org.id, 15);
    expect(narrow.map((i) => i.nome)).toEqual(["Vencido", "Crítico"]);
  });

  it("isolamento por organização", async () => {
    const other = await db.createUser("exp2@exemplo.com");
    const otherOrg = await db.getOrCreatePersonalOrg(other);
    expect(await getExpiringItems(otherOrg.id, 365)).toHaveLength(0);
  });
});
