"use client";

import { useEffect, useRef, useState } from "react";
import { saveVoiceSettingsAction } from "@/lib/data/profile-actions";
import { cn } from "@/lib/utils/cn";
import {
  AURA_VOICE_PRESETS,
  averageVoiceprints,
  DEFAULT_REJECTION_PHRASES,
  DEFAULT_WAKE_PHRASES,
  extractVoiceprintVector,
  formatRejectionPhrase,
  normalizeVoiceSettings,
  speakWithSelectedVoice,
  VOICE_SENSITIVITY_THRESHOLDS,
  writeVoiceSettingsLocal,
  type AuraVoiceSettings,
  type GeminiLiveVoiceName,
  type VoiceLockSensitivity,
} from "@/lib/voice-settings";

export interface VoiceWakeWordCardProps {
  initialSettings: AuraVoiceSettings;
  displayName: string;
  onNotify: (message: string, tone?: "success" | "neutral" | "error") => void;
}

const SAMPLE_DURATION_MS = 2300;
const TOTAL_SAMPLES = 3;

export function VoiceWakeWordCard({
  initialSettings,
  displayName,
  onNotify,
}: VoiceWakeWordCardProps) {
  const [settings, setSettings] = useState<AuraVoiceSettings>(() =>
    normalizeVoiceSettings(initialSettings),
  );
  const [saving, setSaving] = useState(false);
  const [newPhrase, setNewPhrase] = useState("");
  const [newRejection, setNewRejection] = useState("");
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);

  // Voiceprint enrollment state
  const [enrolling, setEnrolling] = useState(false);
  const [sampleStep, setSampleStep] = useState(0);
  const [level, setLevel] = useState(0);
  const [enrollStatus, setEnrollStatus] = useState<string | null>(null);
  const cancelEnrollRef = useRef(false);

  const ownerLabel = displayName.trim() || "boss";

  // Keep localStorage mirror synced on mount so live voice client has the latest server prefs.
  useEffect(() => {
    writeVoiceSettingsLocal(normalizeVoiceSettings(initialSettings));
  }, [initialSettings]);

  useEffect(() => {
    return () => {
      cancelEnrollRef.current = true;
    };
  }, []);

  const persist = async (next: AuraVoiceSettings, successToast?: string) => {
    const clean = normalizeVoiceSettings(next);
    setSettings(clean);
    writeVoiceSettingsLocal(clean);
    setSaving(true);
    try {
      const res = await saveVoiceSettingsAction(clean);
      if (!res.ok) {
        onNotify(res.error, "error");
      } else if (successToast) {
        onNotify(successToast, "success");
      }
    } catch {
      onNotify("Saved locally — could not sync to cloud yet.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleSelectVoice = (voiceName: GeminiLiveVoiceName) => {
    void persist({ ...settings, voiceName }, `Voice set to ${voiceName}.`);
  };

  const handlePreviewVoice = (voiceName: GeminiLiveVoiceName) => {
    const preset = AURA_VOICE_PRESETS.find((v) => v.id === voiceName) ?? AURA_VOICE_PRESETS[0]!;
    setPreviewingVoice(voiceName);
    const ok = speakWithSelectedVoice(preset.sampleLine, voiceName, {
      onEnd: () => setPreviewingVoice(null),
      onError: () => setPreviewingVoice(null),
    });
    if (!ok) {
      setPreviewingVoice(null);
      onNotify("Speech preview is unavailable in this browser.", "error");
    }
  };

  const handleAddPhrase = () => {
    const clean = newPhrase.trim().toLowerCase().replace(/\s+/g, " ");
    if (!clean) return;
    if (settings.wakePhrases.some((p) => p.phrase === clean)) {
      onNotify("That wake phrase is already in your list.", "neutral");
      return;
    }
    setNewPhrase("");
    void persist(
      {
        ...settings,
        wakePhrases: [
          ...settings.wakePhrases,
          { id: `wp-${Date.now().toString(36)}`, phrase: clean, enabled: true },
        ],
      },
      `Added wake phrase "${clean}".`,
    );
  };

  const handleTogglePhrase = (id: string) => {
    const next = settings.wakePhrases.map((p) =>
      p.id === id ? { ...p, enabled: !p.enabled } : p,
    );
    void persist({ ...settings, wakePhrases: next });
  };

  const handleRemovePhrase = (id: string) => {
    const remaining = settings.wakePhrases.filter((p) => p.id !== id);
    const next = remaining.length > 0 ? remaining : DEFAULT_WAKE_PHRASES.map((p) => ({ ...p }));
    void persist({ ...settings, wakePhrases: next });
  };

  const handleAddRejection = () => {
    const clean = newRejection.trim().slice(0, 160);
    if (!clean) return;
    setNewRejection("");
    void persist(
      {
        ...settings,
        rejectionPhrases: [...settings.rejectionPhrases, clean],
      },
      "Added rejection phrase.",
    );
  };

  const handleRemoveRejection = (idx: number) => {
    const next = settings.rejectionPhrases.filter((_, i) => i !== idx);
    void persist({
      ...settings,
      rejectionPhrases: next.length > 0 ? next : [...DEFAULT_REJECTION_PHRASES],
    });
  };

  const handleTestRejection = () => {
    const line = formatRejectionPhrase(settings, ownerLabel);
    speakWithSelectedVoice(line, settings.voiceName);
    onNotify(line, "neutral");
  };

  const recordSingleSample = async (promptLabel: string): Promise<number[] | null> => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx || !navigator.mediaDevices?.getUserMedia) {
      throw new Error("Microphone recording is unavailable in this browser.");
    }

    setEnrollStatus(promptLabel);
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);

    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(1024, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    const chunks: Float32Array[] = [];
    processor.onaudioprocess = (ev) => {
      const data = ev.inputBuffer.getChannelData(0);
      const copy = new Float32Array(data.length);
      copy.set(data);
      chunks.push(copy);

      let sumSq = 0;
      for (let i = 0; i < data.length; i += 1) {
        sumSq += (data[i] ?? 0) ** 2;
      }
      setLevel(Math.min(1, Math.sqrt(sumSq / Math.max(1, data.length)) * 6.5));
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);

    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, SAMPLE_DURATION_MS);
    });

    processor.disconnect();
    source.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    const sampleRate = ctx.sampleRate;
    await ctx.close().catch(() => undefined);
    setLevel(0);

    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    return extractVoiceprintVector(merged, sampleRate);
  };

  const handleEnrollVoiceprint = async () => {
    if (enrolling) return;
    cancelEnrollRef.current = false;
    setEnrolling(true);
    setSampleStep(0);

    const prompts = [
      'Sample 1/3: Say "Hey Aura" clearly now…',
      'Sample 2/3: Say "I feel the Aura" clearly now…',
      'Sample 3/3: Say "Hey Aura" one more time…',
    ];

    try {
      const vectors: number[][] = [];
      for (let i = 0; i < TOTAL_SAMPLES; i += 1) {
        if (cancelEnrollRef.current) return;
        setSampleStep(i + 1);
        const vec = await recordSingleSample(prompts[i]!);
        if (!vec) {
          throw new Error("Audio was too quiet. Move closer to the mic and try again.");
        }
        vectors.push(vec);
        if (i < TOTAL_SAMPLES - 1) {
          setEnrollStatus("Got it! Next sample starting…");
          await new Promise<void>((resolve) => window.setTimeout(resolve, 650));
        }
      }

      const avg = averageVoiceprints(vectors);
      setEnrollStatus("Voiceprint saved — Owner Voice Lock is active.");
      await persist(
        {
          ...settings,
          ownerVoiceprint: avg,
          voiceprintSampleCount: vectors.length,
          voiceLockEnabled: true,
        },
        "Owner voiceprint enrolled!",
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not record voiceprint.";
      setEnrollStatus(msg);
      onNotify(msg, "error");
    } finally {
      setEnrolling(false);
      setSampleStep(0);
      setLevel(0);
    }
  };

  const handleClearVoiceprint = () => {
    setEnrollStatus(null);
    void persist(
      {
        ...settings,
        ownerVoiceprint: null,
        voiceprintSampleCount: 0,
        voiceLockEnabled: false,
      },
      "Voiceprint cleared.",
    );
  };

  const sensitivityOrder: VoiceLockSensitivity[] = ["relaxed", "balanced", "strict"];
  const sensitivityIdx = Math.max(0, sensitivityOrder.indexOf(settings.sensitivity));

  return (
    <div className="flex flex-col gap-5 rounded-[24px] border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 shadow-[var(--shadow-1)] backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-heading text-xl font-medium text-ink">
            Voice &amp; Wake Word
          </h2>
          <p className="text-xs text-muted">
            Pick Aura&apos;s voice, customize wake phrases, and lock activation to your own voiceprint.
          </p>
        </div>
        {saving ? (
          <span className="rounded-full bg-paper px-2.5 py-1 text-[10.5px] font-medium text-muted">
            Saving…
          </span>
        ) : null}
      </div>

      {/* 1. Assistant Voice Picker */}
      <div className="flex flex-col gap-2.5">
        <p className="text-xs font-semibold text-ink">Assistant Voice</p>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {AURA_VOICE_PRESETS.map((preset) => {
            const active = settings.voiceName === preset.id;
            const previewing = previewingVoice === preset.id;
            return (
              <div
                key={preset.id}
                className={cn(
                  "flex flex-col gap-2 rounded-2xl border p-3 transition",
                  active
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]/5 shadow-xs"
                    : "border-divider/70 bg-paper/55 hover:border-divider",
                )}
              >
                <button
                  type="button"
                  onClick={() => handleSelectVoice(preset.id)}
                  className="flex flex-col items-start text-left cursor-pointer"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{preset.label}</span>
                    {active ? (
                      <span className="rounded-full bg-[var(--accent-primary)] px-2 py-0.5 text-[10px] font-semibold text-white">
                        Active
                      </span>
                    ) : null}
                  </div>
                  <span className="mt-0.5 text-[11px] text-muted">{preset.tone}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePreviewVoice(preset.id)}
                  className="inline-flex w-fit items-center gap-1.5 rounded-full border border-divider bg-surface px-2.5 py-1 text-[11px] font-medium text-ink transition hover:bg-paper cursor-pointer"
                >
                  <span>{previewing ? "Playing…" : "Preview Voice ▶"}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Wake Phrases & Master Toggle */}
      <div className="flex flex-col gap-3 rounded-2xl border border-divider/60 bg-paper/55 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink">Enable Wake Word</p>
            <p className="mt-0.5 text-[11px] text-muted">
              Listen hands-free while Aura is open for any enabled wake phrase below.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.wakeEnabled}
            aria-label="Enable Wake Word"
            onClick={() =>
              void persist(
                { ...settings, wakeEnabled: !settings.wakeEnabled },
                !settings.wakeEnabled
                  ? "Wake word listener enabled."
                  : "Wake word listener turned off.",
              )
            }
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer",
              settings.wakeEnabled ? "bg-[var(--accent-primary)]" : "bg-divider",
            )}
          >
            <span
              className={cn(
                "inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform",
                settings.wakeEnabled ? "translate-x-5.5" : "translate-x-1",
              )}
            />
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {settings.wakePhrases.map((item) => (
            <div
              key={item.id}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition",
                item.enabled
                  ? "border-[var(--accent-primary)]/40 bg-surface text-ink"
                  : "border-divider/60 bg-paper text-muted line-through",
              )}
            >
              <button
                type="button"
                onClick={() => handleTogglePhrase(item.id)}
                className="font-medium cursor-pointer"
                title={item.enabled ? "Disable phrase" : "Enable phrase"}
              >
                &ldquo;{item.phrase}&rdquo;
              </button>
              {settings.wakePhrases.length > 1 ? (
                <button
                  type="button"
                  aria-label={`Remove wake phrase ${item.phrase}`}
                  onClick={() => handleRemovePhrase(item.id)}
                  className="text-muted hover:text-danger cursor-pointer"
                >
                  ×
                </button>
              ) : null}
            </div>
          ))}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={newPhrase}
            onChange={(e) => setNewPhrase(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddPhrase();
              }
            }}
            placeholder='Add custom phrase (e.g. "wake up aura")'
            className="h-9 min-w-0 flex-1 rounded-xl border border-divider bg-surface px-3 text-xs text-ink outline-none focus:border-[var(--accent-primary)]"
          />
          <button
            type="button"
            onClick={handleAddPhrase}
            className="h-9 shrink-0 rounded-xl bg-ink px-3.5 text-xs font-medium text-surface transition hover:opacity-90 cursor-pointer"
          >
            Add
          </button>
        </div>
      </div>

      {/* 3. Owner Voice Lock (Speaker Verification) */}
      <div className="flex flex-col gap-3 rounded-2xl border border-divider/60 bg-paper/55 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink">
              Owner Voice Lock (Speaker Verification)
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              {settings.ownerVoiceprint
                ? `Voiceprint enrolled (${settings.voiceprintSampleCount} samples). Only your voice unlocks Aura Live.`
                : "Record 3 short samples so Aura only responds to your voice."}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            disabled={!settings.ownerVoiceprint}
            aria-checked={settings.voiceLockEnabled}
            aria-label="Enable Owner Voice Lock"
            onClick={() =>
              void persist({ ...settings, voiceLockEnabled: !settings.voiceLockEnabled })
            }
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-45 cursor-pointer",
              settings.voiceLockEnabled ? "bg-[var(--accent-primary)]" : "bg-divider",
            )}
          >
            <span
              className={cn(
                "inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform",
                settings.voiceLockEnabled ? "translate-x-5.5" : "translate-x-1",
              )}
            />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={enrolling}
            onClick={() => void handleEnrollVoiceprint()}
            className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--accent-primary)] px-4 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-60 cursor-pointer"
          >
            <span>
              {enrolling
                ? `Recording ${sampleStep}/${TOTAL_SAMPLES}…`
                : settings.ownerVoiceprint
                  ? "Re-record My Voiceprint"
                  : "Record My Voiceprint"}
            </span>
          </button>
          {settings.ownerVoiceprint ? (
            <button
              type="button"
              onClick={handleClearVoiceprint}
              className="h-9 rounded-full border border-divider bg-surface px-3.5 text-xs font-medium text-muted transition hover:text-danger cursor-pointer"
            >
              Clear Voiceprint
            </button>
          ) : null}
        </div>

        {enrolling ? (
          <div className="h-2 w-full overflow-hidden rounded-full bg-divider/60">
            <div
              style={{ width: `${Math.max(6, Math.round(level * 100))}%` }}
              className="h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-75"
            />
          </div>
        ) : null}

        {enrollStatus ? (
          <p className="text-[11px] font-medium text-ink/80">{enrollStatus}</p>
        ) : null}

        <div className="flex flex-col gap-1.5 pt-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-ink">Verification Sensitivity</span>
            <span className="capitalize text-muted">
              {settings.sensitivity} ({Math.round(VOICE_SENSITIVITY_THRESHOLDS[settings.sensitivity] * 100)}% match)
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={2}
            step={1}
            value={sensitivityIdx}
            aria-label="Voice lock sensitivity"
            onChange={(e) => {
              const next = sensitivityOrder[Number(e.target.value)] ?? "balanced";
              void persist({ ...settings, sensitivity: next });
            }}
            className="w-full accent-[var(--accent-primary)] cursor-pointer"
          />
          <div className="flex justify-between text-[10px] text-muted">
            <span>Relaxed</span>
            <span>Balanced</span>
            <span>Strict</span>
          </div>
        </div>
      </div>

      {/* 4. Unauthorized Voice Response */}
      <div className="flex flex-col gap-3 rounded-2xl border border-divider/60 bg-paper/55 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-ink">Roast / Sassy Mode</p>
            <p className="mt-0.5 text-[11px] text-muted">
              Speak a custom line using <code className="rounded bg-surface px-1">{"{username}"}</code> (resolves to <strong>{ownerLabel}</strong>) when an unrecognized voice tries to wake Aura.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.roastModeEnabled}
            aria-label="Roast or Sassy Mode"
            onClick={() =>
              void persist({ ...settings, roastModeEnabled: !settings.roastModeEnabled })
            }
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer",
              settings.roastModeEnabled ? "bg-[var(--accent-primary)]" : "bg-divider",
            )}
          >
            <span
              className={cn(
                "inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform",
                settings.roastModeEnabled ? "translate-x-5.5" : "translate-x-1",
              )}
            />
          </button>
        </div>

        <ul className="flex flex-col gap-1.5">
          {settings.rejectionPhrases.map((phrase, idx) => (
            <li
              key={`${idx}-${phrase.slice(0, 12)}`}
              className="flex items-center justify-between gap-2 rounded-xl border border-divider/60 bg-surface px-3 py-2 text-xs text-ink"
            >
              <span className="min-w-0 flex-1 break-words">
                {phrase.replace(/\{username\}/gi, ownerLabel)}
              </span>
              {settings.rejectionPhrases.length > 1 ? (
                <button
                  type="button"
                  aria-label="Remove rejection phrase"
                  onClick={() => handleRemoveRejection(idx)}
                  className="shrink-0 text-muted hover:text-danger cursor-pointer"
                >
                  ×
                </button>
              ) : null}
            </li>
          ))}
        </ul>

        <div className="flex gap-2">
          <input
            type="text"
            value={newRejection}
            onChange={(e) => setNewRejection(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddRejection();
              }
            }}
            placeholder='Add phrase, e.g. "Step back, only {username} wakes me up."'
            className="h-9 min-w-0 flex-1 rounded-xl border border-divider bg-surface px-3 text-xs text-ink outline-none focus:border-[var(--accent-primary)]"
          />
          <button
            type="button"
            onClick={handleAddRejection}
            className="h-9 shrink-0 rounded-xl bg-ink px-3.5 text-xs font-medium text-surface transition hover:opacity-90 cursor-pointer"
          >
            Add
          </button>
          <button
            type="button"
            onClick={handleTestRejection}
            className="h-9 shrink-0 rounded-xl border border-divider bg-surface px-3 text-xs font-medium text-ink transition hover:bg-paper cursor-pointer"
          >
            Test
          </button>
        </div>
      </div>
    </div>
  );
}
