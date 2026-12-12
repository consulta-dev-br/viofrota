"use client";

import { useCallback, useEffect, useState } from "react";

interface Subscription {
  id: string;
  plan: string;
  periodStart: string;
  periodEnd: string;
  activeVehicles: number;
  pricePerVehicleCents: number;
  amountCents: number;
  status: string;
}

interface Summary {
  chargedCents: number;
  paidCents: number;
  creditsCents: number;
  balanceCents: number;
}

const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function FaturamentoPage() {
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/billing");
      const data = await res.json();
      if (data.success) {
        setSubscriptions(data.subscriptions);
        setSummary(data.summary);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/v1/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ period }),
    });
    const data = await res.json();
    setFeedback(data.success ? (data.idempotent ? "Fatura do período já existia (idempotente)" : "✓ Fatura gerada") : `⚠️ ${data.error}`);
    if (data.success) await load();
  }

  async function pay(sub: Subscription) {
    const ref = window.prompt("Código externo do pagamento (ex.: Pix id):");
    if (!ref) return;
    const res = await fetch("/api/v1/billing/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscriptionId: sub.id, amountCents: sub.amountCents, externalRef: ref }),
    });
    const data = await res.json();
    setFeedback(data.success ? "✓ Pagamento registrado" : `⚠️ ${data.error}`);
    if (data.success) await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Faturamento</h1>
        <p className="text-sm text-muted-foreground">
          Assinatura mensal por veículo ativo. Ledger auditável em centavos; o viofrota não cobra em
          gateway — registra a baixa informada pelo financeiro.
        </p>
      </div>
      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Cobrado", brl(summary.chargedCents)],
            ["Pago", brl(summary.paidCents)],
            ["Créditos", brl(summary.creditsCents)],
            ["Saldo", brl(summary.balanceCents)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-border bg-card p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
              <p className="mt-1 text-lg font-extrabold">{value}</p>
            </div>
          ))}
        </div>
      )}
      {feedback && <p className="rounded-xl bg-muted p-3 text-sm font-medium">{feedback}</p>}

      <form onSubmit={generate} className="flex flex-wrap items-end gap-2 rounded-2xl border border-border bg-card p-4">
        <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Período
          <input type="month" required value={period} onChange={(e) => setPeriod(e.target.value)} className="mt-1 block rounded-xl border border-border bg-background px-3 py-2 text-sm normal-case" />
        </label>
        <button type="submit" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-accent-foreground hover:opacity-90">Gerar fatura</button>
      </form>

      <div className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Faturas ({subscriptions.length})</h2></div>
        {loading ? <p className="px-6 py-6 text-sm text-muted-foreground">Carregando...</p> : subscriptions.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted-foreground">Nenhuma fatura ainda. Gere a do período atual acima.</p>
        ) : (
          <ul className="divide-y divide-border">
            {subscriptions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2 px-6 py-3 text-sm">
                <span className="font-semibold">{s.periodStart.slice(0, 7)}</span>
                <span className="text-muted-foreground">{s.activeVehicles} veículos × {brl(s.pricePerVehicleCents)}</span>
                <span className="font-bold">{brl(s.amountCents)}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${s.status === "paid" ? "bg-success/15 text-success" : "bg-amber-500/15 text-amber-600 dark:text-amber-400"}`}>{s.status}</span>
                {s.status !== "paid" && <button onClick={() => void pay(s)} className="ml-auto rounded-lg bg-success/15 px-3 py-1.5 text-xs font-bold text-success">Registrar pagamento</button>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
