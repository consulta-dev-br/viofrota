"use client";

import { useCallback, useEffect, useState } from "react";

interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  lastFour: string;
  scopes: string[];
  active: boolean;
  lastUsedAt: string | null;
  createdAt: string;
}

const ALL_SCOPES = [
  "decode",
  "motoristas:read",
  "motoristas:write",
  "veiculos:read",
  "veiculos:write",
  "checkin:read",
  "checkin:write",
  "consultas:read",
  "webhooks:manage",
  "mcp:tools",
  "frota:read",
  "frota:write",
  "financeiro:manage",
  "automacoes:manage",
  "ocorrencias:manage",
  "operacoes:manage",
  "pneus:manage",
  "estoque:manage",
  "multas:manage",
  "telemetria:write",
  "billing:manage",
];

export default function ApiKeysPage() {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>(["mcp:tools", "decode", "consultas:read"]);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "erro"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/api-keys");
      const data = await res.json();
      if (data.success) setKeys(data.apiKeys);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch("/api/v1/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, scopes: selected }),
    });
    const data = await res.json();
    if (data.success) {
      setRevealed(data.key);
      setName("");
      setFeedback({ type: "ok", text: "✓ Chave criada — copie agora, ela não será mostrada de novo" });
      await load();
    } else {
      setFeedback({ type: "erro", text: `⚠️ ${data.error}` });
    }
  }

  async function revoke(id: string) {
    await fetch(`/api/v1/api-keys?id=${id}`, { method: "DELETE" });
    await load();
  }

  function toggleScope(scope: string) {
    setSelected((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]));
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Chaves de API e agentes</h1>
        <p className="text-sm text-muted-foreground">
          Chaves permitem que **sistemas e agentes externos** consumam a API do viofrota (REST) e o
          servidor <strong>MCP</strong> em <code className="font-mono text-xs">POST /api/v1/mcp</code> —
          sempre dentro do escopo da organização ativa. Só admins criam/revogam.
        </p>
      </div>

      {revealed && (
        <div className="rounded-2xl border border-success/40 bg-success/10 p-4">
          <p className="text-sm font-bold text-success">Sua nova chave (copie agora):</p>
          <code className="mt-1 block break-all rounded-lg bg-background px-3 py-2 font-mono text-xs">{revealed}</code>
        </div>
      )}

      <form onSubmit={create} className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <div>
          <label htmlFor="key-name" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Nome da integração/agente</label>
          <input id="key-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Ex.: agente-erp-cliente-x" className="mt-1 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Escopos</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {ALL_SCOPES.map((scope) => (
              <label key={scope} className="flex cursor-pointer items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">
                <input type="checkbox" checked={selected.includes(scope)} onChange={() => toggleScope(scope)} />
                <span className="font-mono">{scope}</span>
              </label>
            ))}
          </div>
        </div>
        <button type="submit" className="rounded-xl bg-accent px-6 py-3 text-sm font-bold text-accent-foreground hover:opacity-90">Criar chave</button>
        {feedback && <p className={`rounded-xl p-3 text-sm font-medium ${feedback.type === "ok" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"}`}>{feedback.text}</p>}
      </form>

      <div className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border px-6 py-4"><h2 className="font-bold">Chaves ({keys.length})</h2></div>
        {loading ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Carregando...</p>
        ) : keys.length === 0 ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Nenhuma chave ainda.</p>
        ) : (
          <ul className="divide-y divide-border">
            {keys.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center gap-3 px-6 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{k.name} <span className="font-mono text-xs font-normal text-muted-foreground">{k.prefix}…{k.lastFour}</span></p>
                  <p className="truncate font-mono text-[11px] text-muted-foreground">{k.scopes.join(" ")}</p>
                  <p className="text-xs text-muted-foreground">{k.lastUsedAt ? `último uso ${new Date(k.lastUsedAt).toLocaleString("pt-BR")}` : "nunca usada"}</p>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${k.active ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}>{k.active ? "ATIVA" : "REVOGADA"}</span>
                {k.active && <button onClick={() => revoke(k.id)} className="text-xs font-semibold text-destructive hover:underline">Revogar</button>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card p-6 text-sm">
        <h2 className="font-bold">Conectar um agente (MCP)</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>Crie uma chave com o escopo <code className="font-mono text-xs">mcp:tools</code> (+ os escopos das ferramentas).</li>
          <li>Apontoe o cliente MCP para <code className="font-mono text-xs">POST /api/v1/mcp</code> com header <code className="font-mono text-xs">X-API-Key</code>.</li>
          <li>O agente enxerga: decodificar, cadastrar motorista/veículo, check-in, listar e <code className="font-mono text-xs">render_consulta_card</code> (superfície A2UI para exibir o cartão da consulta na interface do agente).</li>
        </ol>
      </div>
    </div>
  );
}
