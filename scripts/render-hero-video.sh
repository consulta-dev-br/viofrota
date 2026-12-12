#!/usr/bin/env bash
# Renderiza o clipe do hero a partir da imagem gerada:
# push-in lento (zoompan), grade escura cinematográfica e grão sutil.
# Uso: bash scripts/render-hero-video.sh public/media/hero-frota.jpg
set -euo pipefail

SRC="${1:-public/media/hero-frota.jpg}"
OUT="public/media/hero-frota.mp4"

ffmpeg -y -loop 1 -i "$SRC" -vf \
  "scale=2560:1440:force_original_aspect_ratio=increase,crop=2560:1440,zoompan=z='min(zoom+0.0009,1.18)':d=240:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1280x720:fps=30,eq=contrast=1.06:saturation=1.08,format=yuv420p" \
  -t 8 -c:v libx264 -preset medium -crf 26 -movflags +faststart "$OUT"

ffmpeg -y -ss 1 -i "$OUT" -frames:v 1 -q:v 3 public/media/hero-frota-poster.jpg >/dev/null 2>&1
echo "OK: $OUT ($(du -h "$OUT" | cut -f1)) + pôster"
ffprobe -v error -show_entries format=duration,size -of default=noprint_wrappers=1 "$OUT"
