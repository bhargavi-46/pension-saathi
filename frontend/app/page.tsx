"use client";

/**
 * Pension Saathi — voice-first home.
 *
 * One big mic. She tells her story in one go, Saathi answers out loud and
 * asks short follow-ups only for what is missing, then tells her what she is
 * owed. In hands-free mode Saathi starts listening again as soon as it has
 * finished speaking, so the whole flow works without touching the screen.
 */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useVoice, type VoiceLang } from "@/hooks/useVoice";
import { API_URL, ONE_TIME_SCHEME_IDS } from "@/lib/api";

type Lang = "hi" | "te" | "en" | "ta" | "kn" | "mr";

const LANGS: { code: Lang; voice: VoiceLang; label: string; sub: string; needsKey?: boolean }[] = [
  { code: "hi", voice: "hi-IN", label: "हिन्दी", sub: "Hindi / Hinglish" },
  { code: "te", voice: "te-IN", label: "తెలుగు", sub: "Telugu" },
  { code: "en", voice: "en-IN", label: "English", sub: "English" },
  { code: "ta", voice: "ta-IN", label: "தமிழ்", sub: "Tamil", needsKey: true },
  { code: "kn", voice: "kn-IN", label: "ಕನ್ನಡ", sub: "Kannada", needsKey: true },
  { code: "mr", voice: "mr-IN", label: "मराठी", sub: "Marathi", needsKey: true },
];

const UI: Record<"hi" | "te" | "en", Record<string, string>> = {
  hi: {
    tap: "बोलने के लिए दबाइए", listening: "सुन रही हूँ… बोलिए", speaking: "साथी बोल रही है", thinking: "सोच रही हूँ…",
    papers: "कागज़ जाँचें", packet: "मेरा पैकेट", replay: "फिर से सुनें", samples: "नमूना कहानी सुनें",
    type: "लिखकर बताएँ", helper: "किसी की मदद कर रहे हैं", self: "अपने लिए", total: "कुल हक़",
    handsFree: "बिना हाथ लगाए बातचीत", heard: "आपने कहा", owed: "आपका हक़",
    listen: "सुनें", oneTime: "एक बार", perYear: "हर साल", schemeSays: "{name}: {amount}, {when}।",
  },
  te: {
    tap: "మాట్లాడటానికి నొక్కండి", listening: "వింటున్నాను… చెప్పండి", speaking: "సాథీ మాట్లాడుతోంది", thinking: "ఆలోచిస్తున్నాను…",
    papers: "కాగితాలు చూడండి", packet: "నా ప్యాకెట్", replay: "మళ్ళీ వినండి", samples: "నమూనా కథ వినండి",
    type: "రాసి చెప్పండి", helper: "ఇంకొకరికి సహాయం", self: "నా కోసం", total: "మొత్తం హక్కు",
    handsFree: "చేతులు వాడకుండా మాట్లాడండి", heard: "మీరు చెప్పింది", owed: "మీ హక్కు",
    listen: "వినండి", oneTime: "ఒకసారి", perYear: "ప్రతి సంవత్సరం", schemeSays: "{name}: {amount}, {when}.",
  },
  en: {
    tap: "Tap to speak", listening: "Listening… please speak", speaking: "Saathi is speaking", thinking: "Thinking…",
    papers: "Check my papers", packet: "My claim packet", replay: "Hear again", samples: "Try a sample story",
    type: "Type instead", helper: "Helping someone", self: "For myself", total: "Total owed",
    handsFree: "Hands-free conversation", heard: "You said", owed: "What you are owed",
    listen: "Listen", oneTime: "one-time", perYear: "per year", schemeSays: "{name}: {amount}, {when}.",
  },
};

// Realistic one-breath stories so the flow can be demoed without a mic.
const SAMPLES: { lang: Lang; title: string; text: string }[] = [
  {
    lang: "hi",
    title: "Sunita · Bihar · Hinglish",
    text: "Mera naam Sunita hai. Mere pati Ramesh building mein mazdoor the, pichle mahine guzar gaye. Main Bihar ke Gaya zile mein rehti hoon, meri umar 38 saal hai, do bachche hain. Sasural walon ne death certificate rakh liya, mere paas sirf aadhaar hai.",
  },
  {
    lang: "te",
    title: "పద్మ · తెలంగాణ · Telugu",
    text: "నా పేరు పద్మ. నా భర్త రైతు, గత నెల చనిపోయారు. మాది తెలంగాణ. నా వయస్సు 42 ఏళ్ళు, ఇద్దరు పిల్లలు ఉన్నారు.",
  },
  {
    lang: "en",
    title: "Lakshmi · Karnataka · English",
    text: "My name is Lakshmi. My husband was a driver and he died last year. I live in Karnataka, I am 45 years old and I have no children.",
  },
  {
    lang: "hi",
    title: "गीता · उत्तर प्रदेश · हिन्दी",
    text: "मेरा नाम गीता है। मेरे पति किसान थे, दो साल पहले गुज़र गए। मैं उत्तर प्रदेश में रहती हूँ, मेरी उम्र 52 साल है, तीन बच्चे हैं। राशन कार्ड में मेरा नाम अलग है।",
  },
];

const DOCS: { id: string; icon: string; en: string; hi: string; te: string }[] = [
  { id: "death_certificate", icon: "📜", en: "Death certificate", hi: "मृत्यु प्रमाण पत्र", te: "మరణ ధృవీకరణ పత్రం" },
  { id: "aadhaar", icon: "🪪", en: "Aadhaar", hi: "आधार", te: "ఆధార్" },
  { id: "bank_passbook", icon: "🏦", en: "Bank passbook", hi: "पासबुक", te: "పాస్‌బుక్" },
  { id: "ration_card", icon: "🍚", en: "Ration card", hi: "राशन कार्ड", te: "రేషన్ కార్డు" },
];

interface Claim {
  scheme_id: string;
  scheme_name: string | null;
  estimated_annual_value: number;
  reasoning: string | null;
}

interface Profile {
  name?: string | null;
  state?: string | null;
  district?: string | null;
  age?: number | null;
  children_count?: number | null;
  husband_occupation?: string | null;
  husband_name?: string | null;
  docs_have?: string[];
  docs_missing?: string[];
  in_laws_holding_docs?: boolean;
}

interface TurnResult {
  widow_id: string;
  reply: string;
  stage: "story" | "results";
  profile: Profile | null;
  action: "open_packet" | "open_papers" | null;
  claims?: Claim[];
  total?: number;
}

const inr = (n: number) => "₹" + n.toLocaleString("en-IN");

function schemeTitle(full: string | null, lang: Lang): string {
  const [local, english] = (full || "").split(" / ");
  if (!english) return local;
  if (lang === "hi" && /[ऀ-ॿ]/.test(local)) return local;
  if (lang === "te" && /[ఀ-౿]/.test(local)) return local;
  return english;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error((await r.text()).slice(0, 200));
  return r.json();
}

export default function VoiceHome() {
  const voice = useVoice("hi-IN");
  const [lang, setLang] = useState<Lang | null>(null);
  const [widowId, setWidowId] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [heard, setHeard] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [total, setTotal] = useState(0);
  const [thinking, setThinking] = useState(false);
  const [handsFree, setHandsFree] = useState(true);
  const [helper, setHelper] = useState(false);
  const [typed, setTyped] = useState("");
  const [showType, setShowType] = useState(false);
  const [showSamples, setShowSamples] = useState(false);
  const [showPapers, setShowPapers] = useState(false);
  const [declaration, setDeclaration] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [serverStt, setServerStt] = useState(false);
  // Tamil, Kannada and Marathi replies need an AI key on the backend; only
  // say so when the backend reports it has none.
  const [aiOn, setAiOn] = useState<boolean | null>(null);
  const [recording, setRecording] = useState(false);

  const t = UI[(lang && lang in UI ? lang : "en") as "hi" | "te" | "en"];
  const wasListening = useRef(false);
  const emptyTries = useRef(0);
  const sendingRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingDoc = useRef<string>("aadhaar");

  useEffect(() => {
    fetch(`${API_URL}/voice/capabilities`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        if (!c) return;
        setServerStt(!!c.server_stt);
        setAiOn(!!c.ai_extraction);
        voice.setPreferServer(!!c.server_tts);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Speak a reply; in hands-free mode, listen again when Saathi finishes. */
  const say = useCallback(
    (text: string) => {
      // Close the mic while Saathi talks, or it would hear her own voice from
      // the speakers. Hands-free mode reopens it once she has finished.
      if (voice.listening) {
        voice.setTranscript("");
        voice.stopListening();
      }
      emptyTries.current = 0;
      setReply(text);
      voice.speak(text, true);
    },
    [voice]
  );

  const [speakingScheme, setSpeakingScheme] = useState<string | null>(null);
  useEffect(() => {
    if (!voice.speaking) setSpeakingScheme(null);
  }, [voice.speaking]);

  /** Read one scheme aloud. Tapping the same scheme again stops it. */
  const speakScheme = (c: Claim) => {
    voice.unlockAudio();
    if (voice.listening) {
      voice.setTranscript("");
      voice.stopListening();
    }
    voice.stopSpeaking();
    if (speakingScheme === c.scheme_id) {
      setSpeakingScheme(null);
      return;
    }
    const tt = UI[(lang && lang in UI ? lang : "en") as "hi" | "te" | "en"];
    const text = tt.schemeSays
      .replace("{name}", schemeTitle(c.scheme_name, (lang || "en") as Lang))
      .replace("{amount}", inr(c.estimated_annual_value))
      .replace("{when}", ONE_TIME_SCHEME_IDS.has(c.scheme_id) ? tt.oneTime : tt.perYear);
    setSpeakingScheme(c.scheme_id);
    // A tapped scheme should not reopen the mic when it finishes.
    emptyTries.current = 2;
    voice.speak(text, true);
  };

  const listen = useCallback(() => {
    if (!voice.supported) return;
    voice.stopSpeaking();
    voice.setTranscript("");
    voice.startListening();
  }, [voice]);

  // Hands-free: once everything has been spoken, open the mic again.
  useEffect(() => {
    voice.onDoneSpeakingRef.current = () => {
      if (handsFree && voice.supported && !sendingRef.current && emptyTries.current < 2) {
        setTimeout(() => voice.startListening(), 350);
      }
    };
  }, [handsFree, voice]);

  const applyTurn = useCallback(
    (r: TurnResult) => {
      setWidowId(r.widow_id);
      if (r.profile) setProfile(r.profile);
      if (r.claims) {
        setClaims(r.claims);
        setTotal(r.total ?? 0);
        // Start preparing her packet (translation) in the background now, so
        // it opens instantly when she asks for it.
        if (r.claims.length) fetch(`${API_URL}/widow/${r.widow_id}/packet`).catch(() => {});
      }
      say(r.reply);
      if (r.action === "open_packet") {
        setTimeout(() => window.open(`/packet/${r.widow_id}`, "_blank"), 1200);
      }
      if (r.action === "open_papers") setShowPapers(true);
    },
    [say]
  );

  const chooseLang = useCallback(
    async (l: (typeof LANGS)[number]) => {
      voice.unlockAudio();
      setLang(l.code);
      voice.setLang(l.voice);
      setError(null);
      try {
        const r = await post<TurnResult>("/voice/start", { lang: l.code });
        applyTurn(r);
      } catch {
        setError("Could not reach the Saathi server. Is the backend running?");
      }
    },
    [voice, applyTurn]
  );

  const send = useCallback(
    async (text: string) => {
      if (!widowId || !lang || !text.trim()) return;
      sendingRef.current = true;
      setHeard(text);
      setThinking(true);
      setError(null);
      try {
        const r = await post<TurnResult>("/voice/turn", { widow_id: widowId, text, lang });
        applyTurn(r);
      } catch {
        setError("Something went wrong. Please try again.");
      } finally {
        setThinking(false);
        sendingRef.current = false;
      }
    },
    [widowId, lang, applyTurn]
  );

  // When the browser stops listening, send what she said.
  useEffect(() => {
    if (wasListening.current && !voice.listening) {
      const said = voice.transcript.trim();
      if (said) {
        emptyTries.current = 0;
        send(said);
      } else {
        emptyTries.current += 1;
      }
    }
    wasListening.current = voice.listening;
  }, [voice.listening, voice.transcript, send]);

  /** Server speech-to-text (Sarvam): tap to start, tap again to stop. Used
   *  when the browser has no speech recognition (e.g. Firefox). */
  const toggleRecording = useCallback(async () => {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setRecording(false);
        const form = new FormData();
        form.append("lang", lang || "hi");
        form.append("file", new Blob(chunks, { type: rec.mimeType || "audio/webm" }), "speech.webm");
        setThinking(true);
        try {
          const r = await fetch(`${API_URL}/voice/stt`, { method: "POST", body: form });
          if (!r.ok) throw new Error();
          const { text } = await r.json();
          await send(text);
        } catch {
          setError("Could not understand the recording. Please try again or type.");
        } finally {
          setThinking(false);
        }
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setError("Microphone permission is needed to talk to Saathi.");
    }
  }, [recording, lang, send]);

  const onMic = () => {
    voice.unlockAudio();
    emptyTries.current = 0;
    if (voice.listening) return voice.stopListening();
    if (voice.supported) return listen();
    if (serverStt) return toggleRecording();
    setShowType(true);
  };

  const runSample = async (s: (typeof SAMPLES)[number]) => {
    voice.unlockAudio();
    setShowSamples(false);
    voice.stopSpeaking();
    if (s.lang !== lang || !widowId) {
      const l = LANGS.find((x) => x.code === s.lang)!;
      setLang(l.code);
      voice.setLang(l.voice);
      const start = await post<TurnResult>("/voice/start", { lang: l.code });
      setWidowId(start.widow_id);
      setProfile(null);
      setClaims([]);
      sendingRef.current = true;
      setHeard(s.text);
      setThinking(true);
      try {
        applyTurn(await post<TurnResult>("/voice/turn", { widow_id: start.widow_id, text: s.text, lang: s.lang }));
      } finally {
        setThinking(false);
        sendingRef.current = false;
      }
      return;
    }
    send(s.text);
  };

  const papersReply = (r: { reply: string; declaration: string | null }) => {
    setDeclaration(r.declaration);
    say(r.reply);
  };

  const useSamplePapers = async () => {
    if (!widowId) return;
    papersReply(await post("/voice/papers/sample", { widow_id: widowId, lang }));
  };

  const uploadDoc = async (file: File) => {
    if (!widowId) return;
    const form = new FormData();
    form.append("widow_id", widowId);
    form.append("doc_type", pendingDoc.current);
    form.append("file", file);
    setThinking(true);
    try {
      const r = await fetch(`${API_URL}/agent/document/upload`, { method: "POST", body: form });
      if (!r.ok) throw new Error((await r.json()).detail || "upload failed");
      papersReply(await post("/voice/papers/check", { widow_id: widowId, lang }));
    } catch (e) {
      setError(String((e as Error).message || e).slice(0, 160));
    } finally {
      setThinking(false);
    }
  };

  // ───────────────────────────────────────────────────────── language pick
  if (!lang) {
    return (
      <main className="flex min-h-dvh flex-col items-center bg-aubergine px-4 py-10 text-white">
        <div className="text-5xl">🎙️</div>
        <h1 className="mt-3 font-[family-name:var(--font-playfair)] text-4xl font-bold text-gold-light">
          पेंशन साथी
        </h1>
        <p className="mt-1 text-lg text-white/80">Pension Saathi</p>
        <p className="mt-4 max-w-md text-center text-white/80">
          Speak, don&apos;t type. Tell Saathi your story and hear every pension, insurance and family payment you are owed.
        </p>
        <p className="mt-8 text-sm uppercase tracking-widest text-white/60">Choose your language · अपनी भाषा चुनें</p>
        <div className="mt-4 grid w-full max-w-md grid-cols-2 gap-3">
          {LANGS.map((l) => (
            <button
              key={l.code}
              onClick={() => chooseLang(l)}
              className="rounded-2xl bg-white/10 p-5 text-left ring-1 ring-white/20 transition hover:bg-white/20 focus:outline-none focus:ring-4 focus:ring-gold"
            >
              <div className="text-3xl font-bold">{l.label}</div>
              <div className={`mt-1 text-xs ${l.needsKey && aiOn === false ? "text-gold-light" : "text-white/70"}`}>
                {l.sub}
                {l.needsKey && aiOn === false ? " · needs AI key" : ""}
              </div>
            </button>
          ))}
        </div>
        {error && <p className="mt-6 rounded bg-red-500/20 px-3 py-2 text-sm">{error}</p>}
        <Link href="/about" className="mt-10 text-sm text-white/60 underline">
          About Pension Saathi
        </Link>
      </main>
    );
  }

  // ──────────────────────────────────────────────────────────── main screen
  const state = thinking ? "thinking" : voice.listening || recording ? "listening" : voice.speaking ? "speaking" : "idle";
  const chips: [string, string | null | undefined][] = profile
    ? [
        ["👤", profile.name],
        ["📍", [profile.district, profile.state].filter(Boolean).join(", ") || null],
        ["🎂", profile.age ? `${profile.age}` : null],
        ["👧", profile.children_count != null ? `${profile.children_count} children` : null],
        ["🛠️", profile.husband_occupation],
        ["🕯️", profile.husband_name ? `Late ${profile.husband_name}` : null],
        ["✅", profile.docs_have?.length ? profile.docs_have.join(", ").replace(/_/g, " ") : null],
        ["⚠️", profile.docs_missing?.length ? `missing: ${profile.docs_missing.join(", ").replace(/_/g, " ")}` : null],
        ["🏠", profile.in_laws_holding_docs ? "in-laws have papers" : null],
      ]
    : [];

  return (
    <main className="min-h-dvh bg-background pb-16">
      <header className="flex items-center justify-between bg-aubergine px-4 py-3 text-white">
        <div>
          <div className="font-[family-name:var(--font-playfair)] text-xl font-bold text-gold-light">पेंशन साथी</div>
          <div className="text-xs text-white/70">Pension Saathi · voice-first</div>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <button onClick={() => setLang(null)} className="rounded-full bg-white/10 px-3 py-1">
            {LANGS.find((l) => l.code === lang)?.label} ▾
          </button>
          {widowId && (
            <Link href={`/dashboard/${widowId}`} target="_blank" className="hidden rounded-full bg-white/10 px-3 py-1 sm:inline">
              Agent console
            </Link>
          )}
        </div>
      </header>

      <section className="mx-auto flex max-w-xl flex-col items-center px-4 pt-6">
        <div className="flex gap-2 text-sm">
          <button
            onClick={() => setHelper(false)}
            className={`rounded-full px-4 py-1.5 ${!helper ? "bg-aubergine text-white" : "bg-soft-pink text-aubergine"}`}
          >
            {t.self}
          </button>
          <button
            onClick={() => {
              setHelper(true);
              setShowType(true);
            }}
            className={`rounded-full px-4 py-1.5 ${helper ? "bg-aubergine text-white" : "bg-soft-pink text-aubergine"}`}
          >
            {t.helper}
          </button>
        </div>

        {/* Saathi's last words — large, with replay */}
        <div className="mt-5 w-full rounded-2xl bg-white p-5 text-xl leading-relaxed text-aubergine shadow-sm ring-1 ring-soft-pink">
          {reply || "…"}
          <div className="mt-3 flex justify-end">
            <button onClick={() => voice.speak(reply, true)} className="rounded-full bg-soft-pink px-4 py-2 text-base">
              🔊 {t.replay}
            </button>
          </div>
        </div>

        {/* The mic */}
        <button
          onClick={onMic}
          aria-label={t.tap}
          className={`mt-8 flex h-40 w-40 items-center justify-center rounded-full text-7xl text-white shadow-xl transition focus:outline-none focus:ring-8 focus:ring-gold/40 ${
            state === "listening"
              ? "animate-pulse bg-red-500"
              : state === "speaking"
                ? "bg-gold"
                : state === "thinking"
                  ? "bg-aubergine-light"
                  : "bg-aubergine hover:scale-105"
          }`}
        >
          {state === "thinking" ? "⏳" : state === "speaking" ? "🔊" : "🎙️"}
        </button>
        <p className="mt-3 text-lg font-semibold text-aubergine">
          {state === "listening" ? t.listening : state === "speaking" ? t.speaking : state === "thinking" ? t.thinking : t.tap}
        </p>
        {(voice.listening && voice.transcript) || heard ? (
          <p className="mt-2 max-w-md text-center text-gray-600">
            <span className="text-xs uppercase text-gray-400">{t.heard}: </span>
            {voice.listening ? voice.transcript : heard}
          </p>
        ) : null}
        {!voice.supported && !serverStt && (
          <p className="mt-2 max-w-md text-center text-sm text-gray-500">
            This browser has no speech recognition. Use Chrome or Edge to talk, or try a sample story below.
          </p>
        )}
        {error && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <label className="mt-4 flex items-center gap-2 text-sm text-gray-600">
          <input type="checkbox" checked={handsFree} onChange={(e) => setHandsFree(e.target.checked)} />
          {t.handsFree}
        </label>

        {/* What Saathi understood */}
        {chips.some(([, v]) => v) && (
          <div className="mt-6 flex w-full flex-wrap justify-center gap-2">
            {chips
              .filter(([, v]) => v)
              .map(([icon, v]) => (
                <span key={icon} className="rounded-full bg-soft-pink px-3 py-1.5 text-sm text-aubergine">
                  {icon} {v}
                </span>
              ))}
          </div>
        )}

        {/* What she is owed */}
        {claims.length > 0 && (
          <div className="mt-6 w-full">
            <div className="rounded-2xl bg-aubergine p-5 text-center text-white">
              <div className="text-sm text-white/70">{t.owed}</div>
              <div className="font-[family-name:var(--font-playfair)] text-4xl font-bold text-gold-light">{inr(total)}</div>
              <div className="text-sm text-white/70">{claims.length} schemes</div>
            </div>
            <div className="mt-3 grid gap-2">
              {claims.map((c) => {
                const oneTime = ONE_TIME_SCHEME_IDS.has(c.scheme_id);
                const active = speakingScheme === c.scheme_id;
                return (
                  <div
                    key={c.scheme_id}
                    className={`flex items-center justify-between gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md ${active ? "ring-2 ring-gold" : "ring-soft-pink"}`}
                  >
                    <div className="pr-1 text-aubergine">{schemeTitle(c.scheme_name, lang)}</div>
                    <div className="flex items-center gap-3">
                      <div className="whitespace-nowrap text-right">
                        <div className="text-lg font-bold text-gold">{inr(c.estimated_annual_value)}</div>
                        <div className="text-xs text-gray-500">{oneTime ? t.oneTime : t.perYear}</div>
                      </div>
                      <button
                        onClick={() => speakScheme(c)}
                        aria-label={`${t.listen}: ${schemeTitle(c.scheme_name, lang)}`}
                        title={t.listen}
                        className={`flex h-11 w-11 flex-none items-center justify-center rounded-full text-xl ${active ? "animate-pulse bg-gold text-white" : "bg-soft-pink text-aubergine"}`}
                      >
                        {active ? "⏹" : "🔊"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button onClick={() => setShowPapers(true)} className="rounded-2xl bg-soft-pink p-4 text-lg font-semibold text-aubergine">
                📄 {t.papers}
              </button>
              <Link
                href={`/packet/${widowId}`}
                target="_blank"
                className="rounded-2xl bg-gold p-4 text-center text-lg font-semibold text-white"
              >
                🖨️ {t.packet}
              </Link>
            </div>
          </div>
        )}

        {/* Papers panel */}
        {showPapers && widowId && (
          <div className="mt-4 w-full rounded-2xl bg-white p-4 shadow ring-1 ring-soft-pink">
            <div className="grid grid-cols-2 gap-2">
              {DOCS.map((d) => (
                <button
                  key={d.id}
                  onClick={() => {
                    pendingDoc.current = d.id;
                    fileRef.current?.click();
                  }}
                  className="rounded-xl border border-soft-pink p-3 text-left hover:bg-soft-pink"
                >
                  <span className="text-2xl">{d.icon}</span>{" "}
                  {lang === "hi" ? d.hi : lang === "te" ? d.te : d.en}
                </button>
              ))}
            </div>
            <button onClick={useSamplePapers} className="mt-3 w-full rounded-xl bg-aubergine p-3 text-white">
              Use sample papers (demo) · नमूना कागज़
            </button>
            {declaration && (
              <pre className="mt-3 whitespace-pre-wrap rounded-xl bg-soft-pink p-3 text-xs text-aubergine">{declaration}</pre>
            )}
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) uploadDoc(f);
            e.target.value = "";
          }}
        />

        {/* Sample stories + typing (secondary ways in) */}
        <div className="mt-8 flex w-full flex-col items-center gap-3">
          <button onClick={() => setShowSamples((s) => !s)} className="rounded-full bg-soft-pink px-5 py-2 text-aubergine">
            ▶ {t.samples}
          </button>
          {showSamples && (
            <div className="grid w-full gap-2">
              {SAMPLES.map((s) => (
                <button
                  key={s.title}
                  onClick={() => runSample(s)}
                  className="rounded-xl bg-white p-3 text-left text-sm shadow-sm ring-1 ring-soft-pink hover:bg-soft-pink"
                >
                  <div className="font-semibold text-aubergine">{s.title}</div>
                  <div className="mt-1 line-clamp-2 text-gray-600">“{s.text}”</div>
                </button>
              ))}
            </div>
          )}
          {!showType ? (
            <button onClick={() => setShowType(true)} className="text-sm text-gray-500 underline">
              {t.type}
            </button>
          ) : (
            <form
              className="flex w-full gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                send(typed);
                setTyped("");
              }}
            >
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={helper ? "Type what she says…" : "…"}
                className="h-12 flex-1 rounded-full border border-soft-pink bg-white px-4 outline-none focus:ring-2 focus:ring-gold"
              />
              <button className="h-12 rounded-full bg-aubergine px-5 text-white" disabled={!typed.trim()}>
                ➤
              </button>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
