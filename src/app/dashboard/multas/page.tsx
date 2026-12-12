"use client";

import { useCallback, useEffect, useState } from "react";

interface Violation {
  id: string;
  vehicleId: string;
  authority: string;
  amountCents: number;
  status: string;
  deadlinePayment?: string;
}

interface Incident {
  id: string;
  vehicleId: string;
  description: string;
  kind: string;
  status: string;
}

interface Veiculo {
  id: string;
  placa: string;
}

const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function MultasPage() {
  const [violations, setViolations] = useState<Violation[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [veiculos, setVeiculos] = useState<Veiculo[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [vForm, setVForm] = useState({ vehicleId: "", authority: "", amountReais: "", deadlinePayment: "" });
  const [iForm, setIForm] = useState({ vehicleId: "", description: "", kind: "accident" });

  const load = useCallback(async () => {
    try {
      const [vRes, iRes, vehRes] = await Promise.all([
        fetch("/api/v1/frota/multas"),
        fetch("/api/v1/frota/sinistros"),
        fetch("/api/v1/frota/veiculos"),
      ]);
      const [v, i, veh] = await Promise.all([vRes.json(), iRes.json(), vehRes.json()]);
      if (v.success) setViolations(v.multas);
      if (i.success) setIncidents(i.sinistros);
      if (veh.success) setVeiculos(veh.veiculos);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function postJson(url: string, body: unknown, method = "POST") {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return res.json();
  }

  async function createViolation(e: React.FormEvent) {
    e.preventDefault();
    const data = await postJson("/api/v1/frota/multas", {
      vehicleId: vForm.vehicleId || veiculos[0]?.id,
      authority: vForm.authority,
      occurredAt: new Date().toISOString(),
      amountCents: Math.round(Number(vForm.amountReais) * 100),
      deadlinePayment: vForm.deadlinePayment || undefined,
    });
    setFeedback(data.success ? "✓ Multa registrada" : `⚠️ ${data.error}`);
    if (data.success) await load();
  }

  async function createIncident(e: React.FormEvent) {
    e.preventDefault();
    const data = await postJson("/api/v1/frota/sinistros", {
      vehicleId: iForm.vehicleId || veiculos[0]?.id,
      occurredAt: new Date().toISOString(),
      description: iForm.description,
      kind: iForm.kind,
    });
    setFeedback(data.success ? "✓ Sinistro registrado" : `⚠️ ${data.error}`);
    if (data.success) await load();
  }

  async function setStatus(url: string, id: string, status: string) {
    await postJson(url, { id, status }, "PATCH");
    await load();
  }

  const placaOf = (id: string) => veiculos.find((v) => v.id === id)?.placa ?? id.slice(0, 8);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Multas e sinistros</h1>
        <p className="text-sm text-muted-foreground">Infrações com prazos e ocorrências de sinistro com seguradora.</p>
      </div>
      {feedback && <p className="rounded-xl bg-muted p-3 text-sm font-medium">{feedback}</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <form onSubmit={createViolation} className="space-y-3 rounded-2xl border border-border bg-card p-6">
          <h2 className="font-bold">Registrar multa</h2>
          <select required value={vForm.vehicleId} onChange={(e) => setVForm({ ...vForm, vehicleId: e.target.value })} className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm">
            <option value="">Veículo…</option>
            {veiculos.map((v) => <option key={v.id} value={v.id}>{v.placa}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input required placeholder="Órgão (PRF, Detran…)" value={vForm.authority} onChange={(e) => setVForm({ ...vForm, authority: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input required type="number" step="0.01" placeholder="Valor (R$)" value={vForm.amountReais} onChange={(e) => setVForm({ ...vForm, amountReais: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          </div>
          <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">Prazo de pagamento<input type="date" value={vForm.deadlinePayment} onChange={(e) => setVForm({ ...vForm, deadlinePayment: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm normal-case" /></label>
          <button type="submit" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-accent-foreground hover:opacity-90">Registrar multa</button>
        </form>

        <form onSubmit={createIncident} className="space-y-3 rounded-2xl border border-border bg-card p-6">
          <h2 className="font-bold">Registrar sinistro</h2>
          <select required value={iForm.vehicleId} onChange={(e) => setIForm({ ...iForm, vehicleId: e.target.value })} className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm">
            <option value="">Veículo…</option>
            {veiculos.map((v) => <option key={v.id} value={v.id}>{v.placa}</option>)}
          </select>
          <select value={iForm.kind} onChange={(e) => setIForm({ ...iForm, kind: e.target.value })} className="w-full rounded-xl border border-background px-3 py-2.5 text-sm">
            <option value="accident">Acidente</option>
            <option value="theft">Furto/roubo</option>
            <option value="fire">Incêndio</option>
            <option value="other">Outro</option>
          </select>
          <input required placeholder="Descrição" value={iForm.description} onChange={(e) => setIForm({ ...iForm, description: e.target.value })} className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          <button type="submit" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-accent-foreground hover:opacity-90">Registrar sinistro</button>
        </form>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card self-start">
          <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Multas ({violations.length})</h2></div>
          {loading ? <p className="px-6 py-6 text-sm text-muted-foreground">Carregando...</p> : violations.length === 0 ? (
            <p className="px-6 py-6 text-sm text-muted-foreground">Nenhuma multa 🎉</p>
          ) : (
            <ul className="divide-y divide-border">
              {violations.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-2 px-6 py-3 text-sm">
                  <span className="font-bold">{placaOf(v.vehicleId)}</span>
                  <span className="text-muted-foreground">{v.authority} · {brl(v.amountCents)} · {v.status}</span>
                  {v.status !== "paid" && <button onClick={() => void setStatus("/api/v1/frota/multas", v.id, "paid")} className="ml-auto rounded-lg bg-success/15 px-2 py-1 text-xs font-bold text-success">Marcar paga</button>}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-card self-start">
          <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Sinistros ({incidents.length})</h2></div>
          {incidents.length === 0 ? <p className="px-6 py-6 text-sm text-muted-foreground">Nenhum sinistro registrado.</p> : (
            <ul className="divide-y divide-border">
              {incidents.map((inc) => (
                <li key={inc.id} className="flex flex-wrap items-center gap-2 px-6 py-3 text-sm">
                  <span className="font-bold">{placaOf(inc.vehicleId)}</span>
                  <span className="text-muted-foreground">{inc.description} · {inc.kind} · {inc.status}</span>
                  {inc.status !== "closed" && <button onClick={() => void setStatus("/api/v1/frota/sinistros", inc.id, "closed")} className="ml-auto rounded-lg border border-border px-2 py-1 text-xs font-semibold hover:bg-muted">Fechar</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
