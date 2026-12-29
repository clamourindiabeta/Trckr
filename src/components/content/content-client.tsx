"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useMemo, useState, type DragEvent, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  buildMonthGridDays,
  formatMonthYearTitle,
  getOrderedWeekdayLabels,
} from "@/lib/calendar/helpers";
import {
  CONTENT_CATEGORIES,
  CONTENT_PIPELINE_STAGES,
  CONTENT_PRIMARY_PLATFORMS,
  countPostedInMonth,
  formatDayMonthShort,
  formatWeekRangeLabel,
  formatWeekdayDayMonth,
  generateContentRecommendations,
  getPipelineStageMeta,
  parseContentNotesMeta,
  resolveWeekDays,
  serializeContentNotesMeta,
  type ContentCategory,
  type ContentRecommendation,
  type ContentRecommendationContext,
} from "@/lib/content/recommendations";
import {
  createContentPostAction,
  deleteContentPostAction,
  rescheduleContentPostAction,
  restoreContentPostAction,
  setContentStatusAction,
} from "@/lib/data/content-actions";
import { addDays, formatDateByPattern, toCalendarDateParts } from "@/lib/dates";
import { cn } from "@/lib/utils/cn";
import {
  CONTENT_STATUS_LABELS,
  getAdjacentContentStatus,
  isSafeHttpUrl,
} from "@/lib/validations/content";
import { stepMonthStart } from "@/lib/validations/review";
import type { ContentPost, ContentStatus } from "@/types/content";
import type { CalendarDate, SupportedDateFormat, WeekStart } from "@/types/date";
import {
  PipelineStageIcon,
  PlatformIcon,
  RecommendationIcon,
  SparkleIcon,
} from "./content-icons";
const ContentSheet = dynamic(
  () => import("./content-sheet").then((m) => m.ContentSheet),
  { ssr: false },
);
const ContentTopicsDialog = dynamic(
  () => import("./content-topics-dialog").then((m) => m.ContentTopicsDialog),
  { ssr: false },
);

export interface ContentClientProps {
  initialPosts: ContentPost[];
  initialError: string | null;
  today: CalendarDate;
  weekStart: WeekStart;
  dateFormat: SupportedDateFormat;
  initialTopics: string[];
  initialRecommendations: ContentRecommendation[];
  recommendationContext: ContentRecommendationContext;
}

type ScheduleViewMode = "week" | "month";

export function ContentClient({
  initialPosts,
  initialError,
  today,
  weekStart,
  dateFormat,
  initialTopics,
  initialRecommendations,
  recommendationContext,
}: ContentClientProps) {
  const router = useRouter();
  const { toasts, show, dismiss } = useToast();

  const [posts, setPosts] = useState<ContentPost[]>(initialPosts);
  const [prevInitial, setPrevInitial] = useState<ContentPost[]>(initialPosts);
  const [topics, setTopics] = useState<string[]>(initialTopics);

  // Schedule navigation
  const [viewMode, setViewMode] = useState<ScheduleViewMode>("week");
  const [weekAnchor, setWeekAnchor] = useState<CalendarDate>(today);
  const [monthAnchor, setMonthAnchor] = useState<CalendarDate>(today);
  const [showCancelled, setShowCancelled] = useState(false);

  // Quick intake form state (Row 2)
  const [ideaTitle, setIdeaTitle] = useState("");
  const [ideaDate, setIdeaDate] = useState<CalendarDate>(today);
  const [ideaPlatform, setIdeaPlatform] = useState<string>("Instagram");
  const [ideaCategory, setIdeaCategory] = useState<ContentCategory>("Educational");
  const [ideaBusy, setIdeaBusy] = useState(false);
  const [ideaError, setIdeaError] = useState<string | null>(null);

  // Recommendations state (Row 3)
  const [recommendations, setRecommendations] = useState<ContentRecommendation[]>(
    initialRecommendations,
  );
  const [recSeed, setRecSeed] = useState(0);
  const [recProvider, setRecProvider] = useState<"local" | "gemini" | "openai">("local");
  const [recRefreshing, setRecRefreshing] = useState(false);
  const [addingRecIds, setAddingRecIds] = useState<Set<string>>(new Set());
  const [addedRecIds, setAddedRecIds] = useState<Set<string>>(new Set());
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [topicsKey, setTopicsKey] = useState(0);

  // Drag & move state
  const [movingIds, setMovingIds] = useState<Set<string>>(new Set());
  const [draggedPostId, setDraggedPostId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<ContentStatus | null>(null);
  const [dragOverDate, setDragOverDate] = useState<CalendarDate | null>(null);

  // Edit / Create Sheet state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<ContentPost | null>(null);
  const [prefillDate, setPrefillDate] = useState<string>("");
  const [sheetKey, setSheetKey] = useState(0);

  if (initialPosts !== prevInitial) {
    setPrevInitial(initialPosts);
    setPosts(initialPosts);
  }

  const postedThisMonth = useMemo(
    () => countPostedInMonth(posts, today),
    [posts, today],
  );

  const weekInfo = useMemo(
    () => resolveWeekDays(weekAnchor, weekStart),
    [weekAnchor, weekStart],
  );

  const monthParts = toCalendarDateParts(monthAnchor) ?? {
    year: 2026,
    month: 12,
    day: 1,
  };
  const monthGrid = useMemo(
    () => buildMonthGridDays(monthParts.year, monthParts.month, weekStart),
    [monthParts.year, monthParts.month, weekStart],
  );
  const weekdayLabels = useMemo(() => getOrderedWeekdayLabels(weekStart), [weekStart]);

  const postsByDate = useMemo(() => {
    const map = new Map<string, ContentPost[]>();
    for (const post of posts) {
      if (!post.publish_date) continue;
      if (!showCancelled && post.status === "cancelled") continue;
      const list = map.get(post.publish_date) ?? [];
      list.push(post);
      map.set(post.publish_date, list);
    }
    return map;
  }, [posts, showCancelled]);

  const postsByStatus = useMemo(() => {
    const map: Record<ContentStatus, ContentPost[]> = {
      idea: [],
      draft: [],
      ready: [],
      published: [],
      cancelled: [],
    };
    for (const post of posts) {
      map[post.status].push(post);
    }
    return map;
  }, [posts]);

  const pipelineStages = showCancelled
    ? [...CONTENT_PIPELINE_STAGES, getPipelineStageMeta("cancelled")]
    : CONTENT_PIPELINE_STAGES;

  const openNewPost = (dateStr = "") => {
    setEditingPost(null);
    setPrefillDate(dateStr);
    setSheetKey((k) => k + 1);
    setSheetOpen(true);
  };

  const openEditPost = (post: ContentPost) => {
    setEditingPost(post);
    setPrefillDate("");
    setSheetKey((k) => k + 1);
    setSheetOpen(true);
  };

  const handleQuickIdeaSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = ideaTitle.trim();
    if (!trimmed) {
      setIdeaError("Enter a hook or post idea first.");
      return;
    }
    if (ideaBusy) return;
    setIdeaBusy(true);
    setIdeaError(null);

    try {
      const res = await createContentPostAction({
        title: trimmed,
        platform: ideaPlatform,
        publish_date: ideaDate,
        status: "idea",
        notes: serializeContentNotesMeta("", ideaCategory),
        link: "",
      });
      if (!res.ok) {
        setIdeaError(res.error);
        return;
      }
      setPosts((prev) => [res.post, ...prev]);
      setIdeaTitle("");
      show({ message: `Added "${res.post.title}" to Ideas.`, tone: "success" });
      router.refresh();
    } catch {
      setIdeaError("No connection right now. Your idea is still here.");
    } finally {
      setIdeaBusy(false);
    }
  };

  const handleAddRecommendation = async (rec: ContentRecommendation) => {
    if (addingRecIds.has(rec.id) || addedRecIds.has(rec.id)) return;
    setAddingRecIds((prev) => new Set(prev).add(rec.id));
    try {
      const res = await createContentPostAction({
        title: rec.title,
        platform: rec.platform,
        publish_date: rec.targetDate,
        status: "idea",
        notes: serializeContentNotesMeta(rec.reasonTag, rec.category),
        link: "",
      });
      if (!res.ok) {
        show({ message: res.error, tone: "error" });
        return;
      }
      setPosts((prev) => [res.post, ...prev]);
      setAddedRecIds((prev) => new Set(prev).add(rec.id));
      show({
        message: `Scheduled "${rec.title}" for ${rec.targetLabel}.`,
        tone: "success",
      });
      router.refresh();
    } catch {
      show({ message: "No connection right now. Please try again.", tone: "error" });
    } finally {
      setAddingRecIds((prev) => {
        const next = new Set(prev);
        next.delete(rec.id);
        return next;
      });
    }
  };

  const refreshRecommendations = async (nextSeed: number, nextTopics?: string[]) => {
    setRecRefreshing(true);
    try {
      const res = await fetch("/api/content/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seed: nextSeed,
          topics: nextTopics ?? topics,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          recommendations?: ContentRecommendation[];
          provider?: "local" | "gemini" | "openai";
        };
        if (Array.isArray(json.recommendations) && json.recommendations.length > 0) {
          setRecommendations(json.recommendations);
          setRecProvider(json.provider ?? "local");
          setRecSeed(nextSeed);
          return;
        }
      }
    } catch {
      // Fallback below keeps the tray responsive offline.
    } finally {
      setRecRefreshing(false);
    }
    const fallback = generateContentRecommendations(
      {
        ...recommendationContext,
        topics: nextTopics ?? topics,
        recentTitles: posts.slice(0, 12).map((p) => p.title),
      },
      nextSeed,
    );
    setRecommendations(fallback);
    setRecProvider("local");
    setRecSeed(nextSeed);
  };

  const handleMoveStatus = async (post: ContentPost, nextStatus: ContentStatus) => {
    if (movingIds.has(post.id) || post.status === nextStatus) return;
    setMovingIds((prev) => new Set(prev).add(post.id));
    setPosts((prev) =>
      prev.map((row) => (row.id === post.id ? { ...row, status: nextStatus } : row)),
    );

    try {
      const res = await setContentStatusAction(post.id, nextStatus);
      if (!res.ok) {
        setPosts((prev) => prev.map((row) => (row.id === post.id ? post : row)));
        show({ message: res.error, tone: "error" });
        return;
      }
      router.refresh();
    } catch {
      setPosts((prev) => prev.map((row) => (row.id === post.id ? post : row)));
      show({ message: "No connection right now. Please try again.", tone: "error" });
    } finally {
      setMovingIds((prev) => {
        const next = new Set(prev);
        next.delete(post.id);
        return next;
      });
    }
  };

  const handleReschedule = async (post: ContentPost, targetDate: CalendarDate) => {
    if (movingIds.has(post.id) || post.publish_date === targetDate) return;
    setMovingIds((prev) => new Set(prev).add(post.id));
    setPosts((prev) =>
      prev.map((row) =>
        row.id === post.id ? { ...row, publish_date: targetDate } : row,
      ),
    );
    try {
      const res = await rescheduleContentPostAction(post.id, targetDate);
      if (!res.ok) {
        setPosts((prev) => prev.map((row) => (row.id === post.id ? post : row)));
        show({ message: res.error, tone: "error" });
        return;
      }
      show({
        message: `Moved "${post.title}" to ${formatDayMonthShort(targetDate)}.`,
        tone: "success",
      });
      router.refresh();
    } catch {
      setPosts((prev) => prev.map((row) => (row.id === post.id ? post : row)));
      show({ message: "No connection right now. Please try again.", tone: "error" });
    } finally {
      setMovingIds((prev) => {
        const next = new Set(prev);
        next.delete(post.id);
        return next;
      });
    }
  };

  const isAbortError = (err: unknown): boolean =>
    err instanceof DOMException && err.name === "AbortError";

  const handleDelete = async (post: ContentPost) => {
    setSheetOpen(false);
    setPosts((prev) => prev.filter((row) => row.id !== post.id));
    try {
      const res = await deleteContentPostAction(post.id);
      if (!res.ok) {
        setPosts((prev) => [post, ...prev]);
        show({ message: res.error, tone: "error" });
        return;
      }
      show({
        message: `Deleted "${post.title}".`,
        tone: "neutral",
        actionLabel: "Undo",
        durationMs: 6000,
        onAction: () => {
          void restoreContentPostAction(post.id)
            .then((r) => {
              if (r.ok) {
                setPosts((prev) => [r.post, ...prev]);
                router.refresh();
              } else {
                show({ message: r.error, tone: "error" });
              }
            })
            .catch((err) => {
              if (isAbortError(err)) return;
              show({ message: "No connection right now. Please try again.", tone: "error" });
            });
        },
      });
      router.refresh();
    } catch (err) {
      if (isAbortError(err)) return;
      setPosts((prev) => [post, ...prev]);
      show({ message: "No connection right now. Please try again.", tone: "error" });
    }
  };

  const startDragPost = (event: DragEvent<HTMLElement>, postId: string) => {
    setDraggedPostId(postId);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", postId);
  };

  const endDragPost = () => {
    setDraggedPostId(null);
    setDragOverColumn(null);
    setDragOverDate(null);
  };

  const dropOnColumn = (event: DragEvent<HTMLElement>, status: ContentStatus) => {
    event.preventDefault();
    const id = event.dataTransfer.getData("text/plain") || draggedPostId;
    setDragOverColumn(null);
    setDraggedPostId(null);
    if (!id) return;
    const post = posts.find((p) => p.id === id);
    if (post) void handleMoveStatus(post, status);
  };

  const dropOnDate = (event: DragEvent<HTMLElement>, targetDate: CalendarDate) => {
    event.preventDefault();
    const id = event.dataTransfer.getData("text/plain") || draggedPostId;
    setDragOverDate(null);
    setDraggedPostId(null);
    if (!id) return;
    const post = posts.find((p) => p.id === id);
    if (post) void handleReschedule(post, targetDate);
  };

  const stepWeek = (delta: number) => {
    const next = addDays(weekAnchor, delta * 7);
    if (next) setWeekAnchor(next);
  };

  return (
    <div className="flex flex-col gap-5 pb-8">
      {/* Low-poly mountain frosted header */}
      <header className="relative overflow-hidden rounded-[28px] border border-[var(--glass-border)] bg-[var(--glass-bg)] px-5 py-6 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:px-8 tablet:py-7">
        <svg
          aria-hidden="true"
          viewBox="0 0 960 150"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-40"
        >
          <polygon points="0,150 0,92 140,46 280,88 430,30 590,82 760,42 960,86 960,150" fill="var(--mist)" fillOpacity="0.34" />
          <polygon points="140,46 280,88 210,150 0,150 0,92" fill="var(--mist)" fillOpacity="0.18" />
          <polygon points="430,30 590,82 510,150 320,150" fill="var(--lavender-surface)" fillOpacity="0.45" />
          <polygon points="0,150 110,96 260,122 410,80 620,118 810,76 960,112 960,150" fill="var(--sage)" fillOpacity="0.28" />
          <polygon points="410,80 620,118 490,150 260,150" fill="var(--sage-deep)" fillOpacity="0.18" />
        </svg>

        <div className="relative flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
                Plan it. Film it. Post it.
              </p>
              <h1 className="font-heading text-3xl font-medium leading-tight tracking-tight text-ink tablet:text-[38px]">
                Content calendar
              </h1>
            </div>

            <div
              aria-live="polite"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-4 py-2 font-mono text-xs font-semibold tabular-nums text-ink shadow-[var(--shadow-1)] backdrop-blur-md"
            >
              <span className="h-2 w-2 rounded-full bg-sage" aria-hidden="true" />
              <span>
                {postedThisMonth} posted this month
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] p-1 shadow-[var(--shadow-1)]">
                <button
                  type="button"
                  aria-label={viewMode === "week" ? "Previous week" : "Previous month"}
                  onClick={() =>
                    viewMode === "week"
                      ? stepWeek(-1)
                      : setMonthAnchor(stepMonthStart(monthAnchor, -1))
                  }
                  className="flex h-[36px] w-[36px] items-center justify-center rounded-full text-ink transition hover:bg-divider/40 cursor-pointer"
                >
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <path d="M12.5 5L7.5 10L12.5 15" />
                  </svg>
                </button>
                <span className="px-2 text-xs font-semibold tabular-nums text-ink">
                  {viewMode === "week"
                    ? formatWeekRangeLabel(weekInfo.start, weekInfo.end)
                    : formatMonthYearTitle(monthParts.year, monthParts.month)}
                </span>
                <button
                  type="button"
                  aria-label={viewMode === "week" ? "Next week" : "Next month"}
                  onClick={() =>
                    viewMode === "week"
                      ? stepWeek(1)
                      : setMonthAnchor(stepMonthStart(monthAnchor, 1))
                  }
                  className="flex h-[36px] w-[36px] items-center justify-center rounded-full text-ink transition hover:bg-divider/40 cursor-pointer"
                >
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <path d="M7.5 5L12.5 10L7.5 15" />
                  </svg>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setWeekAnchor(today);
                  setMonthAnchor(today);
                }}
                className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg-strong)] px-4 text-xs font-semibold text-ink shadow-[var(--shadow-1)] transition hover:border-sage/50 cursor-pointer"
              >
                {viewMode === "week" ? "This week" : "This month"}
              </button>

              <button
                type="button"
                aria-label="Schedule new post"
                onClick={() => openNewPost(today)}
                className="flex h-[44px] w-[44px] items-center justify-center rounded-full bg-btn-primary-bg text-btn-primary-fg shadow-[var(--shadow-1)] transition hover:bg-btn-primary-hover cursor-pointer"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4">
                  <path d="M10 4.5v11M4.5 10h11" />
                </svg>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="tablist"
                aria-label="Schedule view"
                className="inline-flex items-center gap-1 rounded-full bg-divider/40 p-1"
              >
                {(["week", "month"] as const).map((mode) => {
                  const selected = viewMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setViewMode(mode)}
                      className={cn(
                        "min-h-[36px] rounded-full px-3.5 text-xs font-semibold transition cursor-pointer",
                        selected
                          ? "bg-[var(--glass-pill-active)] text-ink shadow-[var(--shadow-1)]"
                          : "text-muted hover:text-ink",
                      )}
                    >
                      {mode === "week" ? "Week" : "Month"}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                aria-pressed={showCancelled}
                onClick={() => setShowCancelled((prev) => !prev)}
                className={cn(
                  "inline-flex min-h-[44px] items-center rounded-full border px-3.5 text-xs font-semibold transition cursor-pointer",
                  showCancelled
                    ? "border-sage/50 bg-sage-soft text-ink"
                    : "border-[var(--glass-border)] bg-[var(--glass-bg-strong)] text-muted hover:text-ink",
                )}
              >
                {showCancelled ? "Hide cancelled" : "Show cancelled"}
              </button>
            </div>
          </div>
        </div>
      </header>

      {initialError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger"
        >
          <span>{initialError}</span>
          <Button size="sm" variant="destructive" onClick={() => router.refresh()}>
            Retry
          </Button>
        </div>
      ) : null}

      {/* ROW 1 — WEEKLY CALENDAR SLOTS (or Month view) */}
      <section
        aria-label={viewMode === "week" ? "Weekly schedule" : "Monthly schedule"}
        className="flex flex-col gap-3 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-4 shadow-[var(--shadow-1)] backdrop-blur-xl tablet:p-5"
      >
        <div className="mx-auto h-1 w-10 rounded-full bg-divider/90" aria-hidden="true" />

        {viewMode === "week" ? (
          <div className="overflow-x-auto pb-1">
            <div className="grid min-w-[820px] grid-cols-7 gap-2.5">
              {weekInfo.days.map((day) => {
                const isToday = day === today;
                const dayPosts = postsByDate.get(day) ?? [];
                const isDropTarget = dragOverDate === day;

                return (
                  <div
                    key={day}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverDate(day);
                    }}
                    onDragLeave={() => {
                      if (dragOverDate === day) setDragOverDate(null);
                    }}
                    onDrop={(e) => dropOnDate(e, day)}
                    className={cn(
                      "flex min-h-[156px] flex-col gap-2 rounded-2xl border p-2.5 transition motion-reduce:transition-none",
                      isToday
                        ? "border-sage bg-[var(--glass-bg-strong)] ring-2 ring-sage/25 shadow-[var(--shadow-1)]"
                        : "border-divider/60 bg-surface/65",
                      isDropTarget && "border-sage-deep bg-sage-soft/50 ring-2 ring-sage/35",
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={cn(
                          "tabular-nums text-[11px] font-semibold",
                          isToday ? "text-sage-deep" : "text-muted",
                        )}
                      >
                        {formatWeekdayDayMonth(day)}
                      </span>
                      {isToday ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-sage-deep" aria-label="Today" />
                      ) : null}
                    </div>

                    {dayPosts.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => openNewPost(day)}
                        aria-label={`Schedule post on ${formatWeekdayDayMonth(day)}`}
                        className="group flex flex-1 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-divider/80 bg-bg/40 px-2 py-4 text-xs text-muted transition hover:border-sage/60 hover:bg-sage-soft/30 hover:text-ink cursor-pointer"
                      >
                        <span className="flex h-7 w-7 items-center justify-center rounded-full border border-divider/70 bg-surface/80 text-muted transition group-hover:border-sage/60 group-hover:text-sage-deep">
                          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-3.5 w-3.5">
                            <path d="M10 5v10M5 10h10" />
                          </svg>
                        </span>
                        <span className="text-[11px] font-medium">Free</span>
                      </button>
                    ) : (
                      <div className="flex flex-1 flex-col gap-1.5">
                        {dayPosts.map((post) => {
                          const stage = getPipelineStageMeta(post.status);
                          return (
                            <button
                              key={post.id}
                              type="button"
                              draggable
                              onDragStart={(e) => startDragPost(e, post.id)}
                              onDragEnd={endDragPost}
                              onClick={() => openEditPost(post)}
                              className="flex flex-col gap-1.5 rounded-xl border border-divider/60 bg-surface p-2.5 text-left shadow-[var(--shadow-1)] transition hover:border-sage/50 hover:shadow-[var(--shadow-2)] cursor-pointer"
                            >
                              <span className="line-clamp-2 font-heading text-[13px] font-medium leading-snug text-ink">
                                {post.title}
                              </span>
                              <div className="flex flex-wrap items-center gap-1">
                                {post.platform ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted">
                                    <PlatformIcon platform={post.platform} />
                                    <span className="truncate max-w-[72px]">{post.platform}</span>
                                  </span>
                                ) : null}
                                <span
                                  className={cn(
                                    "rounded-full border px-1.5 py-0.5 text-[10px] font-semibold",
                                    stage.pillClass,
                                  )}
                                >
                                  {stage.label}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => openNewPost(day)}
                          aria-label={`Add another post on ${formatWeekdayDayMonth(day)}`}
                          className="mt-auto inline-flex min-h-[28px] items-center justify-center rounded-lg text-[10px] font-semibold text-muted transition hover:bg-divider/40 hover:text-ink cursor-pointer"
                        >
                          + Add
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-7 gap-1.5 pb-2 text-center text-xs font-medium text-muted">
                {weekdayLabels.map((lbl) => (
                  <span key={lbl}>{lbl}</span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {monthGrid.map((date) => {
                  const p = toCalendarDateParts(date);
                  const inMonth = p?.month === monthParts.month;
                  const dayPosts = postsByDate.get(date) ?? [];

                  return (
                    <div
                      key={date}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverDate(date);
                      }}
                      onDrop={(e) => dropOnDate(e, date)}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("button")) return;
                        openNewPost(date);
                      }}
                      className={cn(
                        "flex min-h-[96px] flex-col gap-1 rounded-2xl border p-2 transition",
                        inMonth
                          ? "border-divider/70 bg-surface/80 hover:border-sage/50 cursor-pointer"
                          : "border-transparent bg-bg/40 opacity-45",
                        date === today && "ring-1 ring-sage-deep",
                        dragOverDate === date && "bg-sage-soft/50 border-sage",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => openNewPost(date)}
                        aria-label={`Schedule post on ${date}`}
                        className="self-start tabular-nums text-xs font-semibold text-ink hover:text-sage-deep cursor-pointer"
                      >
                        {p?.day}
                      </button>

                      <div className="flex flex-col gap-1">
                        {dayPosts.map((post) => {
                          const stage = getPipelineStageMeta(post.status);
                          return (
                            <button
                              key={post.id}
                              type="button"
                              onClick={() => openEditPost(post)}
                              className={cn(
                                "w-full truncate rounded-lg border px-2 py-1 text-left text-[11px] font-semibold transition hover:opacity-85 cursor-pointer",
                                stage.pillClass,
                              )}
                            >
                              {post.title}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ROW 2 — NEW POST IDEA INTAKE */}
      <section
        aria-label="New post idea intake"
        className="flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-5 shadow-[var(--shadow-1)] backdrop-blur-xl"
      >
        <div className="mx-auto -mt-1 h-1 w-10 rounded-full bg-divider/90" aria-hidden="true" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-xl font-medium text-ink">
            New post idea
          </h2>
          <span className="text-xs text-muted">
            Capture a hook and schedule it in one step
          </span>
        </div>

        <form onSubmit={handleQuickIdeaSubmit} className="flex flex-col gap-3.5" noValidate>
          <div className="flex flex-col gap-2.5 tablet:flex-row tablet:items-center">
            <label htmlFor="quick-idea-input" className="sr-only">
              Post hook or idea
            </label>
            <input
              id="quick-idea-input"
              type="text"
              value={ideaTitle}
              onChange={(e) => {
                setIdeaTitle(e.target.value);
                if (ideaError) setIdeaError(null);
              }}
              placeholder="Hook or idea, e.g. 5 things I'm leaving in 2026"
              disabled={ideaBusy}
              className="min-h-[44px] flex-1 rounded-xl border border-divider/70 bg-paper px-4 text-sm text-ink placeholder:text-muted/75 outline-none transition focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15"
            />
            <label htmlFor="quick-idea-date" className="sr-only">
              Scheduled date
            </label>
            <input
              id="quick-idea-date"
              type="date"
              value={ideaDate}
              onChange={(e) => {
                if (e.target.value) setIdeaDate(e.target.value as CalendarDate);
              }}
              disabled={ideaBusy}
              className="min-h-[44px] rounded-xl border border-divider/70 bg-paper px-3.5 text-sm tabular-nums text-ink outline-none transition focus:border-sage focus:bg-surface focus:ring-4 focus:ring-sage/15 tablet:w-[170px]"
            />
            <button
              type="submit"
              disabled={ideaBusy}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-btn-primary-bg px-5 text-sm font-semibold text-btn-primary-fg shadow-[var(--shadow-1)] transition hover:bg-btn-primary-hover active:scale-[0.98] cursor-pointer disabled:opacity-60"
            >
              {ideaBusy ? "Adding…" : "Add idea"}
            </button>
          </div>

          {ideaError ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {ideaError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Platform">
              {CONTENT_PRIMARY_PLATFORMS.map((p) => {
                const active = ideaPlatform === p;
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setIdeaPlatform(p)}
                    className={cn(
                      "inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition cursor-pointer",
                      active
                        ? "border-transparent bg-btn-primary-bg text-btn-primary-fg shadow-[var(--shadow-1)]"
                        : "border-divider/70 bg-surface/75 text-ink hover:border-sage/50",
                    )}
                  >
                    <PlatformIcon platform={p} />
                    <span>{p}</span>
                  </button>
                );
              })}
            </div>

            <span className="hidden h-5 w-px bg-divider laptop:inline-block" aria-hidden="true" />

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Category">
              {CONTENT_CATEGORIES.map((cat) => {
                const active = ideaCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setIdeaCategory(cat)}
                    className={cn(
                      "inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition cursor-pointer",
                      active
                        ? "border-[var(--lavender-border)] bg-[var(--lavender-surface)] text-ink shadow-[var(--shadow-1)]"
                        : "border-divider/70 bg-surface/75 text-muted hover:text-ink",
                    )}
                  >
                    {cat === "Educational" ? <SparkleIcon className="h-3.5 w-3.5" /> : null}
                    <span>{cat}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      </section>

      {/* ROW 3 — SMART PERSONALIZED RECOMMENDATIONS */}
      <section
        aria-label="Smart content recommendations"
        className="flex flex-col gap-4 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-5 shadow-[var(--shadow-1)] backdrop-blur-xl"
      >
        <div className="mx-auto -mt-1 h-1 w-10 rounded-full bg-divider/90" aria-hidden="true" />

        <div className="flex flex-col gap-3 laptop:flex-row laptop:items-center laptop:justify-between">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--gold-border)] bg-[var(--gold-surface)] text-[var(--gold-accent)]">
                <SparkleIcon className="h-4 w-4" />
              </span>
              <h2 className="font-heading text-xl font-medium text-ink">
                Smart Content Recommendations
              </h2>
              <span className="inline-flex items-center rounded-full border border-[var(--lavender-border)] bg-[var(--lavender-surface)] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink">
                {recProvider === "local" ? "Personalized" : `AI · ${recProvider}`}
              </span>
            </div>
            <p className="text-xs text-muted">
              Personalized ideas based on your habits, goals, and audience engagement trends:
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setTopicsKey((k) => k + 1);
                setTopicsOpen(true);
              }}
              className="inline-flex min-h-[44px] items-center rounded-full border border-divider/70 bg-surface/80 px-4 text-xs font-semibold text-ink transition hover:border-sage/50 cursor-pointer"
            >
              Tune topics
            </button>
            <button
              type="button"
              disabled={recRefreshing}
              onClick={() => void refreshRecommendations(recSeed + 1)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--gold-border)] bg-[var(--gold-surface)] px-4 text-xs font-semibold text-[var(--gold-text)] transition hover:opacity-90 cursor-pointer disabled:opacity-55"
            >
              <SparkleIcon className="h-3.5 w-3.5" />
              <span>{recRefreshing ? "Refreshing…" : "Refresh recommendations"}</span>
            </button>
          </div>
        </div>

        <div className="grid gap-3 laptop:grid-cols-3">
          {recommendations.map((rec) => {
            const adding = addingRecIds.has(rec.id);
            const added = addedRecIds.has(rec.id);

            return (
              <article
                key={rec.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-divider/60 bg-surface/85 p-4 shadow-[var(--shadow-1)] transition hover:shadow-[var(--shadow-2)]"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-muted">
                    <span className="flex h-7 w-7 items-center justify-center rounded-xl border border-divider/60 bg-bg text-ink">
                      <RecommendationIcon kind={rec.kind} />
                    </span>
                    <span>{rec.kindLabel}</span>
                  </div>

                  <h3 className="font-heading text-[16px] font-medium leading-snug text-ink">
                    {rec.title}
                  </h3>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-muted">
                    <span className="rounded-full bg-bg px-2 py-0.5 text-ink">
                      {rec.platformLabel}
                    </span>
                    <span className="rounded-full border border-[var(--lavender-border)] bg-[var(--lavender-surface)] px-2 py-0.5 text-ink">
                      {rec.category}
                    </span>
                    <span className="text-[11px] text-muted">{rec.reasonTag}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-divider/50 pt-3">
                  <span className="tabular-nums text-[11px] font-medium text-muted">
                    {formatDayMonthShort(rec.targetDate)}
                  </span>
                  <button
                    type="button"
                    disabled={adding || added}
                    onClick={() => void handleAddRecommendation(rec)}
                    className={cn(
                      "inline-flex min-h-[40px] items-center rounded-full px-3.5 text-xs font-semibold transition cursor-pointer disabled:cursor-default",
                      added
                        ? "bg-sage-soft text-sage-deep"
                        : "bg-btn-primary-bg text-btn-primary-fg shadow-[var(--shadow-1)] hover:bg-btn-primary-hover",
                    )}
                  >
                    {added
                      ? "Added"
                      : adding
                        ? "Adding…"
                        : `+ Add to ${rec.targetLabel}`}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* ROW 4 — 4-STAGE PIPELINE */}
      <section aria-label="Content pipeline stages" className="overflow-x-auto pb-2">
        <div
          className={cn(
            "grid gap-4",
            showCancelled
              ? "min-w-[1160px] grid-cols-5"
              : "grid-cols-1 tablet:grid-cols-2 laptop:grid-cols-4",
          )}
        >
          {pipelineStages.map((stage) => {
            const colPosts = postsByStatus[stage.status];
            const isOver = dragOverColumn === stage.status;

            return (
              <div
                key={stage.status}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverColumn(stage.status);
                }}
                onDragLeave={() => {
                  if (dragOverColumn === stage.status) setDragOverColumn(null);
                }}
                onDrop={(e) => dropOnColumn(e, stage.status)}
                className={cn(
                  "flex min-h-[260px] flex-col gap-3 rounded-[24px] border bg-[var(--glass-bg)] p-3.5 shadow-[var(--shadow-1)] backdrop-blur-xl transition motion-reduce:transition-none",
                  isOver
                    ? "border-sage-deep ring-2 ring-sage/30"
                    : "border-[var(--glass-border)]",
                )}
              >
                <div className="mx-auto h-1 w-10 rounded-full bg-divider/90" aria-hidden="true" />

                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn("h-2.5 w-2.5 rounded-full", stage.dotClass)}
                      aria-hidden="true"
                    />
                    <h2 className="font-heading text-lg font-medium text-ink">
                      {stage.label}
                    </h2>
                  </div>
                  <span className="tabular-nums rounded-full bg-surface px-2.5 py-0.5 text-xs font-semibold text-muted shadow-[var(--shadow-1)]">
                    {colPosts.length}
                  </span>
                </div>

                {colPosts.length === 0 ? (
                  <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-divider/80 px-3 py-8 text-center text-xs text-muted">
                    Drop a post here or add to {stage.label.toLowerCase()}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {colPosts.map((post) => {
                      const prevStatus = getAdjacentContentStatus(post.status, -1);
                      const nextStatus = getAdjacentContentStatus(post.status, 1);
                      const isMoving = movingIds.has(post.id);
                      const meta = parseContentNotesMeta(post.notes);

                      return (
                        <article
                          key={post.id}
                          draggable
                          onDragStart={(e) => startDragPost(e, post.id)}
                          onDragEnd={endDragPost}
                          className={cn(
                            "flex flex-col gap-2.5 rounded-2xl border border-divider/55 bg-surface p-3.5 shadow-[var(--shadow-1)] transition-shadow hover:shadow-[var(--shadow-2)]",
                            draggedPostId === post.id && "opacity-55",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => openEditPost(post)}
                            className="flex items-start gap-2.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-sage cursor-pointer"
                          >
                            <span
                              className={cn(
                                "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                                stage.thumbClass,
                              )}
                              aria-hidden="true"
                            >
                              <PipelineStageIcon status={post.status} />
                            </span>

                            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                              <h3 className="font-heading text-[15px] font-medium leading-snug text-ink">
                                {post.title}
                              </h3>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-muted">
                                {post.platform ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-bg px-2 py-0.5 text-ink">
                                    <PlatformIcon platform={post.platform} />
                                    <span>{post.platform}</span>
                                  </span>
                                ) : null}
                                {post.publish_date ? (
                                  <span className="tabular-nums">
                                    {formatDayMonthShort(post.publish_date)}
                                  </span>
                                ) : null}
                                {meta.category ? (
                                  <span className="rounded-full border border-[var(--lavender-border)] bg-[var(--lavender-surface)] px-2 py-0.5 text-[10px] font-semibold text-ink">
                                    {meta.category}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </button>

                          {meta.notes ? (
                            <p className="line-clamp-2 text-xs leading-relaxed text-muted">
                              {meta.notes}
                            </p>
                          ) : null}

                          <div className="flex items-center justify-between gap-1 border-t border-divider/60 pt-2">
                            <div className="flex items-center gap-1">
                              <IconButton
                                aria-label={`Move ${post.title} to ${prevStatus ? CONTENT_STATUS_LABELS[prevStatus] : "previous"}`}
                                variant="ghost"
                                disabled={!prevStatus || isMoving}
                                onClick={() =>
                                  prevStatus && void handleMoveStatus(post, prevStatus)
                                }
                                icon={
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                                    <path d="M12.5 5L7.5 10L12.5 15" />
                                  </svg>
                                }
                              />
                              <IconButton
                                aria-label={`Move ${post.title} to ${nextStatus ? CONTENT_STATUS_LABELS[nextStatus] : "next"}`}
                                variant="ghost"
                                disabled={!nextStatus || isMoving}
                                onClick={() =>
                                  nextStatus && void handleMoveStatus(post, nextStatus)
                                }
                                icon={
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                                    <path d="M7.5 5L12.5 10L7.5 15" />
                                  </svg>
                                }
                              />
                            </div>

                            {post.link && isSafeHttpUrl(post.link) ? (
                              <a
                                href={post.link}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Open link for ${post.title}`}
                                className="flex h-[44px] w-[44px] items-center justify-center rounded-full text-sage-deep hover:bg-sage-soft"
                              >
                                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                                  <path d="M11 4h5v5M16 4l-7 7M8 6H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3" />
                                </svg>
                              </a>
                            ) : post.publish_date ? (
                              <span className="pr-1 text-[10px] tabular-nums text-muted">
                                {formatDateByPattern(post.publish_date, dateFormat)}
                              </span>
                            ) : null}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {sheetOpen ? (
        <ContentSheet
          key={`content-sheet-${sheetKey}`}
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          editingPost={editingPost}
          defaultPublishDate={prefillDate}
          onSaved={(message, savedPost) => {
            setPosts((prev) => {
              const exists = prev.some((p) => p.id === savedPost.id);
              return exists
                ? prev.map((p) => (p.id === savedPost.id ? savedPost : p))
                : [savedPost, ...prev];
            });
            show({ message, tone: "success" });
            router.refresh();
          }}
          onDelete={handleDelete}
        />
      ) : null}

      {topicsOpen ? (
        <ContentTopicsDialog
          key={`content-topics-${topicsKey}`}
          open={topicsOpen}
          initialTopics={topics}
          onClose={() => setTopicsOpen(false)}
          onSaved={(nextTopics) => {
            setTopics(nextTopics);
            show({ message: "Updated your content topics.", tone: "success" });
            void refreshRecommendations(recSeed + 1, nextTopics);
          }}
        />
      ) : null}

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
