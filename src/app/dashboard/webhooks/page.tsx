"use client";

import { useCallback, useEffect, useState } from "react";

interface Webhook {
  id: string;
  name: string;
  url: string;
  events: string[];
  includePhoto: boolean;
  active: boolean;
  lastStatus: number | null;
  lastDeliveredAt: string | null;
  secretLastFour: string;
  createdAt: string;
}

interface Delivery {
  id: string;
  webhookId: string;
  event: string;
  ok: boolean;
  status?: string;
  nextAttemptAt?: string | null;
  statusCode: number | null;
  attempts: number;
  error: string | null;
  createdAt: string;
}

function generateSecret(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return `whsec_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export default function WebhooksPage() {
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [evDecoded, setEvDecoded] = useState(true);
  const [evRejected, setEvRejected] = useState(false);
  const [includePhoto, setIncludePhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "erro"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/webhooks");
      const data = await res.json();
      if (data.success) {
        setWebhooks(data.webhooks);
        setDeliveries(data.deliveries);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const events = [
        ...(evDecoded ? ["document.decoded"] : []),
        ...(evRejected ? ["document.rejected"] : []),
      ];
      const res = await fetch("/api/v1/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, url, secret, events, include_photo: includePhoto }),
      });
      const data = await res.json();
      if (data.success) {
        setFeedback({ type: "ok", text: "✓ Endpoint criado" });
        setName("");
        setUrl("");
        setSecret("");
        await load();
      } else {
        setFeedback({ type: "erro", text: `⚠️ ${data.error}` });
      }
    } catch {
      setFeedback({ type: "erro", text: "⚠️ Erro de conexão" });
    } finally {
      setSaving(false);
    }
  }

  async function toggle(w: Webhook) {
    await fetch("/api/v1/webhooks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: w.id, active: !w.active }),
    });
    await load();
  }

  async function remove(id: string) {
    await fetch(`/api/v1/webhooks?id=${id}`, { method: "DELETE" });
    await load();
  }

  const nameById = new Map(webhooks.map((w) => [w.id, w.name]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Webhooks</h1>
        <p className="text-sm text-muted-foreground">
          Receba cada consulta no seu CRM/ERP assim que ela acontece. Toda entrega é assinada
          (HMAC-SHA256): valide <code className="font-mono text-xs">X-Webhook-Signature</code> e
          deduplique por <code className="font-mono text-xs">X-Webhook-Id</code>.
        </p>
      </div>

      <form onSubmit={create} className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="wh-name" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Nome</label>
            <input id="wh-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Meu CRM" className="mt-1 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          </div>
          <div>
            <label htmlFor="wh-url" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">URL (HTTPS)</label>
            <input id="wh-url" value={url} onChange={(e) => setUrl(e.target.value)} required placeholder="https://crm.exemplo.com/webhooks/viofrota" className="mt-1 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          </div>
        </div>
        <div>
          <label htmlFor="wh-secret" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Segredo de assinatura</label>
          <div className="mt-1 flex gap-2">
            <input id="wh-secret" value={secret} onChange={(e) => setSecret(e.target.value)} required minLength={16} placeholder="whsec_..." className="w-full rounded-xl border border-border bg-background px-4 py-3 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            <button type="button" onClick={() => setSecret(generateSecret())} className="flex-shrink-0 rounded-xl border border-border px-4 text-xs font-bold hover:bg-muted">
              Gerar
            </button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Guarde este segredo no receptor; aqui ele fica criptografado e só mostramos os 4 últimos caracteres.</p>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={evDecoded} onChange={(e) => setEvDecoded(e.target.checked)} /> document.decoded</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={evRejected} onChange={(e) => setEvRejected(e.target.checked)} /> document.rejected</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={includePhoto} onChange={(e) => setIncludePhoto(e.target.checked)} /> incluir foto (Base64) no payload</label>
        </div>
        <button type="submit" disabled={saving} className="rounded-xl bg-accent px-6 py-3 text-sm font-bold text-accent-foreground transition hover:opacity-90 disabled:opacity-50">
          {saving ? "Criando..." : "Criar endpoint"}
        </button>
        {feedback && (
          <p className={`rounded-xl p-3 text-sm font-medium ${feedback.type === "ok" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"}`}>{feedback.text}</p>
        )}
      </form>

      <div className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Endpoints ({webhooks.length})</h2></div>
        {loading ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Carregando...</p>
        ) : webhooks.length === 0 ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Nenhum endpoint ainda. Crie o primeiro acima.</p>
        ) : (
          <ul className="divide-y divide-border">
            {webhooks.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-3 px-6 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{w.name} <span className="text-xs font-normal text-muted-foreground">•••{w.secretLastFour}</span></p>
                  <p className="truncate text-xs text-muted-foreground">{w.url}</p>
                  <p className="text-xs text-muted-foreground">
                    {w.events.join(", ")}{w.includePhoto ? " · com foto" : ""}
                    {w.lastDeliveredAt ? ` · última entrega ${new Date(w.lastDeliveredAt).toLocaleString("pt-BR")} (HTTP ${w.lastStatus ?? "—"})` : " · nunca entregue"}
                  </p>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${w.active ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>{w.active ? "ATIVO" : "PAUSADO"}</span>
                <button onClick={() => toggle(w)} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">{w.active ? "Pausar" : "Ativar"}</button>
                <button onClick={() => remove(w.id)} className="text-xs font-semibold text-destructive hover:underline">Remover</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Entregas recentes ({deliveries.length})</h2></div>
        {deliveries.length === 0 ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Nenhuma entrega registrada ainda.</p>
        ) : (
          <ul className="divide-y divide-border">
            {deliveries.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-6 py-3 text-sm">
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${d.ok ? "bg-success/15 text-success" : d.status === "dead" ? "bg-destructive/15 text-destructive" : "bg-amber-500/15 text-amber-600 dark:text-amber-400"}`}>{d.ok ? "ENTREGUE" : d.status === "dead" ? "ESGOTADO" : "PENDENTE"}</span>
                <span className="font-mono text-xs">{d.event}</span>
                <span className="text-xs text-muted-foreground">{nameById.get(d.webhookId) ?? "endpoint removido"}</span>
                <span className="text-xs text-muted-foreground">HTTP {d.statusCode ?? "—"} · {d.attempts}/3 tentativa(s){d.error ? ` · ${d.error}` : ""}{d.status === "pending" && d.nextAttemptAt ? ` · retry ${new Date(d.nextAttemptAt).toLocaleString("pt-BR")}` : ""}</span>
                <span className="ml-auto text-xs text-muted-foreground">{new Date(d.createdAt).toLocaleString("pt-BR")}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
