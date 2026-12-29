"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

export interface TimezonePickerProps {
  id: string;
  value: string;
  onChange: (timezone: string) => void;
  error?: string;
  disabled?: boolean;
}

function getAvailableTimezones(): string[] {
  try {
    if (typeof Intl.supportedValuesOf === "function") {
      return Intl.supportedValuesOf("timeZone");
    }
  } catch {
    // Fallback list if runtime lacks Intl.supportedValuesOf.
  }
  return ["UTC", "Asia/Kolkata", "Europe/London", "America/New_York", "America/Los_Angeles"];
}

export function TimezonePicker({
  id,
  value,
  onChange,
  error,
  disabled,
}: TimezonePickerProps) {
  const [query, setQuery] = useState("");
  const allZones = useMemo(() => getAvailableTimezones(), []);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? allZones.filter((tz) => tz.toLowerCase().includes(q))
      : allZones;

    const list = filtered.includes(value) || !value
      ? filtered
      : [value, ...filtered];

    return list.slice(0, 120).map((tz) => ({ value: tz, label: tz }));
  }, [allZones, query, value]);

  return (
    <div className="flex flex-col gap-2">
      <Input
        id={`${id}-search`}
        type="search"
        label="Search time zone"
        placeholder="e.g. Kolkata, London, New_York"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        disabled={disabled}
      />
      <Select
        id={id}
        label="Time zone"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        options={options}
        error={error}
        disabled={disabled}
        hint="Your day changes at local midnight in this time zone."
        required
      />
    </div>
  );
}
