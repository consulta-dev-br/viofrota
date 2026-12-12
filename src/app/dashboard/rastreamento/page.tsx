"use client";

import { useCallback, useEffect, useState } from "react";

interface Position {
  id: string;
  vehicleId: string;
  lat: number;
  lng: number;
  speedKmh?: number | null;
  ignition?: boolean | null;
  occurredAt: string;
  staleMinutes: number;
}

interface Message {
  id: string;
  fromNumber: string;
  direction: string;
  text: string;
  status: string;
  createdAt: string;
}

interface Veiculo {
  id: string;
  placa: string;
}

export default function RastreamentoPage() {
  const [positions, setPositions] = useState<Position[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [veiculos, setVeiculos] = useState<Veiculo[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [tRes, wRes, vRes] = await Promise.all([
        fetch("/api/v1/telemetry"),
        fetch("/api/v1/whatsapp/messages"),
        fetch("/api/v1/frota/veiculos"),
      ]);
      const [t, w, v] = await Promise.all([tRes.json(), wRes.json(), vRes.json()]);
      if (t.success) setPositions(t.latest);
      if (w.success) setMessages(w.mensagens);
      if (v.success) setVeiculos(v.veiculos);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const placaOf = (id: string) => veiculos.find((v) => v.id === id)?.placa ?? id.slice(0, 8);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Rastreamento e WhatsApp</h1>
        <p className="text-sm text-muted-foreground">Última posição por veículo (adapter de telemetria) e conversa de abastecimento (sandbox).</p>
      </div>

      <div className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Posições ({positions.length})</h2></div>
        {loading ? <p className="px-6 py-6 text-sm text-muted-foreground">Carregando...</p> : positions.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted-foreground">Nenhum evento de telemetria recebido. Envie via <code className="font-mono text-xs">POST /api/v1/telemetry</code> (escopo telemetria:write).</p>
        ) : (
          <ul className="divide-y divide-border">
            {positions.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 px-6 py-3 text-sm">
                <span className="font-bold tracking-widest">{placaOf(p.vehicleId)}</span>
                <span className="text-muted-foreground">
                  {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                  {p.speedKmh != null ? ` · ${p.speedKmh} km/h` : ""}
                  {p.ignition ? " · ignição ligada" : ""}
                </span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${p.staleMinutes > 30 ? "bg-destructive/15 text-destructive" : "bg-success/15 text-success"}`}>
                  {p.staleMinutes} min
                </span>
                <a href={`https://maps.google.com/?q=${p.lat},${p.lng}`} target="_blank" rel="noopener noreferrer" className="ml-auto text-xs font-bold text-accent hover:underline">
                  Abrir no mapa
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-6 py-4"><h2 className="font-bold">WhatsApp (sandbox)</h2></div>
        {messages.length === 0 ? <p className="px-6 py-6 text-sm text-muted-foreground">Nenhuma mensagem. O webhook fica em <code className="font-mono text-xs">POST /api/v1/whatsapp/webhook</code>.</p> : (
          <ul className="divide-y divide-border">
            {messages.map((m) => (
              <li key={m.id} className="px-6 py-3 text-sm">
                <span className={`mr-2 rounded-full px-2 py-0.5 text-[11px] font-bold ${m.direction === "in" ? "bg-accent/10 text-accent" : "bg-success/15 text-success"}`}>{m.direction === "in" ? "MOTORISTA" : "BOT"}</span>
                <span className="text-muted-foreground">{m.fromNumber} · {new Date(m.createdAt).toLocaleString("pt-BR")}</span>
                <p className="mt-1">{m.text}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
