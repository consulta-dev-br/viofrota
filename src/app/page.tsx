import { getCurrentUser } from "@/lib/auth";
import { Logo } from "@/components/Logo";
import Reveal from "@/components/Reveal";
import HeroVideo from "@/components/HeroVideo";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  Bot,
  CalendarClock,
  ClipboardCheck,
  Gauge,
  KeyRound,
  MapPin,
  QrCode,
  ShieldCheck,
  Truck,
  Webhook,
  Wrench,
  type LucideIcon,
} from "lucide-react";

const SEGMENTS = ["Transportadoras", "Locadoras", "Serviços externos", "Construção", "Agronegócio", "Provedores", "Energia solar", "Distribuidoras"];

const MODULES: Array<{ icon: LucideIcon; title: string; desc: string }> = [
  { icon: QrCode, title: "Leitura de documentos", desc: "Escaneie o QR Code da CNH, CIN e CRLV-e: nome, CPF, placa, RENAVAM, chassi e a foto do condutor extraídos automaticamente — sem digitação." },
  { icon: Gauge, title: "Custo por km real", desc: "Combustível, despesas e manutenção por veículo, com consumo calculado por ciclos cheio/parcial e preço efetivo por litro." },
  { icon: CalendarClock, title: "Vencimentos sob controle", desc: "CNH, CRLV, seguro e licenciamento com alertas em 7, 30, 60 e 90 dias — ninguém é pego de surpresa na fiscalização." },
  { icon: Bot, title: "Automações inteligentes", desc: "119 executores do catálogo prontos: consumo anormal, tanque estourado, OS atrasada, custo/km acima da meta — com preview e aprovação antes de agir." },
  { icon: Wrench, title: "Manutenção e pneus", desc: "Planos por km/data/horímetro, ordens de serviço, controle de pneus por sulco, pressão e custo/km, estoque de peças." },
  { icon: ClipboardCheck, title: "Operação completa", desc: "Checklists com foto, reservas sem conflito de horário, viagens com centro de custo, multas com prazos e sinistros acompanhados." },
  { icon: Webhook, title: "Integração com seu sistema", desc: "API REST com chaves por organização, webhooks assinados (HMAC) a cada consulta e servidor MCP para agentes de IA operarem junto." },
  { icon: ShieldCheck, title: "Segurança e LGPD", desc: "Dados criptografados em repouso, equipes com papéis (admin, operador, visualizador), auditoria completa e isolamento entre empresas." },
];

const STEPS = [
  { step: "01", title: "Escaneie o documento", desc: "Motorista ou gestor lê o QR Code da CNH/CIN ou do CRLV-e com o celular. Dados e foto chegam estruturados — nada de digitar do papel." },
  { step: "02", title: "O sistema valida e cruza", desc: "Idade, CPF, vencimento, placa contra o formulário, custo/km, consumo por ciclo: as regras conferem tudo na hora." },
  { step: "03", title: "Detecta, encaminha, resolve", desc: "Achou problema? Vira ocorrência com responsável e prazo, escala se vencer o SLA e só fecha com evidência. Você gerencia exceções, não planilhas." },
];

export default async function HomePage() {
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");

  return (
    <div className="min-h-screen">
      {/* ── Hero ─────────────────────────────────────────── */}
      <section className="relative overflow-hidden bg-stone-950 text-white">
        <HeroVideo />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-stone-950 via-stone-950/70 to-stone-950/25" aria-hidden />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-stone-950 to-transparent" aria-hidden />
        <div
          aria-hidden
          className="hero-glow pointer-events-none absolute inset-0 opacity-60"
          style={{
            background:
              "radial-gradient(60rem 30rem at 15% -10%, rgba(234,88,12,.38), transparent 60%), radial-gradient(50rem 26rem at 90% 110%, rgba(245,158,11,.30), transparent 60%)",
          }}
        />
        <div className="relative mx-auto max-w-7xl px-4 pb-16 pt-10 md:pb-24 md:pt-14">
          <header className="flex items-center justify-between">
            <Logo light />
            <nav className="flex items-center gap-2 text-sm">
              <a
                href="https://github.com/consulta-dev-br/viofrota"
                target="_blank"
                rel="noopener noreferrer"
                className="hidden rounded-full border border-white/20 px-4 py-2 font-semibold text-white/90 transition hover:bg-white/10 sm:inline-block"
              >
                GitHub
              </a>
              <Link href="/auth" className="rounded-full bg-orange-600 px-5 py-2 font-bold text-white shadow-lg shadow-orange-600/30 transition hover:bg-orange-500">
                Entrar
              </Link>
            </nav>
          </header>

          <div className="mt-14 grid items-center gap-12 lg:grid-cols-2">
            <div className="anim-fade-up">
              <p className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-bold uppercase tracking-widest text-amber-300">
                <Truck className="h-3.5 w-3.5" aria-hidden /> Gestão ativa de frotas
              </p>
              <h1 className="anim-fade-up mt-5 text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl xl:text-6xl" style={{ animationDelay: "120ms" }}>
                Sua frota sob controle. <span className="font-serif italic font-medium text-amber-400">Sem planilha.</span> Sem documento vencido.
              </h1>
              <p className="anim-fade-up mt-5 max-w-xl text-lg leading-relaxed text-stone-300" style={{ animationDelay: "240ms" }}>
                Escaneie a CNH e o CRLV-e, saiba quanto custa cada veículo, receba alertas antes do
                problema e encaminhe cada ocorrência ao responsável certo — com evidência, prazo e histórico.
              </p>
              <div className="anim-fade-up mt-8 flex flex-wrap gap-3" style={{ animationDelay: "360ms" }}>
                <Link href="/auth" className="inline-flex items-center gap-2 rounded-full bg-orange-600 px-7 py-3.5 font-bold text-white shadow-xl shadow-orange-600/30 transition hover:bg-orange-500">
                  Criar conta grátis <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
                <a href="#modulos" className="rounded-full border border-white/25 px-7 py-3.5 font-bold text-white transition hover:bg-white/10">
                  Ver os módulos
                </a>
              </div>
              <dl className="anim-fade-up mt-10 grid max-w-lg grid-cols-3 gap-4 text-sm" style={{ animationDelay: "480ms" }}>
                <div>
                  <dt className="text-stone-400">Regras de automação</dt>
                  <dd className="mt-1 text-2xl font-extrabold">119</dd>
                </div>
                <div>
                  <dt className="text-stone-400">Testes automatizados</dt>
                  <dd className="mt-1 text-2xl font-extrabold">85+</dd>
                </div>
                <div>
                  <dt className="text-stone-400">Open source</dt>
                  <dd className="mt-1 text-2xl font-extrabold">MIT</dd>
                </div>
              </dl>
            </div>

            {/* Mockup do dashboard */}
            <div className="relative pb-8">
              <div className="anim-fade-up rounded-3xl border border-white/10 bg-white/5 p-5 shadow-2xl backdrop-blur" style={{ animationDelay: "300ms" }}>
                <div className="flex items-center justify-between">
                  <p className="font-bold">Central da frota</p>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300" />AO VIVO</span>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                  {[
                    ["Veículos", "48"],
                    ["Custo/km", "R$ 1,42"],
                    ["Alertas", "7"],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-2xl bg-white/5 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">{label}</p>
                      <p className="mt-1 text-lg font-extrabold">{value}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 rounded-2xl bg-white/5 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-stone-400">Consumo — últimos 7 dias</p>
                  <div className="mt-3 flex h-20 items-end gap-1.5" aria-hidden>
                    {[38, 52, 44, 63, 58, 74, 69, 82, 77, 90, 84, 96].map((h, i) => (
                      <div key={i} className="chart-bar flex-1 rounded-t-md bg-gradient-to-t from-amber-600 to-orange-500" style={{ height: `${h}%`, animationDelay: `${i * 70}ms` }} />
                    ))}
                  </div>
                </div>
                <div className="mt-4 space-y-2 text-sm">
                  <p className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2">
                    <QrCode className="h-4 w-4 text-amber-300" aria-hidden />
                    <span className="font-semibold">CNH lida</span>
                    <span className="text-stone-400">Maria Silva · cat. B · válida</span>
                  </p>
                  <p className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2">
                    <Bot className="h-4 w-4 text-amber-300" aria-hidden />
                    <span className="font-semibold">Consumo +25%</span>
                    <span className="text-stone-400">ABC1D23 → ocorrência #1042</span>
                  </p>
                </div>
              </div>
              <div className="anim-float absolute -bottom-7 left-6 hidden items-center gap-2 rounded-2xl bg-white px-4 py-3 text-slate-900 shadow-2xl sm:flex">
                <div className="rounded-xl bg-emerald-100 p-2 text-emerald-700">
                  <Gauge className="h-5 w-5" aria-hidden />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">Custo/km</p>
                  <p className="font-extrabold leading-none">R$ 1,42 <span className="text-xs font-semibold text-emerald-600">−8% no mês</span></p>
                </div>
              </div>
            </div>
          </div>

          <p className="mt-16 text-center text-xs font-bold uppercase tracking-[0.2em] text-stone-500">
            Para transportadoras · locadoras · serviços externos · construção · agronegócio · provedores
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {SEGMENTS.map((s) => (
              <span key={s} className="rounded-full border border-white/15 px-3 py-1 text-xs font-semibold text-stone-300">
                {s}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* ── Como funciona ────────────────────────────────── */}
      <section className="mx-auto max-w-7xl px-4 py-16 md:py-24">
        <p className="text-center text-xs font-bold uppercase tracking-[0.2em] text-accent">Como funciona</p>
        <h2 className="mx-auto mt-3 max-w-2xl text-center text-3xl font-extrabold tracking-tight sm:text-4xl">
          Do papel para a operação em três passos
        </h2>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <Reveal key={s.step} delayMs={i * 120}>
            <div className="h-full rounded-3xl border border-border bg-card p-7 transition hover:-translate-y-1 hover:shadow-xl">
              <p className="text-sm font-extrabold text-accent">{s.step}</p>
              <h3 className="mt-2 text-xl font-extrabold">{s.title}</h3>
              <p className="mt-2 leading-relaxed text-muted-foreground">{s.desc}</p>
            </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ── Módulos ──────────────────────────────────────── */}
      <section id="modulos" className="border-y border-border bg-muted/40">
        <div className="mx-auto max-w-7xl px-4 py-16 md:py-24">
          <p className="text-center text-xs font-bold uppercase tracking-[0.2em] text-accent">Plataforma completa</p>
          <h2 className="mx-auto mt-3 max-w-2xl text-center text-3xl font-extrabold tracking-tight sm:text-4xl">
            Tudo que a operação precisa, num lugar só
          </h2>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {MODULES.map((m, i) => {
              const Icon = m.icon;
              return (
                <Reveal key={m.title} delayMs={(i % 4) * 90}>
                <div className="h-full rounded-3xl border border-border bg-card p-6 transition duration-300 hover:-translate-y-1 hover:shadow-xl">
                  <span className="inline-flex rounded-2xl bg-accent/10 p-3 text-accent">
                    <Icon className="h-6 w-6" aria-hidden />
                  </span>
                  <h3 className="mt-3 font-extrabold">{m.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{m.desc}</p>
                </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── Integrações / agentes ────────────────────────── */}
      <section className="mx-auto max-w-7xl px-4 py-16 md:py-24">
        <Reveal>
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-accent">API · Webhooks · MCP</p>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight sm:text-4xl">
              Sua frota dentro do seu sistema — e dos seus agentes
            </h2>
            <p className="mt-4 leading-relaxed text-muted-foreground">
              Cada consulta vira evento assinado no seu ERP/CRM. Sistemas externos usam chaves com escopos
              granulares por organização. E agentes de IA operam a plataforma pelo servidor MCP nativo:
              consultam custo/km, cadastram abastecimentos e devolvem cartões de ocorrência na conversa.
            </p>
            <ul className="mt-6 space-y-3 text-sm">
              {[
                [KeyRound, "Chaves de API por cliente, com escopos e revogação"],
                [Webhook, "Webhooks HMAC com retry persistente e log de entrega"],
                [Bot, "MCP + cartões A2UI para agentes acompanharem a operação"],
              ].map(([Icon, label]) => {
                const I = Icon as LucideIcon;
                return (
                  <li key={label as string} className="flex items-center gap-3">
                    <span className="rounded-xl bg-accent/10 p-2 text-accent"><I className="h-4 w-4" aria-hidden /></span>
                    <span className="font-medium">{label as string}</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="rounded-3xl border border-border bg-card p-5 shadow-xl">
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Evento recebido no seu ERP</p>
            <pre className="mt-3 overflow-x-auto rounded-2xl bg-stone-950 p-4 font-mono text-xs leading-relaxed text-slate-200">{`POST /webhooks/viofrota
X-Webhook-Signature: v1=9f2c…a41e
X-Webhook-Event: document.decoded

{
  "event": "document.decoded",
  "data": {
    "placa": "ABC1D23",
    "custoKmCents": 142,
    "ocorrencia": null
  }
}`}</pre>
            <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              <MapPin className="h-3.5 w-3.5" aria-hidden /> Telemetria e WhatsApp prontos para conectar quando sua operação estiver.
            </p>
          </div>
        </div>
        </Reveal>
      </section>

      {/* ── CTA final ────────────────────────────────────── */}
      <section className="relative overflow-hidden bg-stone-950 text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{ background: "radial-gradient(50rem 24rem at 50% 120%, rgba(234,88,12,.42), transparent 60%)" }}
        />
        <div className="relative mx-auto max-w-3xl px-4 py-20 text-center">
          <div className="mb-5 inline-flex rounded-2xl bg-orange-600/15 p-3 text-amber-300">
            <Truck className="h-7 w-7" aria-hidden />
          </div>
          <h2 className="text-3xl font-extrabold tracking-tight sm:text-5xl">
            Pare de apagar incêndio. <span className="font-serif italic font-medium text-amber-400">Comece a gerir.</span>
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-stone-300">
            Crie sua conta, escaneie o primeiro documento e veja o custo real da sua frota em minutos.
            Open source, sem cartão de crédito.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/auth" className="inline-flex items-center gap-2 rounded-full bg-orange-600 px-8 py-3.5 font-bold shadow-xl shadow-orange-600/30 transition hover:bg-orange-500">
              Começar agora <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <a href="https://github.com/consulta-dev-br/viofrota" target="_blank" rel="noopener noreferrer" className="rounded-full border border-white/25 px-8 py-3.5 font-bold transition hover:bg-white/10">
              Ver o código no GitHub
            </a>
          </div>
          <p className="mt-6 inline-flex items-center gap-2 text-xs text-stone-400">
            <ShieldCheck className="h-4 w-4" aria-hidden /> Dados criptografados · powered by consulta.dev.br
          </p>
        </div>
      </section>

      <footer className="border-t border-border bg-card">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-2">
            <Logo compact />
            <span className="text-muted-foreground">gestão ativa de frotas — open source (MIT)</span>
          </span>
          <p>
            Powered by{" "}
            <a href="https://consulta.dev.br" target="_blank" rel="noopener noreferrer" className="font-semibold text-accent">
              consulta.dev.br
            </a>{" "}
            · Leitura de QR Code VIO
          </p>
        </div>
      </footer>

    </div>
  );
}
