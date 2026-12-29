"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";

/**
 * Silky frosted fade + vertical spring lift on every dashboard route transition.
 * Honors OS `prefers-reduced-motion` automatically.
 */
export default function DashboardTemplate({ children }: { children: ReactNode }) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <>{children}</>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        type: "spring",
        stiffness: 280,
        damping: 30,
        mass: 0.7,
      }}
    >
      {children}
    </motion.div>
  );
}
