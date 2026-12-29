"use client";

import type { VisionPresetArtId } from "@/lib/vision/collage";

export function VisionPresetArtwork({
  id,
  className = "h-full w-full",
}: {
  id: VisionPresetArtId;
  className?: string;
}) {
  switch (id) {
    case "bali":
      return (
        <svg viewBox="0 0 280 210" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vb-bali-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#9cd3ec" />
              <stop offset="65%" stopColor="#dff1f8" />
              <stop offset="100%" stopColor="#fcead2" />
            </linearGradient>
            <linearGradient id="vb-bali-sea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#48a8c4" />
              <stop offset="100%" stopColor="#77c9d4" />
            </linearGradient>
          </defs>
          <rect width="280" height="125" fill="url(#vb-bali-sky)" />
          <circle cx="212" cy="48" r="22" fill="#fff4cf" opacity="0.92" />
          <ellipse cx="78" cy="54" rx="34" ry="11" fill="#ffffff" opacity="0.65" />
          <ellipse cx="102" cy="50" rx="22" ry="9" fill="#ffffff" opacity="0.55" />
          <rect y="110" width="280" height="58" fill="url(#vb-bali-sea)" />
          <path d="M0 132 Q70 124 140 134 T280 128 L280 168 L0 168 Z" fill="#9edae0" opacity="0.55" />
          <path d="M0 156 Q85 144 175 154 T280 148 L280 210 L0 210 Z" fill="#f3dfc0" />
          {/* Sailboats */}
          <path d="M126 116 L138 92 L140 116 Z" fill="#fffaf0" />
          <path d="M122 117 L145 117 L141 122 L126 122 Z" fill="#6b5142" />
          <path d="M188 119 L197 101 L199 119 Z" fill="#fffaf0" />
          <path d="M185 120 L202 120 L199 124 L188 124 Z" fill="#6b5142" />
          {/* Wooden sunbeds */}
          <rect x="64" y="166" width="38" height="7" rx="3" fill="#c99c6e" transform="rotate(-6 83 170)" />
          <rect x="114" y="168" width="38" height="7" rx="3" fill="#d8b084" transform="rotate(-4 133 172)" />
          {/* Palm frond */}
          <path d="M8 14 C56 18 92 48 110 86" stroke="#3c6e4e" strokeWidth="4" fill="none" strokeLinecap="round" />
          <path d="M36 22 Q58 6 76 16" fill="#4f8b63" />
          <path d="M56 34 Q82 18 98 30" fill="#5f9c73" />
          <path d="M74 50 Q98 38 112 52" fill="#4a805b" />
          <path d="M24 20 Q28 44 16 58" fill="#487d59" />
          <path d="M46 32 Q44 58 34 72" fill="#5b966e" />
        </svg>
      );
    case "hike":
      return (
        <svg viewBox="0 0 280 210" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vb-hike-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#88b8d6" />
              <stop offset="60%" stopColor="#cde3ef" />
              <stop offset="100%" stopColor="#f5eae0" />
            </linearGradient>
          </defs>
          <rect width="280" height="210" fill="url(#vb-hike-sky)" />
          <circle cx="88" cy="52" r="24" fill="#fff8e8" opacity="0.88" />
          <polygon points="0,152 62,82 126,144 188,68 250,136 280,104 280,210 0,210" fill="#7c9db0" />
          <polygon points="188,68 214,98 188,108 168,94" fill="#f6f9fb" opacity="0.92" />
          <polygon points="62,82 82,104 62,110 44,102" fill="#f2f7fa" opacity="0.86" />
          <polygon points="0,170 84,116 156,162 222,126 280,164 280,210 0,210" fill="#4d7463" />
          <polygon points="0,192 98,148 190,194 280,158 280,210 0,210" fill="#324e42" />
          {/* Hiker silhouette on foreground ridge */}
          <g transform="translate(106 118)">
            <circle cx="8" cy="8" r="4.8" fill="#21312a" />
            <rect x="2" y="13" width="12" height="17" rx="4" fill="#d4845a" />
            <rect x="10" y="14" width="7" height="13" rx="2.5" fill="#2e4a3d" />
            <path d="M5 30 L3 42 M11 30 L14 42" stroke="#21312a" strokeWidth="3.2" strokeLinecap="round" />
            <path d="M2 20 L-6 36" stroke="#4a3b31" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        </svg>
      );
    case "provence":
      return (
        <svg viewBox="0 0 280 210" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vb-prov-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#a79fd4" />
              <stop offset="52%" stopColor="#f0c5c9" />
              <stop offset="100%" stopColor="#fae0b8" />
            </linearGradient>
            <linearGradient id="vb-prov-field" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8565b0" />
              <stop offset="100%" stopColor="#5a4382" />
            </linearGradient>
          </defs>
          <rect width="280" height="138" fill="url(#vb-prov-sky)" />
          <circle cx="146" cy="112" r="30" fill="#fff0cc" opacity="0.88" />
          <path d="M0 130 Q140 108 280 128 L280 210 L0 210 Z" fill="url(#vb-prov-field)" />
          {/* Perspective lavender rows */}
          {[-90, -54, -22, 8, 38, 72, 108].map((offset) => (
            <line
              key={offset}
              x1={140 + offset * 0.16}
              y1="122"
              x2={140 + offset * 1.9}
              y2="210"
              stroke="#b194d9"
              strokeWidth="4.2"
              opacity="0.58"
            />
          ))}
          {/* Hot air balloons */}
          <g transform="translate(86 52)">
            <ellipse cx="0" cy="0" rx="14" ry="17" fill="#e8947c" />
            <ellipse cx="0" cy="0" rx="6" ry="17" fill="#f7e2b2" opacity="0.85" />
            <rect x="-4" y="21" width="8" height="6" rx="1" fill="#6b4d3c" />
            <line x1="-5" y1="14" x2="-3" y2="21" stroke="#6b4d3c" strokeWidth="1" />
            <line x1="5" y1="14" x2="3" y2="21" stroke="#6b4d3c" strokeWidth="1" />
          </g>
          <g transform="translate(206 42) scale(0.75)">
            <ellipse cx="0" cy="0" rx="14" ry="17" fill="#89b0cb" />
            <ellipse cx="0" cy="0" rx="6" ry="17" fill="#f8efe4" opacity="0.85" />
            <rect x="-4" y="21" width="8" height="6" rx="1" fill="#6b4d3c" />
          </g>
          <g transform="translate(148 68) scale(0.5)">
            <ellipse cx="0" cy="0" rx="14" ry="17" fill="#d9a5c7" />
            <rect x="-4" y="21" width="8" height="6" rx="1" fill="#6b4d3c" />
          </g>
        </svg>
      );
    case "lanterns":
      return (
        <svg viewBox="0 0 280 210" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vb-lan-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1e243d" />
              <stop offset="68%" stopColor="#3c345c" />
              <stop offset="100%" stopColor="#6b4b5c" />
            </linearGradient>
            <radialGradient id="vb-lan-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#fff0b8" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#f29f58" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="280" height="210" fill="url(#vb-lan-sky)" />
          <path d="M0 176 Q140 162 280 176 L280 210 L0 210 Z" fill="#171b2d" />
          {[
            { x: 64, y: 66, s: 1.0 },
            { x: 146, y: 46, s: 1.25 },
            { x: 214, y: 78, s: 0.9 },
            { x: 108, y: 112, s: 0.85 },
            { x: 186, y: 122, s: 0.72 },
            { x: 42, y: 128, s: 0.62 },
            { x: 242, y: 132, s: 0.56 },
            { x: 144, y: 142, s: 0.5 },
          ].map((l, idx) => (
            <g key={idx} transform={`translate(${l.x} ${l.y}) scale(${l.s})`}>
              <circle r="22" fill="url(#vb-lan-glow)" opacity="0.65" />
              <rect x="-8" y="-11" width="16" height="20" rx="5" fill="#ffcf78" />
              <rect x="-6" y="-9" width="12" height="16" rx="4" fill="#fff2c4" opacity="0.72" />
              <line x1="-5" y1="9" x2="5" y2="9" stroke="#d98042" strokeWidth="1.5" />
            </g>
          ))}
        </svg>
      );
    case "studio":
      return (
        <svg viewBox="0 0 280 210" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vb-stu-wall" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#f8f2e8" />
              <stop offset="100%" stopColor="#e8dfd0" />
            </linearGradient>
          </defs>
          <rect width="280" height="210" fill="url(#vb-stu-wall)" />
          {/* Sunlit window */}
          <rect x="26" y="18" width="98" height="106" rx="4" fill="#cfe6f0" stroke="#ffffff" strokeWidth="6" />
          <line x1="75" y1="18" x2="75" y2="124" stroke="#ffffff" strokeWidth="4" />
          <line x1="26" y1="71" x2="124" y2="71" stroke="#ffffff" strokeWidth="4" />
          {/* Warm sunbeam */}
          <polygon points="26,124 124,124 220,210 70,210" fill="#fff3d6" opacity="0.45" />
          {/* Desk */}
          <rect x="24" y="146" width="232" height="12" rx="3" fill="#c79e72" />
          <rect x="44" y="158" width="10" height="52" fill="#9c7852" />
          <rect x="226" y="158" width="10" height="52" fill="#9c7852" />
          {/* Monitor */}
          <rect x="138" y="88" width="82" height="48" rx="4" fill="#2c3a35" />
          <rect x="143" y="93" width="72" height="38" rx="2" fill="#dcece3" />
          <rect x="174" y="136" width="10" height="10" fill="#52635c" />
          <rect x="162" y="143" width="34" height="4" rx="2" fill="#52635c" />
          {/* Sketchbook */}
          <rect x="78" y="138" width="44" height="8" rx="2" fill="#e9a178" />
          {/* Potted plant */}
          <rect x="42" y="124" width="22" height="22" rx="4" fill="#d99772" />
          <ellipse cx="53" cy="112" rx="14" ry="12" fill="#5f8d6e" />
          <ellipse cx="44" cy="116" rx="9" ry="7" fill="#77a686" />
          {/* Wall print */}
          <rect x="168" y="30" width="46" height="42" rx="2" fill="#ffffff" stroke="#d9cfc0" strokeWidth="2" />
          <circle cx="191" cy="51" r="10" fill="#e9a178" opacity="0.7" />
        </svg>
      );
    case "desert":
      return (
        <svg viewBox="0 0 280 210" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vb-des-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#d99787" />
              <stop offset="52%" stopColor="#f3bd8d" />
              <stop offset="100%" stopColor="#fae0b5" />
            </linearGradient>
          </defs>
          <rect width="280" height="145" fill="url(#vb-des-sky)" />
          <circle cx="132" cy="96" r="28" fill="#fff3cf" opacity="0.9" />
          <polygon points="0,145 0,118 52,118 68,86 112,86 128,124 188,124 202,94 248,94 264,126 280,126 280,162 0,162" fill="#b3654e" />
          <polygon points="0,146 280,146 280,210 0,210" fill="#82493d" />
          {/* Cacti silhouettes */}
          <g fill="#2e2b2b">
            <rect x="44" y="128" width="9" height="54" rx="4.5" />
            <path d="M44 152 h-8 v-14" stroke="#2e2b2b" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M53 146 h8 v-12" stroke="#2e2b2b" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <rect x="228" y="138" width="8" height="46" rx="4" />
            <path d="M228 158 h-7 v-10" stroke="#2e2b2b" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </g>
        </svg>
      );
  }
}

export function FairyLightsGarland({ glowColor = "#ffdfa8" }: { glowColor?: string }) {
  const bulbs = [28, 88, 152, 224, 298, 372, 448, 524, 600, 678, 756, 834, 912, 992, 1072, 1152];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1180 56"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 top-0 h-14 w-full"
    >
      <path
        d="M0 10 Q148 38 298 14 T600 18 T912 16 T1180 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        className="text-ink/25"
      />
      {bulbs.map((x, idx) => {
        const y = idx % 2 === 0 ? 22 : 16;
        return (
          <g key={x} transform={`translate(${x} ${y})`}>
            <circle r="11" fill={glowColor} opacity="0.32" />
            <circle r="3.8" fill="#fffaf0" />
            <circle r="3.2" fill={glowColor} opacity="0.72" />
          </g>
        );
      })}
    </svg>
  );
}

export function BloomCenterpiece({ yearLabel = "2027" }: { yearLabel?: string }) {
  return (
    <div
      className="pointer-events-none select-none flex flex-col items-center justify-center text-center"
      aria-hidden="true"
    >
      {/* Torn paper ribbon */}
      <div className="relative -rotate-2 rounded-sm bg-surface/85 px-5 py-1.5 shadow-[var(--shadow-1)] backdrop-blur-md">
        <span className="font-heading text-[12px] font-medium uppercase tracking-[0.22em] text-muted">
          This is the year I
        </span>
      </div>

      {/* Glowing script headline */}
      <div className="relative -mt-2 flex items-center justify-center">
        <span
          className="font-heading italic text-[56px] font-normal leading-none tracking-tight text-ink/85 tablet:text-[72px]"
          style={{
            textShadow: "0 6px 28px rgba(255, 224, 178, 0.72)",
          }}
        >
          Bloom
        </span>

        {/* Fluttering blue butterfly badge */}
        <svg
          viewBox="0 0 36 32"
          className="absolute -right-8 -top-1 h-7 w-7 rotate-12 text-mist drop-shadow-sm"
          fill="currentColor"
        >
          <path d="M18 16 C12 6 3 6 4 14 C5 20 13 20 18 16 Z" opacity="0.9" />
          <path d="M18 16 C24 6 33 6 32 14 C31 20 23 20 18 16 Z" opacity="0.82" />
          <path d="M18 16 C13 20 8 27 12 28 C15 29 17 22 18 16 Z" opacity="0.72" />
          <path d="M18 16 C23 20 28 27 24 28 C21 29 19 22 18 16 Z" opacity="0.78" />
          <rect x="17.3" y="10" width="1.4" height="14" rx="0.7" fill="#24362F" opacity="0.65" />
        </svg>
      </div>

      {/* Pastel year badge */}
      <span className="mt-1 inline-flex items-center rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-3 py-0.5 text-[10px] font-semibold tracking-[0.2em] text-muted shadow-[var(--shadow-1)]">
        {yearLabel}
      </span>
    </div>
  );
}

export function CardSticker({
  kind,
}: {
  kind: "tape" | "pin" | "heart" | "none";
}) {
  if (kind === "none") return null;
  if (kind === "pin") {
    return (
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-2.5 left-1/2 z-10 h-5 w-5 -translate-x-1/2 rounded-full border-2 border-white/80 bg-apricot shadow-md"
      />
    );
  }
  if (kind === "heart") {
    return (
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-2.5 -top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-white/80 bg-apricot-soft text-apricot shadow-md"
      >
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
          <path d="M10 17s-6.5-4.1-6.5-8.5A3.7 3.7 0 0 1 10 6.1a3.7 3.7 0 0 1 6.5 2.4C16.5 12.9 10 17 10 17Z" />
        </svg>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute -top-2.5 left-1/2 z-10 h-5 w-16 -translate-x-1/2 -rotate-2 rounded-[3px] border border-white/40 bg-[#f6ebd7]/80 shadow-xs backdrop-blur-xs"
    />
  );
}
