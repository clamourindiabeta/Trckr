"use client";

import { Capacitor } from "@capacitor/core";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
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
import { useAuraLive } from "@/components/ai/aura-live-provider";
import {
  getBuddyColorPreset,
  normalizeBuddyColor,
  useBuddyColor,
} from "@/hooks/use-buddy-color";
import { useBuddyName } from "@/hooks/use-buddy-name";
import { useBuddyQuips } from "@/hooks/use-buddy-quips";
import { useVoiceRecorder } from "@/hooks/use-voice-recorder";
import type { ExecutedActionChip } from "@/lib/ai/agent-tools";
import {
  CHAT_LANG_STORAGE_KEY,
  CHAT_THEME_EVENT,
  CHAT_THEME_STORAGE_KEY,
  normalizeChatLanguage,
  normalizeChatTheme,
  type AuraChatTheme,
} from "@/lib/ai/chat-i18n";
import type { RagSource } from "@/lib/ai/rag";
import {
  type BuddyCommandAction,
  detectBuddyImagePrompt,
  executeClientAction,
  normalizeExternalUrl,
  openExternalUrl,
  parseInstantClientAction,
} from "@/lib/aura-actions";
import type { LiveVoiceState } from "@/lib/gemini-live-client";
import { cn } from "@/lib/utils/cn";

export interface AuraCompanionProps {
  displayName?: string | null;
}

const MODEL_URL = "/models/aura-companion.glb";

function renderBuddyText(text: string, isUser: boolean): ReactNode {
  const tokenRe = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>)"]+)/g;
  const parts = text.split(tokenRe);
  if (parts.length <= 1) return text;
  const linkClass = isUser
    ? "underline decoration-white/70 underline-offset-2 hover:decoration-white cursor-pointer"
    : "font-medium text-[var(--accent-primary)] no-underline underline-offset-2 hover:underline cursor-pointer";
  return parts.map((part, idx) => {
    const md = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
    if (md) {
      const safe = normalizeExternalUrl(md[2]!);
      if (safe) {
        return (
          <a
            key={idx}
            href={safe}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              if (Capacitor.isNativePlatform()) {
                e.preventDefault();
                void openExternalUrl(safe);
              }
            }}
            className={linkClass}
          >
            {md[1]}
          </a>
        );
      }
    }
    if (/^https?:\/\/[^\s<>)"]+$/i.test(part)) {
      let rawUrl = part;
      let trailing = "";
      while (/[.,;:!?'"\]]$/.test(rawUrl)) {
        trailing = rawUrl.slice(-1) + trailing;
        rawUrl = rawUrl.slice(0, -1);
      }
      const safe = normalizeExternalUrl(rawUrl);
      if (safe) {
        return (
          <span key={idx}>
            <a
              href={safe}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                if (Capacitor.isNativePlatform()) {
                  e.preventDefault();
                  void openExternalUrl(safe);
                }
              }}
              className={linkClass}
            >
              {rawUrl}
            </a>
            {trailing}
          </span>
        );
      }
    }
    return <span key={idx}>{part}</span>;
  });
}
const CHAT_STORAGE_KEY = "aura-buddy-chat-v1";
const PREFS_STORAGE_KEY = "aura-buddy-prefs-v1";
const MAX_SAVED_MESSAGES = 30;
const SLEEP_AFTER_MS = 60_000;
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
  actions?: ExecutedActionChip[];
  sources?: RagSource[];
  streaming?: boolean;
}

type RespawnPhase = "none" | "falling_left" | "falling_right" | "waiting" | "dropping";

const DEFAULT_PREFS: BuddyPrefs = {
  hidden: false,
  quietMode: false,
  lastX: null,
  scale: 1,
};

const DRAG_LINES = ["Whoa!", "Put me down!", "Hey, I'm floating!"];
const DIZZY_LINES = ["Whoa... room is spinning...", "Hey! Careful!", "My pixels feel wavy..."];

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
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
      .map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        ...(Array.isArray(m.sources) && m.sources.length > 0 ? { sources: m.sources } : {}),
      }));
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
      .map(({ id, role, content, sources }) => ({
        id,
        role,
        content,
        ...(Array.isArray(sources) && sources.length > 0 ? { sources } : {}),
      }));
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
      document.querySelector<HTMLElement>("[data-aura-composer]") ??
      document.querySelector<HTMLElement>("[data-ai-chat-shell] footer form") ??
      document.querySelector<HTMLElement>("footer form");
    if (composerForm) {
      const rect = composerForm.getBoundingClientRect();
      if (rect.height > 0 && rect.top >= 0 && rect.top < window.innerHeight) {
        // Compensate for the small transparent margin below y=0 inside the WebGL canvas
        // so the mascot's soles sit flush right on top edge of the composer card in both
        // empty-chat (centered) and active-chat (bottom) states.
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
  const router = useRouter();
  const { buddyName } = useBuddyName();
  const { colorPreset: buddyColorPreset } = useBuddyColor();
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
  const [miniStatusLabel, setMiniStatusLabel] = useState<string>("Thinking...");
  const [panelTheme, setPanelTheme] = useState<AuraChatTheme>("light");

  useEffect(() => {
    const syncTheme = () => {
      try {
        setPanelTheme(normalizeChatTheme(window.localStorage.getItem(CHAT_THEME_STORAGE_KEY)));
      } catch {
        // Ignore storage errors.
      }
    };
    syncTheme();
    const onCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<AuraChatTheme>).detail;
      if (detail === "dark" || detail === "light") {
        setPanelTheme(detail);
      } else {
        syncTheme();
      }
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === CHAT_THEME_STORAGE_KEY) syncTheme();
    };
    window.addEventListener(CHAT_THEME_EVENT, onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(CHAT_THEME_EVENT, onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  const isPanelDark = panelTheme === "dark";
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [liveState, setLiveState] = useState<LiveVoiceState>("idle");
  const [composerMenuOpen, setComposerMenuOpen] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [jumpActive, setJumpActive] = useState(false);
  const [earScratchActive, setEarScratchActive] = useState(false);
  const [earScratchKey, setEarScratchKey] = useState(0);
  const [respawnPhase, setRespawnPhase] = useState<RespawnPhase>("none");
  const respawnPhaseRef = useRef<RespawnPhase>("none");
  const respawnTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const { getSmartBuddyMessage } = useBuddyQuips(mounted && !prefs.hidden);
  const getSmartMsgRef = useRef(getSmartBuddyMessage);
  const voiceRecorder = useVoiceRecorder();
  const liveVoice = useAuraLive();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const actorRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const bubbleEndRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const speechFadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechRemainingRef = useRef<number>(BUBBLE_DURATION_MS);
  const speechStartedAtRef = useRef<number>(0);
  const speechHoveredRef = useRef<boolean>(false);
  const firstGreetShownRef = useRef<boolean>(false);
  const prevThinkingRef = useRef<boolean>(false);
  const sleepyWarnedRef = useRef<boolean>(false);
  const proactiveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const earTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleEarTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const prefsRef = useRef<BuddyPrefs>(DEFAULT_PREFS);
  const pathnameRef = useRef(pathname);
  const userNameRef = useRef(userName);
  const chatOpenRef = useRef(false);
  const lastHoverPetRef = useRef(0);
  const speechActiveRef = useRef(false);
  const pausedByOverlayRef = useRef(false);
  const awaitingImagePromptRef = useRef(false);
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
    speechHoveredRef.current = false;
    setSpeechVisible(false);
    speechClearTimerRef.current = setTimeout(() => {
      setSpeechText(null);
    }, 220);
  }, []);

  const scheduleSpeechFade = useCallback((durationMs: number) => {
    if (speechFadeTimerRef.current) clearTimeout(speechFadeTimerRef.current);
    speechRemainingRef.current = Math.max(400, durationMs);
    speechStartedAtRef.current = performance.now();
    speechFadeTimerRef.current = setTimeout(() => {
      speechActiveRef.current = false;
      speechHoveredRef.current = false;
      setSpeechVisible(false);
      speechClearTimerRef.current = setTimeout(() => setSpeechText(null), 220);
    }, speechRemainingRef.current);
  }, []);

  const pauseSpeechTimer = useCallback(() => {
    if (!speechActiveRef.current || speechHoveredRef.current) return;
    speechHoveredRef.current = true;
    if (speechFadeTimerRef.current) {
      clearTimeout(speechFadeTimerRef.current);
      speechFadeTimerRef.current = null;
    }
    const elapsed = performance.now() - speechStartedAtRef.current;
    speechRemainingRef.current = Math.max(1200, speechRemainingRef.current - elapsed);
  }, []);

  const resumeSpeechTimer = useCallback(() => {
    if (!speechActiveRef.current || !speechHoveredRef.current) return;
    speechHoveredRef.current = false;
    scheduleSpeechFade(speechRemainingRef.current);
  }, [scheduleSpeechFade]);

  const showSpeech = useCallback(
    (text: string, durationMs = BUBBLE_DURATION_MS, switchToTalking = true) => {
      if (speechFadeTimerRef.current) clearTimeout(speechFadeTimerRef.current);
      if (speechClearTimerRef.current) clearTimeout(speechClearTimerRef.current);

      speechActiveRef.current = true;
      speechHoveredRef.current = false;
      setSpeechText(text);
      window.requestAnimationFrame(() => setSpeechVisible(true));

      const now = performance.now();
      if (switchToTalking) {
        machineRef.current.talkUntil = now + durationMs;
        if (!chatOpenRef.current && !dragRef.current.active) {
          commitState("talking", now);
        }
      }

      scheduleSpeechFade(durationMs);
    },
    [commitState, scheduleSpeechFade],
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

  const clearRespawnTimers = useCallback(() => {
    for (const tid of respawnTimersRef.current) {
      clearTimeout(tid);
    }
    respawnTimersRef.current = [];
  }, []);

  const getComposerRect = useCallback((): DOMRect | null => {
    if (typeof window === "undefined" || !pathnameRef.current.startsWith("/ai")) {
      return null;
    }
    const el =
      document.querySelector<HTMLElement>("[data-ai-chat-shell] footer form") ??
      document.querySelector<HTMLElement>("footer form");
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return rect.width > 40 ? rect : null;
  }, []);

  const syncCenterOnComposer = useCallback(() => {
    const rect = getComposerRect();
    if (!rect || respawnPhaseRef.current !== "none" || dragRef.current.active) return;
    const { w } = getActorDimensions(window.innerWidth, prefsRef.current.scale);
    const center = machineRef.current.x + w / 2;
    if (
      machineRef.current.state !== "walking" &&
      (center < rect.left + 8 || center > rect.right - 8)
    ) {
      const centeredX = Math.round(rect.left + rect.width / 2 - w / 2);
      machineRef.current.x = centeredX;
      machineRef.current.targetX = centeredX;
    }
  }, [getComposerRect]);

  const startOffEdgeRespawn = useCallback(
    (fellLeft: boolean) => {
      clearRespawnTimers();
      clearSpeech();
      setChatOpen(false);
      machineRef.current.vx = 0;
      machineRef.current.vy = 0;
      machineRef.current.peakLiftY = 0;

      const phase: RespawnPhase = fellLeft ? "falling_left" : "falling_right";
      respawnPhaseRef.current = phase;
      setRespawnPhase(phase);

      // Phase 1: Fall off bottom (~450ms) -> hide/pause for 1500ms before respawning.
      const waitTimer = setTimeout(() => {
        respawnPhaseRef.current = "waiting";
        setRespawnPhase("waiting");

        // Phase 2: Wait 1.5s, then respawn from above at the exact center of the composer bar.
        const dropTimer = setTimeout(() => {
          const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
          const { w } = getActorDimensions(vw, prefsRef.current.scale);
          const rect = getComposerRect();
          const centeredX = rect
            ? Math.round(rect.left + rect.width / 2 - w / 2)
            : Math.round(vw / 2 - w / 2);

          machineRef.current.x = centeredX;
          machineRef.current.targetX = centeredX;
          machineRef.current.liftY = 0;
          machineRef.current.vx = 0;
          machineRef.current.vy = 0;
          machineRef.current.facing = 1;
          machineRef.current.lastInteractionAt = performance.now();

          respawnPhaseRef.current = "dropping";
          setRespawnPhase("dropping");

          // Phase 3: Finish bouncy landing (~560ms), trigger dust puff + speech bubble.
          const landTimer = setTimeout(() => {
            respawnPhaseRef.current = "none";
            setRespawnPhase("none");
            commitState("resting", performance.now());
            updatePrefs({ lastX: centeredX });
            setDustBurst((prev) => ({
              key: (prev?.key ?? 0) + 1,
              x: Math.round(centeredX + w / 2),
            }));
            if (!prefsRef.current.quietMode && !chatOpenRef.current) {
              showSpeech(
                getSmartMsgRef.current("ledge_fall", {
                  pathname: pathnameRef.current,
                  name: userNameRef.current,
                }),
                4200,
                true,
              );
            }
          }, 560);
          respawnTimersRef.current.push(landTimer);
        }, 1500);
        respawnTimersRef.current.push(dropTimer);
      }, 450);
      respawnTimersRef.current.push(waitTimer);
    },
    [clearRespawnTimers, clearSpeech, commitState, getComposerRect, showSpeech, updatePrefs],
  );

  const triggerJump = useCallback(() => {
    setEarScratchActive(false);
    setJumpActive(false);
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    // Restart CSS hop on the next animation frame without remounting the WebGL canvas.
    window.requestAnimationFrame(() => {
      setJumpActive(true);
      jumpTimerRef.current = setTimeout(() => {
        setJumpActive(false);
      }, 640);
    });
  }, []);

  const triggerEarScratch = useCallback(() => {
    setEarScratchKey((k) => k + 1);
    setEarScratchActive(false);
    if (earTimerRef.current) clearTimeout(earTimerRef.current);
    window.requestAnimationFrame(() => {
      setEarScratchActive(true);
      earTimerRef.current = setTimeout(() => {
        setEarScratchActive(false);
      }, 1500);
    });
  }, []);

  const wakeBuddy = useCallback(
    (holdRestMs = 7000) => {
      const now = performance.now();
      sleepyWarnedRef.current = false;
      machineRef.current.forceSleep = false;
      machineRef.current.lastInteractionAt = now;
      if (machineRef.current.state === "sleeping") {
        machineRef.current.stateUntil = now + holdRestMs;
        commitState("resting", now);
        triggerJump();
      }
    },
    [commitState, triggerJump],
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
      triggerJump();
      if (sayLine && !chatOpenRef.current && !prefsRef.current.quietMode) {
        showSpeech("Hehe!", 2600, false);
      }
    },
    [commitState, showSpeech, triggerJump],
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

    const applyFloorDom = (px: number) => {
      const clamped = Math.max(0, px);
      if (actorRef.current) {
        actorRef.current.style.bottom = `${clamped}px`;
      }
      if (shadowRef.current) {
        shadowRef.current.style.bottom = `${Math.max(0, clamped + 2)}px`;
      }
    };

    const syncFloor = () => {
      const px = measureFloorBottomPx(pathnameRef.current);
      applyFloorDom(px);
      if (Math.abs(px - floorBottomRef.current) >= 1) {
        floorBottomRef.current = px;
        setFloorBottomPx(px);
      }
      syncCenterOnComposer();
    };

    // Sync immediately before waiting for timeouts so the buddy never starts below the empty-state composer.
    syncFloor();
    const t1 = window.setTimeout(syncFloor, 40);
    const t2 = window.setTimeout(syncFloor, 260);
    const t3 = window.setTimeout(syncFloor, 650);
    window.addEventListener("resize", syncFloor);
    window.addEventListener("aura:composer-resize", syncFloor);

    // Observe /ai composer height AND vertical position continuously (e.g. empty -> active chat,
    // Preview Drawer open/close/resize, attachment expand/collapse) so the buddy never floats in mid-air.
    let composerObserver: ResizeObserver | null = null;
    let footerMutationObserver: MutationObserver | null = null;
    let footerEl: HTMLElement | null = null;
    let pollRaf = 0;

    const onFooterTransitionEnd = () => {
      syncFloor();
    };

    if (pathname.startsWith("/ai")) {
      const formEl =
        document.querySelector<HTMLElement>("[data-aura-composer]") ??
        document.querySelector<HTMLElement>("[data-ai-chat-shell] footer form") ??
        document.querySelector<HTMLElement>("footer form");
      footerEl =
        document.querySelector<HTMLElement>("[data-ai-chat-shell] footer") ??
        document.querySelector<HTMLElement>("footer");

      if (typeof ResizeObserver !== "undefined") {
        composerObserver = new ResizeObserver(() => {
          syncFloor();
        });
        if (formEl) composerObserver.observe(formEl);
        if (footerEl) composerObserver.observe(footerEl);
      }

      if (footerEl && typeof MutationObserver !== "undefined") {
        footerMutationObserver = new MutationObserver(() => {
          syncFloor();
        });
        footerMutationObserver.observe(footerEl, {
          attributes: true,
          attributeFilter: ["class", "style"],
        });
      }

      if (footerEl) {
        footerEl.addEventListener("transitionend", onFooterTransitionEnd);
      }

      // Frame-locked DOM sync loop so the buddy rides flush on the top border of the composer box
      // with zero lag across empty-chat, active-chat, and Preview Drawer transitions.
      const tickFloor = () => {
        if (pathnameRef.current.startsWith("/ai")) {
          const px = measureFloorBottomPx(pathnameRef.current);
          applyFloorDom(px);
          if (Math.abs(px - floorBottomRef.current) >= 1) {
            floorBottomRef.current = px;
            setFloorBottomPx(px);
            syncCenterOnComposer();
          }
          pollRaf = window.requestAnimationFrame(tickFloor);
        }
      };
      pollRaf = window.requestAnimationFrame(tickFloor);
    }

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
      if (pollRaf) window.cancelAnimationFrame(pollRaf);
      window.removeEventListener("resize", syncFloor);
      window.removeEventListener("aura:composer-resize", syncFloor);
      footerEl?.removeEventListener("transitionend", onFooterTransitionEnd);
      composerObserver?.disconnect();
      footerMutationObserver?.disconnect();
    };
  }, [pathname, mounted, syncCenterOnComposer]);

  useEffect(() => {
    getSmartMsgRef.current = getSmartBuddyMessage;
  }, [getSmartBuddyMessage]);

  useEffect(() => {
    pausedByOverlayRef.current = aiThinking || sending || speechVisible;
  }, [aiThinking, sending, speechVisible]);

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
    const onBuddyCommand = (ev: Event) => {
      const action = (ev as CustomEvent<{ action?: BuddyCommandAction }>).detail?.action;
      if (!action) return;
      const now = performance.now();
      const m = machineRef.current;

      if (prefsRef.current.hidden) {
        updatePrefs({ hidden: false });
      }
      m.forceSleep = false;
      m.lastInteractionAt = now;

      switch (action) {
        case "walk": {
          const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
          const { w } = getActorDimensions(vw, prefsRef.current.scale);
          const { minX, maxX } = getSafeBounds(vw, w);
          m.targetX = m.x - minX > maxX - m.x ? minX + 16 : maxX - 16;
          m.facing = m.targetX >= m.x ? 1 : -1;
          m.talkUntil = 0;
          commitState("standing_up", now);
          if (!prefsRef.current.quietMode && !chatOpenRef.current) {
            showSpeech("Going for a stroll!", 2600, false);
          }
          break;
        }
        case "sit":
        case "idle":
          m.talkUntil = 0;
          m.stateUntil = now + 12_000;
          commitState("sitting_down", now);
          break;
        case "wave":
          triggerHappyPet(true);
          break;
        case "jump":
          m.talkUntil = 0;
          triggerJump();
          if (!prefsRef.current.quietMode && !chatOpenRef.current) {
            showSpeech("Boing!", 1600, false);
          }
          break;
        case "sleep":
          m.talkUntil = 0;
          m.forceSleep = true;
          clearSpeech();
          commitState("sleeping", now);
          break;
        case "dizzy":
          m.talkUntil = 0;
          commitState("dizzy", now);
          if (!prefsRef.current.quietMode && !chatOpenRef.current) {
            showSpeech(pickRandom(DIZZY_LINES), DIZZY_MS, false);
          }
          break;
      }
    };
    const onComposerMenu = (e: Event) => {
      const custom = e as CustomEvent<{ open?: boolean }>;
      setComposerMenuOpen(Boolean(custom.detail?.open));
    };
    const onAiThinking = (e: Event) => {
      const custom = e as CustomEvent<{ thinking?: boolean }>;
      const active = Boolean(custom.detail?.thinking);
      const wasThinking = prevThinkingRef.current;
      prevThinkingRef.current = active;
      setAiThinking(active);
      if (active) {
        sleepyWarnedRef.current = false;
        machineRef.current.forceSleep = false;
        machineRef.current.lastInteractionAt = performance.now();
        if (machineRef.current.state === "sleeping") {
          commitState("resting");
        }
      } else if (
        wasThinking &&
        !prefsRef.current.hidden &&
        !prefsRef.current.quietMode &&
        !chatOpenRef.current &&
        !dragRef.current.active
      ) {
        showSpeech(
          getSmartMsgRef.current("reply_done", {
            pathname: pathnameRef.current,
            name: userNameRef.current,
          }),
          4200,
          true,
        );
      }
    };
    const onBuddyColorReact = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (typeof detail !== "string") return;
      if (
        !prefsRef.current.hidden &&
        !prefsRef.current.quietMode &&
        !chatOpenRef.current
      ) {
        const preset = getBuddyColorPreset(normalizeBuddyColor(detail));
        showSpeech(
          getSmartMsgRef.current("color_change", {
            pathname: pathnameRef.current,
            name: userNameRef.current,
            colorName: preset.label,
          }),
          4200,
          true,
        );
      }
    };
    const onAnyKey = () => {
      sleepyWarnedRef.current = false;
      if (machineRef.current.state === "sleeping") {
        wakeBuddy();
      } else {
        machineRef.current.lastInteractionAt = performance.now();
      }
    };
    const onBuddyWalkAction = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          action?: "walk" | "stop";
          direction?: "auto" | "left" | "right";
        }>
      ).detail;
      if (!detail?.action) return;
      const now = performance.now();
      const m = machineRef.current;

      if (prefsRef.current.hidden) {
        updatePrefs({ hidden: false });
      }
      m.forceSleep = false;
      m.lastInteractionAt = now;
      m.talkUntil = 0;

      if (detail.action === "stop") {
        m.targetX = m.x;
        m.facing = 1;
        m.stateUntil = now + 12_000;
        commitState("resting", now);
        return;
      }

      const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
      const { w } = getActorDimensions(vw, prefsRef.current.scale);
      const fallback = getSafeBounds(vw, w);
      let minWalkX = fallback.minX;
      let maxWalkX = fallback.maxX;

      if (pathnameRef.current.startsWith("/ai")) {
        const composerForm =
          document.querySelector<HTMLElement>("[data-ai-chat-shell] footer form") ??
          document.querySelector<HTMLElement>("footer form");
        if (composerForm) {
          const rect = composerForm.getBoundingClientRect();
          if (rect.width > w + 40) {
            minWalkX = Math.max(fallback.minX, Math.round(rect.left + 16));
            maxWalkX = Math.min(fallback.maxX, Math.round(rect.right - w - 16));
          }
        }
      }

      const dir = detail.direction ?? "auto";
      if (dir === "left") {
        m.targetX = minWalkX;
      } else if (dir === "right") {
        m.targetX = maxWalkX;
      } else {
        // Auto: stroll toward the opposite side so movement is always clearly visible.
        const distLeft = Math.abs(m.x - minWalkX);
        const distRight = Math.abs(maxWalkX - m.x);
        m.targetX = distLeft > distRight ? minWalkX : maxWalkX;
      }

      if (Math.abs(m.targetX - m.x) < 12) {
        m.targetX = dir === "left" ? minWalkX : dir === "right" ? maxWalkX : (m.x <= (minWalkX + maxWalkX) / 2 ? maxWalkX : minWalkX);
      }

      m.facing = m.targetX >= m.x ? 1 : -1;
      commitState("walking", now);
    };
    window.addEventListener("aura:celebrate", onCelebrate);
    window.addEventListener("aura:live-state", onLiveState);
    window.addEventListener("aura:buddy-command", onBuddyCommand);
    window.addEventListener("aura-buddy-action", onBuddyWalkAction);
    window.addEventListener("aura-buddy-color-change", onBuddyColorReact);
    window.addEventListener("aura:composer-menu", onComposerMenu);
    window.addEventListener("aura:ai-thinking", onAiThinking);
    window.addEventListener("keydown", onAnyKey, { passive: true });
    return () => {
      window.removeEventListener("aura:celebrate", onCelebrate);
      window.removeEventListener("aura:live-state", onLiveState);
      window.removeEventListener("aura:buddy-command", onBuddyCommand);
      window.removeEventListener("aura-buddy-action", onBuddyWalkAction);
      window.removeEventListener("aura-buddy-color-change", onBuddyColorReact);
      window.removeEventListener("aura:composer-menu", onComposerMenu);
      window.removeEventListener("aura:ai-thinking", onAiThinking);
      window.removeEventListener("keydown", onAnyKey);
    };
  }, [triggerHappyPet, triggerJump, wakeBuddy, commitState, clearSpeech, showSpeech, updatePrefs]);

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
      if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
      if (earTimerRef.current) clearTimeout(earTimerRef.current);
      if (idleEarTimerRef.current) clearTimeout(idleEarTimerRef.current);
      clearRespawnTimers();
      abortRef.current?.abort();
    };
  }, [clearRespawnTimers]);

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

  // First time-of-day greeting once per mount (~2.2s after landing).
  useEffect(() => {
    if (!mounted || prefs.hidden || prefs.quietMode || firstGreetShownRef.current) return;
    const greetTimer = window.setTimeout(() => {
      if (
        firstGreetShownRef.current ||
        document.hidden ||
        chatOpenRef.current ||
        dragRef.current.active ||
        pausedByOverlayRef.current
      ) {
        return;
      }
      firstGreetShownRef.current = true;
      showSpeech(
        getSmartMsgRef.current("greeting", {
          pathname: pathnameRef.current,
          name: userNameRef.current,
        }),
        5200,
        true,
      );
    }, 2200);
    return () => window.clearTimeout(greetTimer);
  }, [mounted, prefs.hidden, prefs.quietMode, showSpeech]);

  // Personalized autonomous speech driven by real Aura user data (every 30–50s).
  useEffect(() => {
    if (!mounted || prefs.hidden || prefs.quietMode) return;

    const scheduleNext = () => {
      const delay = 30_000 + Math.random() * 20_000;
      proactiveTimerRef.current = setTimeout(() => {
        const m = machineRef.current;
        if (
          !document.hidden &&
          !prefsRef.current.hidden &&
          !prefsRef.current.quietMode &&
          !chatOpenRef.current &&
          !dragRef.current.active &&
          !pausedByOverlayRef.current &&
          !speechActiveRef.current &&
          (m.state === "resting" || m.state === "walking")
        ) {
          showSpeech(
            getSmartMsgRef.current("idle", {
              pathname: pathnameRef.current,
              name: userNameRef.current,
            }),
          );
        }
        scheduleNext();
      }, delay);
    };

    scheduleNext();
    return () => {
      if (proactiveTimerRef.current) clearTimeout(proactiveTimerRef.current);
    };
  }, [mounted, prefs.hidden, prefs.quietMode, showSpeech]);

  // Cozy random ear-scratch animation during calm idle moments (every 20–30s).
  useEffect(() => {
    if (!mounted || prefs.hidden) return;

    const scheduleEarScratch = () => {
      const delay = 20_000 + Math.random() * 10_000;
      idleEarTimerRef.current = setTimeout(() => {
        const m = machineRef.current;
        if (
          !document.hidden &&
          !chatOpenRef.current &&
          !dragRef.current.active &&
          !speechActiveRef.current &&
          m.state === "resting"
        ) {
          triggerEarScratch();
        }
        scheduleEarScratch();
      }, delay);
    };

    scheduleEarScratch();
    return () => {
      if (idleEarTimerRef.current) clearTimeout(idleEarTimerRef.current);
    };
  }, [mounted, prefs.hidden, triggerEarScratch]);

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
                gltf.animations.find((c) => /walk|run|locomotion/i.test(c.name)) ??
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
          const safeBounds = getSafeBounds(window.innerWidth, w);
          const composerBounds = getComposerRect();
          const minX = composerBounds
            ? Math.round(composerBounds.left + 4)
            : safeBounds.minX;
          const maxX = composerBounds
            ? Math.max(minX, Math.round(composerBounds.right - w - 4))
            : safeBounds.maxX;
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
          const safeBounds = getSafeBounds(window.innerWidth, elW);
          const composerBounds = getComposerRect();
          // Strictly clamp autonomous patrol along the top border of the composer box on /ai
          // so the Buddy turns around cleanly at the corners instead of walking off into mid-air.
          const minX = composerBounds
            ? Math.round(composerBounds.left + 4)
            : safeBounds.minX;
          const maxX = composerBounds
            ? Math.max(minX, Math.round(composerBounds.right - elW - 4))
            : safeBounds.maxX;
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
          } else if (
            !sleepyWarnedRef.current &&
            !prefsRef.current.quietMode &&
            !chatOpenRef.current &&
            !pausedByOverlayRef.current &&
            now - m.lastInteractionAt > SLEEP_AFTER_MS - 4_800 &&
            now - m.lastInteractionAt <= SLEEP_AFTER_MS &&
            m.state !== "sleeping"
          ) {
            sleepyWarnedRef.current = true;
            showSpeech(
              getSmartMsgRef.current("sleepy", {
                pathname: pathnameRef.current,
                name: userNameRef.current,
              }),
              4200,
              false,
            );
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
                    showSpeech(
                      getSmartMsgRef.current("ledge_fall", {
                        pathname: pathnameRef.current,
                        name: userNameRef.current,
                      }),
                      DIZZY_MS,
                      true,
                    );
                  }
                } else {
                  m.peakLiftY = 0;
                  commitState("sitting_down", now);
                }
              }
            }
          } else if (m.state === "walking") {
            // Automatically pause walking while dragging, thinking, or speaking.
            if (dragRef.current.active || pausedByOverlayRef.current) {
              // Hold position cleanly until overlay clears.
            } else {
              const ramp = Math.min(1, elapsed / 260);
              const easedRamp = ramp * ramp * (3 - 2 * ramp);
              const speed = (isMobile ? 58 : 78) * easedRamp;
              const diff = m.targetX - m.x;
              if (Math.abs(diff) <= speed * dt + 1.5 && ramp >= 0.25) {
                m.x = m.targetX;
                commitState("sitting_down", now);
                updatePrefs({ lastX: Math.round(m.x) });
              } else {
                m.x += Math.sign(diff) * speed * dt;
                m.facing = diff >= 0 ? 1 : -1;
              }
            }
          } else if (!dragRef.current.active && m.liftY > 0) {
            m.liftY = damp(m.liftY, 0, 10, dt);
            if (m.liftY < 0.5) m.liftY = 0;
          }

          if (respawnPhaseRef.current === "none") {
            // Clamp X only when resting/walking normally (allow free off-bar drag!).
            if (!dragRef.current.active) {
              m.x = Math.min(Math.max(m.x, minX), maxX);
            }
          }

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
  }, [mounted, prefs.hidden, prefs.scale, commitState, computePopoverLeft, getComposerRect, showSpeech, updatePrefs]);

  // --- 2D Drag, Gravity Release, Click & Pet Handlers ---
  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    // Lock dragging while the off-bar fall/respawn sequence is active.
    if (respawnPhaseRef.current !== "none") return;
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
      const isOnAi = pathnameRef.current.startsWith("/ai");
      const { minX, maxX } = getSafeBounds(window.innerWidth, w);
      const dragMinX = isOnAi ? Math.round(-w * 0.45) : minX;
      const dragMaxX = isOnAi ? Math.round(window.innerWidth - w * 0.55) : maxX;
      const maxLift = Math.max(180, window.innerHeight * 0.62);

      machineRef.current.x = Math.min(Math.max(d.startRoamX + dx, dragMinX), dragMaxX);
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
      const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
      const { w } = getActorDimensions(vw, prefsRef.current.scale);
      const composerRect = getComposerRect();
      const buddyCenterX = machineRef.current.x + w / 2;

      // Dropped outside left or right edge of the "Ask Aura anything..." bar ->
      // fall off bottom -> wait 1s -> drop from above onto exact bar center!
      if (
        composerRect &&
        (buddyCenterX < composerRect.left || buddyCenterX > composerRect.right)
      ) {
        const fellLeft = buddyCenterX < composerRect.left;
        startOffEdgeRespawn(fellLeft);
        return;
      }

      if (machineRef.current.liftY > 10) {
        // Real gravity drop onto the top edge of the composer bar!
        machineRef.current.vx = releaseVx * 0.55;
        machineRef.current.vy = releaseVy * 0.35;
        commitState("falling", now);
        clearSpeech();
      } else {
        machineRef.current.liftY = 0;
        machineRef.current.vx = 0;
        machineRef.current.vy = 0;
        machineRef.current.peakLiftY = 0;
        triggerJump();
        commitState("sitting_down", now);
        updatePrefs({ lastX: Math.round(machineRef.current.x) });
      }
      return;
    }

    if (e.detail >= 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const tappedTop = rect.height > 0 && e.clientY - rect.top < rect.height * 0.38;
    clearSpeech();
    if (tappedTop && !chatOpenRef.current) {
      triggerEarScratch();
      return;
    }
    setPetBurstKey((k) => k + 1);
    triggerJump();
    machineRef.current.happyUntil = now + 700;
    commitState("happy", now);
    computePopoverLeft();
    const opening = !chatOpenRef.current;
    setChatOpen((open) => !open);
    if (!opening && !prefsRef.current.quietMode) {
      showSpeech(
        getSmartMsgRef.current("tap", {
          pathname: pathnameRef.current,
          name: userNameRef.current,
        }),
        4200,
        true,
      );
    }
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

  const handleSummon = () => {
    const now = performance.now();
    machineRef.current.forceSleep = false;
    machineRef.current.lastInteractionAt = now;
    machineRef.current.stateUntil = now + 7000;
    commitState("resting", now);
    updatePrefs({ hidden: false });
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

    // Instant client-side execution for navigation, buddy animations, theme, incognito, rename.
    const instant = parseInstantClientAction(trimmed);
    if (instant) {
      awaitingImagePromptRef.current = false;
      executeClientAction(instant.action, {
        pushRoute: (route) => {
          setChatOpen(false);
          router.push(route);
        },
      });
      setMessages((prev) => [
        ...prev,
        { id: makeBuddyId("u"), role: "user", content: trimmed },
        {
          id: makeBuddyId("a"),
          role: "assistant",
          content: instant.reply,
          actions: [instant.chip],
        },
      ]);
      setInput("");
      return;
    }

    // Intercept image-generation requests & follow-ups -> hand off to main Aura AI chat.
    const imageIntent = detectBuddyImagePrompt(
      trimmed,
      awaitingImagePromptRef.current,
    );
    if (imageIntent) {
      setInput("");
      if (imageIntent.kind === "ask_subject") {
        awaitingImagePromptRef.current = true;
        setMessages((prev) => [
          ...prev,
          { id: makeBuddyId("u"), role: "user", content: trimmed },
          { id: makeBuddyId("a"), role: "assistant", content: imageIntent.reply },
        ]);
        return;
      }

      awaitingImagePromptRef.current = false;
      if (imageIntent.kind === "cancel") {
        setMessages((prev) => [
          ...prev,
          { id: makeBuddyId("u"), role: "user", content: trimmed },
          { id: makeBuddyId("a"), role: "assistant", content: imageIntent.reply },
        ]);
        return;
      }

      const fullPrompt = imageIntent.prompt;
      const isOnAiRoute = pathnameRef.current.startsWith("/ai");
      setMessages((prev) => [
        ...prev,
        { id: makeBuddyId("u"), role: "user", content: trimmed },
        {
          id: makeBuddyId("a"),
          role: "assistant",
          content: "Creating that in Aura AI now!",
          actions: [
            {
              id: makeBuddyId("a"),
              label: "Image → Aura AI",
              module: "tasks",
              href: "/ai",
            },
          ],
        },
      ]);
      setChatOpen(false);

      if (isOnAiRoute) {
        window.dispatchEvent(
          new CustomEvent("aura-send-to-main-chat", {
            detail: { prompt: fullPrompt, autoSubmit: true, mode: "image" },
          }),
        );
      } else {
        try {
          window.sessionStorage.setItem(
            "aura-pending-main-chat-v1",
            JSON.stringify({ prompt: fullPrompt, autoSubmit: true, mode: "image" }),
          );
        } catch {
          // Ignore storage errors.
        }
        router.push("/ai");
      }
      return;
    }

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
    setMiniStatusLabel("Thinking...");
    setSending(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let activeLang = "auto";
      try {
        activeLang = normalizeChatLanguage(window.localStorage.getItem(CHAT_LANG_STORAGE_KEY));
      } catch {
        activeLang = "auto";
      }

      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          message: trimmed,
          history,
          buddyName,
          language: activeLang,
          clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        }),
      });

      if (!res.ok || !res.body) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `${buddyName} couldn't reply right now.`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";
      let finalSources: RagSource[] = [];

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
            const ev = JSON.parse(line) as {
              type?: string;
              phase?: string;
              text?: string;
              sources?: RagSource[];
              actions?: ExecutedActionChip[];
              actionsPerformed?: Array<{
                name?: string;
                ok?: boolean;
                action?: string;
                item?: Record<string, unknown>;
              }>;
              error?: string;
            };
            if (ev.type === "status") {
              setMiniStatusLabel(
                ev.phase === "web_search"
                  ? "Searching the web..."
                  : ev.phase === "rag"
                    ? "Checking your data..."
                    : "Thinking...",
              );
            } else if (ev.type === "actions" && Array.isArray(ev.actions)) {
              const chips = ev.actions;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, actions: chips } : m)),
              );
              router.refresh();
              window.dispatchEvent(
                new CustomEvent("aura:workspace-updated", { detail: { actions: chips } }),
              );
              if (chips.some((a) => a.celebrate)) {
                window.dispatchEvent(new CustomEvent("aura:celebrate"));
              }
              const navAction = ev.actionsPerformed?.find(
                (a) => a.ok && (a.action === "navigate_to_page" || a.name === "navigate_to_page"),
              );
              const navRoute =
                typeof navAction?.item?.route === "string" ? navAction.item.route : null;
              if (navRoute && navRoute.startsWith("/")) {
                router.push(navRoute);
              }
            } else if (ev.type === "delta" && ev.text) {
              accumulated += ev.text;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: accumulated } : m)),
              );
            } else if (ev.type === "done" && Array.isArray(ev.sources)) {
              finalSources = ev.sources;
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
            ? {
                ...m,
                content: accumulated || "I'm right here! How can I help?",
                ...(finalSources.length > 0 ? { sources: finalSources } : {}),
                streaming: false,
              }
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
          aria-label={`Summon ${buddyName}`}
          style={{ bottom: `${Math.max(floorBottomPx + 10, isAiRoute ? 104 : 16)}px` }}
          className="pointer-events-auto fixed right-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--divider)] bg-white/92 px-3 py-1.5 text-[11px] font-semibold text-ink shadow-md backdrop-blur-md transition hover:border-[var(--accent-primary)] hover:bg-white cursor-pointer"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.png" alt="" width={16} height={16} className="h-4 w-4 object-contain" />
          <span>{buddyName}</span>
        </button>
      </div>
    );
  }

  const visualAnim:
    | "idle"
    | "walking"
    | "jumping"
    | "talking"
    | "thinking"
    | "sleeping"
    | "earScratch" =
    buddyState === "sleeping"
      ? "sleeping"
      : aiThinking || sending
        ? "thinking"
        : jumpActive
          ? "jumping"
          : speechVisible || liveState === "speaking" || buddyState === "talking"
            ? "talking"
            : buddyState === "walking"
              ? "walking"
              : earScratchActive
                ? "earScratch"
                : "idle";

  const animClass =
    visualAnim === "jumping"
      ? "aura-anim-jump"
      : visualAnim === "walking"
        ? "aura-anim-walk"
        : visualAnim === "talking"
          ? "aura-anim-talk"
          : visualAnim === "thinking"
            ? "aura-anim-think"
            : visualAnim === "sleeping"
              ? "aura-anim-sleep"
              : visualAnim === "earScratch"
                ? "aura-anim-ear"
                : "";

  const ambientGlowColor =
    liveState === "listening"
      ? "rgba(34, 211, 238, 0.5)"
      : visualAnim === "thinking"
        ? "rgba(167, 139, 250, 0.44)"
        : visualAnim === "sleeping"
          ? "rgba(148, 163, 184, 0.28)"
          : buddyColorPreset.glowRgba;

  return (
    <>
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
        className={cn(
          "pointer-events-none fixed h-3.5 w-[86px] rounded-full will-change-transform md:w-[104px]",
          isAiRoute ? "transition-opacity duration-200 ease-out" : "transition-[bottom,opacity] duration-200 ease-out",
          visualAnim === "jumping" ? "aura-shadow-jump" : "",
          (composerMenuOpen && isAiRoute) || respawnPhase !== "none" ? "!opacity-0" : "",
        )}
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

      {/* Floating luminous Aura assistant panel anchored directly above the 3D Buddy */}
      {chatOpen ? (
        <aside
          role="dialog"
          aria-label="Aura assistant"
          style={
            popoverLeftPx !== null
              ? {
                  left: `${popoverLeftPx}px`,
                  width: `${POPOVER_MAX_WIDTH}px`,
                  bottom: `${floorBottomPx + 150}px`,
                }
              : { bottom: `${Math.max(floorBottomPx + 122, 132)}px` }
          }
          className={cn(
            "aura-panel-reveal pointer-events-auto fixed z-50 flex max-h-[calc(100dvh-160px)] origin-bottom flex-col overflow-hidden rounded-[26px] border shadow-[0_22px_56px_rgba(15,23,42,0.22),0_8px_32px_rgba(56,189,248,0.16)] transition-colors",
            isPanelDark
              ? "border-white/10 bg-[#13161C] text-[#E5E7EB]"
              : "border-black/[0.06] bg-white",
            popoverLeftPx === null ? "inset-x-3 mx-auto max-w-[380px]" : "",
          )}
        >
          {/* Minimalist Header: Aura gradient logo + Listening subtitle on left, single × close on right */}
          <div
            className={cn(
              "flex items-center justify-between border-b p-4 transition-colors",
              isPanelDark ? "border-white/10 bg-[#13161C]" : "border-black/[0.04] bg-white",
            )}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ring-1",
                  isPanelDark
                    ? "bg-[#1B1F27] ring-white/10"
                    : "bg-white shadow-[0_2px_8px_rgba(0,0,0,0.06)] ring-black/[0.04]",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/icon.png"
                  alt="Aura"
                  width={22}
                  height={22}
                  className="h-[22px] w-[22px] object-contain"
                />
              </span>
              <div className="min-w-0">
                <p
                  className={cn(
                    "truncate font-heading text-[15px] font-semibold leading-tight",
                    isPanelDark ? "text-[#E5E7EB]" : "text-neutral-900",
                  )}
                >
                  {buddyName}
                </p>
                <p className={cn("flex items-center gap-1.5 text-[11px] font-medium", isPanelDark ? "text-sky-400" : "text-sky-600")}>
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" aria-hidden="true" />
                  <span>
                    {voiceRecorder.recording
                      ? "Recording..."
                      : sending
                        ? "Thinking..."
                        : liveState === "speaking"
                          ? "Speaking"
                          : "Listening"}
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close Aura"
              onClick={() => setChatOpen(false)}
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition cursor-pointer",
                isPanelDark
                  ? "text-slate-400 hover:bg-[#232834] hover:text-white"
                  : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900",
              )}
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" className="h-4 w-4">
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          </div>

          {/* Chat messages stream with soft cyan glow halo & subtle floating base particles */}
          <div
            className={cn(
              "relative flex max-h-[260px] min-h-[128px] flex-1 flex-col gap-2.5 overflow-y-auto px-4 py-3",
              isPanelDark
                ? "bg-[#0F1115] bg-[radial-gradient(circle_at_bottom,rgba(56,189,248,0.08)_0%,transparent_70%)]"
                : "bg-[radial-gradient(circle_at_bottom,rgba(56,189,248,0.12)_0%,transparent_70%)]",
            )}
          >
            {/* Subtle luminous floating particles connecting toward the 3D buddy below */}
            <div aria-hidden="true" className="pointer-events-none sticky bottom-0 left-0 right-0 z-0 -mb-2 h-0 w-full">
              <span className="aura-particle absolute bottom-1 left-[18%] h-1.5 w-1.5 rounded-full bg-sky-300/70 blur-[0.5px]" />
              <span className="aura-particle absolute bottom-3 left-[46%] h-1 w-1 rounded-full bg-cyan-400/80 [animation-delay:0.8s]" />
              <span className="aura-particle absolute bottom-2 left-[74%] h-1.5 w-1.5 rounded-full bg-sky-400/65 blur-[0.5px] [animation-delay:1.5s]" />
            </div>

            {messages.length === 0 ? (
              <p
                className={cn(
                  "relative z-10 rounded-2xl border px-3.5 py-2.5 text-[12.5px] leading-relaxed",
                  isPanelDark
                    ? "border-white/10 bg-[#1B1F27] text-slate-300"
                    : "border-sky-100/80 bg-white/80 text-neutral-600 shadow-[0_2px_10px_rgba(56,189,248,0.06)]",
                )}
              >
                Hey {userName}! Ask me anything, or tap the sparkle icon below to talk live.
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={cn(
                    "relative z-10 max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-[12.5px] leading-relaxed",
                    m.role === "user"
                      ? isPanelDark
                        ? "self-end rounded-br-sm border border-white/10 bg-[#262B36] text-white"
                        : "self-end rounded-br-sm bg-neutral-900 text-white"
                      : isPanelDark
                        ? "self-start rounded-bl-sm border border-white/10 bg-[#1B1F27] text-[#E5E7EB]"
                        : "self-start rounded-bl-sm border border-black/[0.05] bg-white/90 text-neutral-800 shadow-[0_1px_4px_rgba(15,23,42,0.04)]",
                  )}
                >
                  {m.content ? (
                    renderBuddyText(m.content, m.role === "user" || isPanelDark)
                  ) : m.streaming ? (
                    <span
                      className={
                        miniStatusLabel === "Searching the web..."
                          ? cn(
                              isPanelDark ? "aura-web-search-shimmer-dark" : "aura-web-search-shimmer",
                              "inline-flex items-center gap-1 font-medium",
                            )
                          : isPanelDark
                            ? "text-slate-400"
                            : "text-neutral-500"
                      }
                    >
                      {miniStatusLabel}
                    </span>
                  ) : (
                    ""
                  )}
                  {m.actions && m.actions.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {m.actions.map((act) =>
                        /^https?:\/\//i.test(act.href) ? (
                          <a
                            key={act.id}
                            href={act.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => {
                              setChatOpen(false);
                              if (Capacitor.isNativePlatform()) {
                                e.preventDefault();
                                void openExternalUrl(act.href);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800"
                          >
                            <span aria-hidden="true">↗</span>
                            <span>{act.label}</span>
                          </a>
                        ) : (
                          <Link
                            key={act.id}
                            href={act.href}
                            onClick={() => setChatOpen(false)}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800"
                          >
                            <span aria-hidden="true">✓</span>
                            <span>{act.label}</span>
                          </Link>
                        ),
                      )}
                    </div>
                  ) : null}
                  {m.sources && m.sources.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-black/[0.06] pt-1.5">
                      <span className="text-[9px] font-semibold uppercase tracking-wider text-neutral-400">
                        Sources
                      </span>
                      {m.sources.map((src) => {
                        const isWeb =
                          src.type === "Web" || /^https?:\/\//i.test(src.href);
                        if (isWeb) {
                          const safe = normalizeExternalUrl(src.href);
                          if (!safe) return null;
                          const label = src.domain || src.title;
                          return (
                            <a
                              key={src.id}
                              href={safe}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={src.title}
                              onClick={(e) => {
                                if (Capacitor.isNativePlatform()) {
                                  e.preventDefault();
                                  void openExternalUrl(safe);
                                }
                              }}
                              className="inline-flex max-w-[165px] items-center gap-1 rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[10px] font-medium text-neutral-700 transition hover:border-sky-300 hover:text-sky-700"
                            >
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 16 16"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="h-2.5 w-2.5 shrink-0 text-sky-500"
                              >
                                <circle cx="8" cy="8" r="6" />
                                <path d="M2 8h12M8 2a8.5 8.5 0 0 1 0 12M8 2a8.5 8.5 0 0 0 0 12" />
                              </svg>
                              <span className="truncate">{label}</span>
                            </a>
                          );
                        }
                        return (
                          <Link
                            key={src.id}
                            href={src.href}
                            onClick={() => setChatOpen(false)}
                            className="inline-flex max-w-[165px] items-center gap-1 rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[10px] font-medium text-neutral-700 transition hover:border-sky-300 hover:text-sky-700"
                          >
                            <span className="truncate">{src.title}</span>
                          </Link>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ))
            )}
            <div ref={bubbleEndRef} />
          </div>

          {/* Sleek full-pill bottom composer with glowing cyan Aura indicator */}
          <div
            className={cn(
              "border-t px-3 py-2.5 transition-colors",
              isPanelDark ? "border-white/10 bg-[#13161C]" : "border-black/[0.04] bg-white",
            )}
          >
            <form
              onSubmit={sendMiniMessage}
              className={cn(
                "flex items-center gap-2 rounded-full border px-3 py-1.5 shadow-sm transition-colors",
                isPanelDark
                  ? "border-white/10 bg-[#1B1F27] focus-within:border-sky-400/50"
                  : "border-neutral-200 bg-white focus-within:border-sky-300",
              )}
            >
              {voiceRecorder.recording ? (
                <div className="flex min-h-[28px] flex-1 items-center gap-2 px-1 text-xs font-semibold text-red-500">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                  <span className="tabular-nums">
                    {Math.floor(voiceRecorder.elapsedSec / 60)}:
                    {String(voiceRecorder.elapsedSec % 60).padStart(2, "0")}
                  </span>
                  <span className={cn("text-[11px] font-normal", isPanelDark ? "text-slate-400" : "text-neutral-500")}>
                    Listening...
                  </span>
                </div>
              ) : (
                <textarea
                  rows={1}
                  value={input}
                  disabled={sending}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      if (input.trim() && !sending) {
                        e.currentTarget.form?.requestSubmit();
                      }
                    }
                  }}
                  placeholder="Ask Aura..."
                  aria-label={`Message ${buddyName}`}
                  maxLength={1000}
                  className={cn(
                    "max-h-[84px] min-h-[28px] min-w-0 flex-1 resize-none bg-transparent py-1 text-[13.5px] leading-5 outline-none disabled:opacity-60",
                    isPanelDark
                      ? "text-[#E5E7EB] placeholder:text-slate-500"
                      : "text-neutral-900 placeholder:text-neutral-400",
                  )}
                />
              )}

              {/* Compact Aura Assistant icon button (soft cyan pulse ring when active) */}
              <button
                type="button"
                onClick={() => {
                  setChatOpen(false);
                  void liveVoice.startCall();
                }}
                aria-label="Aura Assistant"
                title="Aura Assistant"
                className={cn(
                  "relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-sky-200/80 bg-sky-50 text-sky-500 transition hover:scale-105 hover:bg-sky-100 cursor-pointer",
                  liveState === "listening" || liveState === "speaking" || voiceRecorder.recording
                    ? "ring-2 ring-sky-300/60"
                    : "",
                )}
              >
                {liveState === "listening" || liveState === "speaking" || voiceRecorder.recording ? (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 animate-ping rounded-full bg-sky-300/40"
                  />
                ) : null}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="relative h-4 w-4"
                >
                  <path d="M12 3l1.9 5.3L19 10.2l-5.1 1.9L12 17.4l-1.9-5.3L5 10.2l5.1-1.9L12 3z" />
                  <path d="M19 4v3M17.5 5.5h3" />
                </svg>
              </button>

              {/* Minimalist borderless mic icon */}
              <button
                type="button"
                disabled={sending && !voiceRecorder.recording}
                onClick={() => void handleBuddyToggleMic()}
                aria-label={voiceRecorder.recording ? "Stop and send voice note" : "Record voice note"}
                className={cn(
                  "flex shrink-0 items-center justify-center rounded-full p-2 transition disabled:opacity-40 cursor-pointer",
                  voiceRecorder.recording
                    ? "animate-pulse bg-red-500 text-white"
                    : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900",
                )}
              >
                {voiceRecorder.recording ? (
                  <span className="h-2.5 w-2.5 rounded-[2px] bg-white" />
                ) : (
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <rect x="9" y="2.5" width="6" height="11" rx="3" />
                    <path d="M5 10.5a7 7 0 0 0 14 0" />
                    <path d="M12 17.5V21" />
                  </svg>
                )}
              </button>

              {/* Subtle circular send arrow (only active/shown when text is present) */}
              {!voiceRecorder.recording && input.trim() ? (
                <button
                  type="submit"
                  disabled={sending}
                  aria-label="Send message to Aura"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-white transition hover:bg-neutral-800 disabled:opacity-40 cursor-pointer"
                >
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                    <path d="M10 15.5V4.5" />
                    <path d="M5.5 9L10 4.5L14.5 9" />
                  </svg>
                </button>
              ) : null}
            </form>
          </div>
        </aside>
      ) : null}

      {/* Grounded 3D Companion Hit-Target */}
      <div
        ref={actorRef}
        style={{
          left: 0,
          bottom: `${floorBottomPx}px`,
        }}
        className={cn(
          "pointer-events-none fixed will-change-transform",
          isAiRoute ? "" : "transition-[bottom] duration-200 ease-out",
        )}
      >
        {/* Smart interactive floating speech bubble (click opens Buddy panel, hover pauses timer) */}
        {speechText && !chatOpen ? (
          <button
            type="button"
            role="status"
            aria-live="polite"
            onMouseEnter={pauseSpeechTimer}
            onMouseLeave={resumeSpeechTimer}
            onClick={(e) => {
              e.stopPropagation();
              wakeBuddy();
              clearSpeech();
              computePopoverLeft();
              setChatOpen(true);
            }}
            style={{
              transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
            }}
            className={cn(
              "pointer-events-auto absolute bottom-[calc(100%-6px)] left-1/2 z-20 flex w-max max-w-[238px] -translate-x-1/2 items-center gap-1.5 rounded-2xl border border-black/[0.07] bg-white/95 px-3 py-1.5 text-left text-[11.5px] font-medium leading-snug text-neutral-800 shadow-[0_8px_24px_rgba(15,23,42,0.1)] backdrop-blur-md transition-all duration-200 hover:border-black/15 hover:bg-white cursor-pointer",
              speechVisible
                ? "translate-y-0 scale-100 opacity-100"
                : "translate-y-1.5 scale-[0.92] opacity-0",
            )}
          >
            <span
              aria-hidden="true"
              style={{ backgroundColor: buddyColorPreset.hex }}
              className="h-1.5 w-1.5 shrink-0 rounded-full"
            />
            <span className="min-w-0">{speechText}</span>
            <span
              aria-hidden="true"
              className="absolute left-1/2 top-full -mt-1 h-2 w-2 -translate-x-1/2 rotate-45 border-r border-b border-black/[0.07] bg-white/95"
            />
          </button>
        ) : null}

        {/* Minimalist cyan 3-dot thinking bubble (• • •) */}
        {visualAnim === "thinking" && !chatOpen && !speechText ? (
          <div
            aria-label="Aura is thinking"
            className="pointer-events-none absolute bottom-[calc(100%-10px)] left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full border border-sky-200/70 bg-white/95 px-3 py-2 shadow-[0_6px_18px_rgba(56,189,248,0.16)] backdrop-blur-md"
          >
            <span className="aura-think-dot h-1.5 w-1.5 rounded-full bg-sky-400" />
            <span className="aura-think-dot h-1.5 w-1.5 rounded-full bg-sky-400 [animation-delay:0.18s]" />
            <span className="aura-think-dot h-1.5 w-1.5 rounded-full bg-sky-400 [animation-delay:0.36s]" />
            <span
              aria-hidden="true"
              className="absolute left-1/2 top-full -mt-1 h-2 w-2 -translate-x-1/2 rotate-45 border-r border-b border-sky-200/70 bg-white/95"
            />
          </div>
        ) : null}

        {/* Cozy bouncing cloud + drifting zZ micro-letters while sleeping */}
        {visualAnim === "sleeping" && !chatOpen && !speechText ? (
          <div
            aria-hidden="true"
            className="aura-cloud-bounce pointer-events-none absolute bottom-[calc(100%-10px)] left-1/2 z-20 flex flex-col items-center"
          >
            <span className="aura-buddy-zzz -mb-1 ml-6 text-[10px] font-semibold tracking-wider text-sky-400">
              zZ
            </span>
            <div className="relative flex h-7 w-12 items-center justify-center rounded-full border border-sky-100 bg-white/95 shadow-[0_6px_18px_rgba(56,189,248,0.18)]">
              <span className="text-[9px] font-semibold tracking-wider text-slate-400">
                zzz
              </span>
              <span className="absolute -left-1.5 bottom-1 h-4 w-4 rounded-full border border-sky-100 border-r-transparent bg-white/95" />
              <span className="absolute -right-1.5 bottom-1 h-4 w-4 rounded-full border border-sky-100 border-l-transparent bg-white/95" />
            </div>
          </div>
        ) : null}

        {/* Cozy ear-scratch sparkle micro-effect */}
        {earScratchActive && !chatOpen ? (
          <span
            key={earScratchKey}
            aria-hidden="true"
            className="aura-ear-sparkle pointer-events-none absolute right-2 top-3 z-20 text-sky-400 drop-shadow-xs"
          >
            <svg viewBox="0 0 16 16" fill="currentColor" className="h-4 w-4">
              <path d="M8 1l1.6 4.8L14.5 7.5 9.6 9.1 8 14 6.4 9.1 1.5 7.5l4.9-1.7L8 1z" />
            </svg>
          </span>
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

        {/* Subtle ambient mood glow behind the buddy reflecting active color & state */}
        <div
          aria-hidden="true"
          style={{
            background: `radial-gradient(circle at 50% 62%, ${ambientGlowColor} 0%, transparent 72%)`,
          }}
          className={cn(
            "pointer-events-none absolute -inset-x-3 bottom-0 top-4 rounded-full blur-xl transition-all duration-500 ease-out",
            liveState === "speaking" ? "animate-pulse opacity-100" : "opacity-85",
            composerMenuOpen && isAiRoute ? "!opacity-0" : "",
          )}
        />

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
            "relative flex h-[116px] w-[108px] touch-none select-none items-end justify-center bg-transparent p-0 outline-none transition-[opacity,transform] duration-200 ease-out focus-visible:rounded-2xl focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] md:h-[146px] md:w-[138px]",
            composerMenuOpen && isAiRoute
              ? "pointer-events-none translate-x-12 translate-y-3 opacity-20"
              : "pointer-events-auto translate-x-0 translate-y-0 opacity-100",
            buddyState === "dragging" ? "cursor-grabbing" : "cursor-grab",
          )}
        >
          <span
            className={cn(
              "pointer-events-none flex h-full w-full items-end justify-center",
              respawnPhase === "falling_left"
                ? "aura-fall-off-left"
                : respawnPhase === "falling_right"
                  ? "aura-fall-off-right"
                  : respawnPhase === "waiting"
                    ? "opacity-0"
                    : respawnPhase === "dropping"
                      ? "aura-respawn-drop"
                      : animClass,
            )}
          >
            <canvas
              ref={canvasRef}
              style={{
                filter: buddyColorPreset.filter,
                transition: "filter 200ms ease-out, opacity 500ms ease",
              }}
              className={cn(
                "block h-[116px] w-[108px] md:h-[146px] md:w-[138px]",
                modelState === "ready" ? "opacity-100" : "opacity-0",
              )}
            />
          </span>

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
    </div>
    </>
  );
}

export function AuraCompanion(props: AuraCompanionProps) {
  return (
    <AuraCompanionErrorBoundary>
      <AuraCompanionInner {...props} />
    </AuraCompanionErrorBoundary>
  );
}
