"use client";

import { useId } from "react";

/**
 * Marca viofrota: o "V" desenhado como rota (traço com destino no topo),
 * em quadrado arredondado com gradiente azul. Uso: header, login, favicon.
 */
export function LogoMark({ className = "h-9 w-9" }: { className?: string }) {
  const id = useId().replace(/[:]/g, "");
  return (
    <svg viewBox="0 0 48 48" className={className} role="img" aria-label="viofrota">
      <defs>
        <linearGradient id={`vf-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0ea5e9" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="13" fill={`url(#vf-${id})`} />
      <path
        d="M11 13.5 22.5 35.5c.7 1.3 2.3 1.3 3 0l6-11.5"
        fill="none"
        stroke="white"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M31.5 24 37 13.5"
        fill="none"
        stroke="white"
        strokeOpacity="0.55"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <circle cx="37" cy="11" r="3.2" fill="white" />
    </svg>
  );
}

export function Logo({
  compact = false,
  light = false,
}: {
  compact?: boolean;
  /** Texto claro para fundos escuros (hero). */
  light?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark />
      <span className="leading-none">
        <span className={`block text-lg font-extrabold tracking-tight ${light ? "text-white" : ""}`}>
          vio<span className="text-accent">frota</span>
        </span>
        {!compact && (
          <span className={`mt-1 block text-[9px] font-bold uppercase tracking-[0.22em] ${light ? "text-slate-400" : "text-muted-foreground"}`}>
            Gestão de frotas
          </span>
        )}
      </span>
    </span>
  );
}
