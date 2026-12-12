import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { cookies } from "next/headers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "./db";
import { sha256 } from "./security";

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

import { GET as listMotoristas, POST as createMotorista } from "@/app/api/v1/motoristas/route";
import { GET as listOrgs, PATCH as switchOrg } from "@/app/api/v1/orgs/route";
import { POST as mcpPost } from "@/app/api/v1/mcp/route";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

let dataDir: string;
let server: http.Server;
let baseUrl: string;

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "viofrota-mt-"));
  process.env.DATA_DIR = dataDir;
  process.env.DATA_ENCRYPTION_KEY = "test-encryption-key-at-least-32-characters!!";

  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c as Buffer));
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          success: true,
          data: {
            nome: "Maria MultiTenant",
            cpf: "529.982.247-25",
            data_nascimento: "15/03/1990",
            registro: "12345678900",
            categoria: "B",
            validade: "15/03/2030",
          },
          metadata: { template_id: "cnh", template_name: "CNH Digital" },
          photo_base64: null,
        }),
      );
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

function req(url: string, body?: unknown, method = "POST", headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json", origin: "http://localhost", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function makeApiKey(orgId: string, scopes: string[]): Promise<string> {
  const raw = `vfk_${crypto.randomBytes(16).toString("hex")}`;
  await db.createApiKey({
    orgId,
    name: "teste",
    keyHash: sha256(raw),
    prefix: raw.slice(0, 12),
    lastFour: raw.slice(-4),
    scopes,
    active: true,
  });
  return raw;
}

describe("multi-tenant: organizações, papéis e compartilhamento", () => {
  it("membro convidado enxerga os dados da organização; trocar de org troca o escopo", async () => {
    const owner = await loginAs("dono-mt@exemplo.com");
    const ownerOrg = await db.getOrCreatePersonalOrg(owner);
    const created = await createMotorista(req("/api/v1/motoristas", { payload_base64: b64("CNH-MT-XXXXXX") }));
    expect(created.status).toBe(200);

    await db.addMember(ownerOrg.id, "operador-mt@exemplo.com", "operator");
    const operator = await loginAs("operador-mt@exemplo.com");

    const list = await (await listMotoristas(req("/api/v1/motoristas", undefined, "GET"))).json();
    expect(list.motoristas.some((m: { nome: string }) => m.nome === "Maria MultiTenant")).toBe(true);

    const ownOrg = await db.createOrg(operator.id, operator.email, "Frota própria");
    const switched = await switchOrg(req("/api/v1/orgs", { org_id: ownOrg.id }, "PATCH"));
    expect(switched.status).toBe(200);

    const empty = await (await listMotoristas(req("/api/v1/motoristas", undefined, "GET"))).json();
    expect(empty.motoristas).toHaveLength(0);

    const back = await switchOrg(req("/api/v1/orgs", { org_id: ownerOrg.id }, "PATCH"));
    expect(back.status).toBe(200);
    const again = await (await listMotoristas(req("/api/v1/motoristas", undefined, "GET"))).json();
    expect(again.motoristas).toHaveLength(1);

    const orgs = await (await listOrgs(req("/api/v1/orgs", undefined, "GET"))).json();
    expect(orgs.orgs).toHaveLength(2);
    expect(orgs.activeOrgId).toBe(ownerOrg.id);
  });

  it("papel viewer lê, mas não cadastra (403 FORBIDDEN_ROLE)", async () => {
    const owner = (await db.getUserByEmail("dono-mt@exemplo.com"))!;
    const ownerOrg = await db.getOrCreatePersonalOrg(owner);
    await db.addMember(ownerOrg.id, "viewer-mt@exemplo.com", "viewer");
    await loginAs("viewer-mt@exemplo.com");

    const list = await listMotoristas(req("/api/v1/motoristas", undefined, "GET"));
    expect(list.status).toBe(200);

    const post = await createMotorista(req("/api/v1/motoristas", { payload_base64: b64("CNH-VIEWER-XX") }));
    const body = await post.json();
    expect(post.status).toBe(403);
    expect(body.code).toBe("FORBIDDEN_ROLE");
  });
});

describe("API keys para clientes/agentes", () => {
  it("chave com escopo de leitura consulta; sem escopo de escrita é recusada", async () => {
    const owner = (await db.getUserByEmail("dono-mt@exemplo.com"))!;
    const org = await db.getOrCreatePersonalOrg(owner);
    const readKey = await makeApiKey(org.id, ["motoristas:read", "consultas:read"]);

    await logout();
    const list = await listMotoristas(req("/api/v1/motoristas", undefined, "GET", { "x-api-key": readKey }));
    expect(list.status).toBe(200);
    const data = await list.json();
    expect(data.motoristas.length).toBeGreaterThan(0);

    const post = await createMotorista(req("/api/v1/motoristas", { payload_base64: b64("CNH-KEY-XXXXX") }, "POST", { "x-api-key": readKey }));
    expect(post.status).toBe(403);
    const body = await post.json();
    expect(body.code).toBe("FORBIDDEN_SCOPE");
  });

  it("chave inválida ou revogada retorna 401", async () => {
    await logout();
    const bad = await listMotoristas(req("/api/v1/motoristas", undefined, "GET", { "x-api-key": "vfk_naoexiste123456" }));
    expect(bad.status).toBe(401);

    const owner = (await db.getUserByEmail("dono-mt@exemplo.com"))!;
    const org = await db.getOrCreatePersonalOrg(owner);
    const raw = await makeApiKey(org.id, ["motoristas:read"]);
    const keyRecord = (await db.listApiKeys(org.id)).find((k) => k.lastFour === raw.slice(-4))!;
    await db.revokeApiKey(org.id, keyRecord.id);
    const revoked = await listMotoristas(req("/api/v1/motoristas", undefined, "GET", { "x-api-key": raw }));
    expect(revoked.status).toBe(401);
  });
});

describe("MCP + A2UI", () => {
  it("initialize, tools/list e tools/call criam motorista; render_consulta_card devolve A2UI", async () => {
    const owner = (await db.getUserByEmail("dono-mt@exemplo.com"))!;
    const org = await db.getOrCreatePersonalOrg(owner);
    const key = await makeApiKey(org.id, ["mcp:tools", "motoristas:write", "motoristas:read", "consultas:read"]);
    const headers = { "x-api-key": key };

    const init = await (await mcpPost(req("/api/v1/mcp", { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }, "POST", headers))).json();
    expect(init.result.serverInfo.name).toBe("viofrota");

    const tools = await (await mcpPost(req("/api/v1/mcp", { jsonrpc: "2.0", id: 2, method: "tools/list" }, "POST", headers))).json();
    const names = tools.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("viofrota.create_motorista");
    expect(names).toContain("viofrota.render_consulta_card");

    const call = await (await mcpPost(req("/api/v1/mcp", {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "viofrota.create_motorista", arguments: { payload_base64: b64("CNH-MCP-XXXXX") } },
    }, "POST", headers))).json();
    expect(call.result.isError).toBe(false);
    expect(call.result.structuredContent.success).toBe(true);

    const consultas = await (await mcpPost(req("/api/v1/mcp", {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "viofrota.list_consultas", arguments: { limit: 5 } },
    }, "POST", headers))).json();
    const consultaId = consultas.result.structuredContent.consultas[0].id;
    expect(consultaId).toBeTruthy();

    const card = await (await mcpPost(req("/api/v1/mcp", {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "viofrota.render_consulta_card", arguments: { consulta_id: consultaId } },
    }, "POST", headers))).json();
    const a2ui = card.result.structuredContent.a2ui;
    expect(a2ui.surfaceId).toBe(`consulta-${consultaId}`);
    expect(a2ui.components[0].component).toBe("Column");
    expect(a2ui.components.some((c: { text?: { literalString?: string } }) => c.text?.literalString?.includes("nome:"))).toBe(true);
  });

  it("chave sem escopo mcp:tools é recusada no endpoint MCP", async () => {
    const owner = (await db.getUserByEmail("dono-mt@exemplo.com"))!;
    const org = await db.getOrCreatePersonalOrg(owner);
    const key = await makeApiKey(org.id, ["consultas:read"]);
    await logout();
    const res = await mcpPost(req("/api/v1/mcp", { jsonrpc: "2.0", id: 9, method: "tools/list" }, "POST", { "x-api-key": key }));
    expect(res.status).toBe(403);
  });
});
