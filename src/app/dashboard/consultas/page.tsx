"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface Consulta {
  id: string;
  fluxo: "motorista" | "veiculo" | "checkin" | "decode";
  sucesso: boolean;
  erro?: string;
  templateName?: string;
  campos: Record<string, string>;
  payloadHash: string;
  photoFile?: string;
  problemas?: string[];
  createdAt: string;
}

const FLUXO_LABEL: Record<Consulta["fluxo"], string> = {
  motorista: "Motorista",
  veiculo: "Veículo",
  checkin: "Check-in",
  decode: "Demo API",
};

export default function ConsultasPage() {
  const [consultas, setConsultas] = useState<Consulta[]>([]);
  const [loading, setLoading] = useState(true);
  const [aberta, setAberta] = useState<Consulta | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<Element | null>(null);

  useEffect(() => {
    if (!aberta) return;
    restoreFocusRef.current = document.activeElement;
    closeRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setAberta(null);
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (restoreFocusRef.current instanceof HTMLElement) restoreFocusRef.current.focus();
    };
  }, [aberta]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/consultas?limit=100");
      const data = await res.json();
      if (data.success) setConsultas(data.consultas);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Consultas</h1>
        <p className="text-sm text-muted-foreground">
          Histórico completo de todas as leituras — sucesso ou falha — com os campos decodificados e a foto do documento quando disponível.
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando...</p>
      ) : consultas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma consulta realizada ainda.</p>
      ) : (
        <ul className="space-y-3">
          {consultas.map((c) => (
            <li key={c.id}>
              <button
                onClick={() => setAberta(c)}
                className="flex w-full items-center gap-4 rounded-2xl border border-border bg-card p-4 text-left transition hover:border-accent/60"
              >
                {c.photoFile ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/v1/foto?nome=${encodeURIComponent(c.photoFile)}`}
                    alt=""
                    className="h-14 w-14 flex-shrink-0 rounded-xl border border-border object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-xl border border-border bg-muted text-lg">
                    📄
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        c.sucesso ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"
                      }`}
                    >
                      {c.sucesso ? "SUCESSO" : "FALHA"}
                    </span>
                    <span className="text-sm">{c.templateName || FLUXO_LABEL[c.fluxo]}</span>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {FLUXO_LABEL[c.fluxo]} · {Object.keys(c.campos).length} campos
                    {c.erro ? ` · ${c.erro}` : ""} · {new Date(c.createdAt).toLocaleString("pt-BR")}
                  </p>
                </div>
                <span className="text-muted-foreground">›</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {aberta && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
          onClick={() => setAberta(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="consulta-dialog-title"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-card p-6 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
                  {FLUXO_LABEL[aberta.fluxo]} · {new Date(aberta.createdAt).toLocaleString("pt-BR")}
                </p>
                <h2 id="consulta-dialog-title" className="text-lg font-extrabold">{aberta.templateName || "Consulta"}</h2>
              </div>
              <button ref={closeRef} onClick={() => setAberta(null)} className="rounded-lg border border-border px-3 py-1 text-sm">
                Fechar
              </button>
            </div>

            {aberta.photoFile && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/v1/foto?nome=${encodeURIComponent(aberta.photoFile)}`}
                alt="Foto do documento"
                className="mb-4 w-full rounded-2xl border border-border"
              />
            )}

            {!aberta.sucesso && aberta.erro && (
              <p className="mb-3 rounded-xl bg-destructive/10 p-3 text-sm font-medium text-destructive">{aberta.erro}</p>
            )}

            {aberta.problemas && aberta.problemas.length > 0 && (
              <ul className="mb-3 space-y-1 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
                {aberta.problemas.map((p) => (
                  <li key={p}>• {p}</li>
                ))}
              </ul>
            )}

            {Object.keys(aberta.campos).length > 0 && (
              <dl className="space-y-2">
                {Object.entries(aberta.campos).map(([key, value]) => (
                  <div key={key} className="flex justify-between gap-4 border-b border-border pb-2 text-sm">
                    <dt className="font-mono text-xs text-muted-foreground">{key}</dt>
                    <dd className="text-right font-medium">{value}</dd>
                  </div>
                ))}
              </dl>
            )}

            <p className="mt-4 break-all font-mono text-[10px] text-muted-foreground">hash: {aberta.payloadHash}</p>
          </div>
        </div>
      )}
    </div>
  );
}
