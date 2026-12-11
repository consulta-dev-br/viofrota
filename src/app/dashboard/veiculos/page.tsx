"use client";

import { useCallback, useEffect, useState } from "react";
import QrCapture from "@/components/QrCapture";

interface Veiculo {
  id: string;
  placa: string;
  renavam: string;
  chassi?: string;
  marcaModelo: string;
  anoFabricacao?: string;
  cor?: string;
  proprietario: string;
  placaConfere: boolean;
  createdAt: string;
}

export default function VeiculosPage() {
  const [veiculos, setVeiculos] = useState<Veiculo[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [placaInformada, setPlacaInformada] = useState("");
  const [feedback, setFeedback] = useState<{ type: "ok" | "erro"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/veiculos");
      const data = await res.json();
      if (data.success) setVeiculos(data.veiculos);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handlePayload(payloadBase64: string) {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/v1/veiculos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payload_base64: payloadBase64,
          placa_informada: placaInformada.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setFeedback({ type: "ok", text: `✓ ${data.veiculo.placa} — ${data.veiculo.marcaModelo} validado` });
        setPlacaInformada("");
        await load();
      } else {
        const problemas = Array.isArray(data.problemas) ? data.problemas.join(" · ") : "";
        setFeedback({ type: "erro", text: `⚠️ ${data.error}${problemas ? ` — ${problemas}` : ""}` });
      }
    } catch {
      setFeedback({ type: "erro", text: "⚠️ Erro de conexão ao validar" });
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    await fetch(`/api/v1/veiculos?id=${id}`, { method: "DELETE" });
    await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Veículos (CRLV-e)</h1>
        <p className="text-sm text-muted-foreground">
          Escaneie o QR Code do CRLV-e. Opcionalmente informe a placa do formulário para conferência automática.
        </p>
      </div>

      <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
        <div>
          <label htmlFor="placa-informada" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Placa informada no cadastro (opcional)
          </label>
          <input
            id="placa-informada"
            value={placaInformada}
            onChange={(e) => setPlacaInformada(e.target.value.toUpperCase())}
            placeholder="ABC1D23"
            maxLength={8}
            className="mt-1 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm uppercase tracking-widest focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>
        <QrCapture label="Câmera / foto do CRLV-e" onPayload={handlePayload} disabled={saving} />
        {feedback && (
          <p
            className={`rounded-xl p-3 text-sm font-medium ${
              feedback.type === "ok" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-6 py-4">
          <h2 className="font-bold">Validados ({veiculos.length})</h2>
        </div>
        {loading ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Carregando...</p>
        ) : veiculos.length === 0 ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Nenhum veículo ainda. Escaneie o primeiro CRLV-e acima.</p>
        ) : (
          <ul className="divide-y divide-border">
            {veiculos.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-4 px-6 py-4">
                <div>
                  <p className="font-semibold tracking-widest">{v.placa}</p>
                  <p className="text-xs text-muted-foreground">
                    {v.marcaModelo}
                    {v.anoFabricacao ? ` · ${v.anoFabricacao}` : ""} · Renavam {v.renavam} · {v.proprietario}
                  </p>
                </div>
                <button onClick={() => remove(v.id)} className="text-xs font-semibold text-destructive hover:underline">
                  Remover
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
