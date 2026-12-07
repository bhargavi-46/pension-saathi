"use client";

/**
 * Pension Saathi — the widow's app. One thing on screen at a time, voice first.
 *
 *   बताइए (tell) → कागज़ (papers) → आवेदन (apply) → पैसा (money)
 *
 * She speaks; her words appear with Send / Say again (or she says
 * "भेजो" / "मिटाओ"). Saathi's yes/no questions also get big buttons.
 * Results are honest: confirmed money is counted, "possible" schemes say
 * exactly what has to be checked, and children's schemes have their own part.
 */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bars, Icon, Spinner, type IconName } from "@/components/Icon";
import { useVoice, type VoiceLang } from "@/hooks/useVoice";
import { API_URL } from "@/lib/api";

type Lang = "hi" | "te" | "en" | "ta" | "kn" | "mr";
type Step = "talk" | "results" | "papers" | "apply" | "money";
type Expect = "yes_no" | "number" | "children" | "free";

const LANGS: { code: Lang; voice: VoiceLang; label: string; sub: string; needsKey?: boolean }[] = [
  { code: "hi", voice: "hi-IN", label: "हिन्दी", sub: "Hindi / Hinglish" },
  { code: "te", voice: "te-IN", label: "తెలుగు", sub: "Telugu" },
  { code: "en", voice: "en-IN", label: "English", sub: "English" },
  { code: "ta", voice: "ta-IN", label: "தமிழ்", sub: "Tamil", needsKey: true },
  { code: "kn", voice: "kn-IN", label: "ಕನ್ನಡ", sub: "Kannada", needsKey: true },
  { code: "mr", voice: "mr-IN", label: "मराठी", sub: "Marathi", needsKey: true },
];

type UIKey =
  | "s_talk" | "s_papers" | "s_apply" | "s_money" | "tap" | "listening" | "speaking" | "thinking" | "heard"
  | "send" | "again" | "sayHint" | "yes" | "no" | "dunno" | "replay" | "owed" | "perYear" | "oneTime"
  | "sure" | "maybe" | "check" | "kids" | "forKids" | "next" | "nextPapers" | "nextApply" | "nextMoney"
  | "dl" | "dlSub" | "dlAsk" | "dlYes" | "dlNo" | "sim" | "photo" | "sample" | "verified" | "photoLbl"
  | "missing" | "code" | "codeSub" | "where" | "packet" | "forms" | "counterNote" | "track" | "notFiled"
  | "came" | "notYet" | "ack" | "expected" | "late" | "letter" | "refresh" | "helper" | "type" | "samples"
  | "source" | "none" | "dup" | "about" | "langPick" | "intro";

const UI: Record<"hi" | "te" | "en", Record<UIKey, string>> = {
  hi: {
    s_talk: "बताइए", s_papers: "कागज़", s_apply: "आवेदन", s_money: "पैसा",
    tap: "बोलने के लिए दबाइए", listening: "सुन रही हूँ… बोलिए", speaking: "साथी बोल रही है", thinking: "सोच रही हूँ…",
    heard: "आपने कहा", send: "भेजें", again: "फिर से बोलें", sayHint: "या बोलिए “भेजो” / “मिटाओ”",
    yes: "हाँ", no: "नहीं", dunno: "पता नहीं", replay: "फिर से सुनें",
    owed: "आपका पक्का हक़", perYear: "हर साल", oneTime: "एक बार", sure: "पक्का हक़", maybe: "जाँच के बाद मिल सकता है",
    check: "जाँचना है", kids: "बच्चे", forKids: "बच्चों के लिए", next: "आगे",
    nextPapers: "आगे: कागज़", nextApply: "आगे: आवेदन", nextMoney: "आगे: पैसा",
    dl: "DigiLocker से कागज़ जोड़ें", dlSub: "सरकारी रिकॉर्ड — आधार, मृत्यु प्रमाण पत्र, राशन कार्ड",
    dlAsk: "क्या आप अनुमति देती हैं कि साथी DigiLocker से आपका आधार, पति का मृत्यु प्रमाण पत्र और राशन कार्ड ले?",
    dlYes: "हाँ, अनुमति है", dlNo: "अभी नहीं", sim: "डेमो: DigiLocker जुड़ाव अभी नकली (simulated) है",
    photo: "फ़ोटो दिखाइए", sample: "नमूना कागज़ (डेमो)", verified: "सरकारी रिकॉर्ड", photoLbl: "फ़ोटो",
    missing: "नहीं है", code: "आपका केस कोड", codeSub: "CSC / दफ़्तर के काउंटर पर यह कोड दिखाइए",
    where: "कहाँ जाएँ", packet: "मेरा पैकेट", forms: "भरे हुए फ़ॉर्म",
    counterNote: "काउंटर वाले आपके असली कागज़ देखकर आवेदन जमा करेंगे और रसीद नंबर यहाँ जोड़ देंगे।",
    track: "आपके आवेदन", notFiled: "अभी काउंटर पर जमा नहीं हुआ", came: "पैसा आया", notYet: "अभी नहीं",
    ack: "रसीद नंबर", expected: "उम्मीद", late: "देर हो रही है", letter: "शिकायत पत्र", refresh: "ताज़ा करें",
    helper: "मदद करने वाले के लिए", type: "लिखकर बताएँ", samples: "नमूना कहानी",
    source: "स्रोत", none: "अभी कुछ नहीं", dup: "यह कागज़ किसी और आवेदन में भी है — काउंटर पर जाँच होगी",
    about: "पेंशन साथी के बारे में", langPick: "अपनी भाषा चुनें",
    intro: "बोलिए, लिखने की ज़रूरत नहीं। अपनी बात बताइए और सुनिए कि आपको कौन-सी पेंशन, बीमा और मदद मिल सकती है।",
  },
  te: {
    s_talk: "చెప్పండి", s_papers: "కాగితాలు", s_apply: "దరఖాస్తు", s_money: "డబ్బు",
    tap: "మాట్లాడటానికి నొక్కండి", listening: "వింటున్నాను… చెప్పండి", speaking: "సాథీ మాట్లాడుతోంది", thinking: "ఆలోచిస్తున్నాను…",
    heard: "మీరు చెప్పింది", send: "పంపండి", again: "మళ్ళీ చెప్పండి", sayHint: "లేదా “పంపు” / “రద్దు” అనండి",
    yes: "అవును", no: "లేదు", dunno: "తెలియదు", replay: "మళ్ళీ వినండి",
    owed: "మీ ఖచ్చితమైన హక్కు", perYear: "ప్రతి సంవత్సరం", oneTime: "ఒకసారి", sure: "ఖచ్చితమైన హక్కు", maybe: "తనిఖీ తర్వాత రావచ్చు",
    check: "తనిఖీ చేయాలి", kids: "పిల్లలు", forKids: "పిల్లల కోసం", next: "తర్వాత",
    nextPapers: "తర్వాత: కాగితాలు", nextApply: "తర్వాత: దరఖాస్తు", nextMoney: "తర్వాత: డబ్బు",
    dl: "DigiLocker నుండి కాగితాలు", dlSub: "ప్రభుత్వ రికార్డు — ఆధార్, మరణ ధృవీకరణ, రేషన్ కార్డు",
    dlAsk: "సాథీ DigiLocker నుండి మీ ఆధార్, భర్త మరణ ధృవీకరణ పత్రం, రేషన్ కార్డు తీసుకోవడానికి అనుమతిస్తారా?",
    dlYes: "అవును, అనుమతిస్తాను", dlNo: "ఇప్పుడు కాదు", sim: "డెమో: DigiLocker అనుసంధానం ప్రస్తుతం అనుకరణ (simulated)",
    photo: "ఫోటో చూపించండి", sample: "నమూనా కాగితాలు (డెమో)", verified: "ప్రభుత్వ రికార్డు", photoLbl: "ఫోటో",
    missing: "లేదు", code: "మీ కేస్ కోడ్", codeSub: "CSC / ఆఫీసు కౌంటర్‌లో ఈ కోడ్ చూపించండి",
    where: "ఎక్కడికి వెళ్ళాలి", packet: "నా ప్యాకెట్", forms: "నింపిన ఫారాలు",
    counterNote: "కౌంటర్ వారు మీ అసలు కాగితాలు చూసి దరఖాస్తు సమర్పించి రసీదు నంబర్ ఇక్కడ చేరుస్తారు.",
    track: "మీ దరఖాస్తులు", notFiled: "ఇంకా కౌంటర్‌లో సమర్పించలేదు", came: "డబ్బు వచ్చింది", notYet: "ఇంకా లేదు",
    ack: "రసీదు నంబర్", expected: "అంచనా", late: "ఆలస్యం అవుతోంది", letter: "ఫిర్యాదు లేఖ", refresh: "రిఫ్రెష్",
    helper: "సహాయం చేసేవారి కోసం", type: "రాసి చెప్పండి", samples: "నమూనా కథ",
    source: "మూలం", none: "ఇంకా ఏమీ లేదు", dup: "ఈ కాగితం వేరే దరఖాస్తులో కూడా ఉంది — కౌంటర్‌లో తనిఖీ చేస్తారు",
    about: "పెన్షన్ సాథీ గురించి", langPick: "మీ భాష ఎంచుకోండి",
    intro: "మాట్లాడండి, రాయాల్సిన పని లేదు. మీ గురించి చెప్పండి, మీకు ఏ పెన్షన్, బీమా, సహాయం వస్తాయో వినండి.",
  },
  en: {
    s_talk: "Tell", s_papers: "Papers", s_apply: "Apply", s_money: "Money",
    tap: "Tap to speak", listening: "Listening… please speak", speaking: "Saathi is speaking", thinking: "Thinking…",
    heard: "You said", send: "Send", again: "Say again", sayHint: "or say “send” / “cancel”",
    yes: "Yes", no: "No", dunno: "Don't know", replay: "Hear again",
    owed: "Surely yours", perYear: "every year", oneTime: "one-time", sure: "Confirmed", maybe: "Possible after a check",
    check: "To check", kids: "children", forKids: "For your children", next: "Next",
    nextPapers: "Next: papers", nextApply: "Next: apply", nextMoney: "Next: money",
    dl: "Add papers from DigiLocker", dlSub: "Government records — Aadhaar, death certificate, ration card",
    dlAsk: "Do you allow Saathi to fetch your Aadhaar, your husband's death certificate and your ration card from DigiLocker?",
    dlYes: "Yes, I allow", dlNo: "Not now", sim: "Demo: the DigiLocker connection is simulated for now",
    photo: "Show a photo", sample: "Sample papers (demo)", verified: "Government record", photoLbl: "Photo",
    missing: "Missing", code: "Your case code", codeSub: "Show this code at the CSC / office counter",
    where: "Where to go", packet: "My claim packet", forms: "Filled forms",
    counterNote: "The counter checks your original papers, files the application and adds the receipt number here.",
    track: "Your applications", notFiled: "Not yet filed at a counter", came: "Money came", notYet: "Not yet",
    ack: "Receipt no.", expected: "Expected by", late: "Running late", letter: "Complaint letter", refresh: "Refresh",
    helper: "For a helper", type: "Type instead", samples: "Sample story",
    source: "Source", none: "Nothing yet", dup: "This paper is also used in another application — the counter will check it",
    about: "About Pension Saathi", langPick: "Choose your language",
    intro: "Speak, don't type. Tell your story and hear which pensions, insurance and help you can get.",
  },
};

const SAMPLES: { lang: Lang; title: string; text: string }[] = [
  { lang: "hi", title: "सुनीता · बिहार", text: "मेरा नाम सुनीता है। मेरे पति रमेश बिल्डिंग में मज़दूर थे, पिछले महीने गुज़र गए। मैं बिहार के गया ज़िले में रहती हूँ, मेरी उम्र 38 साल है। बेटा 12 साल, बेटी 7 साल। ससुराल वालों ने डेथ सर्टिफिकेट रख लिया, मेरे पास सिर्फ़ आधार है।" },
  { lang: "hi", title: "रमेशी · राजस्थान", text: "मेरा नाम रमेशी है। मैं राजस्थान के जयपुर ज़िले में रहती हूँ, उम्र 35 साल। मेरे पति किसान थे, पिछले साल गुज़र गए। दो बच्चे हैं, बेटी 9 साल और बेटा 5 साल। हमारे पास BPL राशन कार्ड है।" },
  { lang: "te", title: "పద్మ · తెలంగాణ", text: "నా పేరు పద్మ. నా భర్త రైతు, గత నెల చనిపోయారు. మాది తెలంగాణ, వరంగల్ జిల్లా. నా వయస్సు 42 ఏళ్ళు. అబ్బాయి 15 ఏళ్ళు, అమ్మాయి 10 ఏళ్ళు." },
  { lang: "en", title: "Lakshmi · Karnataka", text: "My name is Lakshmi. My husband was a driver and he died in an accident last year. I live in Mysuru district, Karnataka, I am 45 years old and I have one daughter aged 14." },
];

const DOCS: { id: string; icon: IconName; hi: string; te: string; en: string }[] = [
  { id: "aadhaar", icon: "id", hi: "आधार", te: "ఆధార్", en: "Aadhaar" },
  { id: "death_certificate", icon: "scroll", hi: "मृत्यु प्रमाण पत्र", te: "మరణ ధృవీకరణ", en: "Death certificate" },
  { id: "bank_passbook", icon: "bank", hi: "पासबुक", te: "పాస్‌బుక్", en: "Bank passbook" },
  { id: "ration_card", icon: "card", hi: "राशन कार्ड", te: "రేషన్ కార్డు", en: "Ration card" },
];

const SEND_WORDS = /(भेजो|भेज दो|भेजिए|भेजें|bhejo|bhej do|\bsend\b|పంపు|పంపండి|పంపించు)/i;
const RESET_WORDS = /(मिटाओ|मिटा दो|मिटाइए|फिर से बोल|mitao|mita do|\bcancel\b|\breset\b|\bdelete\b|రద్దు|తొలగించు)/i;
const ANSWER = {
  hi: { yes: "हाँ", no: "नहीं", dunno: "पता नहीं" },
  te: { yes: "అవును", no: "లేదు", dunno: "తెలియదు" },
  en: { yes: "yes", no: "no", dunno: "don't know" },
};

interface ResultClaim {
  scheme_id: string;
  name: string;
  display_name?: string;
  status: "confirmed" | "possible";
  value: number;
  one_time: boolean;
  children: number;
  beneficiary: string;
  to_check: string[];
  source_url?: string;
  benefit?: string;
}

interface Turn {
  widow_id: string;
  key?: string;
  case_code?: string;
  reply: string;
  stage: "consent" | "story" | "results";
  expect?: Expect;
  action: "open_packet" | "open_papers" | null;
  claims?: ResultClaim[];
  confirmed_yearly?: number;
  confirmed_one_time?: number;
}

interface DocRow { doc_type: string; source: string; verified: number }
interface TrackClaim {
  id: number; name: string; status: string; status_label: string; value: number; ack_number?: string;
  office?: string; expected_by?: string; overdue: boolean; grievance?: string | null;
  events: { status: string; source: string; note?: string; at: string }[];
}

const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

export default function SaathiApp() {
  const voice = useVoice("hi-IN");
  const [lang, setLang] = useState<Lang | null>(null);
  const [aiOn, setAiOn] = useState<boolean | null>(null);
  const [serverStt, setServerStt] = useState(false);
  const [widowId, setWidowId] = useState<string | null>(null);
  const [key, setKey] = useState<string>("");
  const [caseCode, setCaseCode] = useState<string>("");
  const [step, setStep] = useState<Step>("talk");
  const [reply, setReply] = useState("");
  const [expect, setExpect] = useState<Expect>("free");
  const [pending, setPending] = useState("");
  const [thinking, setThinking] = useState(false);
  const [claims, setClaims] = useState<ResultClaim[]>([]);
  const [sums, setSums] = useState({ yearly: 0, once: 0 });
  const [resultsReady, setResultsReady] = useState(false);
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [dups, setDups] = useState<{ doc_type: string }[]>([]);
  const [declaration, setDeclaration] = useState<string | null>(null);
  const [askDigi, setAskDigi] = useState(false);
  const [offices, setOffices] = useState<{ office: string; schemes: string[] }[]>([]);
  const [tracking, setTracking] = useState<TrackClaim[]>([]);
  const [letter, setLetter] = useState<string | null>(null);
  const [helper, setHelper] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const t = UI[(lang && lang in UI ? lang : "en") as "hi" | "te" | "en"];
  const wasListening = useRef(false);
  const emptyTries = useRef(0);
  const sendingRef = useRef(false);
  const pendingRef = useRef("");
  const expectRef = useRef<Expect>("free");
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingDoc = useRef("aadhaar");
  const mainRef = useRef<HTMLDivElement>(null);
  pendingRef.current = pending;
  expectRef.current = expect;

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

  useEffect(() => {
    if (!voice.speaking && !voice.loading) setSpeakingId(null);
  }, [voice.speaking, voice.loading]);

  const api = useCallback(
    async <T,>(path: string, body?: unknown): Promise<T> => {
      const r = await fetch(`${API_URL}${path}`, body === undefined ? undefined : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error((await r.text()).slice(0, 200));
      return r.json();
    },
    []
  );

  /** Saathi speaks. The mic closes while she talks (so she doesn't hear
   *  herself) and opens again afterwards — hands-free. */
  const say = useCallback(
    (text: string) => {
      if (voice.listening) {
        voice.setTranscript("");
        voice.stopListening();
      }
      emptyTries.current = 0;
      setReply(text);
      setSpeakingId("reply");
      voice.speakNow(text); // a new reply always cuts off anything still playing
    },
    [voice]
  );

  useEffect(() => {
    voice.onDoneSpeakingRef.current = () => {
      if (voice.supported && !sendingRef.current && emptyTries.current < 2 && step === "talk") {
        setTimeout(() => voice.startListening(), 350);
      }
    };
  }, [voice, step]);

  const applyTurn = useCallback(
    (r: Turn) => {
      setWidowId(r.widow_id);
      if (r.key) setKey(r.key);
      if (r.case_code) setCaseCode(r.case_code);
      setExpect(r.expect || "free");
      if (r.claims) {
        setClaims(r.claims);
        setSums({ yearly: r.confirmed_yearly || 0, once: r.confirmed_one_time || 0 });
        setResultsReady(true);
        setStep("results");
        voice.prefetch(r.claims.map((c) => schemeLine(c))); // tap-to-hear plays at once
      }
      say(r.reply);
      if (r.action === "open_packet") goApply();
      if (r.action === "open_papers") setStep("papers");
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [say, voice]
  );

  const chooseLang = async (l: (typeof LANGS)[number]) => {
    voice.unlockAudio();
    setLang(l.code);
    voice.setLang(l.voice);
    setError(null);
    try {
      applyTurn(await api<Turn>("/voice/start", { lang: l.code }));
    } catch {
      setError("Could not reach the Saathi server. Please try again in a minute.");
    }
  };

  const send = useCallback(
    async (text: string) => {
      if (!widowId || !lang || !text.trim()) return;
      sendingRef.current = true;
      setPending("");
      setThinking(true);
      setError(null);
      try {
        applyTurn(await api<Turn>("/voice/turn", { widow_id: widowId, text, lang, k: key }));
      } catch {
        setError("Something went wrong. Please try again.");
      } finally {
        setThinking(false);
        sendingRef.current = false;
      }
    },
    [widowId, lang, key, api, applyTurn]
  );

  // When the mic stops: answers to Saathi's questions go straight away; her
  // story waits on screen for ✅ Send (or "भेजो"), can be cleared ("मिटाओ"),
  // and she can keep talking to add more.
  useEffect(() => {
    if (wasListening.current && !voice.listening) {
      const said = voice.transcript.trim();
      if (!said) {
        emptyTries.current += 1;
      } else {
        emptyTries.current = 0;
        const cur = pendingRef.current;
        if (cur && SEND_WORDS.test(said)) send(cur);
        else if (RESET_WORDS.test(said)) setPending("");
        else if (!cur && expectRef.current !== "free") send(said);
        else {
          setPending(cur ? `${cur} ${said}` : said);
          setTimeout(() => voice.startListening(), 400); // listen for "भेजो" or more
        }
      }
    }
    wasListening.current = voice.listening;
  }, [voice.listening, voice.transcript, send, voice]);

  const onMic = () => {
    voice.unlockAudio();
    emptyTries.current = 0;
    if (voice.listening) return voice.stopListening();
    voice.stopSpeaking();
    if (voice.supported) {
      voice.setTranscript("");
      return voice.startListening();
    }
    setHelper(true);
  };

  const answer = (k: "yes" | "no" | "dunno") => {
    voice.unlockAudio();
    voice.stopSpeaking();
    const words = ANSWER[(lang && lang in ANSWER ? lang : "en") as "hi" | "te" | "en"];
    send(words[k]);
  };

  const schemeLine = (c: ResultClaim) => {
    const name = c.display_name || c.name;
    const when = c.one_time ? t.oneTime : t.perYear;
    return c.value ? `${name}: ${inr(c.value)}, ${when}.` : `${name}.`;
  };

  /** Tap-to-hear: only one voice at a time. Tapping the one that is playing
   *  stops it; tapping another stops the first and plays the new one. */
  const hear = (id: string, text: string) => {
    voice.unlockAudio();
    if (voice.listening) voice.stopListening();
    if (speakingId === id) {
      voice.stopSpeaking();
      return setSpeakingId(null);
    }
    emptyTries.current = 2; // don't reopen the mic after a tap-to-hear
    setSpeakingId(id);
    voice.speakNow(text);
  };

  // ── papers
  const loadPapers = useCallback(async () => {
    if (!widowId) return;
    try {
      const r = await api<{ documents: DocRow[]; duplicates: { doc_type: string }[]; declaration: string | null }>(
        "/voice/papers/check", { widow_id: widowId, lang, k: key });
      setDocs(r.documents);
      setDups(r.duplicates);
      setDeclaration(r.declaration);
    } catch { /* keep what we have */ }
  }, [widowId, lang, key, api]);

  const papersReply = (r: { reply: string; declaration: string | null; documents: DocRow[]; duplicates: { doc_type: string }[] }) => {
    setDocs(r.documents);
    setDups(r.duplicates);
    setDeclaration(r.declaration);
    say(r.reply);
  };

  const digilocker = async () => {
    setAskDigi(false);
    setThinking(true);
    try {
      papersReply(await api("/voice/papers/digilocker", { widow_id: widowId, lang, k: key }));
    } finally {
      setThinking(false);
    }
  };

  const samplePapers = async () => {
    setThinking(true);
    try {
      papersReply(await api("/voice/papers/sample", { widow_id: widowId, lang, k: key }));
    } finally {
      setThinking(false);
    }
  };

  const uploadDoc = async (file: File) => {
    if (!widowId) return;
    const form = new FormData();
    form.append("widow_id", widowId);
    form.append("doc_type", pendingDoc.current);
    form.append("k", key);
    form.append("file", file);
    setThinking(true);
    try {
      const r = await fetch(`${API_URL}/agent/document/upload`, { method: "POST", body: form });
      if (!r.ok) throw new Error((await r.json()).detail || "upload failed");
      papersReply(await api("/voice/papers/check", { widow_id: widowId, lang, k: key }));
    } catch (e) {
      setError(String((e as Error).message || e).slice(0, 160));
    } finally {
      setThinking(false);
    }
  };

  // ── apply
  const goApply = async () => {
    setStep("apply");
    if (!widowId) return;
    try {
      const p = await api<{ offices: { office: string; schemes: string[] }[] }>(
        `/widow/${widowId}/packet?lang=${lang}&k=${encodeURIComponent(key)}`);
      setOffices(p.offices);
    } catch { /* packet page still works */ }
  };

  // ── money
  const loadTrack = useCallback(async () => {
    if (!widowId) return;
    try {
      const r = await api<{ claims: TrackClaim[] }>(`/case/${widowId}/track?lang=${lang}&k=${encodeURIComponent(key)}`);
      setTracking(r.claims);
    } catch { /* ignore */ }
  }, [widowId, lang, key, api]);

  const checkin = async (claimId: number, received: boolean) => {
    const r = await api<{ claims: TrackClaim[] }>(`/case/${widowId}/checkin`, { k: key, claim_id: claimId, received });
    setTracking(r.claims);
  };

  useEffect(() => {
    if (step === "papers") loadPapers();
    if (step === "money") loadTrack();
    mainRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [step, loadPapers, loadTrack]);

  // ───────────────────────────────────────────────────────── language pick
  if (!lang) {
    return (
      <main className="min-h-dvh bg-cream text-ink">
        <div className="bg-aubergine px-5 pb-16 pt-12 text-white">
          <div className="mx-auto max-w-md">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gold text-white">
                <Icon name="mic" className="h-6 w-6" />
              </div>
              <div>
                <div className="text-2xl font-bold leading-tight">पेंशन साथी</div>
                <div className="text-sm text-white/70">Pension Saathi</div>
              </div>
            </div>
            <p className="mt-6 text-xl leading-snug">{UI.hi.intro}</p>
            <p className="mt-2 text-sm text-white/60">{UI.en.intro}</p>
          </div>
        </div>
        <div className="mx-auto -mt-10 max-w-md px-5 pb-10">
          <div className="rounded-3xl bg-white p-5 shadow-[0_10px_30px_-12px_rgba(59,20,41,0.25)]">
            <div className="flex items-center gap-2 text-sm font-medium text-muted">
              <Icon name="globe" className="h-4 w-4" /> {UI.hi.langPick} · Choose your language
            </div>
            <div className="mt-4 grid gap-2.5">
              {LANGS.map((l) => (
                <button key={l.code} onClick={() => chooseLang(l)}
                  className="group flex items-center justify-between rounded-2xl border border-line bg-white px-4 py-3.5 text-left hover:border-gold">
                  <span>
                    <span className="block text-xl font-semibold text-aubergine">{l.label}</span>
                    <span className="block text-sm text-muted">
                      {l.sub}{l.needsKey && aiOn === false ? " · needs AI key" : ""}
                    </span>
                  </span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-soft-pink text-aubergine group-hover:bg-gold group-hover:text-white">
                    <Icon name="right" className="h-5 w-5" />
                  </span>
                </button>
              ))}
            </div>
            {error && <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          </div>
          <div className="mt-6 flex items-center justify-center gap-2 text-sm text-muted">
            <Icon name="lock" className="h-4 w-4" />
            <span>Your words and papers are used only for your applications.</span>
          </div>
          <div className="mt-4 flex justify-center gap-5 text-sm text-muted">
            <Link href="/about" className="underline-offset-4 hover:underline">About</Link>
            <Link href="/counter" className="underline-offset-4 hover:underline">CSC / office counter</Link>
          </div>
        </div>
      </main>
    );
  }

  const steps: { id: Step; label: string; open: boolean }[] = [
    { id: "talk", label: t.s_talk, open: true },
    { id: "papers", label: t.s_papers, open: resultsReady },
    { id: "apply", label: t.s_apply, open: resultsReady },
    { id: "money", label: t.s_money, open: resultsReady },
  ];
  const activeTab: Step = step === "results" ? "talk" : step;
  const activeIndex = steps.findIndex((s) => s.id === activeTab);
  const state = thinking ? "thinking" : voice.listening ? "listening" : voice.speaking || voice.loading ? "speaking" : "idle";
  const confirmed = claims.filter((c) => c.status === "confirmed" && c.beneficiary !== "child");
  const possible = claims.filter((c) => c.status === "possible" && c.beneficiary !== "child");
  const kidSchemes = claims.filter((c) => c.beneficiary === "child");
  const L3 = (lang in UI ? lang : "en") as "hi" | "te" | "en";
  const docState = (id: string) => docs.find((d) => d.doc_type === id);

  /** Round "hear it" button with idle / loading / playing states. */
  const hearButton = ({ id, text, label, dark = false }: { id: string; text: string; label: string; dark?: boolean }) => {
    const active = speakingId === id;
    const busy = active && voice.loading;
    return (
      <button onClick={() => hear(id, text)} aria-label={label} title={label}
        className={`flex h-11 w-11 flex-none items-center justify-center rounded-full ${
          active ? "bg-gold text-white" : dark ? "bg-white/15 text-white" : "bg-soft-pink text-aubergine"}`}>
        {busy ? <Spinner className="h-5 w-5" /> : active ? <Icon name="stop" className="h-4 w-4" /> : <Icon name="volume" className="h-5 w-5" />}
      </button>
    );
  };

  const PrimaryButton = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
    <button onClick={onClick}
      className="flex w-full items-center justify-center gap-2 rounded-2xl bg-aubergine py-4 text-lg font-semibold text-white shadow-sm">
      {children} <Icon name="right" className="h-5 w-5" />
    </button>
  );

  const SaathiCard = (
    <div className="fade-up w-full rounded-3xl bg-white p-5 shadow-[0_6px_24px_-12px_rgba(59,20,41,0.25)] ring-1 ring-line">
      <div className="flex items-start gap-3">
        <div className="relative flex h-11 w-11 flex-none items-center justify-center rounded-full bg-aubergine text-lg font-bold text-gold-light">
          स
          {speakingId === "reply" && voice.speaking && (
            <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-gold text-white">
              <Bars className="h-2.5 w-2.5" />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted">Saathi</div>
          <p className="mt-0.5 text-xl leading-relaxed text-ink">{reply || "…"}</p>
        </div>
        {reply && hearButton({ id: "reply", text: reply, label: t.replay })}
      </div>
    </div>
  );

  const Section = ({ tone, icon, title }: { tone: "leaf" | "gold" | "amber"; icon: IconName; title: string }) => (
    <h2 className="mt-2 flex w-full items-center gap-2 text-base font-semibold text-ink">
      <span className={`flex h-7 w-7 items-center justify-center rounded-full ${
        tone === "leaf" ? "bg-leaf-soft text-leaf" : tone === "gold" ? "bg-soft-pink text-aubergine" : "bg-amber-soft text-amber-700"}`}>
        <Icon name={icon} className="h-4 w-4" />
      </span>
      {title}
    </h2>
  );

  const schemeCard = (c: ResultClaim) => {
    const active = speakingId === c.scheme_id;
    const maybe = c.status === "possible";
    return (
      <div key={c.scheme_id} className={`fade-up rounded-2xl bg-white p-4 ring-1 transition-shadow ${active ? "shadow-md ring-2 ring-gold" : "ring-line"}`}>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-medium leading-snug text-ink">{c.display_name || c.name}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted">
              <span className={`font-semibold ${maybe ? "text-amber-700" : "text-leaf"}`}>{c.value ? inr(c.value) : "—"}</span>
              <span>{c.one_time ? t.oneTime : t.perYear}</span>
              {c.children > 0 && (
                <span className="inline-flex items-center gap-1"><Icon name="child" className="h-3.5 w-3.5" />{c.children} {t.kids}</span>
              )}
            </div>
          </div>
          {hearButton({ id: c.scheme_id, text: schemeLine(c), label: `${t.replay}: ${c.display_name || c.name}` })}
        </div>
        {maybe && c.to_check.length > 0 && (
          <div className="mt-3 flex gap-2 rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber-900">
            <Icon name="search" className="mt-0.5 h-4 w-4 flex-none" />
            <span>{t.check}: {c.to_check.join(" · ")}</span>
          </div>
        )}
        {c.source_url && (
          <a href={c.source_url} target="_blank" rel="noreferrer"
            className="mt-2 inline-flex items-center gap-1 text-xs text-muted hover:text-aubergine">
            {t.source}: {c.source_url.includes("myscheme") ? "myScheme.gov.in" : new URL(c.source_url).hostname}
            <Icon name="external" className="h-3 w-3" />
          </a>
        )}
      </div>
    );
  };

  return (
    <main ref={mainRef} className="min-h-dvh bg-cream pb-24 text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-aubergine text-gold-light">
              <Icon name="mic" className="h-4 w-4" />
            </div>
            <span className="text-lg font-bold text-aubergine">पेंशन साथी</span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            {caseCode && (
              <span className="rounded-full bg-soft-pink px-3 py-1 font-mono font-semibold tracking-wider text-aubergine">{caseCode}</span>
            )}
            <button onClick={() => { voice.stopSpeaking(); setLang(null); }}
              className="flex items-center gap-1 rounded-full border border-line px-3 py-1 text-aubergine">
              <Icon name="globe" className="h-4 w-4" />{LANGS.find((l) => l.code === lang)?.label}
            </button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-xl items-start px-4 pb-3">
          {steps.map((s, i) => {
            const done = i < activeIndex;
            const here = i === activeIndex;
            return (
              <div key={s.id} className="flex flex-1 items-start">
                <button disabled={!s.open}
                  onClick={() => (s.id === "talk" ? setStep(resultsReady ? "results" : "talk") : s.id === "apply" ? goApply() : setStep(s.id))}
                  className="flex flex-col items-center gap-1 disabled:opacity-100">
                  <span className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold ${
                    here ? "bg-aubergine text-white" : done ? "bg-gold text-white" : s.open ? "bg-soft-pink text-aubergine" : "bg-line text-muted"}`}>
                    {done ? <Icon name="check" className="h-4 w-4" /> : i + 1}
                  </span>
                  <span className={`text-xs ${here ? "font-semibold text-aubergine" : "text-muted"}`}>{s.label}</span>
                </button>
                {i < steps.length - 1 && <span className={`mx-1 mt-4 h-0.5 flex-1 rounded ${i < activeIndex ? "bg-gold" : "bg-line"}`} />}
              </div>
            );
          })}
        </nav>
      </header>

      <section className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 pt-5">
        {/* ───────────── 1. TALK */}
        {step === "talk" && (
          <>
            {SaathiCard}
            {expect === "yes_no" && !pending && (
              <div className="grid w-full grid-cols-3 gap-2.5">
                <button onClick={() => answer("yes")}
                  className="flex flex-col items-center gap-1 rounded-2xl bg-leaf py-4 text-xl font-semibold text-white">
                  <Icon name="check" className="h-7 w-7" strokeWidth={2.5} />{t.yes}
                </button>
                <button onClick={() => answer("no")}
                  className="flex flex-col items-center gap-1 rounded-2xl bg-[#c2414b] py-4 text-xl font-semibold text-white">
                  <Icon name="x" className="h-7 w-7" strokeWidth={2.5} />{t.no}
                </button>
                <button onClick={() => answer("dunno")}
                  className="flex flex-col items-center gap-1 rounded-2xl border border-line bg-white py-4 text-lg font-medium text-ink">
                  <Icon name="help" className="h-7 w-7 text-muted" />{t.dunno}
                </button>
              </div>
            )}

            <div className="relative mt-2 flex h-36 w-36 items-center justify-center">
              {state === "listening" && (<><span className="mic-ring bg-[#c2414b]" /><span className="mic-ring bg-[#c2414b]" style={{ animationDelay: "0.8s" }} /></>)}
              <button onClick={onMic} aria-label={t.tap}
                className={`relative flex h-32 w-32 items-center justify-center rounded-full text-white shadow-[0_12px_30px_-10px_rgba(59,20,41,0.6)] ${
                  state === "listening" ? "bg-[#c2414b]" : state === "speaking" ? "bg-gold" : state === "thinking" ? "bg-aubergine-light" : "bg-aubergine"}`}>
                {state === "thinking" ? <Spinner className="h-12 w-12" />
                  : state === "speaking" ? <Bars className="h-12 w-12" />
                  : <Icon name="mic" className="h-14 w-14" strokeWidth={1.8} />}
              </button>
            </div>
            <p className="text-lg font-semibold text-aubergine">
              {state === "listening" ? t.listening : state === "speaking" ? t.speaking : state === "thinking" ? t.thinking : t.tap}
            </p>
            {voice.listening && voice.transcript && !pending && (
              <p className="max-w-md text-center text-lg text-muted">{voice.transcript}</p>
            )}

            {pending && (
              <div className="fade-up w-full rounded-3xl border border-gold/40 bg-white p-5 shadow-sm">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
                  <Icon name="chat" className="h-4 w-4" /> {t.heard}
                </div>
                <p className="mt-2 text-lg leading-relaxed text-ink">
                  {pending}{voice.listening && voice.transcript ? <span className="text-muted"> {voice.transcript}</span> : ""}
                </p>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button onClick={() => { voice.stopListening(); send(pending); }}
                    className="flex items-center justify-center gap-2 rounded-2xl bg-leaf py-4 text-lg font-semibold text-white">
                    <Icon name="send" className="h-5 w-5" />{t.send}
                  </button>
                  <button onClick={() => { voice.stopListening(); voice.setTranscript(""); setPending(""); }}
                    className="flex items-center justify-center gap-2 rounded-2xl border border-line bg-white py-4 text-lg font-medium text-ink">
                    <Icon name="redo" className="h-5 w-5" />{t.again}
                  </button>
                </div>
                <p className="mt-3 text-center text-sm text-muted">{t.sayHint}</p>
              </div>
            )}
            {!voice.supported && !serverStt && (
              <p className="text-center text-sm text-muted">Speech recognition needs Chrome or Edge. Use the helper options below.</p>
            )}
          </>
        )}

        {/* ───────────── results */}
        {step === "results" && (
          <>
            {SaathiCard}
            <div className="w-full overflow-hidden rounded-3xl bg-aubergine p-6 text-white">
              <div className="text-sm text-white/70">{t.owed}</div>
              {sums.yearly > 0 && (
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-4xl font-bold text-gold-light">{inr(sums.yearly)}</span>
                  <span className="text-white/80">{t.perYear}</span>
                </div>
              )}
              {sums.once > 0 && (
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold text-gold-light">+ {inr(sums.once)}</span>
                  <span className="text-white/80">{t.oneTime}</span>
                </div>
              )}
              {!sums.yearly && !sums.once && <div className="mt-1 text-2xl text-gold-light">—</div>}
            </div>
            {confirmed.length > 0 && <Section tone="leaf" icon="check" title={t.sure} />}
            <div className="grid w-full gap-2.5">{confirmed.map((c) => schemeCard(c))}</div>
            {kidSchemes.length > 0 && <Section tone="gold" icon="child" title={t.forKids} />}
            <div className="grid w-full gap-2.5">{kidSchemes.map((c) => schemeCard(c))}</div>
            {possible.length > 0 && <Section tone="amber" icon="search" title={t.maybe} />}
            <div className="grid w-full gap-2.5">{possible.map((c) => schemeCard(c))}</div>
            <PrimaryButton onClick={() => setStep("papers")}>{t.nextPapers}</PrimaryButton>
            <button onClick={() => setStep("talk")} className="flex items-center gap-1.5 text-sm text-muted">
              <Icon name="mic" className="h-4 w-4" />{t.tap}
            </button>
          </>
        )}

        {/* ───────────── 2. PAPERS */}
        {step === "papers" && (
          <>
            {SaathiCard}
            <button onClick={() => setAskDigi(true)}
              className="flex w-full items-center gap-4 rounded-3xl bg-[#1b4d9b] p-5 text-left text-white">
              <span className="flex h-12 w-12 flex-none items-center justify-center rounded-2xl bg-white/15">
                <Icon name="shield" className="h-6 w-6" />
              </span>
              <span className="flex-1">
                <span className="block text-lg font-semibold">{t.dl}</span>
                <span className="mt-0.5 block text-sm text-white/75">{t.dlSub}</span>
              </span>
              <Icon name="right" className="h-5 w-5 text-white/70" />
            </button>
            {askDigi && (
              <div className="fade-up w-full rounded-3xl bg-white p-5 ring-2 ring-[#1b4d9b]/30">
                <p className="text-lg leading-relaxed text-ink">{t.dlAsk}</p>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button onClick={digilocker} className="flex items-center justify-center gap-2 rounded-2xl bg-leaf py-3.5 text-lg font-semibold text-white">
                    <Icon name="check" className="h-5 w-5" />{t.dlYes}
                  </button>
                  <button onClick={() => setAskDigi(false)} className="rounded-2xl border border-line bg-white py-3.5 text-lg text-ink">{t.dlNo}</button>
                </div>
                <p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><Icon name="info" className="h-3.5 w-3.5" />{t.sim}</p>
              </div>
            )}
            <div className="grid w-full grid-cols-2 gap-2.5">
              {DOCS.map((d) => {
                const st = docState(d.id);
                const dup = dups.some((x) => x.doc_type === d.id);
                return (
                  <button key={d.id} onClick={() => { pendingDoc.current = d.id; fileRef.current?.click(); }}
                    className={`rounded-2xl bg-white p-4 text-left ring-1 ${dup ? "ring-red-300" : st ? "ring-leaf/40" : "ring-line"}`}>
                    <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${st ? "bg-leaf-soft text-leaf" : "bg-soft-pink text-aubergine"}`}>
                      <Icon name={d.icon} className="h-6 w-6" />
                    </span>
                    <div className="mt-3 font-semibold text-ink">{d[L3]}</div>
                    <div className={`mt-1 flex items-center gap-1 text-xs ${st ? "text-leaf" : "text-muted"}`}>
                      {st ? <Icon name="check" className="h-3.5 w-3.5" /> : <Icon name="camera" className="h-3.5 w-3.5" />}
                      {st ? (st.verified ? t.verified : t.photoLbl) : t.photo}
                    </div>
                    {dup && <div className="mt-1 flex items-start gap-1 text-xs text-red-600"><Icon name="alert" className="h-3.5 w-3.5 flex-none" />{t.dup}</div>}
                  </button>
                );
              })}
            </div>
            <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadDoc(f); e.target.value = ""; }} />
            <button onClick={samplePapers} className="text-sm text-muted underline-offset-4 hover:underline">{t.sample}</button>
            {declaration && <pre className="w-full whitespace-pre-wrap rounded-2xl bg-white p-4 text-xs text-ink ring-1 ring-line">{declaration}</pre>}
            <PrimaryButton onClick={goApply}>{t.nextApply}</PrimaryButton>
          </>
        )}

        {/* ───────────── 3. APPLY */}
        {step === "apply" && (
          <>
            <div className="w-full rounded-3xl bg-aubergine p-6 text-center text-white">
              <div className="text-sm text-white/70">{t.code}</div>
              <div className="mt-2 font-mono text-5xl font-bold tracking-[0.25em] text-gold-light">{caseCode}</div>
              <div className="mt-2 text-sm text-white/75">{t.codeSub}</div>
              <div className="mt-4 flex justify-center">
                {hearButton({ id: "code", dark: true, text: `${t.code}: ${caseCode.split("").join(" ")}`, label: t.replay })}
              </div>
            </div>
            <div className="w-full rounded-3xl bg-white p-5 ring-1 ring-line">
              <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
                <Icon name="pin" className="h-5 w-5 text-gold" />{t.where}
              </h2>
              {offices.length === 0 && <div className="mt-3 flex justify-center text-muted"><Spinner /></div>}
              <div className="mt-2 divide-y divide-line">
                {offices.map((o) => (
                  <div key={o.office} className="flex gap-3 py-3">
                    <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-soft-pink text-aubergine">
                      <Icon name="building" className="h-5 w-5" />
                    </span>
                    <div>
                      <div className="font-semibold text-ink">{o.office}</div>
                      <div className="text-sm text-muted">{o.schemes.join(" · ")}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="grid w-full grid-cols-2 gap-2.5">
              <Link href={`/packet/${widowId}?k=${encodeURIComponent(key)}`} target="_blank"
                className="flex flex-col items-center gap-2 rounded-2xl bg-white p-4 text-center font-semibold text-ink ring-1 ring-line">
                <Icon name="printer" className="h-6 w-6 text-gold" />{t.packet}
              </Link>
              <Link href={`/forms/${widowId}?k=${encodeURIComponent(key)}`} target="_blank"
                className="flex flex-col items-center gap-2 rounded-2xl bg-white p-4 text-center font-semibold text-ink ring-1 ring-line">
                <Icon name="form" className="h-6 w-6 text-gold" />{t.forms}
              </Link>
            </div>
            <p className="flex gap-2 text-sm text-muted"><Icon name="info" className="mt-0.5 h-4 w-4 flex-none" />{t.counterNote}</p>
            <PrimaryButton onClick={() => setStep("money")}>{t.nextMoney}</PrimaryButton>
          </>
        )}

        {/* ───────────── 4. MONEY */}
        {step === "money" && (
          <>
            <div className="flex w-full items-center justify-between">
              <h2 className="flex items-center gap-2 text-xl font-semibold text-ink">
                <Icon name="wallet" className="h-6 w-6 text-gold" />{t.track}
              </h2>
              <button onClick={loadTrack} className="flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-sm text-aubergine">
                <Icon name="refresh" className="h-4 w-4" />{t.refresh}
              </button>
            </div>
            {tracking.filter((c) => c.status !== "possible").map((c) => (
              <div key={c.id} className={`w-full rounded-2xl bg-white p-4 ring-1 ${c.overdue ? "ring-red-300" : "ring-line"}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-ink">{c.name}</div>
                  <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${
                    c.status === "received" ? "bg-leaf-soft text-leaf" : c.overdue ? "bg-red-50 text-red-700" : "bg-soft-pink text-aubergine"}`}>
                    {c.overdue && <Icon name="clock" className="h-3.5 w-3.5" />}{c.overdue ? t.late : c.status_label}
                  </span>
                </div>
                {c.ack_number ? (
                  <div className="mt-2 text-sm text-muted">
                    {t.ack}: <b className="font-mono text-ink">{c.ack_number}</b> · {c.office}{c.expected_by ? ` · ${t.expected}: ${c.expected_by}` : ""}
                  </div>
                ) : (
                  <div className="mt-2 text-sm text-muted">{t.notFiled}</div>
                )}
                {c.events.length > 0 && (
                  <ol className="mt-3 space-y-1.5 border-l-2 border-line pl-4 text-xs text-muted">
                    {c.events.map((e, i) => (
                      <li key={i} className="relative">
                        <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-gold" />
                        {e.at.slice(0, 10)} · {e.status}{e.note ? ` — ${e.note}` : ""}
                      </li>
                    ))}
                  </ol>
                )}
                {c.ack_number && c.status !== "received" && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button onClick={() => checkin(c.id, true)} className="flex items-center justify-center gap-1.5 rounded-xl bg-leaf py-3 font-semibold text-white">
                      <Icon name="check" className="h-4 w-4" />{t.came}
                    </button>
                    <button onClick={() => checkin(c.id, false)} className="rounded-xl border border-line bg-white py-3 text-ink">{t.notYet}</button>
                  </div>
                )}
                {c.grievance && (
                  <button onClick={() => setLetter(c.grievance || null)}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-red-50 py-2.5 text-sm font-medium text-red-700">
                    <Icon name="file" className="h-4 w-4" />{t.letter}
                  </button>
                )}
              </div>
            ))}
            {letter && (
              <div className="w-full rounded-2xl bg-white p-4 ring-1 ring-red-200">
                <pre className="whitespace-pre-wrap font-serif text-sm">{letter}</pre>
                <div className="mt-3 flex gap-2">
                  <button onClick={() => navigator.clipboard?.writeText(letter)} className="flex items-center gap-1.5 rounded-full bg-soft-pink px-4 py-2 text-sm text-aubergine">
                    <Icon name="copy" className="h-4 w-4" />Copy
                  </button>
                  <button onClick={() => setLetter(null)} className="flex items-center gap-1.5 rounded-full border border-line px-4 py-2 text-sm">
                    <Icon name="x" className="h-4 w-4" />Close
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {error && <p className="flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700"><Icon name="alert" className="h-4 w-4" />{error}</p>}

        {/* helper options, out of the widow's way */}
        <div className="mt-6 w-full border-t border-line pt-4 text-center">
          <button onClick={() => setHelper((h) => !h)} className="inline-flex items-center gap-1.5 text-sm text-muted">
            <Icon name="keyboard" className="h-4 w-4" />{t.helper}
          </button>
          {helper && (
            <div className="mt-3 grid gap-2 text-left">
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (step !== "talk") setStep("talk"); send(typed); setTyped(""); }}>
                <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t.type}
                  className="h-12 flex-1 rounded-full border border-line bg-white px-4 outline-none focus:ring-2 focus:ring-gold" />
                <button className="flex h-12 w-12 items-center justify-center rounded-full bg-aubergine text-white" disabled={!typed.trim()} aria-label={t.send}>
                  <Icon name="send" className="h-5 w-5" />
                </button>
              </form>
              <div className="mt-1 text-xs font-semibold uppercase tracking-wide text-muted">{t.samples}</div>
              {SAMPLES.filter((s) => s.lang === lang || lang === "en").map((s) => (
                <button key={s.title} onClick={() => { setStep("talk"); setPending(s.text); }}
                  className="rounded-xl bg-white p-3 text-left text-sm ring-1 ring-line">
                  <div className="font-semibold text-aubergine">{s.title}</div>
                  <div className="mt-1 line-clamp-2 text-muted">“{s.text}”</div>
                </button>
              ))}
              {widowId && (
                <Link href={`/dashboard/${widowId}?k=${encodeURIComponent(key)}`} target="_blank" className="text-xs text-muted underline">Agent console</Link>
              )}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
