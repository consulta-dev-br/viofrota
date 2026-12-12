import Link from "next/link";
import {
  Bot,
  CalendarClock,
  Car,
  ClipboardCheck,
  Gauge,
  History,
  PlayCircle,
  Users,
  Wallet,
  Webhook,
  Wrench,
  type LucideIcon,
} from "lucide-react";

interface Card {
  href: string;
  title: string;
  description: string;
  icon: LucideIcon;
}

const CARDS: Card[] = [
  { href: "/dashboard/motoristas", title: "Motoristas", description: "Cadastrar CNH/CIN lendo o QR Code — nome, CPF, nascimento e validade com checagem de idade.", icon: Users },
  { href: "/dashboard/veiculos", title: "Veículos (QR)", description: "Validar CRLV-e — placa, Renavam, chassi, marca/modelo e proprietário contra o formulário.", icon: Car },
  { href: "/dashboard/checkin", title: "Check-in / Portaria", description: "Leitura rápida de documento com sugestão de liberação para o seu sistema decidir.", icon: ClipboardCheck },
  { href: "/dashboard/consultas", title: "Consultas", description: "Histórico completo de todas as leituras — campos, foto do documento, sucesso ou falha.", icon: History },
  { href: "/dashboard/frota", title: "Frota e abastecimento", description: "Veículos, abastecimentos e custo/km da organização.", icon: Gauge },
  { href: "/dashboard/operacoes", title: "Operações", description: "Ocorrências, reservas e ordens de serviço com fluxo completo.", icon: Wrench },
  { href: "/dashboard/financeiro", title: "Financeiro", description: "Despesas em centavos por competência, com rateio exato.", icon: Wallet },
  { href: "/dashboard/automacoes", title: "Automações", description: "Regras com preview, aprovação por token e execução deduplicada.", icon: Bot },
  { href: "/dashboard/vencimentos", title: "Vencimentos", description: "CNH/CIN a vencer ou vencidos na janela escolhida, com resumo por e-mail.", icon: CalendarClock },
  { href: "/dashboard/webhooks", title: "Webhooks", description: "Receba cada consulta no seu CRM/ERP com assinatura HMAC, retry e log de entrega.", icon: Webhook },
  { href: "/dashboard/demo", title: "Demo da API", description: "Chame /api/v1/decode e veja o JSON bruto que a API do consulta.dev.br retorna.", icon: PlayCircle },
];

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Resumo</h1>
        <p className="text-sm text-muted-foreground">
          Escolha um fluxo para começar. Cada leitura usa a API do consulta.dev.br com a chave configurada no servidor.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.href}
              href={card.href}
              className="group rounded-2xl border border-border bg-card p-6 transition hover:border-accent/60 hover:shadow-lg"
            >
              <span className="mb-3 inline-flex rounded-xl bg-accent/10 p-2.5 text-accent transition group-hover:bg-accent group-hover:text-accent-foreground">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <h2 className="font-bold">{card.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{card.description}</p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
