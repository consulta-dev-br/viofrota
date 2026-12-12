# Vídeo cinematográfico do hero — storyboard (NÃO executado)

> Status em 12/12/2026: **gerado localmente de forma procedural** (sem IA paga):
> desenho quadro a quadro em Python/PIL (`scripts/render-hero-video.py`) +
> ffmpeg (H.264, vinheta, grão). As tentativas por IA foram: `litellm-video`
> (proxy local `:4000` fora do ar) e `generate_video` do ambiente
> ("balance is empty") — o prompt abaixo fica como referência para uma
> versão fotográfica futura, se desejada.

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

## Manifesto (geração procedural local)

- Arquivo: `public/media/hero-frota.mp4` (+ `hero-frota-poster.jpg`)
- Duração / resolução / codec / tamanho: 8s · 1280×720 · H.264 · ~253 KB (30fps, sem áudio)
- Prompt usado: o da seção "Prompt" era para IA; a versão entregue foi **desenhada em código**
  (`scripts/render-hero-video.py`): céu de amanhecer em gradiente, sol baixo, montanhas em
  parallax, postes passando, caminhão em perfil com logo V-rota na lateral, rodas girando,
  marcações da pista em movimento, vinheta + grão via ffmpeg.
- Modelo/ferramenta e data: Python/PIL + ffmpeg 8.1, 12/12/2026 (sem crédito de IA)
- Revisão visual: pôster conferido (composição limpa; estilo ilustração flat intencional);
  hero conferido por screenshot no servidor local. Em movimento: tracking lateral com
  parallax — loop de 8s adequado a fundo ambiente sob overlay.
