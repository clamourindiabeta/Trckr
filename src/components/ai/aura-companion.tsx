"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ErrorInfo,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { AuraLiveCallOverlay } from "@/components/ai/aura-live-call-overlay";
import { useVoiceRecorder } from "@/hooks/use-voice-recorder";
import {
  type LiveVoiceState,
  useGeminiLiveVoice,
} from "@/lib/gemini-live-client";
import { cn } from "@/lib/utils/cn";

export interface AuraCompanionProps {
  displayName?: string | null;
}

const MODEL_URL = "/models/aura-companion.glb";
const CHAT_STORAGE_KEY = "aura-buddy-chat-v1";
const PREFS_STORAGE_KEY = "aura-buddy-prefs-v1";
const MAX_SAVED_MESSAGES = 30;
const SLEEP_AFTER_MS = 45_000;
const SLEEP_FRAME_INTERVAL_MS = 84; // ~12fps while sleeping
const PET_COOLDOWN_MS = 12_000;
const BUBBLE_DURATION_MS = 5_500;
const POPOVER_MAX_WIDTH = 340;
const STAND_UP_MS = 550;
const SIT_DOWN_MS = 450;
const DIZZY_MS = 3_400;
const DIZZY_DROP_HEIGHT_PX = 95;
const GRAVITY_PX_S2 = 1850;

type BuddyState =
  | "resting"
  | "standing_up"
  | "walking"
  | "sitting_down"
  | "talking"
  | "sleeping"
  | "happy"
  | "dragging"
  | "falling"
  | "dizzy"
  | "hidden";

interface BuddyPrefs {
  hidden: boolean;
  quietMode: boolean;
  lastX: number | null;
  scale: number;
}

interface BuddyMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
}

const DEFAULT_PREFS: BuddyPrefs = {
  hidden: false,
  quietMode: false,
  lastX: null,
  scale: 1,
};

const PAGE_GUIDES: Array<{ prefix: string; title: string; tip: string; next: string }> = [
  {
    prefix: "/dashboard",
    title: "Dashboard",
    tip: "Your command center for today's focus, streaks, vitals, and Year Garden.",
    next: "Next best action: run Daily Brief or knock out your top priority card.",
  },
  {
    prefix: "/ai",
    title: "Aura AI",
    tip: "Chat with full history, attach screenshots or PDFs with +, or describe an image to generate it.",
    next: "Next best action: tap Generate image or ask Aura to summarize pending tasks.",
  },
  {
    prefix: "/tasks",
    title: "Tasks",
    tip: "Plan unscheduled tasks by dragging them straight onto your Day timeline.",
    next: "Next best action: time-block one high-impact task for the next hour.",
  },
  {
    prefix: "/habits",
    title: "Habits",
    tip: "Track daily check-ins, inspect weak spots in the 7-Day Grid, and edit or delete under Manage.",
    next: "Next best action: tick off one quick habit to keep your streak alive.",
  },
  {
    prefix: "/calendar",
    title: "Calendar",
    tip: "Switch cleanly between Month, Week, Day, and Agenda to manage events and celebrations.",
    next: "Next best action: review tomorrow's schedule before winding down.",
  },
  {
    prefix: "/goals",
    title: "Goals",
    tip: "Filter by Active, On track, Behind, or Completed to focus where effort matters most.",
    next: "Next best action: check one Behind goal and pick a single tiny step.",
  },
  {
    prefix: "/finances",
    title: "Finances",
    tip: "Upload receipts or UPI screenshots from your gallery to auto-log expenses and view AI insights.",
    next: "Next best action: log today's spending or review your top expense category.",
  },
  {
    prefix: "/vision-board",
    title: "Vision Board",
    tip: "Curate photos and notes on your canvas, auto-fit layouts, and link clips directly to goals.",
    next: "Next best action: pin one clear visual reminder for this month's focus.",
  },
  {
    prefix: "/vision",
    title: "Vision Board",
    tip: "Curate photos and notes on your canvas, auto-fit layouts, and link clips directly to goals.",
    next: "Next best action: pin one clear visual reminder for this month's focus.",
  },
  {
    prefix: "/health",
    title: "Health",
    tip: "Log steps, water, and meals quickly—and use Set next to Steps to update your daily goal.",
    next: "Next best action: log a glass of water right now.",
  },
  {
    prefix: "/progress",
    title: "Progress",
    tip: "Switch Week, Month, or Year trends and open Monthly Wrap for an interactive story recap.",
    next: "Next best action: peek at your Habit Matrix to celebrate consistency.",
  },
  {
    prefix: "/year-garden",
    title: "Year Garden",
    tip: "Explore your year in 3D or 2D, tap any day to log progress, and allow Location for live weather.",
    next: "Next best action: tap today's bed to inspect your streak.",
  },
  {
    prefix: "/resources",
    title: "Resources",
    tip: "Store notes, links, and files in tidy folders so Aura AI can search them anytime.",
    next: "Next best action: save any stray note into its folder.",
  },
  {
    prefix: "/settings",
    title: "Settings",
    tip: "Customize your quiet-luxury palette, Location access, and native/web notifications.",
    next: "Next best action: verify notifications are enabled for timely reminders.",
  },
];

const ROUTE_QUIPS: Array<{ prefix: string; lines: string[] }> = [
  { prefix: "/dashboard", lines: ["Ready to make today count?", "Pick one priority and start calm."] },
  { prefix: "/ai", lines: ["Ooh, making something cool?", "Try describing an image to create!"] },
  { prefix: "/tasks", lines: ["Knock out one task and I'll cheer!", "One focused block at a time."] },
  { prefix: "/habits", lines: ["Streak check!", "Small reps compound fast."] },
  { prefix: "/calendar", lines: ["Mapping out the week?", "Clear calendar, calm mind."] },
  { prefix: "/goals", lines: ["Eyes on the big picture!", "Tiny steps move big goals."] },
  { prefix: "/finances", lines: ["Watching those numbers!", "Snap a receipt to log it fast."] },
  { prefix: "/vision", lines: ["Dream big, pin bigger!", "Keep what inspires you in sight."] },
];

const WORKSPACE_NUDGES = [
  "Quick nudge: review your pending tasks?",
  "Checked your habit streak today?",
  "Logged today's expenses yet?",
  "Need a hand organizing? Tap me!",
];

const PLAYFUL_LINES = [
  "I'm just vibing down here.",
  "Try dragging me up and dropping me!",
  "Double-tap me for a happy wiggle.",
  "You've got this!",
];

const DRAG_LINES = ["Whoa!", "Put me down!", "Hey, I'm floating!"];
const DIZZY_LINES = ["Whoa... room is spinning...", "Hey! Careful!", "My pixels feel wavy..."];

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
}

function getTimeLines(hour: number, name: string): string[] {
  if (hour >= 23 || hour < 5) {
    return [`Up late again, ${name}?`, "Night owl mode—remember to rest soon."];
  }
  if (hour < 12) {
    return [`Good morning, ${name}! Let's build.`, "Fresh morning, clean slate."];
  }
  if (hour < 17) {
    return [`Afternoon check-in, ${name}!`, "Halfway through—keep going."];
  }
  return [`Evening wind-down, ${name}?`, "Wrap up one last easy win."];
}

function pickContextualLine(pathname: string, name: string): string {
  const route = ROUTE_QUIPS.find((r) => pathname.startsWith(r.prefix));
  const pool = [
    ...(route ? route.lines : []),
    ...getTimeLines(new Date().getHours(), name),
    ...WORKSPACE_NUDGES,
    ...PLAYFUL_LINES,
  ];
  return pickRandom(pool);
}

function getGuideForPath(pathname: string) {
  return (
    PAGE_GUIDES.find((g) => pathname.startsWith(g.prefix)) ?? {
      title: "Aura",
      tip: "Use the sidebar or quick jumps below to move across your workspace, or ask me anything right here.",
      next: "Next best action: open Tasks or Habits to plan your next 30 minutes.",
    }
  );
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function makeBuddyId(prefix: "u" | "a"): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `buddy-${prefix}-${rand}`;
}

function readPrefs(): BuddyPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<BuddyPrefs>;
    return {
      hidden: parsed.hidden === true,
      quietMode: parsed.quietMode === true,
      lastX:
        typeof parsed.lastX === "number" && Number.isFinite(parsed.lastX)
          ? parsed.lastX
          : null,
      scale:
        typeof parsed.scale === "number" && parsed.scale >= 0.75 && parsed.scale <= 1.25
          ? parsed.scale
          : 1,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: BuddyPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors.
  }
}

function readStoredMessages(): BuddyMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is BuddyMessage =>
          Boolean(m) &&
          typeof m === "object" &&
          typeof (m as BuddyMessage).id === "string" &&
          ((m as BuddyMessage).role === "user" || (m as BuddyMessage).role === "assistant") &&
          typeof (m as BuddyMessage).content === "string",
      )
      .slice(-MAX_SAVED_MESSAGES)
      .map((m) => ({ id: m.id, role: m.role, content: m.content }));
  } catch {
    return [];
  }
}

function saveStoredMessages(list: BuddyMessage[]): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = list
      .filter((m) => !m.streaming && m.content.trim().length > 0)
      .slice(-MAX_SAVED_MESSAGES)
      .map(({ id, role, content }) => ({ id, role, content }));
    window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage errors.
  }
}

function getSafeBounds(width: number, actorW: number): { minX: number; maxX: number } {
  const minX = width >= 1024 ? 276 : width >= 600 ? 100 : 10;
  const maxX = Math.max(minX, width - actorW - 14);
  return { minX, maxX };
}

function getActorDimensions(width: number, scale: number): { w: number; h: number } {
  const isCompact = width < 768;
  return {
    w: Math.round((isCompact ? 108 : 138) * scale),
    h: Math.round((isCompact ? 116 : 146) * scale),
  };
}

/**
 * Computes the exact distance (px) from viewport bottom to the companion's floor baseline.
 * On /ai it locks cleanly to the top edge of the rounded composer pill using getBoundingClientRect().
 */
function measureFloorBottomPx(pathname: string): number {
  if (typeof window === "undefined") return 0;
  const isMobile = window.innerWidth < 600;

  if (pathname.startsWith("/ai")) {
    const composerForm =
      document.querySelector<HTMLElement>('[data-ai-chat-shell] footer form') ??
      document.querySelector<HTMLElement>("footer form");
    if (composerForm) {
      const rect = composerForm.getBoundingClientRect();
      if (rect.top > 80 && rect.top < window.innerHeight) {
        // Compensate for the small transparent margin below y=0 inside the WebGL canvas
        // so the mascot's soles sit flush right on top of the composer pill.
        return Math.max(0, Math.round(window.innerHeight - rect.top - (isMobile ? 5 : 6)));
      }
    }
    return isMobile ? 142 : 90;
  }

  if (isMobile) {
    const mobileNav = document.querySelector<HTMLElement>(
      'nav[aria-label="Mobile navigation"], nav.fixed.bottom-0',
    );
    if (mobileNav) {
      const rect = mobileNav.getBoundingClientRect();
      if (rect.top > 120 && rect.top < window.innerHeight) {
        return Math.max(0, Math.round(window.innerHeight - rect.top - 5));
      }
    }
    return 62;
  }

  return -4;
}

function getStatusCaption(state: BuddyState, quietMode: boolean): string {
  switch (state) {
    case "walking":
      return quietMode ? "Strolling · Quiet" : "Strolling around";
    case "standing_up":
      return "Getting up";
    case "sitting_down":
      return "Settling down";
    case "resting":
      return quietMode ? "Sitting · Quiet" : "Sitting calmly";
    case "talking":
      return "Listening";
    case "sleeping":
      return "Sleeping · zZz";
    case "happy":
      return "Feeling happy!";
    case "dragging":
      return "Whoa!";
    case "falling":
      return "Incoming!";
    case "dizzy":
      return "So dizzy...";
    case "hidden":
      return "Hidden";
  }
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class AuraCompanionErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Aura Buddy boundary caught error:", error, info);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-0">
          <Link
            href="/ai"
            aria-label="Open Aura AI"
            className="pointer-events-auto fixed bottom-[calc(76px+env(safe-area-inset-bottom))] right-3 flex h-11 w-11 items-center justify-center rounded-full border border-white/80 bg-white/95 shadow-md backdrop-blur-md tablet:bottom-4"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.png" alt="Aura" width={24} height={24} className="h-6 w-6 object-contain" />
          </Link>
        </div>
      );
    }
    return this.props.children;
  }
}

function AuraCompanionInner({ displayName }: AuraCompanionProps) {
  const pathname = usePathname() || "/dashboard";
  const isAiRoute = pathname.startsWith("/ai");
  const userName = displayName?.trim().split(/\s+/)[0] || "Sambhav";

  const [mounted, setMounted] = useState(false);
  const [prefs, setPrefs] = useState<BuddyPrefs>(DEFAULT_PREFS);
  const [buddyState, setBuddyState] = useState<BuddyState>("resting");
  const [chatOpen, setChatOpen] = useState(false);
  const [popoverLeftPx, setPopoverLeftPx] = useState<number | null>(null);
  const [floorBottomPx, setFloorBottomPx] = useState(0);
  const [modelState, setModelState] = useState<"loading" | "ready" | "error">("loading");

  const [speechText, setSpeechText] = useState<string | null>(null);
  const [speechVisible, setSpeechVisible] = useState(false);
  const [petBurstKey, setPetBurstKey] = useState(0);
  const [dustBurst, setDustBurst] = useState<{ key: number; x: number } | null>(null);

  const [messages, setMessages] = useState<BuddyMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [liveState, setLiveState] = useState<LiveVoiceState>("idle");
  const voiceRecorder = useVoiceRecorder();
  const liveVoice = useGeminiLiveVoice();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const actorRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const bubbleEndRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const speechFadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const proactiveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const prefsRef = useRef<BuddyPrefs>(DEFAULT_PREFS);
  const pathnameRef = useRef(pathname);
  const userNameRef = useRef(userName);
  const chatOpenRef = useRef(false);
  const lastHoverPetRef = useRef(0);
  const speechActiveRef = useRef(false);
  const floorBottomRef = useRef(0);
  const loggedClipsRef = useRef(false);

  const dragRef = useRef({
    pointerId: -1,
    active: false,
    moved: false,
    startClientX: 0,
    startClientY: 0,
    startRoamX: 0,
    startLiftY: 0,
    lastClientX: 0,
    lastClientY: 0,
    lastTime: 0,
    velocityX: 0,
    velocityY: 0,
  });

  const machineRef = useRef<{
    state: BuddyState;
    x: number;
    liftY: number; // px above the floor baseline (0 = planted flush on floor)
    peakLiftY: number;
    targetX: number;
    vx: number;
    vy: number;
    facing: number;
    stateEnteredAt: number;
    stateUntil: number;
    happyUntil: number;
    talkUntil: number;
    lastInteractionAt: number;
    forceSleep: boolean;
    initialized: boolean;
    phase: number;
    // Pivot local transform (y=0 is flush with feet!)
    posY: number;
    rotX: number;
    rotY: number;
    rotZ: number;
    scaleX: number;
    scaleY: number;
    scaleZ: number;
    lastSleepRenderAt: number;
  }>({
    state: "resting",
    x: 0,
    liftY: 0,
    peakLiftY: 0,
    targetX: 0,
    vx: 0,
    vy: 0,
    facing: 1,
    stateEnteredAt: 0,
    stateUntil: 0,
    happyUntil: 0,
    talkUntil: 0,
    lastInteractionAt: 0,
    forceSleep: false,
    initialized: false,
    phase: 0,
    posY: 0,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
    scaleX: 1.03,
    scaleY: 0.96,
    scaleZ: 1.03,
    lastSleepRenderAt: 0,
  });

  const updatePrefs = useCallback((patch: Partial<BuddyPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      prefsRef.current = next;
      savePrefs(next);
      return next;
    });
  }, []);

  const commitState = useCallback((next: BuddyState, now = performance.now()) => {
    if (machineRef.current.state !== next) {
      machineRef.current.state = next;
      machineRef.current.stateEnteredAt = now;
      setBuddyState(next);
    }
  }, []);

  const clearSpeech = useCallback(() => {
    if (speechFadeTimerRef.current) clearTimeout(speechFadeTimerRef.current);
    if (speechClearTimerRef.current) clearTimeout(speechClearTimerRef.current);
    speechActiveRef.current = false;
    setSpeechVisible(false);
    speechClearTimerRef.current = setTimeout(() => {
      setSpeechText(null);
    }, 240);
  }, []);

  const showSpeech = useCallback(
    (text: string, durationMs = BUBBLE_DURATION_MS, switchToTalking = true) => {
      if (speechFadeTimerRef.current) clearTimeout(speechFadeTimerRef.current);
      if (speechClearTimerRef.current) clearTimeout(speechClearTimerRef.current);

      speechActiveRef.current = true;
      setSpeechText(text);
      window.requestAnimationFrame(() => setSpeechVisible(true));

      const now = performance.now();
      if (switchToTalking) {
        machineRef.current.talkUntil = now + durationMs;
        if (!chatOpenRef.current && !dragRef.current.active) {
          commitState("talking", now);
        }
      }

      speechFadeTimerRef.current = setTimeout(() => {
        speechActiveRef.current = false;
        setSpeechVisible(false);
        speechClearTimerRef.current = setTimeout(() => setSpeechText(null), 260);
      }, durationMs);
    },
    [commitState],
  );

  const computePopoverLeft = useCallback(() => {
    if (typeof window === "undefined") return;
    const vw = window.innerWidth;
    if (vw < 768) {
      setPopoverLeftPx(null);
      return;
    }
    const { w } = getActorDimensions(vw, prefsRef.current.scale);
    const { minX } = getSafeBounds(vw, w);
    const centered = machineRef.current.x + w / 2 - POPOVER_MAX_WIDTH / 2;
    const clamped = Math.min(Math.max(centered, minX), vw - POPOVER_MAX_WIDTH - 16);
    setPopoverLeftPx(Math.round(clamped));
  }, []);

  const wakeBuddy = useCallback(
    (holdRestMs = 7000) => {
      const now = performance.now();
      machineRef.current.forceSleep = false;
      machineRef.current.lastInteractionAt = now;
      if (machineRef.current.state === "sleeping") {
        machineRef.current.stateUntil = now + holdRestMs;
        commitState("resting", now);
      }
    },
    [commitState],
  );

  const triggerHappyPet = useCallback(
    (sayLine = true) => {
      const now = performance.now();
      machineRef.current.forceSleep = false;
      machineRef.current.lastInteractionAt = now;
      machineRef.current.happyUntil = now + 1150;
      machineRef.current.stateUntil = now + 3500;
      commitState("happy", now);
      setPetBurstKey((k) => k + 1);
      if (sayLine && !chatOpenRef.current && !prefsRef.current.quietMode) {
        showSpeech("Hehe!", 2600, false);
      }
    },
    [commitState, showSpeech],
  );

  useEffect(() => {
    userNameRef.current = userName;
  }, [userName]);

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  useEffect(() => {
    chatOpenRef.current = chatOpen;
    if (chatOpen) {
      machineRef.current.forceSleep = false;
      machineRef.current.lastInteractionAt = performance.now();
    } else if (machineRef.current.state === "talking") {
      machineRef.current.stateUntil = performance.now() + 5000;
    }
  }, [chatOpen]);

  // Measure floor baseline on route change & resize (locks directly to /ai composer bar!).
  useEffect(() => {
    const prev = pathnameRef.current;
    pathnameRef.current = pathname;

    const syncFloor = () => {
      const px = measureFloorBottomPx(pathnameRef.current);
      floorBottomRef.current = px;
      setFloorBottomPx(px);
    };

    const t1 = window.setTimeout(syncFloor, 40);
    const t2 = window.setTimeout(syncFloor, 260);
    const t3 = window.setTimeout(syncFloor, 650);
    window.addEventListener("resize", syncFloor);

    if (prev !== pathname && mounted) {
      const now = performance.now();
      machineRef.current.forceSleep = false;
      machineRef.current.lastInteractionAt = now;
      if (machineRef.current.state === "sleeping") {
        machineRef.current.stateUntil = now + 7000;
      }
    }

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.removeEventListener("resize", syncFloor);
    };
  }, [pathname, mounted]);

  useEffect(() => {
    const onCelebrate = () => {
      if (prefsRef.current.hidden) return;
      triggerHappyPet(true);
    };
    const onLiveState = (ev: Event) => {
      const detail = (ev as CustomEvent<{ state?: LiveVoiceState }>).detail;
      const next = detail?.state ?? "idle";
      setLiveState(next);
      if (next === "listening" || next === "speaking") {
        machineRef.current.forceSleep = false;
        machineRef.current.lastInteractionAt = performance.now();
        machineRef.current.talkUntil = performance.now() + 8000;
        if (!dragRef.current.active) {
          commitState("talking");
        }
      }
    };
    window.addEventListener("aura:celebrate", onCelebrate);
    window.addEventListener("aura:live-state", onLiveState);
    return () => {
      window.removeEventListener("aura:celebrate", onCelebrate);
      window.removeEventListener("aura:live-state", onLiveState);
    };
  }, [triggerHappyPet, commitState]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const storedPrefs = readPrefs();
      prefsRef.current = storedPrefs;
      setPrefs(storedPrefs);
      if (storedPrefs.hidden) {
        machineRef.current.state = "hidden";
        setBuddyState("hidden");
      }
      const px = measureFloorBottomPx(pathnameRef.current);
      floorBottomRef.current = px;
      setFloorBottomPx(px);
      machineRef.current.lastInteractionAt = performance.now();
      setMessages(readStoredMessages());
      setMounted(true);
    }, 0);

    return () => {
      window.clearTimeout(timer);
      if (speechFadeTimerRef.current) clearTimeout(speechFadeTimerRef.current);
      if (speechClearTimerRef.current) clearTimeout(speechClearTimerRef.current);
      if (proactiveTimerRef.current) clearTimeout(proactiveTimerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!mounted) return;
    saveStoredMessages(messages);
  }, [messages, mounted]);

  useEffect(() => {
    if (chatOpen) {
      bubbleEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, chatOpen]);

  useEffect(() => {
    if (!chatOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setChatOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [chatOpen]);

  // Rate-limited autonomous contextual speech (every 35–60s).
  useEffect(() => {
    if (!mounted || prefs.hidden || prefs.quietMode) return;

    const scheduleNext = () => {
      const delay = 35_000 + Math.random() * 25_000;
      proactiveTimerRef.current = setTimeout(() => {
        const m = machineRef.current;
        if (
          !document.hidden &&
          !prefsRef.current.hidden &&
          !prefsRef.current.quietMode &&
          !chatOpenRef.current &&
          !dragRef.current.active &&
          !speechActiveRef.current &&
          (m.state === "resting" || m.state === "walking")
        ) {
          showSpeech(pickContextualLine(pathnameRef.current, userNameRef.current));
        }
        scheduleNext();
      }, delay);
    };

    scheduleNext();
    return () => {
      if (proactiveTimerRef.current) clearTimeout(proactiveTimerRef.current);
    };
  }, [mounted, prefs.hidden, prefs.quietMode, showSpeech]);

  // Three.js loader, bone animation crossfading, gravity physics & grounded procedural animation.
  useEffect(() => {
    if (!mounted || prefs.hidden) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let rafId = 0;
    let pageVisible = !document.hidden;
    let cleanupThree: (() => void) | null = null;

    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const setup = async () => {
      try {
        const [THREE, { GLTFLoader }] = await Promise.all([
          import("three"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
        ]);
        if (disposed || !canvasRef.current) return;

        const targetCanvas = canvasRef.current;
        const renderer = new THREE.WebGLRenderer({
          canvas: targetCanvas,
          alpha: true,
          antialias: true,
          powerPreference: "low-power",
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.shadowMap.enabled = false;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;

        const onContextLost = (e: Event) => {
          e.preventDefault();
          if (!disposed) setModelState("error");
        };
        targetCanvas.addEventListener("webglcontextlost", onContextLost);

        const scene = new THREE.Scene();
        // Frame tightly so y = 0 (mascot soles) sits right along the bottom edge of the canvas.
        const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
        camera.position.set(0, 1.08, 3.85);
        camera.lookAt(0, 1.08, 0);

        scene.add(new THREE.HemisphereLight(0xffffff, 0xe8e2d8, 1.65));
        const keyLight = new THREE.DirectionalLight(0xfff9f0, 1.45);
        keyLight.position.set(2.5, 4.2, 3.5);
        scene.add(keyLight);
        const rimLight = new THREE.DirectionalLight(0xbfdbfe, 0.8);
        rimLight.position.set(-2.5, 2.2, -2);
        scene.add(rimLight);

        // Pivot sits strictly at the floor plane (y = 0) so squash/stretch scales upward from feet!
        const pivot = new THREE.Group();
        pivot.position.set(0, 0, 0);
        scene.add(pivot);

        const applyCanvasSize = () => {
          const { w, h } = getActorDimensions(window.innerWidth, prefsRef.current.scale);
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        };
        applyCanvasSize();

        const initDims = getActorDimensions(window.innerWidth, prefsRef.current.scale);
        const initBounds = getSafeBounds(window.innerWidth, initDims.w);
        const mInit = machineRef.current;
        if (!mInit.initialized) {
          const savedX = prefsRef.current.lastX;
          const startX =
            savedX !== null
              ? Math.min(Math.max(savedX, initBounds.minX), initBounds.maxX)
              : initBounds.maxX;
          mInit.x = startX;
          mInit.targetX = startX;
          mInit.liftY = 0;
          mInit.state = "resting";
          mInit.stateEnteredAt = performance.now();
          mInit.stateUntil = performance.now() + 7000;
          mInit.lastInteractionAt = performance.now();
          mInit.initialized = true;
        } else {
          mInit.x = Math.min(Math.max(mInit.x, initBounds.minX), initBounds.maxX);
        }

        interface CachedBone {
          bone: import("three").Object3D;
          restRotX: number;
          restRotY: number;
          restRotZ: number;
          restPosY: number;
        }

        interface RigBones {
          leftArm?: CachedBone;
          rightArm?: CachedBone;
          leftForeArm?: CachedBone;
          rightForeArm?: CachedBone;
          leftUpLeg?: CachedBone;
          rightUpLeg?: CachedBone;
          leftLeg?: CachedBone;
          rightLeg?: CachedBone;
          spine?: CachedBone;
          hips?: CachedBone;
          head?: CachedBone;
        }

        let mixer: import("three").AnimationMixer | null = null;
        let activeAction: import("three").AnimationAction | null = null;
        let idleAction: import("three").AnimationAction | null = null;
        let walkAction: import("three").AnimationAction | null = null;
        let jumpAction: import("three").AnimationAction | null = null;
        let hasBakedAnimations = false;
        let hasRigBones = false;
        let rig: RigBones = {};
        let walkPhase = 0;
        let modelLoaded = false;

        const cacheBone = (bone: import("three").Object3D): CachedBone => ({
          bone,
          restRotX: bone.rotation.x,
          restRotY: bone.rotation.y,
          restRotZ: bone.rotation.z,
          restPosY: bone.position.y,
        });

        const crossfadeTo = (target: import("three").AnimationAction | null, fade = 0.2) => {
          if (!target || target === activeAction) return;
          if (activeAction) activeAction.fadeOut(fade);
          target.reset().fadeIn(fade).play();
          activeAction = target;
        };

        const loader = new GLTFLoader();
        loader.load(
          MODEL_URL,
          (gltf) => {
            if (disposed) return;

            const model = gltf.scene;
            const boneNames: string[] = [];
            const nextRig: RigBones = {};

            const normalizeBoneKey = (raw: string) =>
              raw.toLowerCase().replace(/^mixamorig:?/i, "").replace(/[^a-z0-9]/g, "");

            model.traverse((obj) => {
              if ((obj as { isBone?: boolean }).isBone) {
                boneNames.push(obj.name || "(unnamed)");
                const key = normalizeBoneKey(obj.name);
                if (!nextRig.leftArm && /^(leftarm|larm|leftupperarm|upperarml)$/.test(key)) {
                  nextRig.leftArm = cacheBone(obj);
                } else if (!nextRig.rightArm && /^(rightarm|rarm|rightupperarm|upperarmr)$/.test(key)) {
                  nextRig.rightArm = cacheBone(obj);
                } else if (!nextRig.leftForeArm && /^(leftforearm|lforearm|leftlowerarm|lowerarml)$/.test(key)) {
                  nextRig.leftForeArm = cacheBone(obj);
                } else if (!nextRig.rightForeArm && /^(rightforearm|rforearm|rightlowerarm|lowerarmr)$/.test(key)) {
                  nextRig.rightForeArm = cacheBone(obj);
                } else if (!nextRig.leftUpLeg && /^(leftupleg|lupleg|leftthigh|thighl)$/.test(key)) {
                  nextRig.leftUpLeg = cacheBone(obj);
                } else if (!nextRig.rightUpLeg && /^(rightupleg|rupleg|rightthigh|thighr)$/.test(key)) {
                  nextRig.rightUpLeg = cacheBone(obj);
                } else if (!nextRig.leftLeg && /^(leftleg|lleg|leftcalf|leftshin|shinl|calfl)$/.test(key)) {
                  nextRig.leftLeg = cacheBone(obj);
                } else if (!nextRig.rightLeg && /^(rightleg|rleg|rightcalf|rightshin|shinr|calfr)$/.test(key)) {
                  nextRig.rightLeg = cacheBone(obj);
                } else if (!nextRig.spine && /^(spine|spine1|spine2|torso|chest)$/.test(key)) {
                  nextRig.spine = cacheBone(obj);
                } else if (!nextRig.hips && /^(hips|pelvis|root)$/.test(key)) {
                  nextRig.hips = cacheBone(obj);
                } else if (!nextRig.head && /^(head|neck)$/.test(key)) {
                  nextRig.head = cacheBone(obj);
                }
              }
            });

            rig = nextRig;
            hasRigBones = Boolean(
              nextRig.leftArm ||
                nextRig.rightArm ||
                nextRig.leftUpLeg ||
                nextRig.rightUpLeg ||
                nextRig.spine ||
                nextRig.head,
            );

            if (!loggedClipsRef.current) {
              loggedClipsRef.current = true;
              console.info(
                "[AuraCompanion] Loaded animations:",
                gltf.animations.length,
                gltf.animations.map((c) => c.name),
              );
              console.info(
                "[AuraCompanion] Skeleton bones:",
                boneNames.length,
                boneNames,
              );
            }

            const rawBox = new THREE.Box3().setFromObject(model);
            const rawSize = new THREE.Vector3();
            rawBox.getSize(rawSize);
            const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z) || 1;
            model.scale.setScalar(1.92 / maxDim);

            // Recompute scaled bounds and seat the exact lowest vertex FLUSH at y = 0!
            model.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(model);
            const center = new THREE.Vector3();
            box.getCenter(center);
            model.position.x -= center.x;
            model.position.z -= center.z;
            model.position.y -= box.min.y;

            pivot.add(model);

            if (gltf.animations && gltf.animations.length > 0) {
              mixer = new THREE.AnimationMixer(model);
              const walkClip =
                gltf.animations.find((c) => /walk/i.test(c.name)) ??
                gltf.animations[0]!;
              const idleClip =
                gltf.animations.find((c) => /idle|sit|rest|stand|breathe/i.test(c.name)) ??
                walkClip;
              const jumpClip = gltf.animations.find((c) => /jump|fall|air|fly/i.test(c.name));

              idleAction = mixer.clipAction(idleClip);
              walkAction = mixer.clipAction(walkClip);
              if (jumpClip) jumpAction = mixer.clipAction(jumpClip);

              const initialAction = idleAction ?? walkAction;
              initialAction.play();
              activeAction = initialAction;
              hasBakedAnimations = true;
            }

            modelLoaded = true;
            setModelState("ready");
          },
          undefined,
          (err) => {
            if (disposed) return;
            console.error("Aura companion GLB load failed:", err);
            setModelState("error");
          },
        );

        const handleResize = () => {
          applyCanvasSize();
          const { w } = getActorDimensions(window.innerWidth, prefsRef.current.scale);
          const { minX, maxX } = getSafeBounds(window.innerWidth, w);
          machineRef.current.x = Math.min(Math.max(machineRef.current.x, minX), maxX);
          machineRef.current.targetX = Math.min(
            Math.max(machineRef.current.targetX, minX),
            maxX,
          );
          if (chatOpenRef.current) computePopoverLeft();
        };

        let lastNow = performance.now();

        const tick = (now: number) => {
          if (disposed || !pageVisible || prefsRef.current.hidden) {
            rafId = 0;
            return;
          }
          rafId = window.requestAnimationFrame(tick);

          const m = machineRef.current;

          if (m.state === "sleeping" && now - m.lastSleepRenderAt < SLEEP_FRAME_INTERVAL_MS) {
            return;
          }

          const dt = Math.min((now - lastNow) / 1000, 0.05);
          lastNow = now;
          if (m.state === "sleeping") {
            m.lastSleepRenderAt = now;
          }

          const { w: elW } = getActorDimensions(window.innerWidth, prefsRef.current.scale);
          const { minX, maxX } = getSafeBounds(window.innerWidth, elW);
          const isMobile = window.innerWidth < 768;
          const elapsed = now - m.stateEnteredAt;

          // --- State Machine Transitions ---
          if (dragRef.current.active) {
            commitState("dragging", now);
          } else if (m.state === "falling") {
            // Physics below resolves falling -> dizzy / resting.
          } else if (m.state === "dizzy") {
            if (elapsed >= DIZZY_MS) {
              commitState("resting", now);
              m.stateUntil = now + 7000 + Math.random() * 5000;
            }
          } else if (now < m.happyUntil) {
            commitState("happy", now);
          } else if (chatOpenRef.current || now < m.talkUntil) {
            commitState("talking", now);
          } else if (m.forceSleep || now - m.lastInteractionAt > SLEEP_AFTER_MS) {
            if (m.state !== "sleeping") commitState("sleeping", now);
          } else if (prefersReducedMotion || maxX - minX <= 48) {
            commitState("resting", now);
          } else if (m.state === "standing_up") {
            if (elapsed >= STAND_UP_MS) {
              commitState("walking", now);
              m.stateUntil = now + 10000 + Math.random() * 7000;
            }
          } else if (m.state === "sitting_down") {
            if (elapsed >= SIT_DOWN_MS) {
              commitState("resting", now);
              m.stateUntil = now + 7000 + Math.random() * 7000;
            }
          } else if (now >= m.stateUntil) {
            if (m.state === "walking") {
              commitState("sitting_down", now);
            } else {
              // Pick a calm stroll destination and stand up first!
              const candidate = minX + Math.random() * (maxX - minX);
              m.targetX =
                Math.abs(candidate - m.x) < 72
                  ? m.x - minX > maxX - m.x
                    ? minX + 16
                    : maxX - 16
                  : candidate;
              m.facing = m.targetX >= m.x ? 1 : -1;
              commitState("standing_up", now);
            }
          }

          // --- Gravity Drop & Floor Bounce Physics ---
          if (m.state === "falling") {
            m.vy -= GRAVITY_PX_S2 * dt;
            m.liftY += m.vy * dt;
            m.x += m.vx * dt;
            m.vx *= Math.exp(-1.8 * dt);

            if (m.x <= minX || m.x >= maxX) {
              m.x = Math.min(Math.max(m.x, minX), maxX);
              m.vx *= -0.35;
            }

            if (m.liftY <= 0) {
              const impactSpeed = Math.abs(m.vy);
              m.liftY = 0;

              if (impactSpeed > 180) {
                // Hard squash impact + dust puff burst!
                m.scaleX = 1.22;
                m.scaleY = 0.72;
                m.scaleZ = 1.22;
                const dustCenterX = Math.round(m.x + elW / 2);
                setDustBurst((prev) => ({ key: (prev?.key ?? 0) + 1, x: dustCenterX }));
              }

              if (impactSpeed > 230) {
                // Damped bounce.
                m.vy = impactSpeed * 0.36;
                m.vx *= 0.55;
              } else {
                m.vy = 0;
                m.vx = 0;
                updatePrefs({ lastX: Math.round(m.x) });

                if (m.peakLiftY > DIZZY_DROP_HEIGHT_PX) {
                  m.peakLiftY = 0;
                  commitState("dizzy", now);
                  if (!prefsRef.current.quietMode && !chatOpenRef.current) {
                    showSpeech(pickRandom(DIZZY_LINES), DIZZY_MS, false);
                  }
                } else {
                  m.peakLiftY = 0;
                  commitState("sitting_down", now);
                }
              }
            }
          } else if (m.state === "walking") {
            // Ramp horizontal speed smoothly up from 0 right after standing up so it never slides seated.
            const ramp = Math.min(1, elapsed / 350);
            const easedRamp = ramp * ramp * (3 - 2 * ramp);
            const speed = (isMobile ? 36 : 50) * easedRamp;
            const diff = m.targetX - m.x;
            if (Math.abs(diff) <= speed * dt + 1.5 && ramp >= 0.35) {
              m.x = m.targetX;
              commitState("sitting_down", now);
              updatePrefs({ lastX: Math.round(m.x) });
            } else {
              m.x += Math.sign(diff) * speed * dt;
              m.facing = diff >= 0 ? 1 : -1;
            }
          } else if (!dragRef.current.active && m.liftY > 0) {
            m.liftY = damp(m.liftY, 0, 10, dt);
            if (m.liftY < 0.5) m.liftY = 0;
          }

          m.x = Math.min(Math.max(m.x, minX), maxX);

          // Apply screen-space X and liftY directly via GPU transform (zero React re-renders).
          if (actorRef.current) {
            actorRef.current.style.transform = `translate3d(${m.x.toFixed(1)}px, ${(-m.liftY).toFixed(1)}px, 0)`;
          }

          // Contact shadow widens & softens slightly while seated, shrinking/fading when lifted.
          if (shadowRef.current) {
            const isSeated =
              m.state === "resting" ||
              m.state === "sitting_down" ||
              m.state === "sleeping" ||
              m.state === "talking";
            const heightFactor = Math.min(1, m.liftY / 260);
            const seatBoost = isSeated ? 1.18 : 1.0;
            const shadowScale = (1 - heightFactor * 0.58) * (m.scaleX * 0.96) * seatBoost;
            const shadowOpacity = Math.max(
              0.08,
              (isSeated ? 0.39 : 0.33) - heightFactor * 0.25,
            );
            const centerX = m.x + elW / 2;
            shadowRef.current.style.transform = `translate3d(${centerX.toFixed(1)}px, 0, 0) translateX(-50%) scaleX(${shadowScale.toFixed(3)})`;
            shadowRef.current.style.opacity = shadowOpacity.toFixed(3);
          }

          // --- Expressive Procedural Pose & Bone Animation Mixer ---
          if (modelLoaded) {
            let targetY = 0;
            let targetRotX = 0;
            let targetRotY = 0;
            let targetRotZ = 0;
            let targetSX = 1;
            let targetSY = 1;
            let targetSZ = 1;
            let lambda = 9;

            if (hasBakedAnimations) {
              if (m.state === "walking" && walkAction) crossfadeTo(walkAction, 0.2);
              else if ((m.state === "dragging" || m.state === "falling") && jumpAction)
                crossfadeTo(jumpAction, 0.2);
              else crossfadeTo(idleAction, 0.2);
            }

            switch (m.state) {
              case "resting": {
                if (hasBakedAnimations) {
                  targetY = 0;
                  targetRotY = 0;
                  break;
                }
                if (hasRigBones) {
                  // Lower body smoothly so bent hips/bottom sit flush on the chat bar.
                  m.phase += dt * 1.4;
                  const breath = (Math.sin(m.phase) + 1) * 0.5;
                  targetY = -0.34;
                  targetRotY = 0;
                  targetSY = 1 + breath * 0.022;
                  break;
                }
                // Cozy sitting squish flush on y = 0 with gentle calm breathing.
                m.phase += dt * 1.45;
                const breath = (Math.sin(m.phase) + 1) * 0.5;
                targetY = 0;
                targetRotY = 0;
                targetRotZ = Math.sin(m.phase * 0.5) * 0.012;
                targetSX = 1.03 - breath * 0.01;
                targetSY = 0.96 + breath * 0.028;
                targetSZ = 1.03 - breath * 0.01;
                break;
              }
              case "standing_up": {
                if (hasBakedAnimations) {
                  targetRotY = m.facing * 0.45;
                  break;
                }
                if (hasRigBones) {
                  // Smoothly rise back to standing y = 0 before walking starts.
                  targetY = 0;
                  targetRotY = m.facing * 0.45;
                  lambda = 10;
                  break;
                }
                // 0.35s anticipation dip -> springy stand-up pop leaning forward.
                const p = Math.min(1, elapsed / STAND_UP_MS);
                lambda = 18;
                if (p < 0.43) {
                  targetSX = 1.06;
                  targetSY = 0.88;
                  targetSZ = 1.06;
                  targetRotX = 0.05;
                } else {
                  targetSX = 0.94;
                  targetSY = 1.12;
                  targetSZ = 0.94;
                  targetRotX = 0.09;
                  targetRotY = m.facing * 0.35;
                }
                break;
              }
              case "walking": {
                if (hasBakedAnimations || hasRigBones) {
                  targetY = 0;
                  targetRotY = m.facing * 0.65;
                  break;
                }
                // Upright stride, crisp ±0.08 rad waddle, tiny step bob (max 0.05).
                m.phase += dt * 6.8;
                targetY = Math.abs(Math.sin(m.phase)) * 0.05;
                targetRotY = m.facing * 0.52 + Math.sin(m.phase * 0.5) * 0.03;
                targetRotZ = Math.sin(m.phase) * 0.08;
                targetRotX = 0.035;
                targetSX = 0.97;
                targetSY = 1.05 + Math.sin(m.phase * 2) * 0.015;
                targetSZ = 0.97;
                break;
              }
              case "sitting_down": {
                if (hasBakedAnimations) {
                  targetRotY = 0;
                  break;
                }
                if (hasRigBones) {
                  targetY = -0.34;
                  targetRotY = 0;
                  lambda = 9;
                  break;
                }
                // 0.4s turn forward -> soft damped thud -> cozy resting squish.
                const p = Math.min(1, elapsed / SIT_DOWN_MS);
                lambda = 14;
                targetRotY = 0;
                if (p < 0.52) {
                  targetSX = 1.08;
                  targetSY = 0.88;
                  targetSZ = 1.08;
                  targetRotX = 0.04;
                } else {
                  targetSX = 1.03;
                  targetSY = 0.96;
                  targetSZ = 1.03;
                  targetRotX = 0;
                }
                break;
              }
              case "sleeping": {
                m.phase += dt * 0.85;
                const breath = (Math.sin(m.phase) + 1) * 0.5;
                targetY = 0;
                targetRotY = 0.06;
                targetRotX = 0.14;
                targetRotZ = 0.06;
                targetSX = 1.03;
                targetSY = 0.95 + breath * 0.022;
                targetSZ = 1.03;
                break;
              }
              case "talking": {
                m.phase += dt * 2.4;
                targetY = 0;
                targetRotY = Math.sin(m.phase * 0.5) * 0.05;
                targetRotX = Math.sin(m.phase) * 0.025;
                targetRotZ = Math.sin(m.phase * 0.6) * 0.02;
                targetSX = 1.01;
                targetSY = 0.99 + Math.sin(m.phase) * 0.014;
                targetSZ = 1.01;
                break;
              }
              case "happy": {
                m.phase += dt * 16;
                lambda = 14;
                targetY = Math.abs(Math.sin(m.phase * 0.5)) * 0.04;
                targetRotY = Math.sin(m.phase * 0.5) * 0.15;
                targetRotZ = Math.sin(m.phase) * 0.11;
                targetRotX = -0.04;
                targetSX = 0.98;
                targetSY = 1.05;
                targetSZ = 0.98;
                break;
              }
              case "dragging": {
                // Stretched playfully & dangling opposite horizontal drag velocity!
                lambda = 14;
                const vTilt = Math.max(
                  -0.28,
                  Math.min(0.28, -dragRef.current.velocityX * 0.00065),
                );
                targetRotY = Math.max(
                  -0.35,
                  Math.min(0.35, dragRef.current.velocityX * 0.00075),
                );
                targetRotZ = vTilt;
                targetRotX = -0.06;
                targetSX = 0.9;
                targetSY = 1.15;
                targetSZ = 0.9;
                dragRef.current.velocityX *= Math.exp(-9 * dt);
                break;
              }
              case "falling": {
                lambda = 15;
                const stretch = Math.min(0.16, Math.abs(m.vy) / 5500);
                targetSX = 1 - stretch * 0.5;
                targetSY = 1 + stretch;
                targetSZ = 1 - stretch * 0.5;
                targetRotZ = Math.max(-0.22, Math.min(0.22, -m.vx * 0.0006));
                targetRotX = 0.08;
                break;
              }
              case "dizzy": {
                m.phase += dt * 5.2;
                const shakePhase = elapsed > DIZZY_MS - 550;
                if (shakePhase) {
                  // Quick head-shake recovery!
                  targetRotY = Math.sin(elapsed * 0.055) * 0.34;
                  targetRotZ = 0;
                  targetRotX = 0;
                  targetSX = 1.02;
                  targetSY = 0.98;
                  targetSZ = 1.02;
                  lambda = 18;
                } else {
                  // Circular wobble sway.
                  targetRotZ = Math.sin(m.phase) * 0.16;
                  targetRotX = Math.cos(m.phase) * 0.12;
                  targetRotY = Math.sin(m.phase * 0.5) * 0.18;
                  targetSX = 1.02 + Math.sin(m.phase * 2) * 0.015;
                  targetSY = 0.96 - Math.sin(m.phase * 2) * 0.015;
                  targetSZ = 1.02;
                  lambda = 10;
                }
                break;
              }
              case "hidden":
                break;
            }

            m.posY = damp(m.posY, targetY, lambda, dt);
            m.rotX = damp(m.rotX, targetRotX, lambda, dt);
            m.rotY = damp(m.rotY, targetRotY, lambda, dt);
            m.rotZ = damp(m.rotZ, targetRotZ, lambda, dt);
            m.scaleX = damp(m.scaleX, targetSX, lambda, dt);
            m.scaleY = damp(m.scaleY, targetSY, lambda, dt);
            m.scaleZ = damp(m.scaleZ, targetSZ, lambda, dt);

            pivot.position.y = m.posY;
            pivot.rotation.set(m.rotX, m.rotY, m.rotZ);
            pivot.scale.set(m.scaleX, m.scaleY, m.scaleZ);

            if (mixer) {
              const rate = m.state === "sleeping" ? 0.25 : m.state === "walking" ? 1.0 : 0.7;
              mixer.update(dt * rate);
            } else if (hasRigBones) {
              // Procedural Mixamo bone articulation using THREE.MathUtils.lerp with clamped delta.
              const lerpAlpha = Math.min(1, dt * 6.5);
              const isWalking = m.state === "walking";
              const isStandingUp = m.state === "standing_up";
              const isGreeting = m.state === "happy";
              const isSleeping = m.state === "sleeping";
              const isSeated =
                m.state === "resting" ||
                m.state === "sitting_down" ||
                m.state === "talking" ||
                isSleeping;

              walkPhase += dt * (isWalking ? 7.2 : isGreeting ? 8.5 : 1.7);

              const lerpBone = (
                entry: CachedBone | undefined,
                rx: number,
                ry: number,
                rz: number,
                py?: number,
              ) => {
                if (!entry) return;
                entry.bone.rotation.x = THREE.MathUtils.lerp(
                  entry.bone.rotation.x,
                  entry.restRotX + rx,
                  lerpAlpha,
                );
                entry.bone.rotation.y = THREE.MathUtils.lerp(
                  entry.bone.rotation.y,
                  entry.restRotY + ry,
                  lerpAlpha,
                );
                entry.bone.rotation.z = THREE.MathUtils.lerp(
                  entry.bone.rotation.z,
                  entry.restRotZ + rz,
                  lerpAlpha,
                );
                if (py !== undefined) {
                  entry.bone.position.y = THREE.MathUtils.lerp(
                    entry.bone.position.y,
                    entry.restPosY + py,
                    lerpAlpha,
                  );
                }
              };

              const stride = Math.sin(walkPhase);
              const oppStride = Math.sin(walkPhase + Math.PI);
              const leftKneeBend = Math.max(0, Math.sin(walkPhase + Math.PI / 2));
              const rightKneeBend = Math.max(0, Math.sin(walkPhase + Math.PI * 1.5));
              const breath = Math.sin(walkPhase * 0.85);

              // Arms: relaxed down at sides when standing/walking; tucked onto lap when seated; wave when happy.
              if (isGreeting) {
                lerpBone(rig.leftArm, 0.08, 0, 1.15);
                lerpBone(rig.leftForeArm, -0.35, -0.25, 0);
                lerpBone(rig.rightArm, -0.35, 0, -0.35);
                lerpBone(rig.rightForeArm, -0.55, 0.15, Math.sin(walkPhase * 1.6) * 0.42);
              } else if (isWalking) {
                lerpBone(rig.leftArm, oppStride * 0.42, 0, 1.18);
                lerpBone(rig.rightArm, stride * 0.42, 0, -1.18);
                lerpBone(rig.leftForeArm, -0.26 - Math.max(0, oppStride) * 0.22, -0.18, 0);
                lerpBone(rig.rightForeArm, -0.26 - Math.max(0, stride) * 0.22, 0.18, 0);
              } else if (isSeated) {
                const sway = Math.sin(walkPhase * 0.6) * 0.025;
                lerpBone(rig.leftArm, 0.36 + sway, 0.14, 1.12);
                lerpBone(rig.rightArm, 0.36 - sway, -0.14, -1.12);
                lerpBone(rig.leftForeArm, -0.52, -0.42, 0);
                lerpBone(rig.rightForeArm, -0.52, 0.42, 0);
              } else {
                const sway = Math.sin(walkPhase * 0.7) * 0.03;
                lerpBone(rig.leftArm, sway, 0, 1.2);
                lerpBone(rig.rightArm, -sway, 0, -1.2);
                lerpBone(rig.leftForeArm, -0.26, -0.22, 0);
                lerpBone(rig.rightForeArm, -0.26, 0.22, 0);
              }

              // Legs & torso: cute seated pose (~80° forward thighs, ~80° knee bend) vs. stand-up vs. knee-bend walk.
              if (isWalking) {
                lerpBone(rig.leftUpLeg, stride * 0.52, 0, 0);
                lerpBone(rig.rightUpLeg, oppStride * 0.52, 0, 0);
                lerpBone(rig.leftLeg, -leftKneeBend * 0.65, 0, 0);
                lerpBone(rig.rightLeg, -rightKneeBend * 0.65, 0, 0);
                lerpBone(rig.hips, 0, 0, stride * 0.04, Math.abs(stride) * 0.03);
                lerpBone(rig.spine, 0.08, 0, -stride * 0.03);
                lerpBone(
                  rig.head,
                  -0.05 + Math.sin(walkPhase * 0.5) * 0.04,
                  Math.sin(walkPhase * 0.35) * 0.07,
                  Math.sin(walkPhase * 0.5) * 0.05,
                );
              } else if (isStandingUp) {
                // Smoothly straighten hips/knees back toward standing before horizontal stride ramps up.
                lerpBone(rig.leftUpLeg, 0.06, 0, 0);
                lerpBone(rig.rightUpLeg, 0.06, 0, 0);
                lerpBone(rig.leftLeg, -0.08, 0, 0);
                lerpBone(rig.rightLeg, -0.08, 0, 0);
                lerpBone(rig.hips, 0, 0, 0, 0);
                lerpBone(rig.spine, 0.12, 0, 0);
                lerpBone(rig.head, -0.06, 0, 0);
              } else if (isSeated) {
                // Thighs rotated forward (~80° = 1.4 rad) and slightly outward; knees bent ~78° (-1.36 rad).
                lerpBone(rig.leftUpLeg, 1.4, -0.14, 0.22);
                lerpBone(rig.rightUpLeg, 1.4, 0.14, -0.22);
                lerpBone(rig.leftLeg, -1.36, 0, 0);
                lerpBone(rig.rightLeg, -1.36, 0, 0);
                lerpBone(rig.hips, 0, 0, 0, breath * 0.008);
                if (isSleeping) {
                  lerpBone(rig.spine, 0.12 + breath * 0.025, 0, 0.04);
                  lerpBone(rig.head, 0.24, 0.08, 0.08);
                } else {
                  lerpBone(rig.spine, 0.04 + breath * 0.032, 0, 0);
                  lerpBone(
                    rig.head,
                    breath * 0.028,
                    Math.sin(walkPhase * 0.45) * 0.12,
                    Math.sin(walkPhase * 0.6) * 0.08,
                  );
                }
              } else {
                lerpBone(rig.leftUpLeg, 0, 0, 0);
                lerpBone(rig.rightUpLeg, 0, 0, 0);
                lerpBone(rig.leftLeg, 0, 0, 0);
                lerpBone(rig.rightLeg, 0, 0, 0);
                lerpBone(rig.hips, 0, 0, 0, breath * 0.008);
                lerpBone(rig.spine, breath * 0.03, 0, 0);
                lerpBone(rig.head, breath * 0.025, Math.sin(walkPhase * 0.4) * 0.08, Math.sin(walkPhase * 0.55) * 0.05);
              }
            }

            renderer.render(scene, camera);
          }
        };

        const handleVisibilityChange = () => {
          pageVisible = !document.hidden;
          if (pageVisible && !disposed && !prefsRef.current.hidden && rafId === 0) {
            lastNow = performance.now();
            rafId = window.requestAnimationFrame(tick);
          } else if (!pageVisible && rafId !== 0) {
            window.cancelAnimationFrame(rafId);
            rafId = 0;
          }
        };

        window.addEventListener("resize", handleResize);
        document.addEventListener("visibilitychange", handleVisibilityChange);

        if (pageVisible) {
          rafId = window.requestAnimationFrame(tick);
        }

        cleanupThree = () => {
          window.removeEventListener("resize", handleResize);
          document.removeEventListener("visibilitychange", handleVisibilityChange);
          targetCanvas.removeEventListener("webglcontextlost", onContextLost);
          window.cancelAnimationFrame(rafId);
          if (mixer) {
            mixer.stopAllAction();
            mixer.uncacheRoot(mixer.getRoot());
          }
          scene.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.geometry?.dispose();
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (const mat of mats) {
                if (!mat) continue;
                for (const key of Object.keys(mat)) {
                  const val = (mat as unknown as Record<string, unknown>)[key];
                  if (val instanceof THREE.Texture) val.dispose();
                }
                mat.dispose();
              }
            }
          });
          renderer.dispose();
        };
      } catch (err) {
        if (!disposed) {
          console.error("Aura companion WebGL init error:", err);
          setModelState("error");
        }
      }
    };

    void setup();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      cleanupThree?.();
    };
  }, [mounted, prefs.hidden, prefs.scale, commitState, computePopoverLeft, showSpeech, updatePrefs]);

  // --- 2D Drag, Gravity Release, Click & Pet Handlers ---
  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const now = performance.now();
    wakeBuddy();
    machineRef.current.vx = 0;
    machineRef.current.vy = 0;
    dragRef.current = {
      pointerId: e.pointerId,
      active: false,
      moved: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startRoamX: machineRef.current.x,
      startLiftY: machineRef.current.liftY,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      lastTime: now,
      velocityX: 0,
      velocityY: 0,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startClientX;
    const dy = d.startClientY - e.clientY; // positive = lifted UP above floor!

    if (!d.moved && Math.hypot(dx, dy) > 6) {
      d.moved = true;
      d.active = true;
      machineRef.current.peakLiftY = machineRef.current.liftY;
      commitState("dragging");
      if (!prefsRef.current.quietMode && !chatOpenRef.current) {
        showSpeech(pickRandom(DRAG_LINES), 2400, false);
      }
    }

    if (d.active) {
      const now = performance.now();
      const dtSec = Math.max(0.008, (now - d.lastTime) / 1000);
      d.velocityX = (e.clientX - d.lastClientX) / dtSec;
      d.velocityY = (d.lastClientY - e.clientY) / dtSec;
      d.lastClientX = e.clientX;
      d.lastClientY = e.clientY;
      d.lastTime = now;

      const { w } = getActorDimensions(window.innerWidth, prefsRef.current.scale);
      const { minX, maxX } = getSafeBounds(window.innerWidth, w);
      const maxLift = Math.max(180, window.innerHeight * 0.62);

      machineRef.current.x = Math.min(Math.max(d.startRoamX + dx, minX), maxX);
      machineRef.current.liftY = Math.min(Math.max(d.startLiftY + dy, 0), maxLift);
      machineRef.current.peakLiftY = Math.max(
        machineRef.current.peakLiftY,
        machineRef.current.liftY,
      );
      machineRef.current.targetX = machineRef.current.x;
      machineRef.current.lastInteractionAt = now;
      if (chatOpenRef.current) computePopoverLeft();
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (d.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const wasDragged = d.moved;
    const releaseVx = Math.max(-520, Math.min(520, d.velocityX));
    const releaseVy = Math.max(-320, Math.min(340, d.velocityY));
    d.active = false;
    d.pointerId = -1;
    d.moved = false;
    d.velocityX = 0;
    d.velocityY = 0;

    const now = performance.now();
    machineRef.current.lastInteractionAt = now;

    if (wasDragged) {
      if (machineRef.current.liftY > 10) {
        // Real gravity drop!
        machineRef.current.vx = releaseVx * 0.55;
        machineRef.current.vy = releaseVy * 0.35;
        commitState("falling", now);
        clearSpeech();
      } else {
        machineRef.current.liftY = 0;
        machineRef.current.vx = 0;
        machineRef.current.vy = 0;
        machineRef.current.peakLiftY = 0;
        commitState("sitting_down", now);
        updatePrefs({ lastX: Math.round(machineRef.current.x) });
      }
      return;
    }

    if (e.detail >= 2) return;
    clearSpeech();
    setPetBurstKey((k) => k + 1);
    machineRef.current.happyUntil = now + 700;
    commitState("happy", now);
    computePopoverLeft();
    setChatOpen((open) => !open);
  };

  const handlePointerEnter = () => {
    const now = performance.now();
    if (machineRef.current.state === "sleeping") {
      wakeBuddy();
      return;
    }
    if (
      !chatOpenRef.current &&
      !dragRef.current.active &&
      machineRef.current.state !== "falling" &&
      machineRef.current.state !== "dizzy" &&
      now - lastHoverPetRef.current > PET_COOLDOWN_MS
    ) {
      lastHoverPetRef.current = now;
      triggerHappyPet(true);
    }
  };

  const handleDoubleClick = () => {
    triggerHappyPet(true);
  };

  const handleHide = () => {
    clearSpeech();
    setChatOpen(false);
    commitState("hidden");
    updatePrefs({ hidden: true });
  };

  const handleSummon = () => {
    const now = performance.now();
    machineRef.current.forceSleep = false;
    machineRef.current.lastInteractionAt = now;
    machineRef.current.stateUntil = now + 7000;
    commitState("resting", now);
    updatePrefs({ hidden: false });
  };

  const handleSleepNow = () => {
    clearSpeech();
    setChatOpen(false);
    machineRef.current.forceSleep = true;
    commitState("sleeping");
  };

  const handleToggleQuietMode = () => {
    const next = !prefsRef.current.quietMode;
    if (next) clearSpeech();
    updatePrefs({ quietMode: next });
  };

  const handleGuideThisPage = () => {
    wakeBuddy();
    const guide = getGuideForPath(pathname);
    setMessages((prev) => [
      ...prev,
      {
        id: makeBuddyId("a"),
        role: "assistant",
        content: `${guide.title}: ${guide.tip}\n\n${guide.next}`,
      },
    ]);
  };

  const handleBuddyToggleMic = async () => {
    wakeBuddy();
    if (!voiceRecorder.recording) {
      const err = await voiceRecorder.start();
      if (err) {
        setMessages((prev) => [
          ...prev,
          { id: makeBuddyId("a"), role: "assistant", content: err },
        ]);
      }
      return;
    }

    const blob = await voiceRecorder.stop();
    if (!blob || blob.size === 0) return;

    const assistantId = makeBuddyId("a");
    setSending(true);
    setMessages((prev) => [
      ...prev,
      { id: assistantId, role: "assistant", content: "Transcribing...", streaming: true },
    ]);

    try {
      const formData = new FormData();
      const ext = blob.type.includes("mp4") ? "mp4" : blob.type.includes("ogg") ? "ogg" : "webm";
      formData.append("audio", blob, `buddy.${ext}`);
      formData.append("pathname", pathname);

      const res = await fetch("/api/ai/audio", { method: "POST", body: formData });
      const json = (await res.json().catch(() => ({}))) as {
        transcript?: string;
        reply?: string;
        error?: string;
      };

      if (!res.ok) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: json.error || "Could not process voice clip.", streaming: false }
              : m,
          ),
        );
        return;
      }

      const transcript = json.transcript?.trim() || "(Voice note)";
      const reply = json.reply?.trim() || "I heard you—could you repeat that?";
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== assistantId),
        { id: makeBuddyId("u"), role: "user", content: transcript },
        { id: assistantId, role: "assistant", content: reply, streaming: false },
      ]);
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: "Connection issue reaching Aura voice.", streaming: false }
            : m,
        ),
      );
    } finally {
      setSending(false);
    }
  };

  const sendMiniMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    wakeBuddy();
    const history = messages
      .filter((m) => !m.streaming && m.content.trim().length > 0)
      .slice(-12)
      .map(({ role, content }) => ({ role, content }));

    const userMsg: BuddyMessage = { id: makeBuddyId("u"), role: "user", content: trimmed };
    const assistantId = makeBuddyId("a");

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: "assistant", content: "", streaming: true },
    ]);
    setInput("");
    setSending(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ message: trimmed, history }),
      });

      if (!res.ok || !res.body) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || "Aura Buddy couldn't reply right now.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            const ev = JSON.parse(line) as { type?: string; text?: string; error?: string };
            if (ev.type === "delta" && ev.text) {
              accumulated += ev.text;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: accumulated } : m)),
              );
            } else if (ev.type === "error" && ev.error) {
              throw new Error(ev.error);
            }
          } catch (parseErr) {
            if (parseErr instanceof Error && line.includes('"type":"error"')) {
              throw parseErr;
            }
          }
        }
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: accumulated || "I'm right here! How can I help?", streaming: false }
            : m,
        ),
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      const errText = err instanceof Error ? err.message : "Connection issue reaching Aura.";
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, content: errText, streaming: false } : m)),
      );
    } finally {
      abortRef.current = null;
      setSending(false);
    }
  };

  if (!mounted) return null;

  if (prefs.hidden || buddyState === "hidden") {
    return (
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-0">
        <button
          type="button"
          onClick={handleSummon}
          aria-label="Summon Aura Buddy"
          style={{ bottom: `${Math.max(floorBottomPx + 10, isAiRoute ? 104 : 16)}px` }}
          className="pointer-events-auto fixed right-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--divider)] bg-white/92 px-3 py-1.5 text-[11px] font-semibold text-ink shadow-md backdrop-blur-md transition hover:border-[var(--accent-primary)] hover:bg-white cursor-pointer"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.png" alt="" width={16} height={16} className="h-4 w-4 object-contain" />
          <span>Buddy</span>
        </button>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-0">
      {/* Grounded radial contact shadow locked directly to floor baseline under X */}
      <div
        ref={shadowRef}
        aria-hidden="true"
        style={{
          left: 0,
          bottom: `${Math.max(0, floorBottomPx + 2)}px`,
          background:
            "radial-gradient(ellipse at center, rgba(23,32,28,0.42) 0%, rgba(23,32,28,0.16) 46%, transparent 74%)",
        }}
        className="pointer-events-none fixed h-3.5 w-[86px] rounded-full will-change-transform md:w-[104px]"
      />

      {/* Dynamic dust puff burst on hard gravity floor impact */}
      {dustBurst ? (
        <div
          key={dustBurst.key}
          aria-hidden="true"
          style={{
            left: `${dustBurst.x}px`,
            bottom: `${Math.max(0, floorBottomPx)}px`,
          }}
          className="pointer-events-none fixed z-30"
        >
          <span className="aura-dust-left absolute bottom-0 -left-2 h-4 w-4 rounded-full bg-stone-300/75 blur-[2px]" />
          <span className="aura-dust-right absolute bottom-0 -right-2 h-4 w-4 rounded-full bg-stone-300/75 blur-[2px]" />
        </div>
      ) : null}

      {/* Floating glassmorphic popover (desktop) / compact bottom sheet (mobile) */}
      {chatOpen ? (
        <aside
          role="dialog"
          aria-label="Aura Buddy assistant"
          style={
            popoverLeftPx !== null
              ? {
                  left: `${popoverLeftPx}px`,
                  width: `${POPOVER_MAX_WIDTH}px`,
                  bottom: `${floorBottomPx + 152}px`,
                }
              : { bottom: `${Math.max(floorBottomPx + 10, 76)}px` }
          }
          className={cn(
            "pointer-events-auto fixed z-50 flex flex-col overflow-hidden rounded-[24px] border border-[var(--divider)] bg-white/95 shadow-[0_20px_50px_rgba(23,32,28,0.18)] backdrop-blur-xl",
            popoverLeftPx === null ? "inset-x-3 mx-auto max-w-[380px]" : "",
          )}
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--divider)]/70 bg-gradient-to-r from-[#f5f3ff]/85 via-white to-[#fdf2f8]/85 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icon.png" alt="Aura" width={22} height={22} className="h-[22px] w-[22px] shrink-0 object-contain" />
              <div className="min-w-0">
                <p className="truncate font-heading text-sm font-semibold leading-tight text-ink">
                  Aura Buddy
                </p>
                <p className="text-[10px] text-muted">
                  {getStatusCaption(buddyState, prefs.quietMode)}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close Aura Buddy"
              onClick={() => setChatOpen(false)}
              className="flex h-7 w-7 items-center justify-center rounded-full text-muted transition hover:bg-[var(--paper)] hover:text-ink cursor-pointer"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="h-3.5 w-3.5">
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 border-b border-[var(--divider)]/50 px-3 py-2">
            <button
              type="button"
              onClick={handleGuideThisPage}
              className="rounded-full border border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/10 px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary)] transition hover:bg-[var(--accent-primary)]/15 cursor-pointer"
            >
              Guide this page
            </button>
            <button
              type="button"
              onClick={() => {
                setChatOpen(false);
                void liveVoice.startCall();
              }}
              className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 cursor-pointer"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3">
                <path d="M4 13a8 8 0 0 1 16 0" />
                <rect x="3" y="13" width="3.5" height="6" rx="1.5" />
                <rect x="17.5" y="13" width="3.5" height="6" rx="1.5" />
              </svg>
              Live Voice
            </button>
            <Link
              href="/ai"
              onClick={() => setChatOpen(false)}
              className="rounded-full border border-[var(--divider)] bg-white px-2.5 py-1 text-[11px] font-semibold text-ink transition hover:border-[var(--accent-primary)]"
            >
              Open Aura AI
            </Link>
            <button
              type="button"
              onClick={handleToggleQuietMode}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] font-medium transition cursor-pointer",
                prefs.quietMode
                  ? "border-indigo-200 bg-indigo-50 text-indigo-700 font-semibold"
                  : "border-[var(--divider)] bg-[var(--paper)]/80 text-ink hover:bg-white",
              )}
            >
              {prefs.quietMode ? "Quiet: On" : "Quiet Mode"}
            </button>
            <button
              type="button"
              onClick={handleSleepNow}
              className="rounded-full border border-[var(--divider)] bg-[var(--paper)]/80 px-2.5 py-1 text-[11px] font-medium text-ink transition hover:bg-white cursor-pointer"
            >
              Sleep
            </button>
            <button
              type="button"
              onClick={handleHide}
              className="rounded-full border border-[var(--divider)] bg-[var(--paper)]/80 px-2.5 py-1 text-[11px] font-medium text-ink transition hover:bg-white cursor-pointer"
            >
              Hide
            </button>
          </div>

          <div className="flex items-center gap-1.5 border-b border-[var(--divider)]/40 bg-[var(--paper)]/45 px-3 py-1.5 text-[11px]">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">Jump:</span>
            <Link href="/tasks" onClick={() => setChatOpen(false)} className="rounded-full bg-white px-2 py-0.5 font-medium text-ink shadow-2xs transition hover:text-[var(--accent-primary)]">Tasks</Link>
            <Link href="/habits" onClick={() => setChatOpen(false)} className="rounded-full bg-white px-2 py-0.5 font-medium text-ink shadow-2xs transition hover:text-[var(--accent-primary)]">Habits</Link>
            <Link href="/finances" onClick={() => setChatOpen(false)} className="rounded-full bg-white px-2 py-0.5 font-medium text-ink shadow-2xs transition hover:text-[var(--accent-primary)]">Finances</Link>
          </div>

          <div className="flex max-h-[210px] min-h-[100px] flex-col gap-2 overflow-y-auto px-3 py-2.5">
            {messages.length === 0 ? (
              <p className="rounded-2xl bg-[var(--paper)]/75 px-3 py-2.5 text-xs leading-relaxed text-muted">
                Hey {userName}! Drag me up and drop me if you dare, tap <span className="font-semibold text-ink">Guide this page</span>, or ask me anything below.
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={cn(
                    "max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-xs leading-relaxed",
                    m.role === "user"
                      ? "self-end rounded-br-sm bg-[var(--accent-primary)] text-white"
                      : "self-start rounded-bl-sm border border-[var(--divider)]/70 bg-[var(--paper)]/80 text-ink",
                  )}
                >
                  {m.content || (m.streaming ? "Thinking..." : "")}
                </div>
              ))
            )}
            <div ref={bubbleEndRef} />
          </div>

          <form
            onSubmit={sendMiniMessage}
            className="flex items-center gap-1.5 border-t border-[var(--divider)]/60 bg-white px-2.5 py-2"
          >
            {voiceRecorder.recording ? (
              <div className="flex flex-1 items-center gap-2 px-2 text-xs font-semibold text-red-600">
                <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                <span className="tabular-nums">
                  {Math.floor(voiceRecorder.elapsedSec / 60)}:
                  {String(voiceRecorder.elapsedSec % 60).padStart(2, "0")}
                </span>
                <span className="text-[11px] font-normal text-muted">Listening...</span>
              </div>
            ) : (
              <input
                type="text"
                value={input}
                disabled={sending}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Aura Buddy..."
                aria-label="Message Aura Buddy"
                maxLength={1000}
                className="min-w-0 flex-1 rounded-full border border-[var(--divider)] bg-[var(--paper)]/55 px-3 py-1.5 text-xs text-ink outline-none placeholder:text-muted/75 focus:border-[var(--accent-primary)]"
              />
            )}
            <button
              type="button"
              disabled={sending && !voiceRecorder.recording}
              onClick={() => void handleBuddyToggleMic()}
              aria-label={voiceRecorder.recording ? "Stop and send voice note" : "Record voice note"}
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-40 cursor-pointer",
                voiceRecorder.recording
                  ? "animate-pulse border-red-400 bg-red-500 text-white ring-2 ring-red-200"
                  : "border-[var(--divider)] bg-[var(--paper)]/75 text-ink hover:bg-white",
              )}
            >
              {voiceRecorder.recording ? (
                <span className="h-2.5 w-2.5 rounded-[2px] bg-white" />
              ) : (
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                  <rect x="9" y="2.5" width="6" height="11" rx="3" />
                  <path d="M5 10.5a7 7 0 0 0 14 0" />
                  <path d="M12 17.5V21" />
                </svg>
              )}
            </button>
            {!voiceRecorder.recording ? (
              <button
                type="submit"
                disabled={!input.trim() || sending}
                aria-label="Send message to Aura Buddy"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)] text-white transition hover:opacity-92 disabled:opacity-40 cursor-pointer"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                  <path d="M10 15.5V4.5" />
                  <path d="M5.5 9L10 4.5L14.5 9" />
                </svg>
              </button>
            ) : null}
          </form>
        </aside>
      ) : null}

      {/* Grounded 3D Companion Hit-Target */}
      <div
        ref={actorRef}
        style={{
          left: 0,
          bottom: `${floorBottomPx}px`,
        }}
        className="pointer-events-none fixed will-change-transform"
      >
        {/* Auto-fading proactive / drag / dizzy speech bubble */}
        {speechText && !chatOpen ? (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              "pointer-events-none absolute bottom-[calc(100%-8px)] left-1/2 z-10 w-max max-w-[215px] -translate-x-1/2 rounded-2xl border border-[var(--divider)] bg-white/95 px-3 py-1.5 text-center text-[11px] font-medium leading-snug text-ink shadow-[0_8px_24px_rgba(23,32,28,0.12)] backdrop-blur-md transition-all duration-200 ease-out",
              speechVisible ? "translate-y-0 opacity-100" : "translate-y-1.5 opacity-0",
            )}
          >
            {speechText}
            <span
              aria-hidden="true"
              className="absolute left-1/2 top-full -mt-1 h-2 w-2 -translate-x-1/2 rotate-45 border-r border-b border-[var(--divider)] bg-white/95"
            />
          </div>
        ) : null}

        {/* Whirling dizzy halo orbiting right above head */}
        {buddyState === "dizzy" ? (
          <div
            aria-hidden="true"
            className="aura-dizzy-halo pointer-events-none absolute left-1/2 top-0 z-10 h-12 w-20"
          >
            <span className="absolute left-0 top-1/2 -translate-y-1/2 text-sm drop-shadow-xs">💫</span>
            <span className="absolute left-1/2 -top-1 -translate-x-1/2 text-xs text-amber-400 drop-shadow-xs">✦</span>
            <span className="absolute right-0 top-1/2 -translate-y-1/2 text-xs drop-shadow-xs">⭐</span>
            <span className="absolute bottom-0 left-1/2 -translate-x-1/2 text-[11px] text-indigo-500 drop-shadow-xs">✦</span>
          </div>
        ) : null}

        {/* Sleeping zZz pill */}
        {buddyState === "sleeping" && !chatOpen && !speechText ? (
          <span
            aria-hidden="true"
            className="aura-buddy-zzz pointer-events-none absolute right-3 top-2 z-10 rounded-full border border-white/70 bg-white/85 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-indigo-600 shadow-xs backdrop-blur-xs"
          >
            zZz
          </span>
        ) : null}

        {/* Pet / happy sparkle + heart burst */}
        {petBurstKey > 0 ? (
          <span
            key={petBurstKey}
            aria-hidden="true"
            className="aura-buddy-heart pointer-events-none absolute left-1/2 top-1 z-10 inline-flex items-center gap-0.5 drop-shadow-xs"
          >
            <svg viewBox="0 0 24 24" fill="#ec4899" className="h-4 w-4">
              <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
            </svg>
            <svg viewBox="0 0 24 24" fill="#6366f1" className="-mt-2 h-3 w-3">
              <path d="M12 2c.4 4.8 5.2 9.6 10 10-4.8.4-9.6 5.2-10 10-.4-4.8-5.2-9.6-10-10 4.8-.4 9.6-5.2 10-10z" />
            </svg>
          </span>
        ) : null}

        {/* Live Voice reaction glow halo synced with Gemini Live state */}
        {liveState === "listening" || liveState === "speaking" ? (
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-x-2 bottom-2 top-6 rounded-full blur-xl transition-opacity duration-300",
              liveState === "speaking"
                ? "animate-pulse bg-gradient-to-t from-indigo-400/50 via-purple-400/35 to-pink-300/30 opacity-100"
                : "bg-gradient-to-t from-cyan-400/45 via-emerald-300/30 to-transparent opacity-90",
            )}
          />
        ) : null}

        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerEnter={handlePointerEnter}
          onDoubleClick={handleDoubleClick}
          aria-label={chatOpen ? "Close Aura Buddy" : "Interact with Aura Buddy"}
          className={cn(
            "pointer-events-auto relative flex h-[116px] w-[108px] touch-none select-none items-end justify-center bg-transparent p-0 outline-none focus-visible:rounded-2xl focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] md:h-[146px] md:w-[138px]",
            buddyState === "dragging" ? "cursor-grabbing" : "cursor-grab",
          )}
        >
          <canvas
            ref={canvasRef}
            className={cn(
              "block h-[116px] w-[108px] transition-opacity duration-500 md:h-[146px] md:w-[138px]",
              modelState === "ready" ? "opacity-100" : "opacity-0",
            )}
          />

          {modelState !== "ready" ? (
            <span
              className="absolute bottom-2 flex h-12 w-12 items-center justify-center rounded-full border border-white/80 bg-white/92 shadow-[0_8px_24px_rgba(99,102,241,0.22)] backdrop-blur-md transition hover:scale-105"
              title={modelState === "loading" ? "Loading Aura Buddy..." : "Aura Buddy"}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icon.png"
                alt="Aura Buddy"
                width={28}
                height={28}
                className={cn(
                  "h-7 w-7 object-contain",
                  modelState === "loading" ? "animate-pulse" : "",
                )}
              />
            </span>
          ) : null}
        </button>
      </div>
      <AuraLiveCallOverlay
        open={liveVoice.open}
        state={liveVoice.state}
        muted={liveVoice.muted}
        error={liveVoice.error}
        captions={liveVoice.captions}
        onToggleMute={liveVoice.toggleMute}
        onEndCall={liveVoice.endCall}
        onRetry={() => void liveVoice.startCall()}
      />
    </div>
  );
}

export function AuraCompanion(props: AuraCompanionProps) {
  return (
    <AuraCompanionErrorBoundary>
      <AuraCompanionInner {...props} />
    </AuraCompanionErrorBoundary>
  );
}
