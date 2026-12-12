import { getCurrentUser } from "@/lib/auth";
import { Car, ClipboardCheck, Truck, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-8 px-6 py-16">
      <div className="space-y-4">
        <p className="text-sm font-semibold uppercase tracking-widest text-accent">viofrota</p>
        <h1 className="text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
          Validação de CNH, CIN e CRLV-e na cadência da sua operação
        </h1>
        <p className="text-lg text-muted-foreground">
          SaaS open source para frotas, locadoras, apps de transporte e portaria. Lê o QR Code VIO,
          valida os dados e integra com o seu sistema — pela API do consulta.dev.br.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link
            href="/auth"
            className="rounded-xl bg-accent px-6 py-3 text-sm font-bold text-accent-foreground shadow-lg transition hover:opacity-90"
          >
            Entrar / Criar conta
          </Link>
          <a
            href="https://github.com/consulta-dev-br/viofrota"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-xl border border-border bg-card px-6 py-3 text-sm font-bold transition hover:bg-muted"
          >
            Ver no GitHub
          </a>
        </div>
      </div>

      <div className="grid gap-4 border-t border-border pt-8 sm:grid-cols-2">
        {(
          [
            [Users, "Motoristas (CNH/CIN)", "Cadastro automático com nome, CPF, nascimento e validade — com checagem de idade."],
            [Car, "Veículos (CRLV-e)", "Confere placa, Renavam, chassi, marca/modelo e proprietário contra o formulário."],
            [Truck, "Frotas e transporte", "Motorista + veículo no mesmo fluxo, com acompanhamento de vencimentos."],
            [ClipboardCheck, "Portaria e check-in", "Leitura rápida de CNH/CIN com registro de acesso e regra de liberação."],
          ] as Array<[LucideIcon, string, string]>
        ).map(([Icon, title, description]) => (
          <div key={title} className="rounded-2xl border border-border bg-card p-5">
            <span className="mb-3 inline-flex rounded-xl bg-accent/10 p-2.5 text-accent">
              <Icon className="h-5 w-5" aria-hidden />
            </span>
            <h2 className="font-bold">{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          </div>
        ))}
      </div>

      <footer className="border-t border-border pt-6 text-xs text-muted-foreground">
        Powered by{" "}
        <a href="https://consulta.dev.br" target="_blank" rel="noopener noreferrer" className="font-semibold text-accent">
          consulta.dev.br
        </a>{" "}
        · Leitura de QR Code VIO
      </footer>
    </main>
  );
}
