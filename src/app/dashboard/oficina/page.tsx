"use client";

import { useCallback, useEffect, useState } from "react";

interface Tire {
  id: string;
  serial: string;
  brand?: string;
  status: string;
  treadDepthMm?: number | null;
  vehicleId?: string;
}

interface Item {
  id: string;
  name: string;
  sku: string;
  quantity: number;
  minQuantity: number;
}

interface Veiculo {
  id: string;
  placa: string;
}

export default function OficinaPage() {
  const [tires, setTires] = useState<Tire[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [veiculos, setVeiculos] = useState<Veiculo[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [tireForm, setTireForm] = useState({ serial: "", brand: "", vehicleId: "", treadDepthMm: "" });
  const [itemForm, setItemForm] = useState({ name: "", sku: "", initialQuantity: "0", minQuantity: "0" });

  const load = useCallback(async () => {
    try {
      const [tRes, eRes, vRes] = await Promise.all([
        fetch("/api/v1/frota/pneus"),
        fetch("/api/v1/frota/estoque"),
        fetch("/api/v1/frota/veiculos"),
      ]);
      const [t, e, v] = await Promise.all([tRes.json(), eRes.json(), vRes.json()]);
      if (t.success) setTires(t.pneus);
      if (e.success) setItems(e.itens);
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

  async function createTire(e: React.FormEvent) {
    e.preventDefault();
    const data = await postJson("/api/v1/frota/pneus", {
      serial: tireForm.serial,
      brand: tireForm.brand || undefined,
      vehicleId: tireForm.vehicleId || undefined,
      status: tireForm.vehicleId ? "mounted" : "spare",
      treadDepthMm: tireForm.treadDepthMm ? Number(tireForm.treadDepthMm) : null,
      mountedAtKm: 0,
    });
    setFeedback(data.success ? "✓ Pneu cadastrado" : `⚠️ ${data.error}`);
    if (data.success) { setTireForm({ serial: "", brand: "", vehicleId: "", treadDepthMm: "" }); await load(); }
  }

  async function createItem(e: React.FormEvent) {
    e.preventDefault();
    const data = await postJson("/api/v1/frota/estoque", {
      name: itemForm.name,
      sku: itemForm.sku,
      initialQuantity: Number(itemForm.initialQuantity),
      minQuantity: Number(itemForm.minQuantity),
    });
    setFeedback(data.success ? "✓ Item cadastrado" : `⚠️ ${data.error}`);
    if (data.success) { setItemForm({ name: "", sku: "", initialQuantity: "0", minQuantity: "0" }); await load(); }
  }

  async function move(itemId: string, type: "in" | "out") {
    const data = await postJson("/api/v1/frota/estoque", { itemId, type, quantity: 1 }, "PUT");
    setFeedback(data.success ? "✓ Movimentação registrada" : `⚠️ ${data.error}`);
    if (data.success) await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Oficina e estoque</h1>
        <p className="text-sm text-muted-foreground">Pneus montados/reserva e almoxarifado com saldo derivado de movimentos.</p>
      </div>
      {feedback && <p className="rounded-xl bg-muted p-3 text-sm font-medium">{feedback}</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <form onSubmit={createTire} className="space-y-3 rounded-2xl border border-border bg-card p-6">
          <h2 className="font-bold">Cadastrar pneu</h2>
          <div className="grid grid-cols-2 gap-2">
            <input required placeholder="Nº de fogo/série" value={tireForm.serial} onChange={(e) => setTireForm({ ...tireForm, serial: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input placeholder="Marca" value={tireForm.brand} onChange={(e) => setTireForm({ ...tireForm, brand: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <select value={tireForm.vehicleId} onChange={(e) => setTireForm({ ...tireForm, vehicleId: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm">
              <option value="">Reserva (sem veículo)</option>
              {veiculos.map((v) => <option key={v.id} value={v.id}>{v.placa}</option>)}
            </select>
            <input type="number" step="0.1" placeholder="Sulco (mm)" value={tireForm.treadDepthMm} onChange={(e) => setTireForm({ ...tireForm, treadDepthMm: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          </div>
          <button type="submit" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-accent-foreground hover:opacity-90">Cadastrar pneu</button>
        </form>

        <form onSubmit={createItem} className="space-y-3 rounded-2xl border border-border bg-card p-6">
          <h2 className="font-bold">Cadastrar item de estoque</h2>
          <div className="grid grid-cols-2 gap-2">
            <input required placeholder="Nome (filtro de óleo)" value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input required placeholder="SKU" value={itemForm.sku} onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Qtd inicial<input type="number" min={0} value={itemForm.initialQuantity} onChange={(e) => setItemForm({ ...itemForm, initialQuantity: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm normal-case" /></label>
            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Mínimo<input type="number" min={0} value={itemForm.minQuantity} onChange={(e) => setItemForm({ ...itemForm, minQuantity: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm normal-case" /></label>
          </div>
          <button type="submit" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-accent-foreground hover:opacity-90">Cadastrar item</button>
        </form>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card self-start">
          <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Pneus ({tires.length})</h2></div>
          {loading ? <p className="px-6 py-6 text-sm text-muted-foreground">Carregando...</p> : tires.length === 0 ? (
            <p className="px-6 py-6 text-sm text-muted-foreground">Nenhum pneu cadastrado.</p>
          ) : (
            <ul className="divide-y divide-border">
              {tires.map((t) => (
                <li key={t.id} className="flex items-center gap-2 px-6 py-3 text-sm">
                  <span className="font-mono font-bold">{t.serial}</span>
                  <span className="text-muted-foreground">{t.brand ?? ""} · {t.status}{t.treadDepthMm != null ? ` · sulco ${t.treadDepthMm}mm` : ""}</span>
                  {t.treadDepthMm != null && t.treadDepthMm <= 2.5 && <span className="ml-auto rounded-full bg-destructive/15 px-2 py-0.5 text-[11px] font-bold text-destructive">SULCO BAIXO</span>}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-card self-start">
          <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Estoque ({items.length})</h2></div>
          {items.length === 0 ? <p className="px-6 py-6 text-sm text-muted-foreground">Nenhum item cadastrado.</p> : (
            <ul className="divide-y divide-border">
              {items.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-2 px-6 py-3 text-sm">
                  <span className="font-semibold">{i.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{i.sku}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${i.quantity < i.minQuantity ? "bg-destructive/15 text-destructive" : "bg-success/15 text-success"}`}>{i.quantity} un (mín {i.minQuantity})</span>
                  <span className="ml-auto flex gap-1">
                    <button onClick={() => void move(i.id, "in")} className="rounded-lg border border-border px-2 py-1 text-xs font-bold hover:bg-muted">+1 entrada</button>
                    <button onClick={() => void move(i.id, "out")} className="rounded-lg border border-border px-2 py-1 text-xs font-bold hover:bg-muted">−1 saída</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
