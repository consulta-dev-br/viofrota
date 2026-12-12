"use client";

import { useCallback, useEffect, useState } from "react";

interface Occurrence {
  id: string;
  title: string;
  category: string;
  severity: string;
  status: string;
  dueAt?: string;
}

interface Reservation {
  id: string;
  vehicleId: string;
  startAt: string;
  endAt: string;
  status: string;
}

interface WorkOrder {
  id: string;
  title: string;
  status: string;
  vehicleId: string;
}

interface Veiculo {
  id: string;
  placa: string;
}

export default function OperacoesPage() {
  const [occs, setOccs] = useState<Occurrence[]>([]);
  const [reservas, setReservas] = useState<Reservation[]>([]);
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [veiculos, setVeiculos] = useState<Veiculo[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [occForm, setOccForm] = useState({ title: "", category: "Manutenção", severity: "medium" });
  const [resForm, setResForm] = useState({ vehicleId: "", startAt: "", endAt: "" });
  const [evidence, setEvidence] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const [oRes, rRes, mRes, vRes] = await Promise.all([
        fetch("/api/v1/frota/ocorrencias"),
        fetch("/api/v1/frota/reservas"),
        fetch("/api/v1/frota/manutencao"),
        fetch("/api/v1/frota/veiculos"),
      ]);
      const [o, r, m, v] = await Promise.all([oRes.json(), rRes.json(), mRes.json(), vRes.json()]);
      if (o.success) setOccs(o.ocorrencias);
      if (r.success) setReservas(r.reservas);
      if (m.success) setOrders(m.workOrders);
      if (v.success) setVeiculos(v.veiculos);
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

  async function createOcc(e: React.FormEvent) {
    e.preventDefault();
    const data = await postJson("/api/v1/frota/ocorrencias", occForm);
    setFeedback(data.success ? "✓ Ocorrência aberta" : `⚠️ ${data.error}`);
    if (data.success) { setOccForm({ title: "", category: "Manutenção", severity: "medium" }); await load(); }
  }

  async function moveOcc(id: string, status: string) {
    const data = await postJson("/api/v1/frota/ocorrencias", { id, status, evidence: evidence[id] || undefined }, "PATCH");
    setFeedback(data.success ? "✓ Ocorrência atualizada" : `⚠️ ${data.error}`);
    if (data.success) await load();
  }

  async function createRes(e: React.FormEvent) {
    e.preventDefault();
    const data = await postJson("/api/v1/frota/reservas", {
      vehicleId: resForm.vehicleId || veiculos[0]?.id,
      startAt: new Date(resForm.startAt).toISOString(),
      endAt: new Date(resForm.endAt).toISOString(),
    });
    setFeedback(data.success ? "✓ Reserva solicitada" : `⚠️ ${data.error}`);
    if (data.success) await load();
  }

  async function decideRes(id: string, status: string) {
    const data = await postJson("/api/v1/frota/reservas", { id, status }, "PATCH");
    setFeedback(data.success ? "✓ Reserva atualizada" : `⚠️ ${data.error}`);
    if (data.success) await load();
  }

  async function createOrder(vehicleId: string, title: string) {
    const data = await postJson("/api/v1/frota/manutencao", { kind: "work_order", workOrder: { vehicleId, title } });
    setFeedback(data.success ? "✓ OS aberta" : `⚠️ ${data.error}`);
    if (data.success) await load();
  }

  async function completeOrder(id: string) {
    const data = await postJson("/api/v1/frota/manutencao", { id, status: "completed" }, "PATCH");
    setFeedback(data.success ? "✓ OS concluída" : `⚠️ ${data.error}`);
    if (data.success) await load();
  }

  const placaOf = (id: string) => veiculos.find((v) => v.id === id)?.placa ?? id.slice(0, 8);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Operações</h1>
        <p className="text-sm text-muted-foreground">Central de ocorrências, reservas de veículos e ordens de serviço.</p>
      </div>
      {feedback && <p className="rounded-xl bg-muted p-3 text-sm font-medium">{feedback}</p>}

      <form onSubmit={createOcc} className="flex flex-wrap gap-2 rounded-2xl border border-border bg-card p-4">
        <input required placeholder="Título da ocorrência" value={occForm.title} onChange={(e) => setOccForm({ ...occForm, title: e.target.value })} className="min-w-52 flex-1 rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
        <select value={occForm.category} onChange={(e) => setOccForm({ ...occForm, category: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm">
          {["Manutenção", "Combustível", "Documentação", "Operação", "Segurança"].map((c) => <option key={c}>{c}</option>)}
        </select>
        <select value={occForm.severity} onChange={(e) => setOccForm({ ...occForm, severity: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm">
          {["low", "medium", "high", "critical"].map((s) => <option key={s}>{s}</option>)}
        </select>
        <button type="submit" className="rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-foreground hover:opacity-90">Abrir ocorrência</button>
      </form>

      <div className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Ocorrências ({occs.length})</h2></div>
        {loading ? <p className="px-6 py-6 text-sm text-muted-foreground">Carregando...</p> : occs.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted-foreground">Nenhuma ocorrência aberta 🎉</p>
        ) : (
          <ul className="divide-y divide-border">
            {occs.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-2 px-6 py-3 text-sm">
                <span className="font-semibold">{o.title}</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold">{o.severity}</span>
                <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-bold text-accent">{o.status}</span>
                <input placeholder="Evidência p/ resolver" value={evidence[o.id] ?? ""} onChange={(e) => setEvidence({ ...evidence, [o.id]: e.target.value })} className="min-w-40 flex-1 rounded-lg border border-border bg-background px-2 py-1.5 text-xs" />
                {o.status === "open" && <button onClick={() => void moveOcc(o.id, "in_progress")} className="rounded-lg border border-border px-2 py-1 text-xs font-semibold hover:bg-muted">Assumir</button>}
                {o.status === "in_progress" && <button onClick={() => void moveOcc(o.id, "waiting_evidence")} className="rounded-lg border border-border px-2 py-1 text-xs font-semibold hover:bg-muted">Aguardar evidência</button>}
                {["in_progress", "waiting_evidence", "open"].includes(o.status) && <button onClick={() => void moveOcc(o.id, "resolved")} className="rounded-lg bg-success/15 px-2 py-1 text-xs font-bold text-success">Resolver</button>}
                {o.status === "resolved" && <button onClick={() => void moveOcc(o.id, "reopened")} className="rounded-lg border border-border px-2 py-1 text-xs font-semibold hover:bg-muted">Reabrir</button>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <form onSubmit={createRes} className="space-y-3 rounded-2xl border border-border bg-card p-4">
            <h2 className="font-bold">Reservar veículo</h2>
            <select required value={resForm.vehicleId} onChange={(e) => setResForm({ ...resForm, vehicleId: e.target.value })} className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm">
              <option value="">Veículo…</option>
              {veiculos.map((v) => <option key={v.id} value={v.id}>{v.placa}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Início<input type="datetime-local" required value={resForm.startAt} onChange={(e) => setResForm({ ...resForm, startAt: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm normal-case" /></label>
              <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Fim<input type="datetime-local" required value={resForm.endAt} onChange={(e) => setResForm({ ...resForm, endAt: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm normal-case" /></label>
            </div>
            <button type="submit" className="rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-foreground hover:opacity-90">Solicitar reserva</button>
          </form>
          <div className="rounded-2xl border border-border bg-card">
            <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Reservas ({reservas.length})</h2></div>
            {reservas.length === 0 ? <p className="px-6 py-6 text-sm text-muted-foreground">Nenhuma reserva.</p> : (
              <ul className="divide-y divide-border">
                {reservas.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 px-6 py-3 text-sm">
                    <span className="font-bold">{placaOf(r.vehicleId)}</span>
                    <span className="text-xs text-muted-foreground">{new Date(r.startAt).toLocaleString("pt-BR")} → {new Date(r.endAt).toLocaleString("pt-BR")} · {r.status}</span>
                    {r.status === "requested" && <button onClick={() => void decideRes(r.id, "approved")} className="ml-auto rounded-lg bg-success/15 px-2 py-1 text-xs font-bold text-success">Aprovar</button>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card self-start">
          <div className="flex items-center justify-between border-b border-border px-6 py-4">
            <h2 className="font-bold">Ordens de serviço ({orders.length})</h2>
            <button onClick={() => veiculos[0] && void createOrder(veiculos[0].id, "Revisão programada")} className="rounded-lg border border-border px-3 py-1.5 text-xs font-bold hover:bg-muted">+ OS p/ 1º veículo</button>
          </div>
          {orders.length === 0 ? <p className="px-6 py-6 text-sm text-muted-foreground">Nenhuma OS aberta.</p> : (
            <ul className="divide-y divide-border">
              {orders.map((o) => (
                <li key={o.id} className="flex items-center gap-2 px-6 py-3 text-sm">
                  <span className="font-semibold">{o.title}</span>
                  <span className="text-xs text-muted-foreground">{placaOf(o.vehicleId)} · {o.status}</span>
                  {o.status !== "completed" && o.status !== "cancelled" && <button onClick={() => void completeOrder(o.id)} className="ml-auto rounded-lg bg-success/15 px-2 py-1 text-xs font-bold text-success">Concluir</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
