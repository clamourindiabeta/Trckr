"use client";

import { useRef, useState, type ReactNode, type MouseEvent } from "react";
import { cn } from "@/lib/utils/cn";

export interface TiltCard3DProps {
  children: ReactNode;
  className?: string;
  /** Maximum tilt angle in degrees (default 5deg). */
  maxTilt?: number;
  disabled?: boolean;
}

/**
 * Reusable 60fps GPU-accelerated 3D tilt card with subtle cursor-tracking specular glare.
 * Automatically disables on touch-only pointers or when `prefers-reduced-motion: reduce`.
 */
export function TiltCard3D({
  children,
  className,
  maxTilt = 5,
  disabled = false,
}: TiltCard3DProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState("perspective(1200px) rotateX(0deg) rotateY(0deg)");
  const [glare, setGlare] = useState<{ x: number; y: number; visible: boolean }>({
    x: 50,
    y: 50,
    visible: false,
  });

  const handleMove = (e: MouseEvent<HTMLDivElement>) => {
    if (disabled || !ref.current) return;
    if (typeof window !== "undefined") {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      if (window.matchMedia?.("(hover: none)").matches) return;
      if (document.documentElement.getAttribute("data-reduced-motion") === "true") return;
    }

    const rect = ref.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rotY = (px - 0.5) * 2 * maxTilt;
    const rotX = (0.5 - py) * 2 * maxTilt;

    setTransform(
      `perspective(1200px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateZ(2px)`,
    );
    setGlare({ x: px * 100, y: py * 100, visible: true });
  };

  const handleLeave = () => {
    setTransform("perspective(1200px) rotateX(0deg) rotateY(0deg)");
    setGlare((prev) => ({ ...prev, visible: false }));
  };

  return (
    <div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{
        transform,
        transformStyle: "preserve-3d",
      }}
      className={cn(
        "relative transition-transform duration-200 ease-out will-change-transform motion-reduce:transition-none",
        className,
      )}
    >
      {children}
      {glare.visible ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200"
          style={{
            background: `radial-gradient(circle 180px at ${glare.x}% ${glare.y}%, rgba(255,255,255,0.16), transparent 72%)`,
          }}
        />
      ) : null}
    </div>
  );
}
