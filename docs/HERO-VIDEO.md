# Vídeo cinematográfico do hero — storyboard + manifesto

> Status em 12/12/2026: **gerado no Gemini (Chrome do operador, logado)** e
> comprimido localmente. Antes disso, uma versão procedural (Python/PIL +
> ffmpeg, `scripts/render-hero-video.py`) foi gerada e serviu de placeholder;
> as tentativas via `litellm-video` (proxy `:4000` fora do ar) e
> `generate_video` do ambiente ("balance is empty") estão no histórico do chat.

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

## Manifesto (geração via Gemini no Chrome do operador)

- Arquivo: `public/media/hero-frota.mp4` (+ `hero-frota-poster.jpg`, frame de 2s)
- Duração / resolução / codec / tamanho: 10s · 1280×720 · H.264 sem áudio · ~782 KB (comprimido de 3,6 MB com crf 27)
- Prompt usado: o da seção "Prompt efetivamente tentado" acima (tracking aéreo, amanhecer, sem texto/logos)
- Modelo/ferramenta e data: **Gemini (conta do operador, Chrome logado)**, geração "Criar vídeo" 16:9, 12/12/2026; download pelo botão "Baixar vídeo" do Gemini; pós-processamento ffmpeg (compressão + remoção de áudio)
- Revisão visual: caminhão branco em rodovia ao amanhecer, composição com espaço escuro à esquerda para o texto; pôster conferido; hero conferido por screenshot com o vídeo tocando sob overlay gradiente e mockup de vidro
- Nota: a versão procedural anterior (`scripts/render-hero-video.py`) continua no repo como alternativa executável sem IA; tentativas por `litellm-video` (proxy `:4000` fora do ar) e `generate_video` do ambiente (saldo zerado) estão registradas no histórico do chat.
