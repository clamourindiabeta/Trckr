"use client";

import { motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { useEffect } from "react";
import type { ClimberStyle, UiSceneMode } from "@/config/tokens";

export type ResolvedScene =
  | "morning"
  | "dawn"
  | "afternoon"
  | "evening"
  | "night";

export function resolveActiveScene(
  mode: UiSceneMode,
  hour: number,
): ResolvedScene {
  if (mode !== "auto") return mode;
  const h = ((Math.trunc(hour) % 24) + 24) % 24;
  if (h >= 5 && h < 7) return "dawn";
  if (h >= 7 && h < 12) return "morning";
  if (h >= 12 && h < 17) return "afternoon";
  if (h >= 17 && h < 21) return "evening";
  return "night";
}

export function isSafeAvatarUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return trimmed;
  } catch {
    return null;
  }
  return null;
}

export interface TrailPoint {
  x: number;
  y: number;
}

/** Waypoints winding from the base flag up the central alpine peak to the summit (lower half for open sky). */
export const MOUNTAIN_TRAIL_POINTS: ReadonlyArray<TrailPoint> = [
  { x: 678, y: 368 },
  { x: 726, y: 342 },
  { x: 786, y: 318 },
  { x: 748, y: 286 },
  { x: 814, y: 256 },
  { x: 788, y: 222 },
  { x: 836, y: 184 },
];

export function getClimberPointOnTrail(progressPct: number): TrailPoint {
  const safe = Number.isFinite(progressPct) ? progressPct : 0;
  const t = Math.max(0, Math.min(100, safe)) / 100;
  const segments = MOUNTAIN_TRAIL_POINTS.length - 1;
  const scaled = t * segments;
  const idx = Math.min(segments - 1, Math.floor(scaled));
  const localT = scaled - idx;
  const a = MOUNTAIN_TRAIL_POINTS[idx];
  const b = MOUNTAIN_TRAIL_POINTS[idx + 1];
  return {
    x: Math.round((a.x + (b.x - a.x) * localT) * 10) / 10,
    y: Math.round((a.y + (b.y - a.y) * localT) * 10) / 10,
  };
}

/** Returns parabolic sky arc coordinates for sun/moon driven by scene & local hour. */
function getCelestialArcPosition(scene: ResolvedScene): { cx: number; cy: number; t: number } {
  const tMap: Readonly<Record<ResolvedScene, number>> = {
    dawn: 0.14,
    morning: 0.34,
    afternoon: 0.56,
    evening: 0.84,
    night: 0.66,
  };
  const t = tMap[scene];
  const cx = Math.round(420 + t * 760);
  const arch = 4 * t * (1 - t); // 0 at horizons, 1 at zenith
  // Keep zenith low enough that full sun rays (r=76) always clear the top edge by >= 45 SVG units.
  const cy = Math.round(176 - arch * 54);
  return { cx, cy, t };
}

interface ScenePalette {
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  hazeColor: string;
  hazeOpacity: number;
  orbColor: string;
  orbCorona: string;
  rimLight: string;
  rimOpacity: number;
  cloudFill: string;
  cloudOpacity: number;
  farMountain: string;
  midMountain: string;
  heroLight: string;
  heroShade: string;
  heroSnow: string;
  nearHill: string;
  pineFill: string;
  pineSoft: string;
  cabinWall: string;
  cabinRoof: string;
  cabinWindow: string;
  cabinGlowOpacity: number;
  trailColor: string;
  trailFlag: string;
  climberBg: string;
  climberFg: string;
  isNight: boolean;
}

const SCENE_PALETTES: Readonly<Record<ResolvedScene, ScenePalette>> = {
  morning: {
    skyTop: "#C6E2F2",
    skyMid: "#E5EFF2",
    skyBottom: "#FCE8D3",
    hazeColor: "#FFF3DC",
    hazeOpacity: 0.42,
    orbColor: "#FFF7DC",
    orbCorona: "#F8C894",
    rimLight: "#FFE7BA",
    rimOpacity: 0.62,
    cloudFill: "#FFFFFF",
    cloudOpacity: 0.82,
    farMountain: "#A8C1CF",
    midMountain: "#8CAEB0",
    heroLight: "#96B7AD",
    heroShade: "#759A92",
    heroSnow: "#F6FAF8",
    nearHill: "#7BA28A",
    pineFill: "#527864",
    pineSoft: "#669079",
    cabinWall: "#D7B49E",
    cabinRoof: "#6D544A",
    cabinWindow: "#FFE5A3",
    cabinGlowOpacity: 0.25,
    trailColor: "#FFFFFF",
    trailFlag: "#E9A178",
    climberBg: "#47705A",
    climberFg: "#FFFFFF",
    isNight: false,
  },
  dawn: {
    skyTop: "#D5C8E8",
    skyMid: "#F4D1D6",
    skyBottom: "#FDE2C6",
    hazeColor: "#FFD7BA",
    hazeOpacity: 0.52,
    orbColor: "#FFF0D8",
    orbCorona: "#F5B08E",
    rimLight: "#FFD4B5",
    rimOpacity: 0.72,
    cloudFill: "#FFF5EE",
    cloudOpacity: 0.76,
    farMountain: "#B5A8C7",
    midMountain: "#9E9AB5",
    heroLight: "#A89CB0",
    heroShade: "#867D96",
    heroSnow: "#FCF2F4",
    nearHill: "#8C8D96",
    pineFill: "#5B646D",
    pineSoft: "#717A82",
    cabinWall: "#D6AE9C",
    cabinRoof: "#644D5A",
    cabinWindow: "#FFE2A1",
    cabinGlowOpacity: 0.36,
    trailColor: "#FFF6F0",
    trailFlag: "#E99B7F",
    climberBg: "#7E5D84",
    climberFg: "#FFFFFF",
    isNight: false,
  },
  afternoon: {
    skyTop: "#AAD4EE",
    skyMid: "#D4EAF6",
    skyBottom: "#F2F6F0",
    hazeColor: "#FFFFFF",
    hazeOpacity: 0.34,
    orbColor: "#FFFBE6",
    orbCorona: "#FCEBB8",
    rimLight: "#FFF8E1",
    rimOpacity: 0.48,
    cloudFill: "#FFFFFF",
    cloudOpacity: 0.86,
    farMountain: "#9BB9C8",
    midMountain: "#7EA5A2",
    heroLight: "#8EB1A6",
    heroShade: "#6E958C",
    heroSnow: "#F7FBFA",
    nearHill: "#6D977E",
    pineFill: "#466F59",
    pineSoft: "#5C8970",
    cabinWall: "#D4B096",
    cabinRoof: "#6B5246",
    cabinWindow: "#FFF1C4",
    cabinGlowOpacity: 0.14,
    trailColor: "#FFFFFF",
    trailFlag: "#E08E68",
    climberBg: "#47705A",
    climberFg: "#FFFFFF",
    isNight: false,
  },
  evening: {
    skyTop: "#6D5F8A",
    skyMid: "#C9899C",
    skyBottom: "#F5B891",
    hazeColor: "#F6A882",
    hazeOpacity: 0.48,
    orbColor: "#FFE2B8",
    orbCorona: "#EB8D70",
    rimLight: "#FFC89B",
    rimOpacity: 0.78,
    cloudFill: "#FADDD4",
    cloudOpacity: 0.58,
    farMountain: "#7B6A8A",
    midMountain: "#645C75",
    heroLight: "#766980",
    heroShade: "#564F68",
    heroSnow: "#F5DDE0",
    nearHill: "#4B5758",
    pineFill: "#2F3E3D",
    pineSoft: "#3E4E4C",
    cabinWall: "#9F7A6D",
    cabinRoof: "#46353D",
    cabinWindow: "#FFD278",
    cabinGlowOpacity: 0.52,
    trailColor: "#FCEAE0",
    trailFlag: "#F4B08B",
    climberBg: "#6E4F76",
    climberFg: "#FFFFFF",
    isNight: false,
  },
  night: {
    skyTop: "#0F1726",
    skyMid: "#1B2938",
    skyBottom: "#293D45",
    hazeColor: "#8FB3C9",
    hazeOpacity: 0.14,
    orbColor: "#EEF3F5",
    orbCorona: "#9BC0D6",
    rimLight: "#B6D2E0",
    rimOpacity: 0.28,
    cloudFill: "#5C7888",
    cloudOpacity: 0.22,
    farMountain: "#263844",
    midMountain: "#1F3038",
    heroLight: "#2D4249",
    heroShade: "#1E2E35",
    heroSnow: "#CBD8DE",
    nearHill: "#172624",
    pineFill: "#101C1A",
    pineSoft: "#162522",
    cabinWall: "#564740",
    cabinRoof: "#262326",
    cabinWindow: "#FFD675",
    cabinGlowOpacity: 0.65,
    trailColor: "#C8DDD4",
    trailFlag: "#E9A178",
    climberBg: "#8FC3A1",
    climberFg: "#17201C",
    isNight: true,
  },
};

export interface SceneBackdropProps {
  scene: ResolvedScene;
  progressPct?: number;
  climberStyle?: ClimberStyle;
  avatarUrl?: string | null;
}

const STARS: ReadonlyArray<{ cx: number; cy: number; r: number; delay: string; dur: string }> = [
  { cx: 140, cy: 42, r: 1.4, delay: "0s", dur: "3.4s" },
  { cx: 245, cy: 96, r: 1.1, delay: "0.7s", dur: "4.6s" },
  { cx: 360, cy: 52, r: 1.5, delay: "1.4s", dur: "3.9s" },
  { cx: 470, cy: 118, r: 1.1, delay: "2.1s", dur: "4.2s" },
  { cx: 540, cy: 36, r: 1.6, delay: "0.5s", dur: "3.7s" },
  { cx: 640, cy: 78, r: 1.2, delay: "1.8s", dur: "4.9s" },
  { cx: 730, cy: 34, r: 1.3, delay: "1.1s", dur: "4.1s" },
  { cx: 815, cy: 92, r: 1.2, delay: "2.5s", dur: "3.8s" },
  { cx: 905, cy: 46, r: 1.5, delay: "0.2s", dur: "4.4s" },
  { cx: 1005, cy: 74, r: 1.1, delay: "1.6s", dur: "4.7s" },
  { cx: 1110, cy: 38, r: 1.4, delay: "0.9s", dur: "3.5s" },
  { cx: 1210, cy: 84, r: 1.6, delay: "2.2s", dur: "4.3s" },
  { cx: 1320, cy: 54, r: 1.3, delay: "0.4s", dur: "4.0s" },
  { cx: 1390, cy: 112, r: 1.1, delay: "1.3s", dur: "5.1s" },
  { cx: 290, cy: 136, r: 1.0, delay: "2.8s", dur: "4.8s" },
  { cx: 685, cy: 128, r: 1.0, delay: "0.6s", dur: "4.5s" },
  { cx: 1150, cy: 122, r: 1.2, delay: "1.9s", dur: "3.9s" },
  { cx: 415, cy: 148, r: 1.1, delay: "0.8s", dur: "4.2s" },
];

const TRAIL_PATH_D = MOUNTAIN_TRAIL_POINTS.map((pt, idx) =>
  idx === 0 ? `M${pt.x} ${pt.y}` : `L${pt.x} ${pt.y}`,
).join(" ");

export function SceneBackdrop({
  scene,
  progressPct = 0,
  climberStyle = "drawn",
  avatarUrl,
}: SceneBackdropProps) {
  const prefersReduced = useReducedMotion();
  const p = SCENE_PALETTES[scene];
  const orb = getCelestialArcPosition(scene);
  const climber = getClimberPointOnTrail(progressPct);
  const safeAvatar = climberStyle === "photo" ? isSafeAvatarUrl(avatarUrl) : null;
  const baseFlag = MOUNTAIN_TRAIL_POINTS[0];
  const summit = MOUNTAIN_TRAIL_POINTS[MOUNTAIN_TRAIL_POINTS.length - 1];

  // Subtle GPU mouse parallax depth (±5px max, disabled on touch & reduced-motion)
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const midX = useSpring(rawX, { stiffness: 90, damping: 24 });
  const midY = useSpring(rawY, { stiffness: 90, damping: 24 });

  useEffect(() => {
    if (prefersReduced) return;
    if (!window.matchMedia?.("(pointer: fine)").matches) return;
    const onMove = (e: MouseEvent) => {
      const nx = (e.clientX / window.innerWidth - 0.5) * 2;
      const ny = (e.clientY / window.innerHeight - 0.5) * 2;
      rawX.set(Math.max(-5, Math.min(5, nx * -5)));
      rawY.set(Math.max(-4, Math.min(4, ny * -4)));
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMove);
  }, [prefersReduced, rawX, rawY]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden transition-[background] duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{
        background: `linear-gradient(180deg, ${p.skyTop} 0%, ${p.skyMid} 52%, ${p.skyBottom} 100%)`,
      }}
    >
      <svg
        viewBox="0 0 1440 420"
        preserveAspectRatio="xMidYMax slice"
        className="h-full w-full"
      >
        <defs>
          <clipPath id="trckr-climber-avatar-clip">
            <circle cx="0" cy="0" r="11" />
          </clipPath>

          {/* Soft Rayleigh atmospheric scattering haze around the celestial body */}
          <radialGradient id="trckr-celestial-haze" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={p.hazeColor} stopOpacity={p.hazeOpacity} />
            <stop offset="48%" stopColor={p.orbCorona} stopOpacity={p.hazeOpacity * 0.45} />
            <stop offset="100%" stopColor={p.orbCorona} stopOpacity="0" />
          </radialGradient>

          {/* Multi-layered solar / lunar corona */}
          <radialGradient id="trckr-orb-corona" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={p.orbColor} stopOpacity="0.95" />
            <stop offset="32%" stopColor={p.orbCorona} stopOpacity="0.58" />
            <stop offset="68%" stopColor={p.orbCorona} stopOpacity="0.16" />
            <stop offset="100%" stopColor={p.orbCorona} stopOpacity="0" />
          </radialGradient>

          {/* Crescent moon shadow cutout mask */}
          <mask id="trckr-crescent-mask">
            <rect x="-40" y="-40" width="80" height="80" fill="white" />
            <circle cx="11" cy="-9" r="24" fill="black" />
          </mask>
        </defs>

        {/* Procedural twinkling starfield + delicate constellation + occasional shooting star (night scene) */}
        {p.isNight ? (
          <g fill="#EDF2EE">
            <polyline
              points="245,96 360,52 470,118 540,36 640,78"
              fill="none"
              stroke="#DCE8F0"
              strokeWidth="0.7"
              opacity="0.16"
            />
            <polyline
              points="1005,74 1110,38 1210,84 1320,54"
              fill="none"
              stroke="#DCE8F0"
              strokeWidth="0.7"
              opacity="0.14"
            />
            {STARS.map((star, idx) => (
              <circle
                key={idx}
                cx={star.cx}
                cy={star.cy}
                r={star.r}
                className="scene-star"
                style={{
                  animationDelay: star.delay,
                  animationDuration: star.dur,
                }}
              />
            ))}
            <g className="scene-shooting-star">
              <line
                x1="1260"
                y1="44"
                x2="1324"
                y2="16"
                stroke="#EDF2EE"
                strokeWidth="1.6"
                strokeLinecap="round"
                opacity="0.85"
              />
              <circle cx="1260" cy="44" r="1.8" fill="#FFFFFF" />
            </g>
          </g>
        ) : null}

        {/* Celestial body moving smoothly along parabolic arc (desktop/tablet; mobile uses dedicated orb below) */}
        <motion.g
          className="hidden sm:block"
          animate={{ x: orb.cx, y: orb.cy }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        >
          {/* Wide atmospheric scattering glow */}
          <circle cx="0" cy="0" r="195" fill="url(#trckr-celestial-haze)" />
          <circle cx="0" cy="0" r="88" fill="url(#trckr-orb-corona)" className="scene-orb-glow" />

          {p.isNight ? (
            /* Phase-accurate crescent moon with subtle lunar crater shading */
            <g>
              <g mask="url(#trckr-crescent-mask)">
                <circle cx="0" cy="0" r="28" fill={p.orbColor} />
                <circle cx="-11" cy="5" r="5" fill="#C4CFD4" opacity="0.45" />
                <circle cx="-4" cy="-12" r="3.4" fill="#C4CFD4" opacity="0.38" />
                <circle cx="-14" cy="-5" r="2.6" fill="#B8C5CB" opacity="0.4" />
                <circle cx="2" cy="14" r="4" fill="#C4CFD4" opacity="0.3" />
              </g>
            </g>
          ) : (
            /* Solar corona with gently rotating volumetric light rays */
            <g>
              <g className="scene-sun-rays" opacity="0.34">
                {Array.from({ length: 12 }).map((_, i) => (
                  <polygon
                    key={i}
                    points="0,0 -7,-76 7,-76"
                    fill={p.orbColor}
                    transform={`rotate(${i * 30})`}
                  />
                ))}
              </g>
              <circle cx="0" cy="0" r="28" fill={p.orbColor} opacity="0.96" />
              <circle cx="0" cy="0" r="21" fill="#FFFFFF" opacity="0.58" />
            </g>
          )}
        </motion.g>

        {/* Soft sunlit drifting clouds with subtle parallax */}
        <motion.g
          fill={p.cloudFill}
          opacity={p.cloudOpacity}
          style={prefersReduced ? undefined : { x: midX, y: midY }}
        >
          <path
            className="scene-cloud-a"
            d="M110 132c0-14 14-24 30-22 8-14 28-18 44-8 14-6 32 2 34 18 12 2 20 10 20 20H98c0-4 5-8 12-8Z"
          />
          <path
            className="scene-cloud-b"
            d="M590 108c0-11 11-20 24-18 6-12 24-16 38-7 12-5 27 2 29 15 10 2 17 8 17 16H580c0-3 4-6 10-6Z"
          />
          <path
            className="scene-cloud-c"
            d="M1190 144c0-12 12-20 26-18 7-12 25-16 40-8 12-5 29 2 31 16 10 2 18 8 18 16h-126c0-3 5-6 11-6Z"
          />
        </motion.g>

        {/* Far pastel alpine range sitting below open sky */}
        <motion.path
          className="scene-ridge-far"
          d="M0 322 L175 248 L355 298 L540 228 L730 288 L985 224 L1210 278 L1365 234 L1440 268 L1440 420 L0 420 Z"
          fill={p.farMountain}
          opacity="0.72"
          style={prefersReduced ? undefined : { x: midX }}
        />

        {/* Mid mountain ridge */}
        <path
          className="scene-ridge-mid"
          d="M0 348 L220 282 L415 330 L615 266 L915 316 L1165 264 L1340 318 L1440 288 L1440 420 L0 420 Z"
          fill={p.midMountain}
          opacity="0.88"
        />

        {/* Central snow-capped alpine peak with shaded facets & golden rim lighting */}
        <g className="scene-ridge-mid">
          <polygon points="596,386 836,178 836,386" fill={p.heroLight} />
          <polygon points="836,178 1072,386 836,386" fill={p.heroShade} />
          {/* Snow cap facets */}
          <polygon points="786,222 836,178 836,232 812,218" fill={p.heroSnow} opacity="0.94" />
          <polygon points="836,178 884,221 858,226 836,232" fill={p.heroSnow} opacity="0.76" />
          {/* Warm golden/silver rim lighting hugging peak edge */}
          <polyline
            points="596,386 836,178 1072,386"
            fill="none"
            stroke={p.rimLight}
            strokeWidth="2.2"
            opacity={p.rimOpacity}
            strokeLinejoin="round"
          />

          {/* Dotted winding trail from base flag to summit */}
          <path
            d={TRAIL_PATH_D}
            fill="none"
            stroke={p.trailColor}
            strokeWidth="2.5"
            strokeDasharray="4 7"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.88"
          />

          {/* Base flag */}
          <g transform={`translate(${baseFlag.x}, ${baseFlag.y})`}>
            <line x1="0" y1="0" x2="0" y2="-16" stroke={p.trailColor} strokeWidth="2" strokeLinecap="round" />
            <polygon points="0,-16 11,-12 0,-8" fill={p.trailFlag} />
          </g>

          {/* Summit milestone flag */}
          <g transform={`translate(${summit.x}, ${summit.y})`}>
            <line x1="0" y1="0" x2="0" y2="-18" stroke={p.trailColor} strokeWidth="2" strokeLinecap="round" />
            <polygon points="0,-18 13,-13 0,-8" fill={p.trailFlag} />
          </g>

          {/* Climber pin positioned along the trail by today's completion % */}
          <g
            className="scene-climber-pin"
            style={{ transform: `translate(${climber.x}px, ${climber.y - 12}px)` }}
          >
            <circle cx="0" cy="0" r="16" fill="#FFFFFF" opacity="0.28" />
            <polygon points="-5,9 5,9 0,16" fill="#FFFFFF" />
            <circle cx="0" cy="0" r="12.5" fill="#FFFFFF" />
            {safeAvatar ? (
              <image
                href={safeAvatar}
                x="-11"
                y="-11"
                width="22"
                height="22"
                preserveAspectRatio="xMidYMid slice"
                clipPath="url(#trckr-climber-avatar-clip)"
              />
            ) : (
              <g>
                <circle cx="0" cy="0" r="10.5" fill={p.climberBg} />
                <circle cx="-0.5" cy="-4.5" r="2.2" fill={p.climberFg} />
                <path
                  d="M-3.5 5.2 L-1.4 0.5 L1.5 2 L3.2 5.2 M-1.4 0.5 L1.2 -1.2 L3.8 1.2 M4.5 -1.5 L2.6 5.4"
                  fill="none"
                  stroke={p.climberFg}
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            )}
          </g>
        </g>

        {/* Foreground rolling hill, pines & cozy cabin */}
        <g className="scene-ridge-near">
          <path
            d="M0 368 Q280 320 560 364 T1140 348 T1440 364 L1440 420 L0 420 Z"
            fill={p.nearHill}
          />

          {/* Cozy cabin with warm glowing window lights */}
          <g transform="translate(468, 322)">
            <rect x="28" y="-4" width="6" height="14" rx="1" fill={p.cabinRoof} />
            <rect x="4" y="14" width="38" height="22" rx="1.5" fill={p.cabinWall} />
            <polygon points="-2,16 23,-2 48,16" fill={p.cabinRoof} />
            <rect x="12" y="24" width="8" height="12" rx="1" fill={p.cabinRoof} opacity="0.85" />
            <rect x="26" y="20" width="9" height="8" rx="1" fill={p.cabinWindow} />
            <circle cx="30.5" cy="24" r="14" fill={p.cabinWindow} opacity={p.cabinGlowOpacity} />
          </g>

          {/* Pine clusters */}
          <g fill={p.pineFill}>
            <path d="M92 364 L104 328 L116 364 Z M96 350 L104 322 L112 350 Z" />
            <path d="M122 368 L138 320 L154 368 Z M128 350 L138 314 L148 350 Z" />
            <path d="M432 356 L444 320 L456 356 Z M436 342 L444 314 L452 342 Z" />
            <path d="M522 358 L535 322 L548 358 Z M526 344 L535 316 L544 344 Z" />
            <path d="M1230 362 L1244 322 L1258 362 Z M1235 346 L1244 316 L1253 346 Z" />
            <path d="M1264 368 L1280 316 L1296 368 Z M1270 348 L1280 310 L1290 348 Z" />
          </g>
          <g fill={p.pineSoft} opacity="0.9">
            <path d="M158 370 L168 340 L178 370 Z" />
            <path d="M554 362 L563 336 L572 362 Z" />
            <path d="M620 366 L630 338 L640 366 Z" />
            <path d="M1200 364 L1210 336 L1220 364 Z" />
            <path d="M1304 370 L1316 336 L1328 370 Z" />
          </g>
        </g>
      </svg>

      {/* Dedicated mobile celestial body positioned cleanly in open sky below top-right pill */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-5 top-[68px] z-0 flex h-16 w-16 items-center justify-center sm:hidden"
      >
        <span
          className="absolute -inset-6 rounded-full"
          style={{
            background: `radial-gradient(circle, ${p.orbCorona} 0%, ${p.hazeColor} 40%, transparent 72%)`,
            opacity: p.isNight ? 0.55 : 0.72,
          }}
        />
        <svg viewBox="-48 -48 96 96" className="relative h-16 w-16 overflow-visible">
          <defs>
            <mask id="trckr-mobile-crescent-mask">
              <rect x="-48" y="-48" width="96" height="96" fill="white" />
              <circle cx="11" cy="-9" r="24" fill="black" />
            </mask>
          </defs>
          {p.isNight ? (
            <g mask="url(#trckr-mobile-crescent-mask)">
              <circle cx="0" cy="0" r="27" fill={p.orbColor} />
              <circle cx="-11" cy="5" r="4.8" fill="#C4CFD4" opacity="0.45" />
              <circle cx="-4" cy="-12" r="3.2" fill="#C4CFD4" opacity="0.38" />
              <circle cx="-14" cy="-5" r="2.4" fill="#B8C5CB" opacity="0.4" />
              <circle cx="2" cy="14" r="3.8" fill="#C4CFD4" opacity="0.3" />
            </g>
          ) : (
            <g>
              <g className="scene-sun-rays" opacity="0.35">
                {Array.from({ length: 12 }).map((_, i) => (
                  <polygon
                    key={i}
                    points="-2.5,-34 2.5,-34 0,-46"
                    fill={p.orbColor}
                    transform={`rotate(${i * 30})`}
                  />
                ))}
              </g>
              <circle cx="0" cy="0" r="26" fill={p.orbColor} opacity="0.96" />
              <circle cx="0" cy="0" r="19" fill="#FFFFFF" opacity="0.58" />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
