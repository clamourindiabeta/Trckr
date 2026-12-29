"use client";

import { useEffect, useState } from "react";
import { formatUpperDateTime } from "@/lib/dates";

export interface LiveClockLabelProps {
  timeZone: string;
  initialLabel: string;
  className?: string;
}

export function LiveClockLabel({
  timeZone,
  initialLabel,
  className,
}: LiveClockLabelProps) {
  const [label, setLabel] = useState(initialLabel);

  useEffect(() => {
    const update = () => {
      const next = formatUpperDateTime(timeZone, new Date());
      if (next) setLabel(next);
    };
    const timer = window.setInterval(update, 30_000);
    return () => window.clearInterval(timer);
  }, [timeZone]);

  return <p className={className}>{label}</p>;
}
