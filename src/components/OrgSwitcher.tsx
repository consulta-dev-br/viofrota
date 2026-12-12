"use client";

import { useRouter } from "next/navigation";

interface OrgOption {
  id: string;
  name: string;
  role: string;
}

export default function OrgSwitcher({ orgs, activeOrgId }: { orgs: OrgOption[]; activeOrgId: string }) {
  const router = useRouter();

  async function trocar(orgId: string) {
    const res = await fetch("/api/v1/orgs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ org_id: orgId }),
    });
    if (res.ok) router.refresh();
  }

  if (!orgs.length) return null;

  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="hidden sm:inline">Organização</span>
      <select
        aria-label="Organização ativa"
        value={activeOrgId}
        onChange={(e) => void trocar(e.target.value)}
        className="max-w-44 rounded-lg border border-border bg-background px-2 py-1.5 text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-accent"
      >
        {orgs.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name} ({o.role})
          </option>
        ))}
      </select>
    </label>
  );
}
