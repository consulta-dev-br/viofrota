"use client";

import { useState } from "react";
import QrCapture from "@/components/QrCapture";

/**
 * Demonstração didática: mesma chamada que seu código faria em produção.
 * POST /api/v1/decode/payload { payload_base64 } → JSON do consulta.dev.br.
 */
export default function DemoPage() {
  const [json, setJson] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePayload(payloadBase64: string) {
    setBusy(true);
    setError(null);
    setJson(null);
    try {
      const res = await fetch("/api/v1/decode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload_base64: payloadBase64 }),
      });
      const data = await res.json();
      setJson(JSON.stringify(data, null, 2));
    } catch {
      setError("Falha na chamada da API");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Demo da API</h1>
        <p className="text-sm text-muted-foreground">
          Escaneie qualquer QR Code VIO e veja o JSON exato retornado pela API do consulta.dev.br — é
          assim que seu integrador chamaria em produção.
        </p>
      </div>

      <div className="rounded-2xl border border-border bg-card p-6">
        <QrCapture label="Câmera / foto de um QR Code VIO" onPayload={handlePayload} disabled={busy} />
        {error && <p className="mt-3 text-sm text-destructive">⚠️ {error}</p>}
      </div>

      {json && (
        <div className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold">Resposta JSON</h2>
            <button
              onClick={() => navigator.clipboard.writeText(json)}
              className="rounded-lg border border-border px-3 py-1 text-xs font-semibold hover:bg-muted"
            >
              Copiar
            </button>
          </div>
          <pre className="max-h-96 overflow-auto rounded-xl bg-muted p-4 text-xs leading-relaxed">{json}</pre>
        </div>
      )}
    </div>
  );
}
