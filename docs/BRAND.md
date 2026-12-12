# Identidade visual — viofrota

## Logotipo

Marca em **quadrado arredondado com gradiente azul** (`#0ea5e9 → #2563eb`):
o **V desenhado como rota** — traço contínuo que desce e um destino (ponto)
no topo direito. O "V" é viofrota; a rota é o negócio (frota em movimento).

- Componente: `src/components/Logo.tsx` (`LogoMark` = símbolo; `Logo` = símbolo + nome)
- Favicon: `src/app/icon.svg` (mesmo desenho)
- Nome: **viofrota** (vio em destaque neutro, frota no azul da marca)
- Assinatura: "GESTÃO DE FROTAS" em caixa alta espaçada sob o nome

## Cores

| Uso | Valor |
|---|---|
| Gradiente da marca | `#0ea5e9` (sky-500) → `#2563eb` (blue-600) |
| Ação primária / links | azul do tema (`--accent`, hsl 217 91% 53%) |
| Fundo escuro (hero/CTA) | slate-950 com brilhos radiais sky/blue |
| Superfícies | branco/escuro via variáveis `--card` (tema claro/escuro automático) |
| Sucesso / alerta / erro | verde / âmbar / vermelho do tema |

## Uso

- Mínimo: 28px de altura para o conjunto; símbolo isolado ≥24px.
- Área de respiro: altura do ponto de destino ao redor da marca.
- **Não**: rotacionar, esticar, trocar o gradiente por cor chapada diferente,
  usar sobre foto sem contraste, redesenhar o "V", ou usar a marca de terceiros (consulta.dev.br é crédito de rodapé, não co-marca).
- Em fundos escuros, usar a variante `light` (texto branco, "frota" continua no azul da marca).

## Voz

Direta e operacional, PT-BR: verbo no imperativo quando convida ("Escaneie",
"Comece agora"), benefício antes da função, números sempre com fonte/período.
Sem promessas de economia não medidas (ver postura da especificação em `docs/frotas/`).
