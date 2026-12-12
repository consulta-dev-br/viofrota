"use client";

import { useCallback, useEffect, useState } from "react";

interface Expense {
  id: string;
  category: string;
  description: string;
  amountCents: number;
  competence: string;
  status: string;
  allocationsCents?: number[];
}

const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function FinanceiroPage() {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [form, setForm] = useState({ category: "Manutenção", description: "", amountReais: "", competence: new Date().toISOString().slice(0, 7), splitParts: "1", supplier: "" });

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/frota/despesas");
      const data = await res.json();
      if (data.success) setExpenses(data.despesas);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/v1/frota/despesas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: form.category,
        description: form.description,
        amountCents: Math.round(Number(form.amountReais) * 100),
        competence: form.competence,
        supplier: form.supplier || undefined,
        splitParts: Number(form.splitParts) || 1,
      }),
    });
    const data = await res.json();
    setFeedback(data.success ? "✓ Despesa lançada" : `⚠️ ${data.error}`);
    if (data.success) {
      setForm({ ...form, description: "", amountReais: "", supplier: "" });
      await load();
    }
  }

  async function setStatus(id: string, status: string) {
    await fetch("/api/v1/frota/despesas", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    await load();
  }

  const total = expenses.reduce((s, e) => s + e.amountCents, 0);
  const paid = expenses.filter((e) => e.status === "paid").reduce((s, e) => s + e.amountCents, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Financeiro</h1>
        <p className="text-sm text-muted-foreground">Despesas em centavos, por competência. Total: <strong>{brl(total)}</strong> · pago: <strong>{brl(paid)}</strong></p>
      </div>
      {feedback && <p className="rounded-xl bg-muted p-3 text-sm font-medium">{feedback}</p>}

      <form onSubmit={create} className="space-y-3 rounded-2xl border border-border bg-card p-6">
        <div className="grid gap-2 sm:grid-cols-3">
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm">
            {["Combustível", "Manutenção", "Pneus", "Multas", "Seguro", "Licenciamento", "Outros"].map((c) => <option key={c}>{c}</option>)}
          </select>
          <input required placeholder="Descrição" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          <input required type="number" step="0.01" min="0" placeholder="Valor (R$)" value={form.amountReais} onChange={(e) => setForm({ ...form, amountReais: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          <input placeholder="Fornecedor (opcional)" value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Competência<input type="month" required value={form.competence} onChange={(e) => setForm({ ...form, competence: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm normal-case" /></label>
          <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Ratear em (partes)<input type="number" min={1} max={24} value={form.splitParts} onChange={(e) => setForm({ ...form, splitParts: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm normal-case" /></label>
        </div>
        <button type="submit" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-accent-foreground hover:opacity-90">Lançar despesa</button>
      </form>

      <div className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Lançamentos ({expenses.length})</h2></div>
        {loading ? <p className="px-6 py-6 text-sm text-muted-foreground">Carregando...</p> : expenses.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted-foreground">Nenhuma despesa lançada.</p>
        ) : (
          <ul className="divide-y divide-border">
            {expenses.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2 px-6 py-3 text-sm">
                <span className="font-semibold">{e.description}</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold">{e.category} · {e.competence}</span>
                <span className="text-xs text-muted-foreground">{e.allocationsCents && e.allocationsCents.length > 1 ? `rateio: ${e.allocationsCents.map(brl).join(" + ")}` : ""}</span>
                <span className="ml-auto font-bold">{brl(e.amountCents)}</span>
                <select aria-label={`Status de ${e.description}`} value={e.status} onChange={(ev) => void setStatus(e.id, ev.target.value)} className="rounded-lg border border-border bg-background px-2 py-1 text-xs">
                  {["submitted", "approved", "rejected", "paid"].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
