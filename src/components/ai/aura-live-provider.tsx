"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AuraLiveCallOverlay } from "@/components/ai/aura-live-call-overlay";
import { ToastViewport } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import {
  useGeminiLiveVoice,
  type LiveCaption,
  type LiveVoiceState,
  type StartLiveCallOptions,
} from "@/lib/gemini-live-client";
import {
  AURA_WAKE_PHRASE_EVENT,
  AURA_WAKE_PHRASE_KEY,
  isSecureMicContext,
  matchWakePhrase,
  readAuraLiveEnabled,
  readWakePhraseEnabled,
  setWakePhraseEnabled as persistWakePhraseEnabled,
} from "@/lib/microphone";
import { cn } from "@/lib/utils/cn";

export interface AuraLiveContextValue {
  open: boolean;
  overlayExpanded: boolean;
  state: LiveVoiceState;
  muted: boolean;
  micLevel: number;
  error: string | null;
  permissionDenied: boolean;
  canOpenSettings: boolean;
  openAppSettings: () => void;
  captions: LiveCaption[];
  wakePhraseEnabled: boolean;
  setWakePhraseEnabled: (next: boolean) => void;
  startCall: (
    preAcquiredStream?: MediaStream,
    preAcquiredError?: unknown,
    callOptions?: StartLiveCallOptions,
  ) => Promise<void>;
  endCall: () => void;
  toggleMute: () => void;
  setOverlayExpanded: (expanded: boolean) => void;
}

const AuraLiveContext = createContext<AuraLiveContextValue | null>(null);

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function playWakeChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(990, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 400);
  } catch {
    // Ignore autoplay restrictions on subtle wake chime.
  }
}

export function AuraLiveProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { toasts, show, dismiss } = useToast();
  const [overlayExpanded, setOverlayExpanded] = useState(false);
  const [wakePhraseEnabled, setWakePhraseState] = useState(false);
  const wakeRecRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeActiveRef = useRef(false);
  const callTriggerLockRef = useRef(false);

  const endCallRef = useRef<() => void>(() => undefined);

  const liveVoice = useGeminiLiveVoice({
    onNavigate: (targetPath) => {
      // Collapse full modal into compact mini-pill when navigating away from /ai
      // so the call stays connected with zero audio interruption while user sees the target page.
      if (targetPath !== "/ai") {
        setOverlayExpanded(false);
      }
      router.push(targetPath);
    },
    onToast: (message, tone) => {
      show({ message, tone: tone ?? "neutral" });
    },
    onActionPerformed: (event) => {
      router.refresh();
      window.dispatchEvent(new CustomEvent("aura:workspace-updated", { detail: event }));
      if (event.chip?.celebrate) {
        window.dispatchEvent(new CustomEvent("aura:celebrate"));
      }
    },
    onEndCall: () => {
      endCallRef.current();
    },
  });

  const startCallWithOverlay = useCallback(
    async (
      preAcquiredStream?: MediaStream,
      preAcquiredError?: unknown,
      callOptions?: StartLiveCallOptions,
    ) => {
      setOverlayExpanded(true);
      await liveVoice.startCall(preAcquiredStream, preAcquiredError, callOptions);
    },
    [liveVoice],
  );

  const endCallAndCollapse = useCallback(() => {
    setOverlayExpanded(false);
    liveVoice.endCall();
  }, [liveVoice]);

  useEffect(() => {
    endCallRef.current = endCallAndCollapse;
  }, [endCallAndCollapse]);

  const setWakePhraseEnabled = useCallback((next: boolean) => {
    setWakePhraseState(next);
    persistWakePhraseEnabled(next);
  }, []);

  // Hydrate wake-phrase toggle & keep synced across Settings / tabs.
  useEffect(() => {
    const sync = () => setWakePhraseState(readWakePhraseEnabled());
    const initTimer = window.setTimeout(sync, 0);
    const onCustom = (e: Event) => {
      setWakePhraseState(Boolean((e as CustomEvent<boolean>).detail));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === AURA_WAKE_PHRASE_KEY) {
        setWakePhraseState(e.newValue === "true");
      }
    };
    window.addEventListener(AURA_WAKE_PHRASE_EVENT, onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearTimeout(initTimer);
      window.removeEventListener(AURA_WAKE_PHRASE_EVENT, onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  // Auto-pause wake-word listener while a live call is open; resume cleanly once the call ends.
  const isCallActive = liveVoice.open || liveVoice.state !== "idle";

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!wakePhraseEnabled || isCallActive || !readAuraLiveEnabled() || !isSecureMicContext()) {
      if (wakeRecRef.current) {
        try {
          wakeRecRef.current.onend = null;
          wakeRecRef.current.abort();
        } catch {
          // Ignore stop errors.
        }
        wakeRecRef.current = null;
      }
      wakeActiveRef.current = false;
      return;
    }

    const SpeechRecCtor = (
      window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionLike;
        webkitSpeechRecognition?: new () => SpeechRecognitionLike;
      }
    ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).webkitSpeechRecognition;

    if (!SpeechRecCtor) return;

    let cancelled = false;
    callTriggerLockRef.current = false;

    const startListener = () => {
      if (cancelled || wakeActiveRef.current) return;
      try {
        const rec = new SpeechRecCtor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = "en-IN";
        rec.onresult = (event) => {
          if (cancelled || callTriggerLockRef.current) return;
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const phrase = event.results[i]?.[0]?.transcript ?? "";
            if (matchWakePhrase(phrase)) {
              callTriggerLockRef.current = true;
              try {
                rec.onend = null;
                rec.abort();
              } catch {
                // Ignore.
              }
              wakeRecRef.current = null;
              wakeActiveRef.current = false;
              playWakeChime();
              show({ message: "Aura Live listening…", tone: "neutral" });
              void startCallWithOverlay(undefined, undefined, {
                greetingText: "Hey, I'm listening!",
              });
              return;
            }
          }
        };
        rec.onerror = (ev) => {
          if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
            cancelled = true;
            wakeActiveRef.current = false;
          }
        };
        rec.onend = () => {
          wakeActiveRef.current = false;
          if (!cancelled && !callTriggerLockRef.current) {
            window.setTimeout(startListener, 350);
          }
        };
        wakeRecRef.current = rec;
        wakeActiveRef.current = true;
        rec.start();
      } catch {
        wakeActiveRef.current = false;
      }
    };

    startListener();

    return () => {
      cancelled = true;
      wakeActiveRef.current = false;
      if (wakeRecRef.current) {
        try {
          wakeRecRef.current.onend = null;
          wakeRecRef.current.abort();
        } catch {
          // Ignore.
        }
        wakeRecRef.current = null;
      }
    };
  }, [wakePhraseEnabled, isCallActive, show, startCallWithOverlay]);

  const showMiniPill =
    liveVoice.open &&
    (!overlayExpanded || !pathname.startsWith("/ai")) &&
    liveVoice.state !== "idle";

  const miniLabel =
    liveVoice.state === "speaking"
      ? "Speaking..."
      : liveVoice.state === "thinking"
        ? "Thinking..."
        : liveVoice.state === "connecting"
          ? "Connecting..."
          : liveVoice.state === "error"
            ? "Connection issue"
            : liveVoice.muted
              ? "Muted"
              : "Listening...";

  const value: AuraLiveContextValue = {
    open: liveVoice.open,
    overlayExpanded,
    state: liveVoice.state,
    muted: liveVoice.muted,
    micLevel: liveVoice.micLevel,
    error: liveVoice.error,
    permissionDenied: liveVoice.permissionDenied,
    canOpenSettings: liveVoice.canOpenSettings,
    openAppSettings: liveVoice.openAppSettings,
    captions: liveVoice.captions,
    wakePhraseEnabled,
    setWakePhraseEnabled,
    startCall: startCallWithOverlay,
    endCall: endCallAndCollapse,
    toggleMute: liveVoice.toggleMute,
    setOverlayExpanded,
  };

  return (
    <AuraLiveContext.Provider value={value}>
      {children}

      {/* Full Aura Live modal (shown when expanded on /ai or after clicking Expand on mini-pill) */}
      <AuraLiveCallOverlay
        open={liveVoice.open && overlayExpanded}
        state={liveVoice.state}
        muted={liveVoice.muted}
        micLevel={liveVoice.micLevel}
        error={liveVoice.error}
        permissionDenied={liveVoice.permissionDenied}
        canOpenSettings={liveVoice.canOpenSettings}
        onOpenSettings={liveVoice.openAppSettings}
        captions={liveVoice.captions}
        onToggleMute={liveVoice.toggleMute}
        onEndCall={endCallAndCollapse}
        onRetry={(stream, err) => void startCallWithOverlay(stream, err)}
      />

      {/* Compact persistent floating mini-call bar when navigated away from /ai (or collapsed) */}
      {showMiniPill ? (
        <div
          role="region"
          aria-label="Active Aura Live call"
          className="pointer-events-auto fixed right-4 top-4 z-[9990] flex items-center gap-2 rounded-full border border-white/20 bg-[#1B1F27]/92 px-3 py-1.5 text-zinc-100 shadow-[0_12px_32px_rgba(0,0,0,0.35)] backdrop-blur-md"
        >
          <button
            type="button"
            onClick={() => setOverlayExpanded(true)}
            title="Expand Aura Live"
            className="inline-flex items-center gap-2 rounded-full pr-1 text-xs font-medium cursor-pointer"
          >
            <span
              className={cn(
                "h-2 w-2 shrink-0 rounded-full",
                liveVoice.state === "error"
                  ? "bg-red-500"
                  : liveVoice.state === "speaking"
                    ? "animate-pulse bg-indigo-400"
                    : liveVoice.state === "thinking"
                      ? "animate-pulse bg-amber-400"
                      : liveVoice.muted
                        ? "bg-zinc-400"
                        : "animate-pulse bg-emerald-400",
              )}
            />
            <span>{miniLabel}</span>
          </button>

          <button
            type="button"
            onClick={liveVoice.toggleMute}
            aria-label={liveVoice.muted ? "Unmute microphone" : "Mute microphone"}
            title={liveVoice.muted ? "Unmute" : "Mute"}
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-full transition cursor-pointer",
              liveVoice.muted
                ? "bg-amber-500/20 text-amber-300 hover:bg-amber-500/30"
                : "text-zinc-300 hover:bg-white/10 hover:text-white",
            )}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
              <rect x="9" y="2.5" width="6" height="11" rx="3" />
              <path d="M5 10.5a7 7 0 0 0 14 0" />
              {liveVoice.muted ? <path d="M4 4l16 16" /> : null}
            </svg>
          </button>

          <button
            type="button"
            onClick={endCallAndCollapse}
            aria-label="End Aura Live call"
            title="End call"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-white transition hover:bg-red-700 cursor-pointer"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" className="h-3.5 w-3.5">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      ) : null}

      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </AuraLiveContext.Provider>
  );
}

export function useAuraLive(): AuraLiveContextValue {
  const ctx = useContext(AuraLiveContext);
  if (!ctx) {
    throw new Error("useAuraLive must be used within AuraLiveProvider.");
  }
  return ctx;
}
