import { describe, expect, it } from "vitest";
import {
  averageVoiceprints,
  cosineSimilarity,
  DEFAULT_WAKE_PHRASES,
  extractVoiceprintVector,
  formatRejectionPhrase,
  matchConfiguredWakePhrase,
  normalizeVoiceSettings,
  verifyVoiceprint,
  VOICE_SENSITIVITY_THRESHOLDS,
  VOICEPRINT_VECTOR_LENGTH,
} from "@/lib/voice-settings";

function makeSineWave(freqHz: number, sampleRate = 16000, seconds = 1.0, amp = 0.25): Float32Array {
  const len = Math.round(sampleRate * seconds);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    // Add mild harmonic richness to resemble a voiced signal.
    const t = i / sampleRate;
    out[i] =
      amp *
      (0.65 * Math.sin(2 * Math.PI * freqHz * t) +
        0.25 * Math.sin(2 * Math.PI * freqHz * 2 * t) +
        0.1 * Math.sin(2 * Math.PI * freqHz * 3 * t));
  }
  return out;
}

describe("voice settings & speaker verification", () => {
  it("normalizes defaults cleanly and rejects invalid voice names", () => {
    const s = normalizeVoiceSettings({ voiceName: "NotARealVoice", wakeEnabled: true });
    expect(s.voiceName).toBe("Aoede");
    expect(s.wakeEnabled).toBe(true);
    expect(s.wakePhrases.map((p) => p.phrase)).toEqual(["hey aura", "i feel the aura"]);
    expect(s.voiceLockEnabled).toBe(false);
    expect(s.sensitivity).toBe("balanced");
  });

  it("matches default and custom wake phrases with minor speech-to-text fuzziness", () => {
    expect(matchConfiguredWakePhrase("Hey Aura open tasks", DEFAULT_WAKE_PHRASES)).toBe("hey aura");
    expect(matchConfiguredWakePhrase("i feel the aura", DEFAULT_WAKE_PHRASES)).toBe("i feel the aura");
    expect(matchConfiguredWakePhrase("hey ora what's up", DEFAULT_WAKE_PHRASES)).toBe("hey aura");
    expect(
      matchConfiguredWakePhrase("wake up aura please", [
        { id: "c1", phrase: "wake up aura", enabled: true },
      ]),
    ).toBe("wake up aura");
    expect(
      matchConfiguredWakePhrase("hey aura", [
        { id: "c1", phrase: "hey aura", enabled: false },
      ]),
    ).toBeNull();
  });

  it("interpolates {username} and falls back to boss when unset", () => {
    const roast = formatRejectionPhrase(
      { roastModeEnabled: true, rejectionPhrases: ["Only {username} wakes me up!"] },
      "Sambhav",
    );
    expect(roast).toBe("Only Sambhav wakes me up!");

    const fallback = formatRejectionPhrase(
      { roastModeEnabled: true, rejectionPhrases: ["Nice try, not {username}."] },
      "",
    );
    expect(fallback).toBe("Nice try, not boss.");

    const polite = formatRejectionPhrase(
      { roastModeEnabled: false, rejectionPhrases: ["Ignored"] },
      "Sambhav",
    );
    expect(polite).toBe("Voice not recognized. Only Sambhav can wake Aura.");
  });

  it("extracts normalized 24-dim voiceprints and separates distinct pitches", () => {
    const owner1 = extractVoiceprintVector(makeSineWave(125), 16000);
    const owner2 = extractVoiceprintVector(makeSineWave(128), 16000);
    const intruder = extractVoiceprintVector(makeSineWave(285), 16000);

    expect(owner1).not.toBeNull();
    expect(owner2).not.toBeNull();
    expect(intruder).not.toBeNull();
    expect(owner1?.length).toBe(VOICEPRINT_VECTOR_LENGTH);

    const enrolled = averageVoiceprints([owner1!, owner2!]);
    const sameScore = cosineSimilarity(owner1!, enrolled);
    const diffScore = cosineSimilarity(intruder!, enrolled);

    expect(sameScore).toBeGreaterThan(diffScore);
    expect(verifyVoiceprint(owner1!, enrolled, "balanced").matched).toBe(true);
    expect(verifyVoiceprint(intruder!, enrolled, "balanced").matched).toBe(false);
  });

  it("maps sensitivity presets to the expected cosine similarity thresholds", () => {
    expect(VOICE_SENSITIVITY_THRESHOLDS.relaxed).toBe(0.7);
    expect(VOICE_SENSITIVITY_THRESHOLDS.balanced).toBe(0.82);
    expect(VOICE_SENSITIVITY_THRESHOLDS.strict).toBe(0.92);
  });

  it("returns null on silence so empty audio never bypasses voice lock", () => {
    expect(extractVoiceprintVector(new Float32Array(16000), 16000)).toBeNull();
  });
});
