import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupCep, lookupCnpj, ExternalLookupError } from "./external-lookups";
import { isValidCnpj } from "./br-docs";

const VALID_CNPJ = "11222333000181"; // 11.222.333/0001-81 (DV válido de exemplo)

function jsonResponse(body: unknown, init: { status?: number } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("br-docs", () => {
  it("valida CNPJ numérico e rejeita repetido/curto", () => {
    expect(isValidCnpj(VALID_CNPJ)).toBe(true);
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("00000000000000")).toBe(false);
    expect(isValidCnpj("123")).toBe(false);
    expect(isValidCnpj("11222333000182")).toBe(false);
  });
});

describe("CEP (ViaCEP)", () => {
  it("mapeia logradouro/bairro/localidade/uf/ibge", async () => {
    const fetchMock = vi.fn(async (_url: unknown) =>
      jsonResponse({
        cep: "01001-000",
        logradouro: "Praça da Sé",
        bairro: "Sé",
        localidade: "São Paulo",
        uf: "SP",
        ibge: "3550308",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await lookupCep("01001-000");
    expect(result.street).toBe("Praça da Sé");
    expect(result.neighborhood).toBe("Sé");
    expect(result.city).toBe("São Paulo");
    expect(result.state).toBe("SP");
    expect(result.cityCode).toBe("3550308");
    expect(result.source.provider).toBe("ViaCEP");
    expect(fetchMock.mock.calls[0][0]).toContain("viacep.com.br/ws/01001000/json/");
  });

  it("erro:true vira CEP_NOT_FOUND; CEP curto não chama a rede", async () => {
    const fetchMock = vi.fn(async (_url: unknown) => jsonResponse({ erro: true }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(lookupCep("01001-000")).rejects.toMatchObject({ code: "CEP_NOT_FOUND", status: 404 });
    await expect(lookupCep("0100")).rejects.toMatchObject({ code: "INVALID_CEP", status: 400 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("CNPJ (cadeia de provedores)", () => {
  it("CNPJ inválido não chama provedor nenhum", async () => {
    const fetchMock = vi.fn(async (_url: unknown) => jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);
    await expect(lookupCnpj("00.000.000/0001-00")).rejects.toMatchObject({ code: "INVALID_CNPJ" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("429 no primeiro provedor cai para o OpenCNPJ e normaliza", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("cnpja.com")) return jsonResponse({}, { status: 429 });
      return jsonResponse({
        razao_social: "Empresa Exemplo LTDA",
        nome_fantasia: "Exemplo",
        municipio: "São Paulo",
        uf: "SP",
        cep: "01001000",
        logradouro: "Praça da Sé",
        numero: "100",
        bairro: "Sé",
        email: "contato@exemplo.com",
        situacao_cadastral: "ATIVA",
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await lookupCnpj("11.222.333/0001-81");
    expect(result.legalName).toBe("Empresa Exemplo LTDA");
    expect(result.addressCity).toBe("São Paulo");
    expect(result.source.provider).toBe("OpenCNPJ");
    const urls = fetchMock.mock.calls.map((c) => String(c[0] as unknown));
    expect(urls[0]).toContain("open.cnpja.com");
    expect(urls[1]).toContain("api.opencnpj.org");
  });

  it("todos os provedores 404 viram CNPJ_NOT_FOUND", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({}, { status: 404 })));
    await expect(lookupCnpj(VALID_CNPJ)).rejects.toMatchObject({ code: "CNPJ_NOT_FOUND", status: 404 });
  });

  it("CNPJ.ws é o último recurso e normaliza estabelecimento", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("cnpj.ws")) {
        return jsonResponse({
          razao_social: "WS Comércio LTDA",
          estabelecimento: {
            nome_fantasia: "WS",
            tipo_logradouro: "Rua",
            logradouro: "das Flores",
            numero: "50",
            bairro: "Centro",
            cep: "80010000",
            cidade: { nome: "Curitiba" },
            estado: { sigla: "PR" },
            ddd1: "41",
            telefone1: "33334444",
            email: "ws@exemplo.com",
            situacao_cadastral: "ATIVA",
          },
        });
      }
      return jsonResponse({}, { status: 502 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await lookupCnpj(VALID_CNPJ);
    expect(result.source.provider).toBe("CNPJ.ws");
    expect(result.addressStreet).toBe("Rua das Flores");
    expect(result.addressCity).toBe("Curitiba");
    expect(result.phone).toBe("(41) 33334444");
  });

  it("ExternalLookupError carrega status/code", () => {
    const err = new ExternalLookupError("x", 422, "X_CODE");
    expect(err.status).toBe(422);
    expect(err.code).toBe("X_CODE");
  });
});
