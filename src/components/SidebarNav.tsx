"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
}

/** Navegação lateral (desktop) / inferior (mobile) com estado ativo pela rota atual. */
export default function SidebarNav({ items, variant = "vertical" }: { items: NavItem[]; variant?: "vertical" | "horizontal" }) {
  const pathname = usePathname();
  const isActive = (href: string) =>
    pathname === href || (href !== "/dashboard" && pathname.startsWith(href));

  if (variant === "horizontal") {
    return (
      <div className="flex overflow-x-auto">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive(item.href) ? "page" : undefined}
            className={`flex-1 whitespace-nowrap px-3 py-3 text-center text-[11px] font-semibold transition ${
              isActive(item.href) ? "text-accent" : "text-muted-foreground hover:text-accent"
            }`}
          >
            {item.label}
          </Link>
        ))}
      </div>
    );
  }

  return (
    <nav aria-label="Principal" className="flex flex-col gap-1">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={isActive(item.href) ? "page" : undefined}
          className={`rounded-lg px-3 py-2 text-sm transition ${
            isActive(item.href)
              ? "bg-accent/10 font-bold text-accent"
              : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          }`}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
