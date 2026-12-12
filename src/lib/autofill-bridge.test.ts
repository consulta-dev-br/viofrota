import { afterEach, describe, expect, it, vi } from "vitest";
import { autofillBridgeConfig, forwardAutofill } from "./autofill-bridge";
import { ApiError } from "./request-security";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.AUTOFILL_API_KEY;
  delete process.env.AUTOFILL_PROJECT_ID;
  delete process.env.AUTOFILL_PARTNER_ORIGIN;
});

describe("ponte Autofill (parceiro)", () => {
  it("sem configuração retorna 503 tipado", async () => {
    await expect(forwardAutofill("sessions", {})).rejects.toMatchObject({ code: "AUTOFILL_NOT_CONFIGURED" });
  });

  it("encaminha com headers do produto/projeto e partner_origin do servidor", async () => {
    process.env.AUTOFILL_API_KEY = "vfk_teste";
    process.env.AUTOFILL_PROJECT_ID = "pub_teste123";
    process.env.AUTOFILL_PARTNER_ORIGIN = "https://localhost:3000";
    let seen: { url: string; headers: Record<string, string>; body: unknown } | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init?: RequestInit) => {
        seen = {
          url: String(url),
          headers: init?.headers as Record<string, string>,
          body: JSON.parse(String(init?.body ?? "{}")),
        };
        seen!.headers = Object.fromEntries(
          Object.entries(seen!.headers).map(([k, v]) => [k.toLowerCase(), v]),
        );
        return new Response(JSON.stringify({ success: true, data: { session_token: "tok" } }), { status: 201 });
      }),
    );
    const res = await forwardAutofill("sessions", { protocol_version: 1, document_type: "auto", partner_origin: "https://localhost:3000" });
    expect(res.status).toBe(201);
    expect(seen!.url).toContain("/api/v1/autofill/sessions");
    expect(seen!.headers["x-api-key"]).toBe("vfk_teste");
    expect(seen!.headers["x-consulta-product"]).toBe("autofill");
    expect(seen!.headers["x-consulta-project-id"]).toBe("pub_teste123");
    expect(seen!.body).toMatchObject({ partner_origin: "https://localhost:3000" });
  });

  it("config expõe a origem parceira configurada", () => {
    process.env.AUTOFILL_API_KEY = "vfk_teste";
    process.env.AUTOFILL_PROJECT_ID = "pub_teste123";
    const cfg = autofillBridgeConfig();
    expect(cfg.partnerOrigin).toBe("https://localhost:3000");
    expect(cfg.apiBaseUrl).toContain("consulta.dev.br");
  });

  it("ApiError de configuração é 503", async () => {
    await expect(forwardAutofill("decode", {})).rejects.toBeInstanceOf(ApiError);
  });
});
