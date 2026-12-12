"use client";

import { useCallback, useEffect, useState } from "react";

interface Item {
  kind: string;
  id: string;
  nome: string;
  documento: string;
  validade: string;
  daysUntil: number;
  level: "overdue" | "critical" | "warning" | "ok";
}

const LEVEL_STYLE: Record<Item["level"], { label: string; cls: string }> = {
  overdue: { label: "VENCIDO", cls: "bg-destructive/15 text-destructive" },
  critical: { label: "CRÍTICO", cls: "bg-destructive/15 text-destructive" },
  warning: { label: "ATENÇÃO", cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400" },
  ok: { label: "OK", cls: "bg-success/15 text-success" },
};

export default function VencimentosPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [dias, setDias] = useState("90");
  const [loading, setLoading] = useState(true);
  const [digestMsg, setDigestMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/alerts/vencimentos?dias=${encodeURIComponent(dias)}`);
      const data = await res.json();
      if (data.success) setItems(data.items);
    } finally {
      setLoading(false);
    }
  }, [dias]);

  useEffect(() => {
    void load();
  }, [load]);

  async function sendDigest() {
    setDigestMsg(null);
    const res = await fetch(`/api/v1/alerts/vencimentos?dias=${encodeURIComponent(dias)}`, { method: "POST" });
    const data = await res.json();
    setDigestMsg(
      data.success
        ? data.sent
          ? `✓ Resumo enviado para ${data.to} (${data.items} itens)`
          : "Nenhum documento na janela — nada enviado"
        : `⚠️ ${data.error}`,
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Vencimentos</h1>
          <p className="text-sm text-muted-foreground">
            CNH/CIN de motoristas vencendo na janela — ordenado do mais urgente.
          </p>
        </div>
        <div className="flex items-end gap-2">
          <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Janela (dias)
            <input
              type="number"
              min={1}
              max={365}
              value={dias}
              onChange={(e) => setDias(e.target.value)}
              className="mt-1 block w-24 rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </label>
          <button onClick={() => void sendDigest()} className="rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-foreground hover:opacity-90">
            Enviar resumo por e-mail
          </button>
        </div>
      </div>

      {digestMsg && <p className="rounded-xl bg-muted p-3 text-sm font-medium">{digestMsg}</p>}

      <div className="rounded-2xl border border-border bg-card">
        {loading ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Carregando...</p>
        ) : items.length === 0 ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Nenhum documento vencendo nesta janela 🎉</p>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-3 px-6 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{item.nome}</p>
                  <p className="text-xs text-muted-foreground">Documento {item.documento} · validade {item.validade}</p>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${LEVEL_STYLE[item.level].cls}`}>
                  {LEVEL_STYLE[item.level].label}
                </span>
                <span className="text-sm font-medium">
                  {item.daysUntil < 0 ? `vencido há ${-item.daysUntil}d` : item.daysUntil === 0 ? "vence hoje" : `em ${item.daysUntil}d`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
