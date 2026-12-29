"use client";

import { motion, useReducedMotion } from "framer-motion";

export interface SavingsJarSvgProps {
  percentage: number;
  label: string;
  idSuffix: string;
}

const BUBBLES = [
  { cx: 52, r: 3.2, delay: 0, dur: 3.4, drift: 4 },
  { cx: 78, r: 4.1, delay: 0.9, dur: 4.1, drift: -3 },
  { cx: 102, r: 2.8, delay: 1.7, dur: 3.2, drift: 3 },
  { cx: 66, r: 2.4, delay: 2.4, dur: 3.8, drift: -4 },
] as const;

/**
 * Translucent glass mason jar (w-40 h-52) with threaded rim, metallic lid,
 * spring-animated gradient liquid fill, gentle wave crest, rising bubbles,
 * and crisp vertical glass specular highlights.
 */
export function SavingsJarSvg({
  percentage,
  label,
  idSuffix,
}: SavingsJarSvgProps) {
  const prefersReduced = useReducedMotion();
  const safePct = Math.max(
    0,
    Math.min(100, Number.isFinite(percentage) ? percentage : 0),
  );

  // Inner glass cavity spans y = 46 .. 190 (height = 144)
  const cavityTop = 46;
  const cavityBottom = 190;
  const cavityHeight = cavityBottom - cavityTop;
  const targetY = cavityBottom - (safePct / 100) * cavityHeight;

  const clipId = `trckr-mason-clip-${idSuffix}`;
  const gradId = `trckr-mason-grad-${idSuffix}`;
  const lidId = `trckr-mason-lid-${idSuffix}`;
  const sheenId = `trckr-mason-sheen-${idSuffix}`;

  return (
    <svg
      viewBox="0 0 160 208"
      role="img"
      aria-label={`${label}: ${Math.round(safePct)}% saved`}
      className="h-52 w-40 shrink-0 select-none drop-shadow-[0_10px_22px_rgba(36,54,47,0.14)] dark:drop-shadow-[0_12px_28px_rgba(0,0,0,0.45)]"
    >
      <defs>
        {/* Inner cavity matching jar body silhouette */}
        <clipPath id={clipId}>
          <path d="M48 46 H112 C128 46 134 58 134 74 V168 C134 182 124 190 110 190 H50 C36 190 26 182 26 168 V74 C26 58 32 46 48 46 Z" />
        </clipPath>

        {/* Warm amber-gold -> theme accent primary gradient */}
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F0C77B" stopOpacity="0.95" />
          <stop offset="46%" stopColor="#D8B372" stopOpacity="0.92" />
          <stop offset="100%" stopColor="var(--accent-primary, #5F8D6E)" stopOpacity="0.96" />
        </linearGradient>

        {/* Metallic lid sheen */}
        <linearGradient id={lidId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#9EA8A1" />
          <stop offset="28%" stopColor="#DCE2DD" />
          <stop offset="68%" stopColor="#8E9891" />
          <stop offset="100%" stopColor="#B8C2BB" />
        </linearGradient>

        {/* Vertical specular glass reflection */}
        <linearGradient id={sheenId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.46" />
          <stop offset="35%" stopColor="#FFFFFF" stopOpacity="0.06" />
          <stop offset="78%" stopColor="#FFFFFF" stopOpacity="0.03" />
          <stop offset="100%" stopColor="#FFF5DE" stopOpacity="0.26" />
        </linearGradient>
      </defs>

      {/* Soft contact shadow */}
      <ellipse
        cx="80"
        cy="198"
        rx="44"
        ry="5.5"
        fill="var(--ink)"
        fillOpacity="0.1"
      />

      {/* Mason jar lid & threaded collar */}
      <rect x="44" y="10" width="72" height="16" rx="5" fill={`url(#${lidId})`} />
      <line x1="48" y1="15" x2="112" y2="15" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1.4" />
      <line x1="48" y1="21" x2="112" y2="21" stroke="#24362F" strokeOpacity="0.2" strokeWidth="1.2" />

      {/* Threaded glass neck rim */}
      <rect
        x="48"
        y="26"
        width="64"
        height="18"
        rx="4"
        fill="var(--surface)"
        fillOpacity="0.45"
        stroke="var(--ink)"
        strokeOpacity="0.24"
        strokeWidth="1.8"
      />
      <path d="M50 32 H110 M50 38 H110" stroke="var(--ink)" strokeOpacity="0.16" strokeWidth="1.3" />

      {/* Translucent back wall of mason jar */}
      <path
        d="M48 44 H112 C130 44 136 57 136 74 V168 C136 184 125 192 110 192 H50 C35 192 24 184 24 168 V74 C24 57 30 44 48 44 Z"
        fill="var(--surface)"
        fillOpacity="0.28"
      />

      {/* Spring-animated gradient liquid + wave crest + rising bubbles */}
      <g clipPath={`url(#${clipId})`}>
        <motion.g
          initial={prefersReduced ? { y: targetY } : { y: cavityBottom }}
          animate={{ y: targetY }}
          transition={
            prefersReduced
              ? { duration: 0 }
              : { type: "spring", stiffness: 62, damping: 16, mass: 0.9 }
          }
        >
          {/* Main liquid column */}
          <path
            d="M16 6 Q48 -3 80 6 T144 6 L144 180 L16 180 Z"
            fill={`url(#${gradId})`}
          />
          <path
            d="M16 6 Q48 -3 80 6 T144 6 L144 180 L16 180 Z"
            fill={`url(#${sheenId})`}
          />

          {/* Subtle shimmer wave crest */}
          <motion.path
            d="M16 6 Q48 -3 80 6 T144 6"
            fill="none"
            stroke="#FFF7E3"
            strokeWidth="2.6"
            strokeLinecap="round"
            opacity="0.88"
            animate={prefersReduced ? undefined : { x: [-6, 6, -6] }}
            transition={
              prefersReduced
                ? undefined
                : { duration: 4.4, repeat: Infinity, ease: "easeInOut" }
            }
          />

          {/* Rising shimmer / bubble particles inside fill */}
          {safePct > 6
            ? BUBBLES.map((b) => (
                <motion.circle
                  key={b.cx}
                  cx={b.cx}
                  r={b.r}
                  fill="#FFF8DF"
                  initial={{ cy: 112, opacity: 0 }}
                  animate={
                    prefersReduced
                      ? { cy: 52, opacity: 0.35 }
                      : {
                          cy: [112, 16],
                          cx: [b.cx, b.cx + b.drift, b.cx],
                          opacity: [0, 0.55, 0],
                        }
                  }
                  transition={
                    prefersReduced
                      ? undefined
                      : {
                          duration: b.dur,
                          delay: b.delay,
                          repeat: Infinity,
                          ease: "easeOut",
                        }
                  }
                />
              ))
            : null}

          {/* Subtle stacked coin glint silhouettes near jar floor */}
          {safePct > 12 ? (
            <g opacity="0.32" fill="#FFF2CE">
              <ellipse cx="62" cy={186 - targetY - 6} rx="12" ry="4" />
              <ellipse cx="96" cy={186 - targetY - 8} rx="14" ry="4.5" />
            </g>
          ) : null}
        </motion.g>
      </g>

      {/* Crisp mason jar outer glass contour */}
      <path
        d="M48 44 H112 C130 44 136 57 136 74 V168 C136 184 125 192 110 192 H50 C35 192 24 184 24 168 V74 C24 57 30 44 48 44 Z"
        fill="none"
        stroke="var(--ink)"
        strokeOpacity="0.24"
        strokeWidth="2.2"
      />

      {/* Specular vertical glass reflections */}
      <path
        d="M36 66 C34 90 34 142 36 170"
        stroke="#FFFFFF"
        strokeWidth="4.2"
        strokeLinecap="round"
        opacity="0.52"
      />
      <path
        d="M45 72 L45 112"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.34"
      />
      <path
        d="M124 72 C126 102 126 140 124 164"
        stroke="#FFF4DC"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.3"
      />
    </svg>
  );
}
