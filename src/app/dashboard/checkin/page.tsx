"use client";

import { useCallback, useEffect, useState } from "react";
import QrCapture from "@/components/QrCapture";

interface Checkin {
  id: string;
  nome: string;
  documento: string;
  tipoDocumento: string;
  liberado: boolean;
  motivo: string;
  photoFile?: string;
  createdAt: string;
}

export default function CheckinPage() {
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [idadeMinima, setIdadeMinima] = useState("18");
  const [feedback, setFeedback] = useState<{ type: "ok" | "erro"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/checkin");
      const data = await res.json();
      if (data.success) setCheckins(data.checkins);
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
      const res = await fetch("/api/v1/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payload_base64: payloadBase64,
          regra_idade_minima: Number(idadeMinima) || 18,
        }),
      });
      const data = await res.json();
      if (data.success) {
        const simbolo = data.checkin.liberado ? "🟢" : "🔴";
        setFeedback({
          type: data.checkin.liberado ? "ok" : "erro",
          text: `${simbolo} ${data.checkin.nome} — sugestão: ${data.sugestao} (${data.checkin.motivo})`,
        });
        await load();
      } else {
        setFeedback({ type: "erro", text: `⚠️ ${data.error}` });
      }
    } catch {
      setFeedback({ type: "erro", text: "⚠️ Erro de conexão no check-in" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Check-in / Portaria</h1>
        <p className="text-sm text-muted-foreground">
          Leitura rápida de CNH/CIN. O viofrota registra a sugestão — a decisão de liberar é sempre do seu sistema.
        </p>
      </div>

      <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-end gap-3">
          <div>
            <label htmlFor="idade-minima" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Idade mínima da regra</label>
            <input
              id="idade-minima"
              type="number"
              min={0}
              max={120}
              value={idadeMinima}
              onChange={(e) => setIdadeMinima(e.target.value)}
              className="mt-1 w-28 rounded-xl border border-border bg-background px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
        </div>
        <QrCapture label="Câmera / foto do documento do visitante" onPayload={handlePayload} disabled={saving} />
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
          <h2 className="font-bold">Últimos acessos ({checkins.length})</h2>
        </div>
        {loading ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Carregando...</p>
        ) : checkins.length === 0 ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Nenhum acesso registrado ainda.</p>
        ) : (
          <ul className="divide-y divide-border">
            {checkins.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-4 py-3 sm:px-6">
                {c.photoFile ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/v1/foto?nome=${encodeURIComponent(c.photoFile)}`}
                    alt=""
                    className="h-12 w-12 flex-shrink-0 rounded-xl border border-border object-cover"
                  />
                ) : (
                  <span className="text-lg">{c.liberado ? "🟢" : "🔴"}</span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {c.liberado ? "🟢" : "🔴"} {c.nome}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {c.tipoDocumento.toUpperCase()} · {c.documento} · {c.motivo}
                  </p>
                </div>
                <span className="flex-shrink-0 text-xs text-muted-foreground">
                  {new Date(c.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
