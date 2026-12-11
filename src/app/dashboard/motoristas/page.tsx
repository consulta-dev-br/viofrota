"use client";

import { useCallback, useEffect, useState } from "react";
import QrCapture from "@/components/QrCapture";

interface Motorista {
  id: string;
  nome: string;
  cpf: string;
  dataNascimento: string;
  documento: string;
  tipoDocumento: string;
  categoria?: string;
  validade?: string;
  photoFile?: string;
  createdAt: string;
}

export default function MotoristasPage() {
  const [motoristas, setMotoristas] = useState<Motorista[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "erro"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/motoristas");
      const data = await res.json();
      if (data.success) setMotoristas(data.motoristas);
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
      const res = await fetch("/api/v1/motoristas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload_base64: payloadBase64 }),
      });
      const data = await res.json();
      if (data.success) {
        setFeedback({ type: "ok", text: `✓ ${data.motorista.nome} cadastrado(a) com sucesso` });
        await load();
      } else {
        const problemas = Array.isArray(data.problemas) ? data.problemas.join(" · ") : "";
        setFeedback({ type: "erro", text: `⚠️ ${data.error}${problemas ? ` — ${problemas}` : ""}` });
      }
    } catch {
      setFeedback({ type: "erro", text: "⚠️ Erro de conexão ao cadastrar" });
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    await fetch(`/api/v1/motoristas?id=${id}`, { method: "DELETE" });
    await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Motoristas (CNH/CIN)</h1>
        <p className="text-sm text-muted-foreground">
          Escaneie o QR Code da CNH ou CIN: os dados são lidos, validados (idade, CPF, vencimento) e salvos no cadastro.
        </p>
      </div>

      <div className="rounded-2xl border border-border bg-card p-6">
        <QrCapture label="Câmera / foto da CNH ou CIN" onPayload={handlePayload} disabled={saving} />
        {feedback && (
          <p
            className={`mt-3 rounded-xl p-3 text-sm font-medium ${
              feedback.type === "ok" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-6 py-4">
          <h2 className="font-bold">Cadastrados ({motoristas.length})</h2>
        </div>
        {loading ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Carregando...</p>
        ) : motoristas.length === 0 ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Nenhum motorista ainda. Escaneie o primeiro QR Code acima.</p>
        ) : (
          <ul className="divide-y divide-border">
            {motoristas.map((m) => (
              <li key={m.id} className="flex items-center gap-4 px-4 py-4 sm:px-6">
                {m.photoFile ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/v1/foto?nome=${encodeURIComponent(m.photoFile)}`}
                    alt={`Foto de ${m.nome}`}
                    className="h-14 w-14 flex-shrink-0 rounded-xl border border-border object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-xl border border-border bg-muted text-xl">
                    👤
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{m.nome}</p>
                  <p className="text-xs text-muted-foreground">
                    {m.tipoDocumento.toUpperCase()} · {m.documento} · CPF {m.cpf}
                    {m.validade ? ` · val. ${m.validade}` : ""}
                  </p>
                </div>
                <button
                  onClick={() => remove(m.id)}
                  className="flex-shrink-0 text-xs font-semibold text-destructive hover:underline"
                >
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
