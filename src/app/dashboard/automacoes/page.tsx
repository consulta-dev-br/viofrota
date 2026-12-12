"use client";

import { useCallback, useEffect, useState } from "react";

interface Template {
  templateId: string;
  name: string;
  category: string;
  description: string;
}

interface Automation {
  id: string;
  templateId: string;
  name: string;
  status: string;
  version: number;
}

interface Run {
  id: string;
  automationId: string;
  result: string;
  dryRun: boolean;
  createdAt: string;
}

export default function AutomacoesPage() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [templateId, setTemplateId] = useState("A001");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [approvals, setApprovals] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/frota/automacoes");
      const data = await res.json();
      if (data.success) {
        setTemplates(data.templates);
        setAutomations(data.automations);
        setRuns(data.runs);
        if (data.templates[0]) setTemplateId(data.templates[0].templateId);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(id: string, action: string, token?: string) {
    const res = await fetch("/api/v1/frota/automacoes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action, token }),
    });
    const data = await res.json();
    if (!data.success) {
      setFeedback(`⚠️ ${data.error}`);
      return;
    }
    if (action === "preview") {
      const matched = data.preview.results.filter((r: { result: string }) => r.result === "matched").length;
      const insufficient = data.preview.results.filter((r: { result: string }) => r.result === "insufficient_data").length;
      setFeedback(`👁️ Preview (sem efeitos): ${matched} matched, ${insufficient} dados insuficientes`);
    } else if (action === "request_approval") {
      setApprovals((prev) => ({ ...prev, [id]: data.approval.token }));
      setFeedback("🔑 Token de aprovação gerado (guarde — expira em 15 min)");
    } else if (action === "run") {
      const matched = data.run.results.filter((r: { result: string }) => r.result === "matched").length;
      setFeedback(`▶️ Execução concluída: ${matched} matched`);
    } else {
      setFeedback("✓ Automação atualizada");
    }
    await load();
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/v1/frota/automacoes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId }),
    });
    const data = await res.json();
    setFeedback(data.success ? "✓ Rascunho criado — rode o preview e peça aprovação" : `⚠️ ${data.error}`);
    if (data.success) await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Automações</h1>
        <p className="text-sm text-muted-foreground">
          Regras determinísticas com preview, aprovação por token de uso único e execução deduplicada.
          Catálogo completo (120 regras) em <code className="font-mono text-xs">docs/frotas/</code>.
        </p>
      </div>
      {feedback && <p className="rounded-xl bg-muted p-3 text-sm font-medium">{feedback}</p>}

      <form onSubmit={create} className="flex flex-wrap items-end gap-2 rounded-2xl border border-border bg-card p-4">
        <label className="min-w-64 flex-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Template
          <select value={templateId} onChange={(e) => setTemplateId(e.target.value)} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm normal-case">
            {templates.map((t) => (
              <option key={t.templateId} value={t.templateId}>{t.templateId} — {t.name}</option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-accent-foreground hover:opacity-90">Criar rascunho</button>
      </form>

      <div className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Minhas regras ({automations.length})</h2></div>
        {loading ? <p className="px-6 py-6 text-sm text-muted-foreground">Carregando...</p> : automations.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted-foreground">Nenhuma automação ainda. Crie um rascunho acima.</p>
        ) : (
          <ul className="divide-y divide-border">
            {automations.map((a) => (
              <li key={a.id} className="space-y-2 px-6 py-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold">{a.templateId}</span>
                  <span className="font-semibold">{a.name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${a.status === "active" ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>{a.status} · v{a.version}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => void act(a.id, "preview")} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">Preview (dry-run)</button>
                  <button onClick={() => void act(a.id, "request_approval")} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">Pedir aprovação</button>
                  <input placeholder="token wat_..." value={approvals[a.id] ?? tokens[a.id] ?? ""} onChange={(e) => setTokens({ ...tokens, [a.id]: e.target.value })} className="min-w-44 flex-1 rounded-lg border border-border bg-background px-2 py-1.5 font-mono text-xs" />
                  <button onClick={() => void act(a.id, "activate", tokens[a.id] ?? approvals[a.id])} className="rounded-lg bg-success/15 px-3 py-1.5 text-xs font-bold text-success">Ativar</button>
                  <button onClick={() => void act(a.id, "run")} className="rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-accent-foreground hover:opacity-90">Executar agora</button>
                  <button onClick={() => void act(a.id, "pause")} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted">Pausar</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {runs.length > 0 && (
        <div className="rounded-2xl border border-border bg-card">
          <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Execuções recentes</h2></div>
          <ul className="divide-y divide-border">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 px-6 py-2.5 text-xs">
                <span className="font-mono font-bold">{r.result}</span>
                {r.dryRun && <span className="rounded-full bg-muted px-2 py-0.5 font-bold">dry-run</span>}
                <span className="text-muted-foreground">{new Date(r.createdAt).toLocaleString("pt-BR")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
