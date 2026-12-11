import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "viofrota — validação de documentos VIO para frotas e transporte",
  description:
    "SaaS open source de validação de CNH, CIN e CRLV-e via QR Code VIO, construído sobre a API do consulta.dev.br.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
