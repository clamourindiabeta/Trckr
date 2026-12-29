"use client";

import type { ContentRecommendationKind } from "@/lib/content/recommendations";
import type { ContentStatus } from "@/types/content";

export function PlatformIcon({ platform }: { platform: string }) {
  const key = platform.toLowerCase();
  if (key.includes("youtube")) {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5 shrink-0">
        <path d="M6.5 5.3L11 8l-4.5 2.7V5.3Z" />
        <rect x="1.5" y="3" width="13" height="10" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
      </svg>
    );
  }
  if (key.includes("instagram")) {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" className="h-3.5 w-3.5 shrink-0">
        <rect x="2.2" y="2.2" width="11.6" height="11.6" rx="3.2" />
        <circle cx="8" cy="8" r="2.6" />
        <circle cx="11.3" cy="4.7" r="0.6" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (key.includes("tiktok")) {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 shrink-0">
        <path d="M9.5 2.5v7.4a2.4 2.4 0 1 1-1.9-2.35" />
        <path d="M9.5 3.6c.8 1.5 2 2.2 3.5 2.3" />
      </svg>
    );
  }
  if (key.includes("pinterest")) {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" className="h-3.5 w-3.5 shrink-0">
        <circle cx="8" cy="8" r="5.6" />
        <path d="M6.8 12.6l1.3-5.2" />
        <path d="M6.5 9.1a2.6 2.6 0 1 1 4.4-1.8c0 1.4-.9 2.3-2 2.3-.5 0-.9-.2-1.1-.6" />
      </svg>
    );
  }
  if (key.includes("linkedin")) {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" className="h-3.5 w-3.5 shrink-0">
        <rect x="2" y="2" width="12" height="12" rx="2.5" />
        <path d="M5.2 6.8V11M5.2 5V5.1M8 11V6.8M8 8.3c0-1 1-1.5 1.8-1.5s1.4.6 1.4 1.6V11" />
      </svg>
    );
  }
  if (key.includes("blog")) {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" className="h-3.5 w-3.5 shrink-0">
        <path d="M3 4h10M3 8h10M3 12h6" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" className="h-3.5 w-3.5 shrink-0">
      <circle cx="8" cy="8" r="5.5" />
      <path d="M2.5 8h11M8 2.5c1.8 1.8 1.8 9.2 0 11" />
    </svg>
  );
}

export function SparkleIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className={className}>
      <path d="M10 2.5l1.7 4.8L16.5 9l-4.8 1.7L10 15.5l-1.7-4.8L3.5 9l4.8-1.7L10 2.5Z" />
      <path d="M15.6 13.4l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6.6-1.7Z" />
    </svg>
  );
}

export function RecommendationIcon({ kind }: { kind: ContentRecommendationKind }) {
  if (kind === "hook") {
    return (
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
        <path d="M10 3a4.5 4.5 0 0 0-2.7 8.1c.5.4.7.9.7 1.4v.5h4v-.5c0-.5.2-1 .7-1.4A4.5 4.5 0 0 0 10 3Z" />
        <path d="M8.3 15.5h3.4M9 17.5h2" />
      </svg>
    );
  }
  if (kind === "progress") {
    return (
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
        <path d="M3 14.5l4.2-4.2 3.3 2.8L17 6.5" />
        <path d="M13.2 6.5H17v3.8" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
      <rect x="2.8" y="5" width="10.4" height="10" rx="2.2" />
      <path d="M13.2 8.6l4-2.3v7.4l-4-2.3" />
    </svg>
  );
}

export function PipelineStageIcon({ status }: { status: ContentStatus }) {
  switch (status) {
    case "idea":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
          <path d="M10 3a4.5 4.5 0 0 0-2.7 8.1c.5.4.7.9.7 1.4v.5h4v-.5c0-.5.2-1 .7-1.4A4.5 4.5 0 0 0 10 3Z" />
          <path d="M8.5 15.5h3" />
        </svg>
      );
    case "draft":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
          <rect x="2.8" y="5.2" width="10" height="9.6" rx="2" />
          <path d="M12.8 8.6l4.4-2.4v7.6l-4.4-2.4" />
        </svg>
      );
    case "ready":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
          <path d="M4.2 13.8l8.8-8.8 2 2-8.8 8.8H4.2v-2Z" />
          <path d="M11.6 6.4l2 2" />
        </svg>
      );
    case "published":
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
          <path d="M4.5 10.5l3.6 3.6 7.4-7.8" />
        </svg>
      );
    default:
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" className="h-4 w-4">
          <circle cx="10" cy="10" r="6" />
          <path d="M7.5 12.5l5-5" />
        </svg>
      );
  }
}
