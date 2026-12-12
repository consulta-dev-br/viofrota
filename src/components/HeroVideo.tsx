"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Fundo cinematográfico do hero (clipe gerado localmente por
 * scripts/render-hero-video.py). Com prefers-reduced-motion, não toca:
 * fica o pôster estático.
 */
export default function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      setReduced(mq.matches);
      const video = ref.current;
      if (!video) return;
      if (mq.matches) video.pause();
      else void video.play().catch(() => undefined);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  return (
    <video
      ref={ref}
      className="absolute inset-0 h-full w-full object-cover opacity-35"
      style={{ objectPosition: "72% 50%" }}
      src="/media/hero-frota.mp4"
      poster="/media/hero-frota-poster.jpg"
      autoPlay={!reduced}
      muted
      loop
      playsInline
      aria-hidden
      preload="metadata"
    />
  );
}
