import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import LogoutButton from "@/components/LogoutButton";
import OrgSwitcher from "@/components/OrgSwitcher";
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
  { href: "/dashboard/demo", label: "Demo" },
];

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/auth?next=/dashboard");

  return (
    <div className="min-h-screen pb-16 md:pb-0">
      <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto max-w-7xl px-4">
          <div className="flex items-center justify-between gap-3 py-3">
            <Link href="/" className="text-lg font-extrabold tracking-tight">
              vio<span className="text-accent">frota</span>
            </Link>
            <div className="flex items-center gap-3">
              <OrgSwitcher
                orgs={(await db.listOrgsForUser(user.id)).map(({ org, role }) => ({ id: org.id, name: org.name, role }))}
                activeOrgId={user.orgId}
              />
              <span className="hidden max-w-40 truncate text-xs text-muted-foreground lg:inline">{user.email}</span>
              <LogoutButton />
            </div>
          </div>
          <nav aria-label="Principal" className="hidden gap-1 overflow-x-auto pb-2.5 text-sm md:flex">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex-shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 md:py-8">{children}</main>

      {/* Barra fixa de navegação — uso em campo (mobile) */}
      <nav aria-label="Principal (móvel)" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur md:hidden">
        <div className="flex overflow-x-auto">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="flex-1 whitespace-nowrap px-3 py-3 text-center text-[11px] font-semibold text-muted-foreground transition hover:text-accent"
            >
              {item.label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
