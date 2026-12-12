import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import LogoutButton from "@/components/LogoutButton";
import OrgSwitcher from "@/components/OrgSwitcher";
import SidebarNav from "@/components/SidebarNav";
import { Logo } from "@/components/Logo";
import { db } from "@/lib/db";

const NAV = [
  { href: "/dashboard", label: "Resumo" },
  { href: "/dashboard/motoristas", label: "Motoristas" },
  { href: "/dashboard/veiculos", label: "Veículos (QR)" },
  { href: "/dashboard/checkin", label: "Check-in" },
  { href: "/dashboard/consultas", label: "Consultas" },
  { href: "/dashboard/frota", label: "Frota" },
  { href: "/dashboard/operacoes", label: "Operações" },
  { href: "/dashboard/financeiro", label: "Financeiro" },
  { href: "/dashboard/automacoes", label: "Automações" },
  { href: "/dashboard/oficina", label: "Oficina" },
  { href: "/dashboard/multas", label: "Multas" },
  { href: "/dashboard/rastreamento", label: "Rastreamento" },
  { href: "/dashboard/faturamento", label: "Faturamento" },
  { href: "/dashboard/vencimentos", label: "Vencimentos" },
  { href: "/dashboard/webhooks", label: "Webhooks" },
  { href: "/dashboard/equipe", label: "Equipe" },
  { href: "/dashboard/api-keys", label: "Chaves API" },
  { href: "/dashboard/autofill", label: "Autofill" },
  { href: "/dashboard/demo", label: "Demo" },
];

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/auth?next=/dashboard");

  const orgs = (await db.listOrgsForUser(user.id)).map(({ org, role }) => ({ id: org.id, name: org.name, role }));

  return (
    <div className="min-h-screen pb-16 md:pb-0">
      {/* Sidebar vertical (desktop) */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-border bg-card md:flex">
        <div className="border-b border-border px-5 py-4">
          <Link href="/" aria-label="viofrota — início">
            <Logo compact />
          </Link>
        </div>
        <div className="border-b border-border px-5 py-3">
          <OrgSwitcher orgs={orgs} activeOrgId={user.orgId} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          <SidebarNav items={NAV} />
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border px-5 py-3">
          <span className="min-w-0 truncate text-xs text-muted-foreground" title={user.email}>
            {user.email}
          </span>
          <LogoutButton />
        </div>
      </aside>

      {/* Header compacto (mobile) */}
      <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur md:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <Link href="/" aria-label="viofrota — início">
            <Logo compact />
          </Link>
          <div className="flex items-center gap-2">
            <OrgSwitcher orgs={orgs} activeOrgId={user.orgId} />
            <LogoutButton />
          </div>
        </div>
      </header>

      <div className="md:pl-64">
        <main className="mx-auto max-w-7xl px-4 py-6 md:py-8">{children}</main>
      </div>

      {/* Barra inferior (mobile) */}
      <nav aria-label="Principal (móvel)" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur md:hidden">
        <SidebarNav items={NAV} variant="horizontal" />
      </nav>
    </div>
  );
}
