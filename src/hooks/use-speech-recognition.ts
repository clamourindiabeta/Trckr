"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionInstanceLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function friendlySpeechError(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission denied. Allow microphone access in your browser or app settings.";
    case "no-speech":
      return "No speech detected. Tap the mic and try speaking again.";
    case "audio-capture":
      return "No microphone was found on this device.";
    case "network":
      return "Voice recognition needs an internet connection.";
    default:
      return "Could not capture speech right now. Please try again.";
  }
}

export interface UseSpeechRecognitionOptions {
  onTranscript: (text: string, isFinal: boolean) => void;
  onError?: (message: string) => void;
  lang?: string;
}

/**
 * Lightweight browser & mobile Web Speech API hook (`SpeechRecognition` / `webkitSpeechRecognition`).
 * Uses `interimResults = true` and `continuous = false` so live speech streams into the composer.
 */
export function useSpeechRecognition({
  onTranscript,
  onError,
  lang = "en-US",
}: UseSpeechRecognitionOptions) {
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
    onErrorRef.current = onError;
  }, [onTranscript, onError]);

  const stop = useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.stop();
      } catch {
        try {
          rec.abort();
        } catch {
          // Ignore teardown errors.
        }
      }
    }
    setListening(false);
  }, []);

  const start = useCallback((): string | null => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      const msg = "Voice typing isn't supported on this browser. Try Chrome, Edge, or Safari.";
      onErrorRef.current?.(msg);
      return msg;
    }

    stop();

    try {
      const rec = new Ctor();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = lang;

      rec.onresult = (event) => {
        let finalChunk = "";
        let interimChunk = "";
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result?.[0]?.transcript ?? "";
          if (result?.isFinal) {
            finalChunk += text;
          } else {
            interimChunk += text;
          }
        }
        const combined = `${finalChunk}${interimChunk}`.trim();
        if (combined) {
          onTranscriptRef.current(combined, interimChunk.length === 0 && finalChunk.length > 0);
        }
      };

      rec.onerror = (event) => {
        if (event.error === "aborted") {
          setListening(false);
          return;
        }
        const msg = friendlySpeechError(event.error);
        onErrorRef.current?.(msg);
        setListening(false);
        recognitionRef.current = null;
      };

      rec.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = rec;
      setListening(true);
      rec.start();
      return null;
    } catch {
      const msg = "Unable to start voice typing. Check microphone permissions and try again.";
      onErrorRef.current?.(msg);
      setListening(false);
      recognitionRef.current = null;
      return msg;
    }
  }, [lang, stop]);

  const toggle = useCallback((): boolean => {
    if (listening) {
      stop();
      return false;
    }
    return start() === null;
  }, [listening, start, stop]);

  useEffect(() => {
    return () => {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        try {
          rec.abort();
        } catch {
          // Ignore unmount abort errors.
        }
      }
    };
  }, []);

  return {
    listening,
    supported: typeof window !== "undefined" ? Boolean(getSpeechRecognitionCtor()) : true,
    start,
    stop,
    toggle,
  };
}
