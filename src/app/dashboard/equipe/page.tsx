"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

interface Member {
  id: string;
  email: string;
  role: string;
  linked: boolean;
}

interface Org {
  id: string;
  name: string;
  role: string;
  members: Member[];
}

export default function EquipePage() {
  const router = useRouter();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [activeOrgId, setActiveOrgId] = useState("");
  const [loading, setLoading] = useState(true);
  const [orgName, setOrgName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("operator");
  const [feedback, setFeedback] = useState<{ type: "ok" | "erro"; text: string } | null>(null);
  const [emailStatus, setEmailStatus] = useState<{ mode: string; fromEmail: string; fromName: string; hyvorConfigured: boolean; smtpConfigured: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/orgs");
      const data = await res.json();
      if (data.success) {
        setOrgs(data.orgs);
        setActiveOrgId(data.activeOrgId);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void (async () => {
      try {
        const res = await fetch("/api/v1/email/status");
        const data = await res.json();
        if (data.success) setEmailStatus(data.email);
      } catch { /* diagnóstico opcional */ }
    })();
  }, [load]);

  async function createOrg(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/v1/orgs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: orgName }),
    });
    const data = await res.json();
    if (data.success) {
      setOrgName("");
      setFeedback({ type: "ok", text: "✓ Organização criada e já ativa" });
      await load();
      router.refresh();
    } else {
      setFeedback({ type: "erro", text: `⚠️ ${data.error}` });
    }
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/v1/orgs", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ org_id: activeOrgId, email: inviteEmail, role: inviteRole }),
    });
    const data = await res.json();
    if (data.success) {
      setInviteEmail("");
      setFeedback({ type: "ok", text: `✓ ${data.member.email} (${data.member.role}) — vínculo completa no primeiro login` });
      await load();
    } else {
      setFeedback({ type: "erro", text: `⚠️ ${data.error}` });
    }
  }

  const active = orgs.find((o) => o.id === activeOrgId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Equipe e organizações</h1>
        <p className="text-sm text-muted-foreground">
          Cada organização compartilha motoristas, veículos, consultas, webhooks e chaves de API entre os
          membros. Papéis: <strong>admin</strong> (tudo), <strong>operator</strong> (consultar/cadastrar) e
          <strong> viewer</strong> (somente leitura).
        </p>
      </div>

      {feedback && (
        <p className={`rounded-xl p-3 text-sm font-medium ${feedback.type === "ok" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"}`}>{feedback.text}</p>
      )}

      <div className="rounded-2xl border border-border bg-card p-6">
        <h2 className="font-bold">E-mail transacional</h2>
        {emailStatus ? (
          <p className="mt-1 text-sm text-muted-foreground">
            Provedor ativo: <strong className="text-foreground">{emailStatus.mode === "hyvor" ? "Hyvor Relay" : emailStatus.mode === "smtp" ? "SMTP" : emailStatus.mode}</strong>
            {" "}· remetente {emailStatus.fromName} &lt;{emailStatus.fromEmail}&gt;
            {!emailStatus.hyvorConfigured && !emailStatus.smtpConfigured && emailStatus.mode === "unconfigured" && (
              <span className="text-destructive"> — configure HYVOR_RELAY_API_KEY ou SMTP_* no servidor</span>
            )}
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">Verificando provedor…</p>
        )}
      </div>

      <form onSubmit={createOrg} className="space-y-3 rounded-2xl border border-border bg-card p-6">
        <h2 className="font-bold">Nova organização</h2>
        <div className="flex flex-wrap gap-2">
          <input value={orgName} onChange={(e) => setOrgName(e.target.value)} required placeholder="Nome da empresa/frota" className="min-w-56 flex-1 rounded-xl border border-border bg-background px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          <button type="submit" className="rounded-xl bg-accent px-5 py-3 text-sm font-bold text-accent-foreground hover:opacity-90">Criar e ativar</button>
        </div>
      </form>

      <form onSubmit={invite} className="space-y-3 rounded-2xl border border-border bg-card p-6">
        <h2 className="font-bold">Convidar membro para a organização ativa</h2>
        <div className="flex flex-wrap gap-2">
          <input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required placeholder="email@empresa.com.br" className="min-w-48 flex-1 rounded-xl border border-border bg-background px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          <select aria-label="Papel do membro" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="rounded-xl border border-border bg-background px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent">
            <option value="admin">admin</option>
            <option value="operator">operator</option>
            <option value="viewer">viewer</option>
          </select>
          <button type="submit" className="rounded-xl bg-accent px-5 py-3 text-sm font-bold text-accent-foreground hover:opacity-90">Convidar</button>
        </div>
        <p className="text-xs text-muted-foreground">O convite se completa quando a pessoa fizer login com esse e-mail (OTP). Só admins convidam.</p>
      </form>

      <div className="space-y-4">
        {loading ? (
          <p className="text-sm text-muted-foreground">Carregando...</p>
        ) : (
          orgs.map((org) => (
            <div key={org.id} className="rounded-2xl border border-border bg-card">
              <div className="flex flex-wrap items-center gap-2 border-b border-border px-6 py-4">
                <h2 className="font-bold">{org.name}</h2>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold">{org.role}</span>
                {org.id === activeOrgId && <span className="rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-bold text-success">ATIVA</span>}
              </div>
              <ul className="divide-y divide-border">
                {org.members.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 px-6 py-3 text-sm">
                    <span className="font-medium">{m.email}</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold">{m.role}</span>
                    <span className="text-xs text-muted-foreground">{m.linked ? "vínculo ativo" : "aguardando primeiro login"}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
        {active && <p className="sr-only">Organização ativa: {active.name}</p>}
      </div>
    </div>
  );
}
