"use client";

import dynamic from "next/dynamic";
import type { AuraCompanionProps } from "./aura-companion";

const AuraCompanion = dynamic(
  () => import("./aura-companion").then((m) => m.AuraCompanion),
  { ssr: false },
);

export function AuraCompanionMount(props: AuraCompanionProps) {
  return <AuraCompanion {...props} />;
}
