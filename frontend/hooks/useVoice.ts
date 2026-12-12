"use client";

/** Voice input (SpeechRecognition) + output (speechSynthesis) for the chat.
 *  Web Speech API only works on HTTPS or localhost, Chrome/Edge. */

import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL } from "@/lib/api";

export type VoiceLang = "hi-IN" | "te-IN" | "en-IN" | "ta-IN" | "bn-IN" | "kn-IN" | "mr-IN";

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

// Audio Saathi has already fetched, by language + text, so a repeated line or
// a pre-loaded scheme plays instantly.
const audioCache = new Map<string, Promise<Blob | null>>();

function hashText(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36) + s.length.toString(36);
}

function fetchAudioBlob(text: string, shortLang: string): Promise<Blob | null> {
  const key = `${shortLang}|${text}`;
  const hit = audioCache.get(key);
  if (hit) return hit;
  // The text's hash in the URL makes every line its own address, so no proxy or
  // CDN can ever answer one line with another line's audio.
  const p = fetch(`${API_URL}/voice/tts?h=${hashText(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, lang: shortLang }),
    cache: "no-store",
  })
    .then((r) => {
      // 204 / 503: no server voice right now (no key or out of credits) → the
      // phone's own voice speaks instead.
      if (r.status === 503 || r.status === 204) serverTtsUnavailable = true;
      return r.ok && r.status !== 204 ? r.blob() : null;
    })
    .catch(() => null);
  p.then((b) => {
    if (!b) audioCache.delete(key); // don't cache failures
  });
  audioCache.set(key, p);
  return p;
}
let serverTtsUnavailable = false;

export function useVoice(initialLang: VoiceLang = "hi-IN") {
  const [supported, setSupported] = useState(true);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [lang, setLang] = useState<VoiceLang>(initialLang);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  // Unified speech queue: each task is either a browser SpeechSynthesisUtterance
  // OR a server-side Sarvam TTS request (Promise<HTMLAudioElement>). Both flow
  // through the same lock so we never speak two things at once — the bug
  // where Telugu messages overlapped came from server-TTS bypassing the lock.
  type BrowserTask = { kind: "browser"; utterance: SpeechSynthesisUtterance };
  type ServerTask = { kind: "server"; audioPromise: Promise<HTMLAudioElement | null>; text: string; lang: VoiceLang };
  type SpeechTask = BrowserTask | ServerTask;
  const speechQueueRef = useRef<SpeechTask[]>([]);
  const isSpeakingRef = useRef(false);
  // Chrome GC bug: utterances can be collected mid-speech unless referenced.
  const currentUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  // Hands-free mode: called once everything queued has been spoken, so the
  // page can start listening again without her touching the screen.
  const onDoneSpeakingRef = useRef<(() => void) | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const serverTtsOffRef = useRef(false);
  // When the backend has Sarvam, use it for every reply: browser voices for
  // Indian languages are missing on many PCs or stay silent without an error.
  const preferServerRef = useRef(false);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  // Every stop bumps the generation. Anything still downloading or finishing
  // from an older generation is dropped, so two voices can never overlap.
  const genRef = useRef(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setSupported(false);
      return;
    }
    const rec = new Ctor();
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (event) => {
      const text = Array.from({ length: event.results.length }, (_, i) =>
        event.results[i][0].transcript
      ).join(" ");
      setTranscript(text);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;

    // Chrome loads TTS voices asynchronously — getVoices() returns [] until
    // 'voiceschanged' fires. Warm the list so the first speak() can find a
    // Telugu/Hindi voice instead of falling back to a silent default.
    if (window.speechSynthesis) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
      };
    }
  }, []);

  const startListening = useCallback(() => {
    const rec = recognitionRef.current;
    if (!rec) return;
    setTranscript("");
    rec.lang = lang;
    try {
      rec.start();
      setListening(true);
    } catch {
      /* already started */
    }
  }, [lang]);

  const stopListening = useCallback(() => {
    recognitionRef.current?.stop();
    setListening(false);
  }, []);

  const processSpeechQueue = useCallback(async () => {
    const gen = genRef.current;
    const queue = speechQueueRef.current;
    if (queue.length === 0) {
      setLoading(false);
      const wasSpeaking = isSpeakingRef.current;
      isSpeakingRef.current = false;
      currentUtteranceRef.current = null;
      setSpeaking(false);
      if (wasSpeaking) onDoneSpeakingRef.current?.();
      return;
    }
    isSpeakingRef.current = true;
    setSpeaking(true);
    const task = queue.shift()!;
    if (task.kind === "browser") {
      currentUtteranceRef.current = task.utterance;
      // Chrome bug: speechSynthesis silently pauses ~15s into a long
      // utterance and never resumes — the classic "auto-speak sometimes
      // stops working". A periodic pause/resume nudge keeps it alive.
      const keepAlive = setInterval(() => {
        if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
          window.speechSynthesis.pause();
          window.speechSynthesis.resume();
        }
      }, 10000);
      const done = () => {
        clearInterval(keepAlive);
        if (gen === genRef.current) processSpeechQueue();
      };
      task.utterance.onend = done;
      task.utterance.onerror = done;
      window.speechSynthesis.speak(task.utterance);
    } else {
      // Server TTS: audio was pre-fetched when speak() was called, so by
      // the time we get here the blob is (usually) already downloaded —
      // playback starts immediately. Guarantees no gap-then-clip.
      setLoading(true);
      const audio = await task.audioPromise;
      if (gen !== genRef.current) return; // stopped while it was downloading
      setLoading(false);
      if (!audio) {
        // No server voice (e.g. SARVAM_API_KEY not set): let the browser try
        // with its default voice rather than staying silent.
        const u = new SpeechSynthesisUtterance(task.text);
        u.lang = task.lang;
        speechQueueRef.current.unshift({ kind: "browser", utterance: u });
        processSpeechQueue();
        return;
      }
      currentAudioRef.current = audio;
      const cleanup = () => {
        if (audio.src.startsWith("blob:")) URL.revokeObjectURL(audio.src);
        if (currentAudioRef.current === audio) currentAudioRef.current = null;
        if (gen === genRef.current) processSpeechQueue();
      };
      audio.onended = cleanup;
      audio.onerror = cleanup;
      try {
        await audio.play();
      } catch {
        // Playback blocked (e.g. no tap yet): let the browser voice try instead
        // of going silent.
        const u = new SpeechSynthesisUtterance(task.text);
        u.lang = task.lang;
        speechQueueRef.current.unshift({ kind: "browser", utterance: u });
        cleanup();
      }
    }
  }, []);

  /** Stop everything currently spoken or queued (used when auto-speak is
   *  switched off, or before speaking something the user explicitly tapped). */
  const stopSpeaking = useCallback(() => {
    genRef.current += 1;
    setLoading(false);
    speechQueueRef.current = [];
    isSpeakingRef.current = false;
    currentUtteranceRef.current = null;
    setSpeaking(false);
    if (currentAudioRef.current) {
      currentAudioRef.current.onended = null;
      currentAudioRef.current.onerror = null;
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, []);

  /** Call from a tap handler: browsers only allow sound after the user has
   *  interacted, so play a silent clip and wake the speech engine now. */
  const unlockAudio = useCallback(() => {
    try {
      const a = new Audio(
        "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA="
      );
      a.play().catch(() => {});
      window.speechSynthesis?.resume();
    } catch {
      /* nothing to unlock */
    }
  }, []);

  const setPreferServer = useCallback((on: boolean) => {
    preferServerRef.current = on;
  }, []);

  /** Kick off a Sarvam TTS request immediately and return a Promise that
   *  resolves to a playback-ready Audio element. The fetch happens in
   *  parallel with any currently-playing speech, so by the time this task's
   *  turn comes up in the queue, the audio is already decoded — no more
   *  30-second Telugu delays. */
  const fetchServerAudio = useCallback(
    (text: string, effLang: VoiceLang): Promise<HTMLAudioElement | null> => {
      if (serverTtsOffRef.current || serverTtsUnavailable) return Promise.resolve(null);
      const shortLang = effLang.split("-")[0]; // 'te-IN' → 'te'
      const toAudio = (blob: Blob | null): Promise<HTMLAudioElement | null> => {
        if (!blob) return Promise.resolve(null);
        const audio = new Audio(URL.createObjectURL(blob));
        audio.preload = "auto";
        return new Promise<HTMLAudioElement>((resolve) => {
          if (audio.readyState >= 3) resolve(audio);
          else {
            audio.oncanplay = () => resolve(audio);
            setTimeout(() => resolve(audio), 500); // safety net
          }
        });
      };
      // One retry after a short wait: covers the free-tier backend waking up.
      return fetchAudioBlob(text, shortLang)
        .then((b) => (b || serverTtsUnavailable ? b : new Promise((r) => setTimeout(r, 1500)).then(() => fetchAudioBlob(text, shortLang))))
        .then((b) => {
          if (serverTtsUnavailable) serverTtsOffRef.current = true;
          return toAudio(b as Blob | null);
        });
    },
    []
  );

  /** Start downloading Saathi's voice for lines she will probably hear next
   *  (scheme names on the results screen), so tapping 🔊 plays at once. */
  const prefetch = useCallback((texts: string[], effLang?: VoiceLang) => {
    if (!preferServerRef.current || serverTtsUnavailable) return;
    const shortLang = (effLang || lang).split("-")[0];
    texts.slice(0, 24).forEach((t) => fetchAudioBlob(t, shortLang));
  }, [lang]);

  const speak = useCallback(
    (text: string, force = false) => {
      if (typeof window === "undefined" || !window.speechSynthesis) return;
      if (!autoSpeak && !force) return;
      // Choose the voice from the TEXT's script, not the setting — avoids
      // stale-language timing issues and keeps speech truly dynamic.
      const effectiveLang: VoiceLang = /[ఀ-౿]/.test(text)
        ? "te-IN"
        : /[ಀ-೿]/.test(text)
          ? "kn-IN"
          : /[ऀ-ॿ]/.test(text)
          ? (lang === "mr-IN" ? "mr-IN" : "hi-IN")
          : /[஀-௿]/.test(text)
            ? "ta-IN"
            : /[ঀ-৿]/.test(text)
              ? "bn-IN"
              : lang;
      const voices = window.speechSynthesis.getVoices();
      const langRoot = effectiveLang.split("-")[0];
      const preferred =
        voices.find((v) => v.lang === effectiveLang) ??
        voices.find((v) => v.lang.startsWith(langRoot));

      // Fallback: no matching voice on this OS (very common for te / ta / bn
      // on Windows/Mac) → route through the shared queue as a server-TTS
      // task. Fetch starts NOW so it downloads in parallel with anything
      // currently speaking.
      if ((preferServerRef.current && !serverTtsOffRef.current) || (!preferred && langRoot !== "en")) {
        speechQueueRef.current.push({
          kind: "server",
          audioPromise: fetchServerAudio(text, effectiveLang),
          text,
          lang: effectiveLang,
        });
      } else {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = effectiveLang;
        if (preferred) utterance.voice = preferred;
        speechQueueRef.current.push({ kind: "browser", utterance });
      }
      if (!isSpeakingRef.current) processSpeechQueue();
    },
    [lang, autoSpeak, processSpeechQueue, fetchServerAudio]
  );

  /** Stop whatever is playing and say this instead (for tap-to-hear buttons). */
  const speakNow = useCallback(
    (text: string) => {
      stopSpeaking();
      speak(text, true);
    },
    [stopSpeaking, speak]
  );

  return {
    supported,
    loading,
    speakNow,
    listening,
    transcript,
    setTranscript,
    lang,
    setLang,
    autoSpeak,
    setAutoSpeak,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    speaking,
    onDoneSpeakingRef,
    unlockAudio,
    setPreferServer,
    prefetch,
  };
}
