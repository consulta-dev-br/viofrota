import { describe, expect, it } from "vitest";
import { ageFromDate, isValidCpf, isValidPlaca, normalizePlaca, parseDate, validateMotorista, validateVeiculo } from "./rules";

describe("regras de validação", () => {
  it("valida CPF com dígitos verificadores reais", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("111.111.111-11")).toBe(false);
    expect(isValidCpf("123")).toBe(false);
    expect(isValidCpf(null)).toBe(false);
  });

  it("reconhece placas antigas e Mercosul", () => {
    expect(isValidPlaca("ABC1234")).toBe(true);
    expect(isValidPlaca("ABC1D23")).toBe(true);
    expect(isValidPlaca("AB1234")).toBe(false);
    expect(normalizePlaca("abc-1234")).toBe("ABC1234");
  });

  it("interpreta datas nos formatos do catálogo VIO", () => {
    expect(parseDate("15/03/1990")?.getUTCFullYear()).toBe(1990);
    expect(parseDate("1990-03-15")?.getUTCDate()).toBe(15);
    expect(parseDate("15031990")?.getUTCDate()).toBe(15);
    expect(parseDate("qualquer coisa")).toBeNull();
  });

  it("calcula idade corretamente", () => {
    const nascimento = new Date(Date.UTC(2000, 0, 1));
    expect(ageFromDate(nascimento, new Date(Date.UTC(2026, 0, 1)))).toBe(26);
    expect(ageFromDate(nascimento, new Date(Date.UTC(2025, 11, 31)))).toBe(25);
  });

  it(" valida motorista CNH: campos mapeados e regra de idade", () => {
    const ok = validateMotorista(
      {
        nome: "MARIA DA SILVA",
        cpf: "529.982.247-25",
        data_nascimento: "15/03/1990",
        registro: "12345678900",
        categoria: "B",
        validade: "15/03/2030",
      },
      "CNH Digital",
    );
    expect(ok.tipoDocumento).toBe("cnh");
    expect(ok.nome).toBe("MARIA DA SILVA");
    expect(ok.problemas).toEqual([]);

    const menor = validateMotorista(
      { nome: "JOAO", cpf: "529.982.247-25", data_nascimento: "01/01/2015" },
      "CNH Digital",
    );
    expect(menor.problemas.some((p) => p.includes("Idade mínima"))).toBe(true);
  });

  it("identifica CIN pelo template e valida CRLV com conferência de placa", () => {
    const cin = validateMotorista({ nome: "ANA", cpf: "529.982.247-25", data_nascimento: "10/10/1985" }, "CIN digital");
    expect(cin.tipoDocumento).toBe("cin");

    const veiculo = validateVeiculo(
      {
        placa: "ABC1D23",
        renavam: "00123456789",
        marca_modelo: "FIAT / ARGO",
        ano_fabricacao: "2022",
        proprietario: "JOSE PEREIRA",
      },
      "ABC1D23",
    );
    expect(veiculo.placaConfere).toBe(true);
    expect(veiculo.problemas).toEqual([]);

    const divergente = validateVeiculo({ placa: "ABC1D23", renavam: "1", proprietario: "X" }, "XYZ9Z99");
    expect(divergente.placaConfere).toBe(false);
    expect(divergente.problemas.some((p) => p.includes("difer"))).toBe(true);
  });
});
