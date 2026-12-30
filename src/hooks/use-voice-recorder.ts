"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface VoiceRecorderResult {
  recording: boolean;
  elapsedSec: number;
  start: () => Promise<string | null>;
  stop: () => Promise<Blob | null>;
  cancel: () => void;
}

function pickSupportedAudioMime(): string | undefined {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) {
    return undefined;
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime));
}

function friendlyRecorderError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
      return "Microphone permission denied. Allow mic access in your browser or phone settings.";
    }
    if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
      return "No microphone found on this device.";
    }
    if (err.name === "NotReadableError" || err.name === "TrackStartError") {
      return "Microphone is already in use by another app.";
    }
    if (err.name === "SecurityError") {
      return "Microphone access requires HTTPS or localhost.";
    }
  }
  if (err instanceof Error && err.message) return err.message;
  return "Could not access the microphone.";
}

export function useVoiceRecorder(): VoiceRecorderResult {
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const resolveStopRef = useRef<((blob: Blob | null) => void) | null>(null);

  const cleanupMedia = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    recorderRef.current = null;
    setRecording(false);
    setElapsedSec(0);
  }, []);

  const start = useCallback(async (): Promise<string | null> => {
    if (typeof window === "undefined") return "Unavailable during SSR.";
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      return "Voice recording is not supported in this browser.";
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const mimeType = pickSupportedAudioMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const type = recorder.mimeType || mimeType || "audio/webm";
        const blob =
          chunksRef.current.length > 0
            ? new Blob(chunksRef.current, { type })
            : null;
        chunksRef.current = [];
        const resolve = resolveStopRef.current;
        resolveStopRef.current = null;
        cleanupMedia();
        resolve?.(blob);
      };

      recorder.start(200);
      setRecording(true);
      setElapsedSec(0);
      timerRef.current = setInterval(() => {
        setElapsedSec((prev) => prev + 1);
      }, 1000);
      return null;
    } catch (err) {
      cleanupMedia();
      return friendlyRecorderError(err);
    }
  }, [cleanupMedia]);

  const stop = useCallback((): Promise<Blob | null> => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      cleanupMedia();
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      resolveStopRef.current = resolve;
      try {
        recorder.stop();
      } catch {
        resolveStopRef.current = null;
        cleanupMedia();
        resolve(null);
      }
    });
  }, [cleanupMedia]);

  const cancel = useCallback(() => {
    resolveStopRef.current = null;
    chunksRef.current = [];
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // Ignore.
      }
    }
    cleanupMedia();
  }, [cleanupMedia]);

  useEffect(() => {
    return () => {
      cancel();
    };
  }, [cancel]);

  return { recording, elapsedSec, start, stop, cancel };
}
