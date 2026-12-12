#!/usr/bin/env python3
"""Renderiza o clipe do hero (1280x720, 8s, 30fps) quadro a quadro com PIL.

Cena desenhada programaticamente (sem geração por IA paga): caminhão de frota
em perfil sob céu de amanhecer, câmera de tracking lateral, parallax de
montanhas, postes e marcações da pista, rodas girando, sol baixo com brilho,
vinheta e grão via ffmpeg. Saída: public/media/hero-frota.mp4 + pôster.
"""
import math
import os
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFilter

W, H, FPS, SECONDS = 1280, 720, 30, 8
FRAMES = FPS * SECONDS
HORIZON = 470

# Céu em gradiente (topo -> horizonte) com faixa âmbar do amanhecer.
SKY_TOP = (4, 10, 24)
SKY_MID = (10, 32, 66)
SKY_LOW = (24, 58, 102)
AMBER = (245, 158, 11)


def lerp(a, b, t):
    return tuple(int(x + (y - x) * t) for x, y in zip(a, b))


def sky_gradient():
    img = Image.new("RGB", (W, H))
    px = img.load()
    for y in range(HORIZON):
        t = y / HORIZON
        if t < 0.55:
            color = lerp(SKY_TOP, SKY_MID, t / 0.55)
        elif t < 0.88:
            color = lerp(SKY_MID, SKY_LOW, (t - 0.55) / 0.33)
        else:
            color = lerp(SKY_LOW, AMBER, (t - 0.88) / 0.12 * 0.55)
        for x in range(W):
            px[x, y] = color
    return img


SKY = sky_gradient()


def draw_frame(t: float) -> Image.Image:
    img = SKY.copy()
    d = ImageDraw.Draw(img, "RGBA")

    # Sol baixo + brilho
    sun_x, sun_y = 980, 430
    for r, alpha in [(180, 14), (120, 26), (70, 48)]:
        d.ellipse([sun_x - r, sun_y - r, sun_x + r, sun_y + r], fill=(245, 170, 60, alpha))
    d.ellipse([sun_x - 34, sun_y - 34, sun_x + 34, sun_y + 34], fill=(254, 205, 106, 230))

    # Nuvens lentas (camada separada, desfocada)
    cloud = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    cd = ImageDraw.Draw(cloud)
    for i, (cx, cy, cw) in enumerate([(220, 110, 190), (560, 70, 150), (1050, 150, 220), (380, 190, 130)]):
        x = (cx - t * (4 + i * 2)) % (W + 260) - 130
        cd.ellipse([x, cy, x + cw, cy + 30], fill=(190, 205, 235, 40))
        cd.ellipse([x + cw * 0.22, cy - 18, x + cw * 0.72, cy + 18], fill=(190, 205, 235, 32))
    img.paste(Image.alpha_composite(img.convert("RGBA"), cloud.filter(ImageFilter.GaussianBlur(7))).convert("RGB"), (0, 0))
    d = ImageDraw.Draw(img, "RGBA")

    # Montanhas distantes (parallax lento, desenho duplicado p/ loop)
    for layer, (base_y, amp, color, speed) in enumerate([
        (HORIZON, 46, (13, 30, 56, 255), 6),
        (HORIZON + 6, 30, (8, 22, 44, 255), 14),
    ]):
        pts = []
        off = (t * speed) % 640
        for x in range(-640, W + 640, 80):
            peak = base_y - layer * 0 - (36 if (x // 80) % 2 == 0 else 10) - amp * 0.4 * math.sin(x * 0.011 + layer)
            pts.append((x - off, peak))
        pts += [(W, HORIZON + 30), (-640, HORIZON + 30)]
        d.polygon(pts, fill=color)

    # Estrada
    d.rectangle([0, HORIZON, W, H], fill=(13, 18, 28, 255))
    d.rectangle([0, HORIZON, W, HORIZON + 6], fill=(36, 48, 70, 255))
    # Faixa tracejada central em movimento (loop: deslocamento múltiplo do espaçamento)
    dash_w, gap = 90, 70
    period = dash_w + gap
    offset = (t * 340) % period
    y = 612
    x = -offset
    while x < W:
        d.rounded_rectangle([x, y, x + dash_w, y + 10], radius=5, fill=(226, 232, 240, 220))
        x += period
    d.rectangle([0, 700, W, 706], fill=(56, 72, 96, 255))

    # Postes passando rápido (parallax)
    pole_off = int(t * 260) % 420
    for px in range(-pole_off, W, 420):
        d.rectangle([px, 380, px + 7, HORIZON], fill=(10, 16, 28, 255))
        d.ellipse([px - 9, 366, px + 16, 386], fill=(29, 45, 74, 255))

    # ── Caminhão em perfil (câmera de tracking: posição fixa) ──
    bob = math.sin(t * 2.2) * 2.5
    gy = 648 + bob  # linha do solo sob as rodas
    # sombra
    d.ellipse([360, gy - 6, 1010, gy + 22], fill=(0, 0, 0, 120))
    # baú de carga
    d.rounded_rectangle([372, 292 + bob, 758, 560 + bob], radius=14, fill=(232, 238, 245, 255))
    d.rectangle([372, 470 + bob, 758, 492 + bob], fill=(37, 99, 235, 255))
    # logo "V-rota" na lateral do baú
    d.line([(470, 340 + bob), (540, 430 + bob), (610, 340 + bob)], fill=(37, 99, 235, 255), width=13, joint="curve")
    d.line([(596, 372 + bob), (626, 340 + bob)], fill=(14, 165, 233, 255), width=11)
    d.ellipse([617, 330 + bob, 637, 350 + bob], fill=(37, 99, 235, 255))
    # cabine
    d.polygon(
        [(758, 560 + bob), (758, 372 + bob), (812, 372 + bob), (892, 452 + bob), (916, 470 + bob), (916, 560 + bob)],
        fill=(203, 218, 235, 255),
    )
    d.polygon(
        [(812, 390 + bob), (874, 452 + bob), (812, 452 + bob)],
        fill=(125, 211, 252, 255),
    )
    d.rectangle([758, 520 + bob, 916, 560 + bob], fill=(37, 99, 235, 255))
    # farol + lanterna
    d.ellipse([900, 492 + bob, 930, 512 + bob], fill=(254, 220, 130, 255))
    d.ellipse([906, 496 + bob, 962, 516 + bob], fill=(254, 205, 100, 60))
    d.rectangle([372, 496 + bob, 386, 518 + bob], fill=(239, 68, 68, 255))
    # chassis
    d.rectangle([372, 552 + bob, 916, 578 + bob], fill=(15, 23, 42, 255))

    # Rodas girando
    for cx in (478, 836):
        cy = gy - 8
        r = 52
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(8, 12, 20, 255), outline=(71, 85, 105, 255), width=5)
        d.ellipse([cx - 20, cy - 20, cx + 20, cy + 20], fill=(148, 163, 184, 255))
        ang = t * 7.0
        for k in range(5):
            a = ang + k * (2 * math.pi / 5)
            d.line([(cx, cy), (cx + 38 * math.cos(a), cy + 38 * math.sin(a))], fill=(148, 163, 184, 255), width=4)

    # Véu de velocidade (linhas de luz atrás do caminhão)
    for i, yy in enumerate([330, 390, 500]):
        length = 90 + 40 * math.sin(t * 3 + i)
        x0 = 372 - length - (t * 60 + i * 47) % 180
        d.line([(x0, yy + bob), (372, yy + bob)], fill=(125, 211, 252, 70), width=3)

    return img.filter(ImageFilter.GaussianBlur(0.4))


def main() -> None:
    frames_dir = tempfile.mkdtemp(prefix="hero-frames-")
    poster = None
    for i in range(FRAMES):
        frame = draw_frame(i / FPS)
        path = os.path.join(frames_dir, f"f{i:04d}.png")
        frame.save(path)
        if i == 30:
            poster = frame.copy()
    out = os.path.join(os.path.dirname(__file__), "..", "public", "media", "hero-frota.mp4")
    subprocess.run(
        [
            "ffmpeg", "-y", "-framerate", str(FPS), "-i", os.path.join(frames_dir, "f%04d.png"),
            "-vf", "eq=contrast=1.05:saturation=1.08,noise=alls=5:allf=t,vignette=PI/5,format=yuv420p",
            "-c:v", "libx264", "-preset", "medium", "-crf", "26", "-movflags", "+faststart", out,
        ],
        check=True,
    )
    if poster:
        poster.save(os.path.join(os.path.dirname(out), "hero-frota-poster.jpg"), quality=88)
    print(f"OK {out}")


if __name__ == "__main__":
    main()
