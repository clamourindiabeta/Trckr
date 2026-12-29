"use client";

import { useEffect, useRef } from "react";
import type { SeasonId } from "@/lib/calendar/seasons";

interface Particle {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  rot: number;
  rotSpeed: number;
  alpha: number;
}

const PARTICLE_COUNTS: Readonly<Record<SeasonId, number>> = {
  winter: 48,
  spring: 30,
  summer: 28,
  autumn: 26,
};

function makeParticle(season: SeasonId, w: number, h: number, randomY: boolean): Particle {
  const baseVy =
    season === "winter"
      ? 0.45 + Math.random() * 0.85
      : season === "spring"
        ? 0.35 + Math.random() * 0.55
        : season === "autumn"
          ? 0.5 + Math.random() * 0.65
          : -0.18 - Math.random() * 0.25;
  return {
    x: Math.random() * w,
    y: randomY ? Math.random() * h : season === "summer" ? h + 8 : -10,
    r:
      season === "winter"
        ? 1.5 + Math.random() * 2.6
        : season === "summer"
          ? 1.8 + Math.random() * 3.0
          : 3.5 + Math.random() * 3.8,
    vx: (Math.random() - 0.5) * 0.35,
    vy: baseVy,
    phase: Math.random() * Math.PI * 2,
    rot: Math.random() * Math.PI * 2,
    rotSpeed: (Math.random() - 0.5) * 0.03,
    alpha: 0.45 + Math.random() * 0.45,
  };
}

export function SeasonalSceneCanvas({
  season,
  active,
}: {
  season: SeasonId;
  active: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active) return;
    if (typeof window !== "undefined") {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      if (document.documentElement.getAttribute("data-reduced-motion") === "true") return;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let width = 800;
    let height = 220;
    let pausedForHidden = document.hidden;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(200, rect.width);
      height = Math.max(120, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const count = PARTICLE_COUNTS[season];
    const particles: Particle[] = Array.from({ length: count }, () =>
      makeParticle(season, width, height, true),
    );

    const drawFrame = (t: number) => {
      if (pausedForHidden) return;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]!;
        const sway =
          season === "summer"
            ? Math.sin(t * 0.0008 + p.phase) * 0.35
            : Math.sin(t * 0.0012 + p.phase) * (season === "autumn" ? 0.9 : 0.45);
        p.x += p.vx + sway * 0.5;
        p.y += p.vy;
        p.rot += p.rotSpeed;

        if (season === "summer") {
          if (p.y < -12) particles[i] = makeParticle(season, width, height, false);
        } else if (p.y > height + 14) {
          particles[i] = makeParticle(season, width, height, false);
        }
        if (p.x < -16) p.x = width + 12;
        if (p.x > width + 16) p.x = -12;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = p.alpha;

        if (season === "winter") {
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(0, 0, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else if (season === "spring") {
          ctx.fillStyle = i % 2 === 0 ? "#fbd4df" : "#fff0f4";
          ctx.beginPath();
          ctx.ellipse(0, 0, p.r, p.r * 0.56, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (season === "autumn") {
          ctx.fillStyle =
            i % 3 === 0 ? "#e88846" : i % 3 === 1 ? "#f2b862" : "#c75d3c";
          ctx.beginPath();
          ctx.ellipse(0, 0, p.r * 1.1, p.r * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = "#ffeeb5";
          ctx.beginPath();
          ctx.arc(0, 0, p.r, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }

      rafId = window.requestAnimationFrame(drawFrame);
    };

    const onVisibility = () => {
      pausedForHidden = document.hidden;
      if (!pausedForHidden) {
        rafId = window.requestAnimationFrame(drawFrame);
      } else {
        window.cancelAnimationFrame(rafId);
      }
    };

    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    rafId = window.requestAnimationFrame(drawFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [season, active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}

export function SeasonalBackdropSvg({ season }: { season: SeasonId }) {
  if (season === "winter") {
    return (
      <svg aria-hidden="true" viewBox="0 0 1200 260" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
        {/* Soft moon glow */}
        <circle cx="960" cy="68" r="54" fill="#eef4ff" opacity="0.16" />
        <circle cx="960" cy="68" r="22" fill="#f5f8ff" opacity="0.72" />
        {/* Far snow-capped peaks */}
        <polygon points="0,260 0,175 160,92 310,164 490,74 660,156 840,86 1020,160 1200,104 1200,260" fill="#2c3d52" opacity="0.6" />
        <polygon points="490,74 548,120 490,132 435,112" fill="#f2f6fc" opacity="0.65" />
        <polygon points="840,86 894,126 840,136 786,118" fill="#f2f6fc" opacity="0.6" />
        <polygon points="160,92 204,126 160,134 114,120" fill="#eef3fa" opacity="0.55" />
        {/* Pine tree silhouettes */}
        <path d="M0,260 L0,192 Q280,148 580,206 T1200,186 L1200,260 Z" fill="#1c2a3a" opacity="0.82" />
        {[80, 125, 175, 980, 1030, 1090, 1145].map((x) => (
          <g key={x} transform={`translate(${x} 195)`} fill="#162230">
            <polygon points="0,-36 -14,-6 14,-6" />
            <polygon points="0,-20 -18,16 18,16" />
          </g>
        ))}
        {/* Tiny glowing cabin window dots */}
        <g transform="translate(888 188)">
          <rect x="0" y="0" width="32" height="22" rx="2" fill="#1b2430" />
          <polygon points="-4,2 16,-14 36,2" fill="#dce6f2" opacity="0.85" />
          <rect x="6" y="7" width="7" height="7" fill="#ffd98a" />
          <rect x="19" y="7" width="7" height="7" fill="#ffd98a" />
        </g>
        {/* Subtle string lights */}
        <path d="M0,12 Q300,36 600,16 T1200,18" fill="none" stroke="#fff6e0" strokeOpacity="0.28" strokeWidth="1" />
        {[90, 210, 330, 450, 570, 690, 810, 930, 1050].map((x, idx) => (
          <circle key={x} cx={x} cy={idx % 2 === 0 ? 22 : 16} r="2.6" fill="#ffe6a8" opacity="0.82" />
        ))}
      </svg>
    );
  }

  if (season === "spring") {
    return (
      <svg aria-hidden="true" viewBox="0 0 1200 260" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
        {/* Diagonal sunbeams */}
        <polygon points="120,0 260,0 440,260 220,260" fill="#ffffff" opacity="0.12" />
        <polygon points="480,0 600,0 760,260 560,260" fill="#ffffff" opacity="0.09" />
        <path d="M0,260 L0,180 Q280,128 620,178 T1200,152 L1200,260 Z" fill="#6f9e86" opacity="0.55" />
        <path d="M0,260 L0,206 Q360,166 760,208 T1200,190 L1200,260 Z" fill="#4f7c66" opacity="0.58" />
        {/* Cherry blossom boughs */}
        <circle cx="980" cy="40" r="64" fill="#fbd4df" opacity="0.34" />
        <circle cx="1060" cy="70" r="52" fill="#f7bdd0" opacity="0.32" />
        <circle cx="1140" cy="36" r="58" fill="#ffe2ea" opacity="0.36" />
      </svg>
    );
  }

  if (season === "summer") {
    return (
      <svg aria-hidden="true" viewBox="0 0 1200 260" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
        <circle cx="980" cy="84" r="78" fill="#fff0b8" opacity="0.24" />
        <circle cx="980" cy="84" r="34" fill="#fff4d4" opacity="0.72" />
        <ellipse cx="260" cy="64" rx="88" ry="18" fill="#ffffff" opacity="0.22" />
        <ellipse cx="640" cy="52" rx="72" ry="14" fill="#ffffff" opacity="0.18" />
        <path d="M0,260 L0,178 Q340,142 680,182 T1200,164 L1200,260 Z" fill="#2c697f" opacity="0.52" />
        <path d="M0,260 L0,208 Q360,182 760,214 T1200,198 L1200,260 Z" fill="#1e4f62" opacity="0.56" />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" viewBox="0 0 1200 260" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
      <circle cx="240" cy="80" r="68" fill="#ffd99a" opacity="0.18" />
      <path d="M0,260 L0,170 Q280,118 590,176 T1200,142 L1200,260 Z" fill="#7c3f2e" opacity="0.55" />
      <path d="M0,260 L0,200 Q340,162 720,206 T1200,182 L1200,260 Z" fill="#4f2920" opacity="0.68" />
    </svg>
  );
}
