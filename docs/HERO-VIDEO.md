# Vídeo cinematográfico do hero — storyboard (NÃO executado)

> Status em 12/12/2026: **prompt pronto, geração não executada.**
> Tentativas: `litellm-video` (proxy LiteLLM local `:4000` fora do ar) e
> `generate_video` do ambiente (saldo OpenCode zerado — erro
> "Your balance is empty"). Nenhum arquivo de vídeo foi gerado; não há
> `<video>` quebrado na página. Quando houver crédito/modelo, gerar e
> commitar o MP4 + este manifesto preenchido.

## Cena pretendida

- **Assunto**: caminhão de frota branco moderno em rodovia ao amanhecer
- **Câmera**: aérea de acompanhamento (tracking), empurrando para frente
- **Luz**: sol dourado baixo, sombras azul-profundo, névoa leve
- **Duração/enquadramento**: 8s, 16:9, 720p, mudo, loop implícito (final ≈ início)
- **Uso**: fundo do hero escuro (`object-cover`, opacidade ~40% sob overlay slate-950/70), texto sempre sobre overlay — nunca só no vídeo

## Prompt efetivamente tentado

```
Cinematic aerial tracking shot of a modern white fleet truck driving on a
highway at dawn, golden sunrise light, deep blue shadows, smooth drone
camera pushing forward alongside the truck, subtle atmosphere haze,
premium automotive commercial style, dark moody color grade,
no text, no logos, no people faces visible
```

## Integração quando gerar (5 min)

1. Salvar como `public/media/hero-frota.mp4` (720p; comprimir para ≤5 MB se preciso).
2. Extrair pôster: `ffmpeg -i hero-frota.mp4 -frames:v 1 -q:v 3 public/media/hero-frota-poster.jpg` (frame do 1º segundo).
3. No hero da landing, trocar o bloco de brilho por:
   `<video autoplay muted loop playsinline poster="/media/hero-frota-poster.jpg" className="...">`
   com `prefers-reduced-motion` → não autoplay (mostrar só o pôster).
4. Preencher o manifesto abaixo e commitar vídeo + pôster + manifesto.

## Manifesto (preencher na geração)

- Arquivo:
- Duração / resolução / codec / tamanho:
- Prompt usado (acima):
- Modelo/ferramenta e data:
- Revisão visual: enquadramento desktop/mobile, deformações, texto indesejado (sim/não + notas)
