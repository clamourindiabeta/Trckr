"use client";

import type { PlantStage } from "@/types/year-garden";

export interface PlantSpriteProps {
  stage: PlantStage;
  tiltDeg?: number;
  scale?: number;
  petalTone?: number;
}

const FLOWER_COLORS = ["#E9A178", "#D98C9B", "#E6C775"];

/** Hand-drawn style calm botanical SVG sprites matching docs/spec.txt §5.1. */
export function PlantSprite({
  stage,
  tiltDeg = 0,
  scale = 1,
  petalTone = 0,
}: PlantSpriteProps) {
  if (stage === "soil") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5">
        <ellipse cx="12" cy="18" rx="6" ry="2.2" fill="var(--divider)" opacity="0.7" />
      </svg>
    );
  }

  if (stage === "seed") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5">
        <ellipse cx="12" cy="18.2" rx="6.5" ry="2.2" fill="var(--divider)" />
        <ellipse cx="12" cy="15.2" rx="2.6" ry="3.2" fill="var(--muted)" opacity="0.78" />
      </svg>
    );
  }

  const transform = `rotate(${tiltDeg} 12 19) scale(${scale})`;

  if (stage === "sprout") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5">
        <ellipse cx="12" cy="19.2" rx="5.5" ry="1.8" fill="var(--divider)" opacity="0.75" />
        <g transform={transform} style={{ transformOrigin: "12px 19px" }}>
          <path
            d="M12 18.8V12.5"
            stroke="var(--sage)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M12 14.5C9.2 14.5 7.5 12.7 7.5 10.6C9.6 10.6 11.4 11.9 12 14.5Z"
            fill="var(--sage)"
            opacity="0.85"
          />
          <path
            d="M12 13.4C14.6 13.4 16.2 11.9 16.2 10C14.2 10 12.6 11.2 12 13.4Z"
            fill="var(--sage-deep)"
            opacity="0.82"
          />
        </g>
      </svg>
    );
  }

  if (stage === "leaf") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5">
        <ellipse cx="12" cy="19.5" rx="6" ry="1.9" fill="var(--divider)" opacity="0.8" />
        <g transform={transform} style={{ transformOrigin: "12px 19px" }}>
          <path
            d="M12 19V8.5"
            stroke="var(--sage-deep)"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <path
            d="M12 16C8 16 6 13.6 6 10.8C8.9 10.8 11.2 12.8 12 16Z"
            fill="var(--sage)"
          />
          <path
            d="M12 14.5C15.8 14.5 17.8 12.2 17.8 9.6C15 9.6 12.8 11.5 12 14.5Z"
            fill="var(--sage-deep)"
          />
          <path
            d="M12 10.5C9.6 10.5 8.5 8.6 8.5 6.8C10.4 6.8 11.6 8.3 12 10.5Z"
            fill="var(--sage)"
          />
        </g>
      </svg>
    );
  }

  const petalColor = FLOWER_COLORS[petalTone % FLOWER_COLORS.length];

  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5">
      <ellipse cx="12" cy="19.8" rx="6" ry="1.8" fill="var(--divider)" opacity="0.8" />
      <g transform={transform} style={{ transformOrigin: "12px 19px" }}>
        <path
          d="M12 19.5V10.5"
          stroke="var(--sage-deep)"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M12 16.5C8.8 16.5 7 14.8 7 12.6C9.2 12.6 11.2 14 12 16.5Z"
          fill="var(--sage)"
        />
        <path
          d="M12 15.8C15.2 15.8 17 14.1 17 12C14.8 12 12.8 13.4 12 15.8Z"
          fill="var(--sage-deep)"
        />
        {/* Soft 5-petal bloom */}
        <circle cx="12" cy="5.6" r="2.7" fill={petalColor} />
        <circle cx="15.3" cy="8.1" r="2.7" fill={petalColor} />
        <circle cx="14.1" cy="11.7" r="2.6" fill={petalColor} />
        <circle cx="9.9" cy="11.7" r="2.6" fill={petalColor} />
        <circle cx="8.7" cy="8.1" r="2.7" fill={petalColor} />
        <circle cx="12" cy="9" r="2.2" fill="#FFF7DC" />
      </g>
    </svg>
  );
}
