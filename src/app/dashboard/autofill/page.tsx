"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { createElement } from "react";
import { Bot, Camera, CheckCircle2, ShieldCheck } from "lucide-react";

const CDN_SCRIPT = "https://cdn.consulta.dev.br/autofill/v0.1.2/consulta-autofill.min.js";
const CDN_INTEGRITY = "sha384-3O/rTbtafuej65QzECtswT1FGT8cwbdOtbzUlOf70cjouSXUahNTRGH+ZD8YbM8t";
const PROJECT_ID = process.env.NEXT_PUBLIC_AUTOFILL_PROJECT_ID || "pub_bfa6496091fa4c8a80d726d79e413f85";

export default function AutofillPage() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const script = document.createElement("script");
    script.type = "module";
    script.src = CDN_SCRIPT;
    script.integrity = CDN_INTEGRITY;
    script.crossOrigin = "anonymous";
    script.onload = () => {
      void customElements.whenDefined("consulta-autofill-field").then(() => {
        if (!cancelled) setReady(true);
      });
    };
    script.onerror = () => {
      if (!cancelled) setFeedback("⚠️ Não foi possível carregar o scanner do Autofill (CDN). Verifique a conexão e tente de novo.");
    };
    document.head.appendChild(script);

    const el = wrapRef.current;
    const onFilled = () => setFeedback("✓ Documento preenchido pelo Autofill — revise os dados e cadastre.");
    const onDecoded = () => setFeedback("✓ QR Code lido — revise os dados preenchidos abaixo.");
    const onError = () => setFeedback("⚠️ O scanner Autofill relatou um erro. Tente novamente.");
    el?.addEventListener("consulta:filled", onFilled);
    el?.addEventListener("consulta:decoded", onDecoded);
    el?.addEventListener("consulta:error", onError);
    return () => {
      cancelled = true;
      el?.removeEventListener("consulta:filled", onFilled);
      el?.removeEventListener("consulta:decoded", onDecoded);
      el?.removeEventListener("consulta:error", onError);
      script.remove();
    };
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    const fd = new FormData(e.currentTarget);
    const body = {
      nome: String(fd.get("nome") ?? ""),
      cpf: String(fd.get("cpf") ?? ""),
      dataNascimento: String(fd.get("data_nascimento") ?? ""),
      documento: String(fd.get("registro") ?? ""),
      categoria: String(fd.get("categoria") ?? ""),
      validade: String(fd.get("validade") ?? ""),
    };
    try {
      const res = await fetch("/api/v1/motoristas/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (data.success) {
        setFeedback(`✓ ${data.motorista.nome} cadastrado(a) — veja em Motoristas`);
        e.currentTarget.reset();
      } else {
        const problemas = Array.isArray(data.problemas) ? `: ${data.problemas.join(" · ")}` : "";
        setFeedback(`⚠️ ${data.error}${problemas}`);
      }
    } catch {
      setFeedback("⚠️ Erro de conexão ao cadastrar");
    } finally {
      setSaving(false);
    }
  }

  const field =
    "mt-1 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent";
  const labelCls = "block text-xs font-bold uppercase tracking-wider text-muted-foreground";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Autofill — escanear e preencher</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            O scanner do Consulta Autofill abre a câmera, lê o QR Code da CNH/CIN localmente
            e preenche o formulário para você revisar. A chave da API fica só no servidor do viofrota.
          </p>
        </div>
        <Link href="/dashboard/motoristas" className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-bold hover:bg-muted">
          Ir para Motoristas (scan próprio)
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
        <ShieldCheck className="h-4 w-4 text-success" aria-hidden />
        Origem cadastrada: <strong className="text-foreground">https://localhost:3000</strong> — o embed exige página HTTPS.
        Em desenvolvimento local, suba com <code className="font-mono">npm run dev:https</code> e acesse por https://localhost:3000.
      </div>

      {feedback && (
        <p className="flex items-center gap-2 rounded-xl bg-muted p-3 text-sm font-medium">
          {feedback.startsWith("✓") && <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />}
          {feedback.startsWith("⚠️") && <Camera className="h-4 w-4 text-amber-500" aria-hidden />}
          {feedback}
        </p>
      )}

      <form onSubmit={submit} className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <Bot className="h-5 w-5 text-accent" aria-hidden />
          <h2 className="font-bold">Dados do motorista</h2>
          {!ready && <span className="text-xs text-muted-foreground">carregando scanner…</span>}
        </div>

        <div ref={wrapRef}>
          {createElement(
            "consulta-autofill-field",
            {
              "project-id": PROJECT_ID,
              endpoint: "/api/consulta-autofill",
              "metrics-endpoint": "/api/consulta-autofill/metrics",
              "document-type": "auto",
              label: "Abrir scanner de câmera para preencher",
            },
            createElement(
              "div",
              { className: "grid gap-3 sm:grid-cols-2" },
              createElement(
                "label",
                { className: labelCls, key: "n" },
                "Nome completo",
                createElement("input", { name: "nome", required: true, placeholder: "Nome do motorista", className: field, "data-consulta-field": "nome" }),
              ),
              createElement(
                "label",
                { className: labelCls, key: "c" },
                "CPF",
                createElement("input", { name: "cpf", required: true, placeholder: "000.000.000-00", className: field, "data-consulta-field": "cpf" }),
              ),
              createElement(
                "label",
                { className: labelCls, key: "dn" },
                "Data de nascimento",
                createElement("input", { name: "data_nascimento", placeholder: "dd/mm/aaaa", className: field, "data-consulta-field": "data_nascimento" }),
              ),
              createElement(
                "label",
                { className: labelCls, key: "doc" },
                "Nº do documento / registro",
                createElement("input", { name: "registro", required: true, placeholder: "Registro da CNH/CIN", className: field, "data-consulta-field": "registro" }),
              ),
              createElement(
                "label",
                { className: labelCls, key: "cat" },
                "Categoria",
                createElement("input", { name: "categoria", placeholder: "B", className: field, "data-consulta-field": "categoria" }),
              ),
              createElement(
                "label",
                { className: labelCls, key: "v" },
                "Validade",
                createElement("input", { name: "validade", placeholder: "dd/mm/aaaa", className: field, "data-consulta-field": "validade" }),
              ),
            ),
          )}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-accent px-6 py-3 text-sm font-bold text-accent-foreground shadow-lg transition hover:opacity-90 disabled:opacity-50"
        >
          {saving ? "Cadastrando…" : "Cadastrar motorista com estes dados"}
        </button>
        <p className="text-xs text-muted-foreground">
          Os dados são validados pelas mesmas regras do scan (CPF, idade mínima, vencimento) antes de salvar.
        </p>
      </form>
    </div>
  );
}
