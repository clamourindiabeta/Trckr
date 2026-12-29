"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, type ReactNode } from "react";

export interface VideoLoginBackdropProps {
  children: ReactNode;
  /** When true, plays the local looping ambient video at /videos/login-ambient.mp4. */
  hasLocalVideo?: boolean;
  videoSrc?: string;
  posterSrc?: string;
}

export function VideoLoginBackdrop({
  children,
  hasLocalVideo = false,
  videoSrc = "/videos/login-ambient.mp4",
  posterSrc = "/images/login-poster.jpg",
}: VideoLoginBackdropProps) {
  const prefersReduced = useReducedMotion();
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (prefersReduced) {
      el.pause();
    } else {
      void el.play().catch(() => {
        // Autoplay may be deferred in strict browser policies; poster remains visible.
      });
    }
  }, [prefersReduced, hasLocalVideo]);

  return (
    <div className="relative min-h-screen w-full overflow-x-clip bg-[#070B0C] text-white">
      {/* Instant-frame photorealistic poster backdrop (with ultra-slow Ken Burns drift when no mp4 is present) */}
      {hasLocalVideo ? (
        <video
          ref={videoRef}
          autoPlay={!prefersReduced}
          loop
          muted
          playsInline
          preload="auto"
          poster={posterSrc}
          className="fixed inset-0 z-0 h-full w-full object-cover"
          aria-hidden="true"
        >
          <source src={videoSrc} type="video/mp4" />
        </video>
      ) : (
        <motion.img
          src={posterSrc}
          alt=""
          aria-hidden="true"
          initial={prefersReduced ? false : { scale: 1.02, x: "0%" }}
          animate={
            prefersReduced
              ? undefined
              : { scale: [1.02, 1.08, 1.02], x: ["0%", "-1.5%", "0%"] }
          }
          transition={
            prefersReduced
              ? undefined
              : { duration: 30, ease: "easeInOut", repeat: Infinity }
          }
          className="fixed inset-0 z-0 h-full w-full object-cover select-none will-change-transform"
        />
      )}

      {/* Subtle atmospheric drifting mist layer over the distant alpine valley */}
      {!prefersReduced ? (
        <motion.div
          aria-hidden="true"
          animate={{ x: ["-6%", "6%", "-6%"], opacity: [0.16, 0.28, 0.16] }}
          transition={{ duration: 24, ease: "easeInOut", repeat: Infinity }}
          className="pointer-events-none fixed inset-x-0 bottom-0 z-[1] h-[48vh] bg-[radial-gradient(ellipse_75%_55%_at_50%_72%,rgba(195,214,228,0.22),transparent_72%)]"
        />
      ) : null}

      {/* Cinematic readability scrim directly over the video/poster */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[2] bg-gradient-to-t from-black/70 via-black/35 to-black/40"
      />

      {/* Centered foreground authentication slot */}
      <main className="relative z-10 flex min-h-screen w-full items-center justify-center p-6">
        {children}
      </main>
    </div>
  );
}
