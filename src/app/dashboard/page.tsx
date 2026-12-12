import Link from "next/link";

const CARDS = [
  {
    href: "/dashboard/motoristas",
    title: "Motoristas",
    description: "Cadastrar CNH/CIN lendo o QR Code — nome, CPF, nascimento e validade com checagem de idade.",
  },
  {
    href: "/dashboard/veiculos",
    title: "Veículos",
    description: "Validar CRLV-e — placa, Renavam, chassi, marca/modelo e proprietário contra o formulário.",
  },
  {
    href: "/dashboard/checkin",
    title: "Check-in / Portaria",
    description: "Leitura rápida de documento com sugestão de liberação para o seu sistema decidir.",
  },
  {
    href: "/dashboard/consultas",
    title: "Consultas",
    description: "Histórico completo de todas as leituras — campos, foto do documento, sucesso ou falha.",
  },
  {
    href: "/dashboard/frota",
    title: "Frota e abastecimento",
    description: "Veículos, abastecimentos e custo/km da organização.",
  },
  {
    href: "/dashboard/operacoes",
    title: "Operações",
    description: "Ocorrências, reservas e ordens de serviço com fluxo completo.",
  },
  {
    href: "/dashboard/financeiro",
    title: "Financeiro",
    description: "Despesas em centavos por competência, com rateio exato.",
  },
  {
    href: "/dashboard/automacoes",
    title: "Automações",
    description: "Regras com preview, aprovação por token e execução deduplicada.",
  },
  {
    href: "/dashboard/vencimentos",
    title: "Vencimentos",
    description: "CNH/CIN a vencer ou vencidos na janela escolhida, com resumo por e-mail.",
  },
  {
    href: "/dashboard/webhooks",
    title: "Webhooks",
    description: "Receba cada consulta no seu CRM/ERP com assinatura HMAC, retry e log de entrega.",
  },
  {
    href: "/dashboard/demo",
    title: "Demo da API",
    description: "Chame /api/v1/decode e veja o JSON bruto que a API do consulta.dev.br retorna.",
  },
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
      <div className="grid gap-4 sm:grid-cols-2">
        {CARDS.map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="rounded-2xl border border-border bg-card p-6 transition hover:border-accent/60 hover:shadow-lg"
          >
            <h2 className="font-bold">{card.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{card.description}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
