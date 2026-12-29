"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useQuickAdd } from "@/components/quick-add/quick-add-context";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { formatDateByPattern } from "@/lib/dates";
import { cn } from "@/lib/utils/cn";
import {
  detectWebGLSupport,
  GROWTH_3D_STAGE_META,
  type GardenCameraMode,
  type GardenTimeOfDay,
  type GardenWeather,
} from "@/lib/year-garden/growth-3d";
import {
  checkLocationPermission,
  isNativeLocationPlatform,
  requestLocationPermission,
  type LocationPermissionStatus,
} from "@/lib/year-garden/geolocation";
import {
  fetchLiveLocalWeather,
  type LiveWeatherSnapshot,
} from "@/lib/year-garden/weather";
import type { SupportedDateFormat } from "@/types/date";
import type { GardenDayCell, YearGardenData } from "@/types/year-garden";
const YearGardenClient = dynamic(
  () => import("./year-garden-client").then((m) => m.YearGardenClient),
  { ssr: false },
);

const YearGarden3DCanvas = dynamic(
  () => import("./year-garden-3d-canvas").then((m) => m.YearGarden3DCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="fixed inset-0 z-0 flex items-center justify-center bg-[#dff0f7] text-sm text-muted dark:bg-[#0e1726]">
        Growing your elevated 3D garden…
      </div>
    ),
  },
);

export interface YearGardenExperienceProps {
  data: YearGardenData;
  dateFormat: SupportedDateFormat;
  routeBase?: string;
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function YearGardenExperience({
  data,
  dateFormat,
  routeBase = "/year-garden",
}: YearGardenExperienceProps) {
  const router = useRouter();
  const { openQuickAdd } = useQuickAdd();
  const { toasts, show, dismiss } = useToast();

  const [viewMode, setViewMode] = useState<"3d" | "2d">("3d");
  const [webGLReady, setWebGLReady] = useState(true);
  const [liveMode, setLiveMode] = useState(true);
  const [liveWeather, setLiveWeather] = useState<LiveWeatherSnapshot | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [locationPerm, setLocationPerm] = useState<LocationPermissionStatus | null>(null);
  const [requestingLocation, setRequestingLocation] = useState(false);

  const [weather, setWeather] = useState<GardenWeather>("sunny");
  const [timeOfDay, setTimeOfDay] = useState<GardenTimeOfDay>("afternoon");
  const [cameraMode, setCameraMode] = useState<GardenCameraMode>("orbit");
  const [exploreMode, setExploreMode] = useState(false);
  const [selectedMonthIndex, setSelectedMonthIndex] = useState<number | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [resetSignal, setResetSignal] = useState(0);
  const [selfieFocusSignal, setSelfieFocusSignal] = useState(0);
  const [zoomCommand, setZoomCommand] = useState<{ seq: number; delta: number }>({
    seq: 0,
    delta: 0,
  });
  const [selectedDay, setSelectedDay] = useState<GardenDayCell | null>(null);

  useEffect(() => {
    const supported = detectWebGLSupport();
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!supported || prefersReduced) {
      const id = setTimeout(() => {
        setWebGLReady(false);
        setViewMode("2d");
      }, 0);
      return () => clearTimeout(id);
    }
  }, []);

  // Esc exits Free Explore or zooms back out from a drilled-down month bed; R resets camera view.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      if (e.key === "Escape" && exploreMode && !selectedDay) {
        setExploreMode(false);
      } else if (e.key === "Escape" && selectedMonthIndex !== null && !selectedDay) {
        setSelectedMonthIndex(null);
      } else if (e.key.toLowerCase() === "r" && !inInput && !selectedDay) {
        setExploreMode(false);
        setSelectedMonthIndex(null);
        setResetSignal((n) => n + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [exploreMode, selectedMonthIndex, selectedDay]);

  const syncLiveWeather = async (forceRefresh = false) => {
    setWeatherLoading(true);
    const res = await fetchLiveLocalWeather({ forceRefresh });
    const perm = await checkLocationPermission();
    setLocationPerm(perm);
    setWeatherLoading(false);
    if (!res.ok) {
      setLiveMode(false);
      if (forceRefresh) show({ message: res.error, tone: "neutral" });
      return;
    }
    setLiveWeather(res.data);
    setLiveMode(true);
    setWeather(res.data.gardenWeather);
    setTimeOfDay(res.data.gardenTime);
  };

  const handleEnableLocation = async () => {
    if (requestingLocation) return;
    setRequestingLocation(true);
    try {
      const next = await requestLocationPermission();
      setLocationPerm(next);
      if (next === "granted") {
        show({ message: "Location enabled — syncing live weather.", tone: "success" });
        await syncLiveWeather(true);
      } else if (next === "denied") {
        show({
          message: isNativeLocationPlatform()
            ? "Enable Location in Phone Settings → Apps → Aura → Permissions → Location."
            : "Allow Location in your browser site settings to enable live weather.",
          tone: "error",
        });
      }
    } finally {
      setRequestingLocation(false);
    }
  };

  useEffect(() => {
    let active = true;
    const refreshPermAndWeather = () => {
      void checkLocationPermission().then((perm) => {
        if (!active) return;
        setLocationPerm(perm);
        if (perm === "granted") {
          void fetchLiveLocalWeather().then((res) => {
            if (!active || !res.ok) return;
            setLiveWeather(res.data);
            setLiveMode(true);
            setWeather(res.data.gardenWeather);
            setTimeOfDay(res.data.gardenTime);
          });
        }
      });
    };
    refreshPermAndWeather();
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshPermAndWeather();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const isNightScene =
    viewMode === "3d" && (timeOfDay === "night" || timeOfDay === "dusk");

  useEffect(() => {
    if (isNightScene) {
      document.documentElement.dataset.gardenNight = "true";
    } else {
      delete document.documentElement.dataset.gardenNight;
    }
    return () => {
      delete document.documentElement.dataset.gardenNight;
    };
  }, [isNightScene]);

  const plantedDays = data.beds.reduce(
    (sum, b) => sum + b.days.filter((d) => d.done > 0).length,
    0,
  );

  return (
    <div
      className={cn(
        "relative flex flex-col gap-3 pb-6 pt-2",
        viewMode === "3d" && "pointer-events-none min-h-[calc(100dvh-2rem)] justify-between",
      )}
    >
      {/* Full-bleed edge-to-edge 3D diorama behind Sidebar, Top Navbar & Header Card */}
      {viewMode === "3d" ? (
        <div
        className={cn(
          "pointer-events-auto fixed inset-0 z-0 h-[100dvh] w-[100dvw]",
          isNightScene ? "bg-[#1b2a40]" : "bg-[#dff0f7]",
        )}
      >
          <YearGarden3DCanvas
            beds={data.beds}
            today={data.today}
            weather={weather}
            timeOfDay={timeOfDay}
            cameraMode={cameraMode}
            exploreMode={exploreMode}
            interactionDisabled={Boolean(selectedDay)}
            wateringActive={false}
            selectedMonthIndex={selectedMonthIndex}
            resetSignal={resetSignal}
            selfieFocusSignal={selfieFocusSignal}
            zoomCommand={zoomCommand}
            onSelectMonth={(idx) => setSelectedMonthIndex(idx)}
            onSelectDay={(day) => setSelectedDay(day)}
          />
        </div>
      ) : null}

      {/* Collapsible Year Garden header card (or tiny "Show controls" pill when hidden) */}
      {controlsVisible || viewMode !== "3d" ? (
        <header
          data-garden-glass="true"
          className={cn(
            "pointer-events-auto relative z-20 flex w-full max-w-full min-w-0 flex-col gap-2.5 rounded-[20px] border px-3.5 py-2.5 shadow-[0_6px_22px_rgba(31,38,135,0.08)] backdrop-blur-xl transition-all duration-200 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-3 sm:gap-y-2 sm:px-4 sm:py-2",
            isNightScene
              ? "border-white/15 bg-black/50 text-stone-100"
              : "border-white/55 bg-[var(--card)]/72 text-ink",
          )}
        >
          {/* Top row: Title + year pill + stats (left) and Hide button (top-right on mobile) */}
          <div className="flex w-full min-w-0 items-center justify-between gap-2 sm:w-auto sm:justify-start sm:gap-2.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <h1
                className={cn(
                  "font-heading text-xl font-medium tracking-tight",
                  isNightScene ? "text-white" : "text-ink",
                )}
              >
                Year garden
              </h1>
              <div
                className={cn(
                  "inline-flex h-[32px] items-center gap-0.5 rounded-full border px-0.5",
                  isNightScene
                    ? "border-white/20 bg-white/15 text-white"
                    : "border-white/45 bg-[var(--card)]/55 text-ink",
                )}
              >
                <IconButton
                  aria-label="Previous year"
                  variant="ghost"
                  onClick={() => router.push(`${routeBase}?year=${data.year - 1}`)}
                  className={cn(
                    "h-7 w-7 min-h-0 rounded-full p-0",
                    isNightScene
                      ? "text-white hover:bg-white/15 hover:text-white"
                      : "text-ink/80 hover:text-ink",
                  )}
                  icon={
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                      <path d="M12.5 5L7.5 10L12.5 15" />
                    </svg>
                  }
                />
                <span
                  className={cn(
                    "px-1.5 tabular-nums text-xs font-semibold",
                    isNightScene ? "text-white" : "text-ink",
                  )}
                >
                  {data.year}
                </span>
                <IconButton
                  aria-label="Next year"
                  variant="ghost"
                  disabled={data.year >= data.currentYear}
                  onClick={() => router.push(`${routeBase}?year=${data.year + 1}`)}
                  className={cn(
                    "h-7 w-7 min-h-0 rounded-full p-0",
                    isNightScene
                      ? "text-white hover:bg-white/15 hover:text-white disabled:text-white/40"
                      : "text-ink/80 hover:text-ink",
                  )}
                  icon={
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                      <path d="M7.5 5L12.5 10L7.5 15" />
                    </svg>
                  }
                />
              </div>
              <span
                className={cn(
                  "hidden items-center gap-1.5 tabular-nums text-[11px] laptop:inline-flex",
                  isNightScene ? "text-white/75" : "text-ink/75",
                )}
              >
                <span><strong className={isNightScene ? "text-white" : "text-ink"}>{data.totalHabitsDone + data.totalTasksDone}</strong> finished</span>
                <span aria-hidden="true">·</span>
                <span><strong className={isNightScene ? "text-white" : "text-ink"}>{plantedDays}</strong> planted</span>
                <span aria-hidden="true">·</span>
                <span><strong className={isNightScene ? "text-white" : "text-ink"}>{data.flowerDays}</strong> bloom</span>
                <span aria-hidden="true">·</span>
                <span><strong className={isNightScene ? "text-white" : "text-ink"}>{data.streaks?.bestStreak ?? 0}</strong> streak</span>
              </span>
            </div>

            {viewMode === "3d" ? (
              <button
                type="button"
                aria-label="Hide controls"
                title="Hide controls"
                aria-expanded={true}
                onClick={() => setControlsVisible(false)}
                className={cn(
                  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition sm:hidden cursor-pointer",
                  isNightScene
                    ? "border-white/20 bg-white/12 text-white hover:bg-white/20"
                    : "border-divider/70 bg-white/75 text-ink hover:bg-white",
                )}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                  <path d="M5 12.5L10 7.5L15 12.5" />
                </svg>
              </button>
            ) : null}
          </div>

          {/* Controls row: 3D/2D on left, + Log day (and desktop hide button) on right */}
          <div className="flex w-full shrink-0 items-center justify-between gap-3 sm:w-auto sm:justify-end sm:gap-2">
            <div
              role="group"
              aria-label="Garden view mode"
              className={cn(
                "inline-flex rounded-full p-0.5",
                isNightScene ? "border border-white/15 bg-white/12" : "bg-divider/40",
              )}
            >
              {(
                [
                  { id: "3d", label: "3D" },
                  { id: "2d", label: "2D" },
                ] as const
              ).map((opt) => {
                const active = viewMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    data-pill-active={active ? "true" : undefined}
                    disabled={opt.id === "3d" && !webGLReady}
                    onClick={() => setViewMode(opt.id)}
                    className={cn(
                      "min-h-[30px] rounded-full px-3 text-[11px] font-semibold transition cursor-pointer disabled:opacity-45",
                      active
                        ? "bg-white text-stone-900 shadow-xs"
                        : isNightScene
                          ? "text-white/80 hover:text-white"
                          : "text-ink/75 hover:text-ink",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                onClick={() => openQuickAdd("task", { dueDate: data.today })}
                className="min-h-[32px] rounded-full bg-[var(--accent-primary)] px-3.5 py-1 text-[11px] text-white hover:brightness-110"
              >
                + Log day
              </Button>

              {viewMode === "3d" ? (
                <button
                  type="button"
                  aria-label="Hide controls"
                  title="Hide controls"
                  aria-expanded={true}
                  onClick={() => setControlsVisible(false)}
                  className={cn(
                    "hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border transition sm:inline-flex cursor-pointer",
                    isNightScene
                      ? "border-white/20 bg-white/12 text-white hover:bg-white/20"
                      : "border-divider/70 bg-white/75 text-ink hover:bg-white",
                  )}
                >
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <path d="M5 12.5L10 7.5L15 12.5" />
                  </svg>
                </button>
              ) : null}
            </div>
          </div>
        </header>
      ) : (
        <div className="pointer-events-none relative z-20 flex items-center justify-start px-0.5">
          <button
            type="button"
            aria-expanded={false}
            aria-label="Show controls"
            onClick={() => setControlsVisible(true)}
            className={cn(
              "pointer-events-auto inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-md backdrop-blur-xl transition hover:scale-[1.02] cursor-pointer",
              isNightScene
                ? "border-white/20 bg-black/55 text-white hover:bg-black/65"
                : "border-white/60 bg-white/85 text-stone-900 hover:bg-white",
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
              <path d="M5 7.5L10 12.5L15 7.5" />
            </svg>
            <span>Show controls</span>
          </button>
        </div>
      )}

      {/* Inline Enable Location prompt when permission is not granted */}
      {locationPerm && locationPerm !== "granted" ? (
        <div
          data-garden-glass="true"
          className={cn(
            "pointer-events-auto relative z-20 flex w-full flex-wrap items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5 shadow-sm backdrop-blur-xl",
            isNightScene
              ? "border-white/15 bg-black/55 text-stone-100"
              : "border-white/60 bg-[var(--card)]/82 text-ink",
          )}
        >
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold">
              {locationPerm === "denied"
                ? "Location access is off"
                : "Sync live local weather in your garden"}
            </p>
            <p
              className={cn(
                "text-[11px]",
                isNightScene ? "text-stone-300" : "text-muted",
              )}
            >
              {locationPerm === "denied"
                ? isNativeLocationPlatform()
                  ? "Enable Location in Phone Settings → Apps → Aura → Permissions → Location."
                  : "Allow Location in your browser site settings to sync sky and weather."
                : "Aura uses your location solely to match the sky, rain, and lighting to your city."}
            </p>
          </div>
          <button
            type="button"
            disabled={requestingLocation}
            onClick={() => void handleEnableLocation()}
            className="inline-flex min-h-[34px] shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-white shadow-xs transition hover:opacity-92 disabled:opacity-55 cursor-pointer"
          >
            {requestingLocation ? "Enabling…" : "Enable Location"}
          </button>
        </div>
      ) : null}

      {viewMode === "3d" ? (
        <div className="pointer-events-none relative z-20 flex w-full max-w-full flex-1 flex-col justify-between gap-3">
          {/* Top-left Live Weather HUD + Top-right Growth Legend / Manual controls */}
          {controlsVisible ? (
            <div className="flex w-full max-w-full flex-wrap items-start justify-between gap-2 px-0.5">
            <div data-garden-glass="true" className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1.5 rounded-full border border-white/55 bg-[var(--card)]/70 px-2.5 py-1 text-[11px] font-medium text-ink shadow-md backdrop-blur-xl dark:border-white/15 dark:bg-[#0B1210]/70 dark:backdrop-blur-xl dark:text-white/85">
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className="h-3.5 w-3.5 text-[var(--accent-primary)]">
                <path d="M10 17s5.5-4.3 5.5-8.5a5.5 5.5 0 1 0-11 0C4.5 12.7 10 17 10 17Z" />
                <circle cx="10" cy="8.5" r="1.8" />
              </svg>
              <span>
                {liveMode && liveWeather
                  ? `${liveWeather.locationLabel} · ${liveWeather.temperatureC}°C · ${liveWeather.conditionLabel} (Live)`
                  : `Manual · ${weather.replace("_", " ")} · ${timeOfDay}`}
              </span>
              <button
                type="button"
                aria-label="Refresh live weather"
                disabled={weatherLoading}
                onClick={() => void syncLiveWeather(true)}
                className="ml-1 rounded-full bg-emerald-500/90 px-2 py-0.5 text-[10px] font-semibold text-white transition hover:bg-emerald-500 cursor-pointer disabled:opacity-50"
              >
                {weatherLoading ? "…" : "Live"}
              </button>
            </div>

            {exploreMode ? (
              <div className="pointer-events-none rounded-full border border-white/60 bg-[var(--card)]/78 px-3.5 py-1.5 text-[11px] font-medium text-ink shadow-md backdrop-blur-md dark:border-white/15 dark:bg-[#0B1210]/75 dark:text-white/90">
                WASD to move · Drag to look · Esc to exit
              </div>
            ) : null}

            <div className="pointer-events-auto hidden max-w-full flex-col items-end gap-1.5 tablet:flex">
              <div data-garden-glass="true" className="flex max-w-full flex-wrap items-center justify-end gap-x-2 gap-y-1 rounded-full border border-white/55 bg-[var(--card)]/70 px-2.5 py-1 text-[10px] font-medium text-ink shadow-md backdrop-blur-xl dark:border-white/15 dark:bg-[#0B1210]/70 dark:backdrop-blur-xl dark:text-white/85">
                {GROWTH_3D_STAGE_META.map((st) => (
                  <span key={st.id} className="inline-flex items-center gap-1 whitespace-nowrap">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: st.swatch }}
                      aria-hidden="true"
                    />
                    <span>{st.label}</span>
                  </span>
                ))}
              </div>

              {!liveMode ? (
                <div className="flex max-w-full flex-wrap items-center justify-end gap-1.5">
                  <div data-garden-glass="true" className="inline-flex flex-wrap items-center gap-0.5 rounded-full border border-white/55 bg-[var(--card)]/78 p-0.5 text-[10px] font-semibold shadow-md backdrop-blur-xl dark:border-white/15 dark:bg-[#0B1210]/70 dark:backdrop-blur-xl">
                    {(
                      [
                        { id: "sunny", label: "Sunny" },
                        { id: "mist", label: "Cloudy" },
                        { id: "rain_sun", label: "Rain" },
                        { id: "snow", label: "Snow" },
                        { id: "storm", label: "Storm" },
                      ] as const
                    ).map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setWeather(w.id)}
                        className={cn(
                          "rounded-full px-2 py-0.5 transition cursor-pointer",
                          weather === w.id
                            ? "bg-[var(--accent-primary)] text-white"
                            : "text-ink/80 hover:bg-divider/40 dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white",
                        )}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                  <div data-garden-glass="true" className="inline-flex flex-wrap items-center gap-0.5 rounded-full border border-white/55 bg-[var(--card)]/78 p-0.5 text-[10px] font-semibold shadow-md backdrop-blur-xl dark:border-white/15 dark:bg-[#0B1210]/70 dark:backdrop-blur-xl">
                    {(["morning", "afternoon", "dusk", "night"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTimeOfDay(t)}
                        className={cn(
                          "rounded-full px-2 py-0.5 capitalize transition cursor-pointer",
                          timeOfDay === t
                            ? "bg-[var(--accent-primary)] text-white"
                            : "text-ink/80 hover:bg-divider/40 dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white",
                        )}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
          ) : null}

          {/* Open center stage spacer — user orbits/clicks directly on the full-bleed canvas */}
          <div className="min-h-[340px] flex-1" aria-hidden="true" />

          {/* Bottom-center frosted HUD dock: fits strictly inside mobile width, zero mid-letter clipping */}
          <div
            data-garden-glass="true"
            className={cn(
              "pointer-events-auto fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-1/2 z-20 flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 items-center justify-between gap-1.5 overflow-x-auto no-scrollbar rounded-full border px-2 py-1.5 shadow-[0_8px_28px_rgba(0,0,0,0.22)] backdrop-blur-xl tablet:sticky tablet:bottom-4 tablet:left-auto tablet:mx-auto tablet:w-auto tablet:max-w-full tablet:translate-x-0 tablet:px-2.5",
              isNightScene
                ? "border-white/15 bg-black/55 text-stone-100"
                : "border-white/60 bg-[var(--card)]/78 text-ink",
            )}
          >
            <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="Jump to month">
              <button
                type="button"
                aria-pressed={selectedMonthIndex === null}
                onClick={() => {
                  setExploreMode(false);
                  setSelectedMonthIndex(null);
                  setResetSignal((n) => n + 1);
                }}
                className={cn(
                  "min-h-[34px] shrink-0 rounded-full px-2.5 text-[11px] font-semibold transition cursor-pointer",
                  selectedMonthIndex === null && !exploreMode
                    ? "bg-[var(--accent-primary)] text-white shadow-xs"
                    : isNightScene
                      ? "text-white/85 hover:bg-white/15 hover:text-white"
                      : "text-ink/80 hover:bg-divider/40 hover:text-ink",
                )}
              >
                All
              </button>
              {SHORT_MONTHS.map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  aria-label={label}
                  title={label}
                  aria-pressed={selectedMonthIndex === idx}
                  onClick={() => {
                    setExploreMode(false);
                    setSelectedMonthIndex(idx);
                  }}
                  className={cn(
                    "flex h-[34px] w-[28px] shrink-0 items-center justify-center rounded-full text-[11px] font-semibold transition cursor-pointer",
                    selectedMonthIndex === idx
                      ? "bg-[var(--accent-primary)] text-white shadow-xs"
                      : isNightScene
                        ? "text-white/85 hover:bg-white/15 hover:text-white"
                        : "text-ink/80 hover:bg-divider/40 hover:text-ink",
                  )}
                >
                  {label.slice(0, 1)}
                </button>
              ))}
            </div>

            <span
              aria-hidden="true"
              className={cn(
                "h-5 w-px shrink-0",
                isNightScene ? "bg-white/20" : "bg-[var(--divider)]",
              )}
            />

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                aria-label="Zoom in"
                title="Zoom in"
                onClick={() => setZoomCommand((z) => ({ seq: z.seq + 1, delta: -1 }))}
                className={cn(
                  "flex h-[34px] w-[32px] items-center justify-center rounded-full transition cursor-pointer",
                  isNightScene
                    ? "text-white/90 hover:bg-white/15 hover:text-white"
                    : "text-ink/85 hover:bg-divider/40 hover:text-ink",
                )}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="h-4 w-4">
                  <path d="M10 5v10M5 10h10" />
                </svg>
              </button>
              <button
                type="button"
                aria-label="Zoom out"
                title="Zoom out"
                onClick={() => setZoomCommand((z) => ({ seq: z.seq + 1, delta: 1 }))}
                className={cn(
                  "flex h-[34px] w-[32px] items-center justify-center rounded-full transition cursor-pointer",
                  isNightScene
                    ? "text-white/90 hover:bg-white/15 hover:text-white"
                    : "text-ink/85 hover:bg-divider/40 hover:text-ink",
                )}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="h-4 w-4">
                  <path d="M5 10h10" />
                </svg>
              </button>
              <button
                type="button"
                aria-label="Reset camera view (R)"
                title="Reset view (R)"
                onClick={() => {
                  setExploreMode(false);
                  setSelectedMonthIndex(null);
                  setCameraMode("orbit");
                  setResetSignal((n) => n + 1);
                }}
                className={cn(
                  "flex h-[34px] w-[32px] items-center justify-center rounded-full transition cursor-pointer",
                  isNightScene
                    ? "text-white/90 hover:bg-white/15 hover:text-white"
                    : "text-ink/85 hover:bg-divider/40 hover:text-ink",
                )}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                  <path d="M4 10a6 6 0 1 1 1.8 4.3" />
                  <path d="M4 15v-4h4" />
                </svg>
              </button>
              <button
                type="button"
                aria-pressed={exploreMode}
                onClick={() => {
                  setExploreMode((prev) => {
                    const next = !prev;
                    if (next) setSelectedMonthIndex(null);
                    return next;
                  });
                }}
                className={cn(
                  "min-h-[34px] whitespace-nowrap rounded-full px-2.5 text-[11px] font-medium transition cursor-pointer",
                  exploreMode
                    ? "bg-[var(--accent-primary)] text-white shadow-xs"
                    : "bg-white/90 text-stone-900 shadow-xs hover:bg-white",
                )}
              >
                {exploreMode ? "Exit" : "Explore"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setExploreMode(false);
                  setSelectedMonthIndex(null);
                  setCameraMode("orbit");
                  setSelfieFocusSignal((n) => n + 1);
                }}
                className="min-h-[34px] whitespace-nowrap rounded-full bg-white/90 px-2.5 text-[11px] font-medium text-stone-900 shadow-xs transition hover:bg-white cursor-pointer"
              >
                Selfie Point
              </button>
              <button
                type="button"
                aria-pressed={liveMode}
                onClick={() => {
                  if (liveMode) {
                    setLiveMode(false);
                  } else {
                    void syncLiveWeather(true);
                  }
                }}
                className="min-h-[34px] whitespace-nowrap rounded-full bg-white/90 px-2.5 text-[11px] font-medium text-stone-900 shadow-xs transition hover:bg-white cursor-pointer"
              >
                {liveMode ? "Auto" : "Manual"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="pointer-events-auto relative z-20">
          <YearGardenClient data={data} dateFormat={dateFormat} />
        </div>
      )}

      {/* Frosted Day Detail Drawer/Dialog */}
      <Dialog
        open={Boolean(selectedDay)}
        onClose={() => setSelectedDay(null)}
        title={
          selectedDay
            ? formatDateByPattern(selectedDay.localDate, dateFormat)
            : "Day details"
        }
        description="Review completion progress or log something for this date."
      >
        {selectedDay ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-3 gap-2 rounded-2xl border border-[var(--divider)] bg-[var(--paper)] p-3 text-center">
              <div>
                <p className="font-heading text-xl font-medium tabular-nums text-ink">
                  {selectedDay.percentage ?? 0}%
                </p>
                <p className="text-[11px] text-muted">Score</p>
              </div>
              <div>
                <p className="font-heading text-xl font-medium tabular-nums text-ink">
                  {selectedDay.done}/{selectedDay.planned}
                </p>
                <p className="text-[11px] text-muted">Completed</p>
              </div>
              <div>
                <p className="font-heading text-xl font-medium tabular-nums text-ink">
                  {selectedDay.localDate === data.today ? "Today" : "Logged"}
                </p>
                <p className="text-[11px] text-muted">Status</p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={(event) => {
                  event.stopPropagation();
                  setSelectedDay(null);
                }}
              >
                Close
              </Button>
              <Button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  const d = selectedDay.localDate;
                  setSelectedDay(null);
                  openQuickAdd("task", { dueDate: d });
                }}
              >
                + Add task for this day
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
