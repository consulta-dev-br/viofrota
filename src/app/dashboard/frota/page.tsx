"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock, Car, ClipboardList, Fuel, Gauge, Wrench, type LucideIcon } from "lucide-react";

interface Veiculo {
  id: string;
  placa: string;
  marcaModelo: string;
  status?: string;
  odometerKm?: number;
  tankCapacityL?: number | null;
  proprietario: string;
  recallStatus?: string;
  recallMatches?: number;
}

interface FuelEntry {
  id: string;
  vehicleId: string;
  liters: number;
  totalCents: number;
  fullTank: boolean;
  odometerKm: number;
  occurredAt: string;
}

interface Summary {
  vehicles: number;
  drivers: number;
  fuelSpendCents: number;
  costPerKmCents: number | null;
  openOccurrences: number;
  expiringDocuments: number;
  maintenanceDue: number;
}

const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function FrotaPage() {
  const [veiculos, setVeiculos] = useState<Veiculo[]>([]);
  const [fuel, setFuel] = useState<FuelEntry[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [vForm, setVForm] = useState({ placa: "", renavam: "", marcaModelo: "", proprietario: "", tankCapacityL: "", odometerKm: "" });
  const [addr, setAddr] = useState({ cep: "", street: "", neighborhood: "", city: "", state: "", cnpj: "" });
  const [looking, setLooking] = useState<"" | "cep" | "cnpj">("");
  const [fForm, setFForm] = useState({ vehicleId: "", liters: "", totalReais: "", odometerKm: "", fullTank: true, externalId: "" });

  const load = useCallback(async () => {
    try {
      const [vRes, fRes, rRes] = await Promise.all([
        fetch("/api/v1/frota/veiculos"),
        fetch("/api/v1/frota/abastecimentos"),
        fetch("/api/v1/reports/fleet?dias=30"),
      ]);
      const [vData, fData, rData] = await Promise.all([vRes.json(), fRes.json(), rRes.json()]);
      if (vData.success) setVeiculos(vData.veiculos);
      if (fData.success) setFuel(fData.abastecimentos.slice(0, 15));
      if (rData.success) setSummary(rData.summary);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createVehicle(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/v1/frota/veiculos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        placa: vForm.placa.toUpperCase(),
        renavam: vForm.renavam,
        marcaModelo: vForm.marcaModelo,
        proprietario: vForm.proprietario,
        tankCapacityL: vForm.tankCapacityL ? Number(vForm.tankCapacityL) : null,
        odometerKm: vForm.odometerKm ? Number(vForm.odometerKm) : undefined,
        cep: addr.cep || undefined,
        street: addr.street || undefined,
        neighborhood: addr.neighborhood || undefined,
        city: addr.city || undefined,
        state: addr.state || undefined,
      }),
    });
    const data = await res.json();
    setFeedback(data.success ? "✓ Veículo cadastrado" : `⚠️ ${data.error}`);
    if (data.success) {
      setVForm({ placa: "", renavam: "", marcaModelo: "", proprietario: "", tankCapacityL: "", odometerKm: "" });
      setAddr({ cep: "", street: "", neighborhood: "", city: "", state: "", cnpj: "" });
      await load();
    }
  }

  async function buscarCep() {
    const digits = addr.cep.replace(/\D/g, "");
    if (digits.length !== 8) { setFeedback("⚠️ Informe um CEP com 8 dígitos"); return; }
    setLooking("cep");
    try {
      const res = await fetch(`/api/v1/external-lookups/cep/${digits}`);
      const data = await res.json();
      if (data.success) {
        setAddr((a) => ({ ...a, street: data.endereco.street || a.street, neighborhood: data.endereco.neighborhood || a.neighborhood, city: data.endereco.city || a.city, state: data.endereco.state || a.state }));
        setFeedback(`✓ Endereço ViaCEP: ${data.endereco.city}/${data.endereco.state} — revise antes de salvar`);
      } else setFeedback(`⚠️ ${data.error}`);
    } finally { setLooking(""); }
  }

  async function buscarCnpj() {
    const digits = addr.cnpj.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (digits.length !== 14) { setFeedback("⚠️ Informe um CNPJ com 14 caracteres"); return; }
    setLooking("cnpj");
    try {
      const res = await fetch(`/api/v1/external-lookups/cnpj/${digits}`);
      const data = await res.json();
      if (data.success) {
        const c = data.empresa;
        setVForm((v) => ({ ...v, proprietario: v.proprietario.trim() ? v.proprietario : (c.legalName ?? "") }));
        setAddr((a) => ({
          ...a,
          cep: a.cep || (c.addressZipCode ?? ""),
          street: a.street || (c.addressStreet ?? ""),
          neighborhood: a.neighborhood || (c.addressDistrict ?? ""),
          city: a.city || (c.addressCity ?? ""),
          state: a.state || (c.addressState ?? ""),
        }));
        setFeedback(`✓ CNPJ (${c.source.provider}): ${c.legalName ?? c.tradeName ?? ""} — revise antes de salvar`);
      } else setFeedback(`⚠️ ${data.error}`);
    } finally { setLooking(""); }
  }

  async function createFuel(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/v1/frota/abastecimentos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vehicleId: fForm.vehicleId || veiculos[0]?.id,
        liters: Number(fForm.liters),
        totalCents: Math.round(Number(fForm.totalReais) * 100),
        odometerKm: Number(fForm.odometerKm),
        fullTank: fForm.fullTank,
        externalId: fForm.externalId || undefined,
      }),
    });
    const data = await res.json();
    if (data.success) {
      setFeedback(
        `✓ Abastecimento registrado — ${brl(data.abastecimento.totalCents)}${data.idempotent ? " (duplicado ignorado)" : ""}${data.overTank ? " ⚠️ acima da capacidade do tanque" : ""}`,
      );
      await load();
    } else {
      setFeedback(`⚠️ ${data.error}`);
    }
  }

  const placaOf = (id: string) => veiculos.find((v) => v.id === id)?.placa ?? id.slice(0, 8);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Frota</h1>
        <p className="text-sm text-muted-foreground">Veículos da organização, abastecimentos e custo por km.</p>
      </div>

      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {(
            [
              [Car, "Veículos", String(summary.vehicles)],
              [Fuel, "Combustível (30d)", brl(summary.fuelSpendCents)],
              [Gauge, "Custo/km", summary.costPerKmCents === null ? "—" : brl(summary.costPerKmCents)],
              [ClipboardList, "Ocorrências abertas", String(summary.openOccurrences)],
              [CalendarClock, "Docs a vencer", String(summary.expiringDocuments)],
              [Wrench, "Manutenções devidas", String(summary.maintenanceDue)],
            ] as Array<[LucideIcon, string, string]>
          ).map(([Icon, label, value]) => (
            <div key={label} className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
                <Icon className="h-4 w-4 text-accent" aria-hidden />
              </div>
              <p className="mt-1 text-lg font-extrabold">{value}</p>
            </div>
          ))}
        </div>
      )}

      {feedback && <p className="rounded-xl bg-muted p-3 text-sm font-medium">{feedback}</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <form onSubmit={createVehicle} className="space-y-3 rounded-2xl border border-border bg-card p-6">
          <h2 className="font-bold">Cadastrar veículo</h2>
          <div className="grid grid-cols-2 gap-2">
            <input required placeholder="Placa ABC1D23" value={vForm.placa} onChange={(e) => setVForm({ ...vForm, placa: e.target.value.toUpperCase() })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-accent" />
            <input required placeholder="Renavam" value={vForm.renavam} onChange={(e) => setVForm({ ...vForm, renavam: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input required placeholder="Marca/modelo" value={vForm.marcaModelo} onChange={(e) => setVForm({ ...vForm, marcaModelo: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input required placeholder="Proprietário" value={vForm.proprietario} onChange={(e) => setVForm({ ...vForm, proprietario: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input type="number" placeholder="Tanque (L)" value={vForm.tankCapacityL} onChange={(e) => setVForm({ ...vForm, tankCapacityL: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input type="number" placeholder="Hodômetro (km)" value={vForm.odometerKm} onChange={(e) => setVForm({ ...vForm, odometerKm: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">CEP
              <input placeholder="00000-000" value={addr.cep} onChange={(e) => setAddr({ ...addr, cep: e.target.value })} onBlur={() => { if (addr.cep.replace(/\D/g, "").length === 8) void buscarCep(); }} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm normal-case focus:outline-none focus:ring-2 focus:ring-accent" />
            </label>
            <button type="button" onClick={() => void buscarCep()} disabled={looking === "cep"} className="self-end rounded-xl border border-border px-4 py-2.5 text-sm font-bold hover:bg-muted disabled:opacity-50">{looking === "cep" ? "..." : "Buscar CEP"}</button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="Logradouro" value={addr.street} onChange={(e) => setAddr({ ...addr, street: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input placeholder="Bairro" value={addr.neighborhood} onChange={(e) => setAddr({ ...addr, neighborhood: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input placeholder="Cidade" value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input placeholder="UF" maxLength={2} value={addr.state} onChange={(e) => setAddr({ ...addr, state: e.target.value.toUpperCase() })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-accent" />
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">CNPJ do proprietário
              <input placeholder="00.000.000/0001-00" value={addr.cnpj} onChange={(e) => setAddr({ ...addr, cnpj: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm normal-case focus:outline-none focus:ring-2 focus:ring-accent" />
            </label>
            <button type="button" onClick={() => void buscarCnpj()} disabled={looking === "cnpj"} className="self-end rounded-xl border border-border px-4 py-2.5 text-sm font-bold hover:bg-muted disabled:opacity-50">{looking === "cnpj" ? "..." : "Buscar CNPJ"}</button>
          </div>
          <button type="submit" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-accent-foreground hover:opacity-90">Cadastrar</button>
        </form>

        <form onSubmit={createFuel} className="space-y-3 rounded-2xl border border-border bg-card p-6">
          <h2 className="font-bold">Registrar abastecimento</h2>
          <select required value={fForm.vehicleId} onChange={(e) => setFForm({ ...fForm, vehicleId: e.target.value })} className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent">
            <option value="">Veículo…</option>
            {veiculos.map((v) => (
              <option key={v.id} value={v.id}>{v.placa} — {v.marcaModelo}</option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input required type="number" step="0.001" placeholder="Litros" value={fForm.liters} onChange={(e) => setFForm({ ...fForm, liters: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input required type="number" step="0.01" min="0" placeholder="Total (R$)" value={fForm.totalReais} onChange={(e) => setFForm({ ...fForm, totalReais: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input required type="number" placeholder="Hodômetro (km)" value={fForm.odometerKm} onChange={(e) => setFForm({ ...fForm, odometerKm: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <input placeholder="ID externo (NF-e, opcional)" value={fForm.externalId} onChange={(e) => setFForm({ ...fForm, externalId: e.target.value })} className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fForm.fullTank} onChange={(e) => setFForm({ ...fForm, fullTank: e.target.checked })} /> Tanque cheio</label>
          <button type="submit" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-accent-foreground hover:opacity-90">Registrar</button>
        </form>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card">
          <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Veículos ({veiculos.length})</h2></div>
          {loading ? <p className="px-6 py-6 text-sm text-muted-foreground">Carregando...</p> : veiculos.length === 0 ? (
            <p className="px-6 py-6 text-sm text-muted-foreground">Nenhum veículo ainda.</p>
          ) : (
            <ul className="divide-y divide-border">
              {veiculos.map((v) => (
                <li key={v.id} className="px-6 py-3 text-sm">
                  <span className="font-bold tracking-widest">{v.placa}</span>{" "}
                  <span className="text-muted-foreground">{v.marcaModelo} · {v.status ?? "available"} · {v.odometerKm ?? 0} km{v.tankCapacityL ? ` · tanque ${v.tankCapacityL}L` : ""}</span>
                  {v.recallStatus && (
                    <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold ${v.recallStatus === "confirmed" ? "bg-destructive/15 text-destructive" : v.recallStatus === "no_match_in_base" ? "bg-success/15 text-success" : "bg-amber-500/15 text-amber-600 dark:text-amber-400"}`}>
                      Recall: {v.recallMatches ?? 0} correspondência(s)
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-card">
          <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Abastecimentos recentes</h2></div>
          {fuel.length === 0 ? (
            <p className="px-6 py-6 text-sm text-muted-foreground">Nenhum lançamento ainda.</p>
          ) : (
            <ul className="divide-y divide-border">
              {fuel.map((f) => (
                <li key={f.id} className="px-6 py-3 text-sm">
                  <span className="font-bold">{placaOf(f.vehicleId)}</span>{" "}
                  <span className="text-muted-foreground">{f.liters} L · {brl(f.totalCents)} · km {f.odometerKm}{f.fullTank ? " · cheio" : ""} · {new Date(f.occurredAt).toLocaleDateString("pt-BR")}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
