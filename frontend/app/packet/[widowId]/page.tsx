"use client";

/**
 * Office-ready claim packet, in her language (with an English copy for the
 * office). Saathi can read the whole packet — or any one scheme — aloud, and
 * the WhatsApp button shares a clean, readable summary with a helper.
 */

import { use, useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { useVoice, type VoiceLang } from "@/hooks/useVoice";
import { API_URL, ONE_TIME_SCHEME_IDS } from "@/lib/api";

interface PacketScheme {
  scheme_id: string;
  name: string;
  name_en?: string;
  authority: string | null;
  benefit: string | null;
  amount: number;
  status: string;
  tracking_id: string | null;
  where_to_apply: string | null;
  office: string;
  documents: { doc: string; hint: string | null }[];
  readiness: "ready" | "needs_documents" | "action_needed";
  watch_out: string[];
}

interface Packet {
  widow_id: string;
  lang: string;
  profile: {
    name: string | null;
    state: string | null;
    district: string | null;
    age: number | null;
    children_count: number | null;
    husband_occupation: string | null;
    husband_name?: string;
    language: string;
  };
  generated_at: string;
  total: number;
  schemes: PacketScheme[];
  offices: { office: string; schemes: string[] }[];
  documents_on_file: string[];
  name_issues: unknown[];
  declaration: string | null;
  recovery_steps: { doc: string; where: string; bring: string }[];
  is_sample: boolean;
  translated: boolean;
}

type L = "hi" | "te" | "en";

const T: Record<L, Record<string, string>> = {
  hi: {
    title: "दावा पैकेट", preparing: "आपका पैकेट आपकी भाषा में तैयार हो रहा है…", failed: "पैकेट नहीं खुल सका। फिर से कोशिश करें।",
    print: "प्रिंट / PDF सेव करें", whatsapp: "WhatsApp पर भेजें", read: "पूरा पैकेट सुनें", stop: "रोकें", listen: "सुनें",
    english: "English (दफ़्तर के लिए)", own: "हिन्दी", sample: "डेमो पैकेट: नमूना कागज़ों से बना है, असली नहीं।",
    preparedBy: "पेंशन साथी ने आपकी बोली हुई बातों से तैयार किया", ref: "संदर्भ",
    applicant: "आवेदक", husband: "दिवंगत पति", place: "ज़िला / राज्य", age: "उम्र", children: "बच्चे", work: "पति का काम",
    docsWith: "आपके पास के कागज़", none: "अभी कोई नहीं", totalLbl: "आपका कुल हक़ (सालाना + एक बार)", schemes: "योजनाएँ",
    where: "कहाँ जाएँ", carry: "योजनाएँ और साथ ले जाने वाले कागज़", applyAt: "कहाँ आवेदन करें", statusLbl: "स्थिति",
    oneTime: "एक बार", perYear: "/ साल", risks: "आवेदन अक्सर इन वजहों से रुकता है", missing: "खोए कागज़ वापस पाना",
    decl: "नाम में अंतर — स्व-घोषणा पत्र", footer: "पेंशन साथी सरकारी नियमों के आधार पर सलाह देता है। अंतिम फ़ैसला दफ़्तर करता है।",
    ready: "आवेदन के लिए तैयार", needs_documents: "एक कागज़ की फ़ोटो चाहिए", action_needed: "दफ़्तर जाना होगा",
    shared: "WhatsApp खुल गया", notTranslated: "कुछ जानकारी अभी अंग्रेज़ी में है (AI अनुवाद उपलब्ध नहीं)।",
    late: "दिवंगत", waSchemes: "योजनाएँ", waPapers: "साथ ले जाएँ", waDecl: "नाम में अंतर है — स्व-घोषणा पत्र पैकेट में है",
  },
  te: {
    title: "క్లెయిమ్ ప్యాకెట్", preparing: "మీ ప్యాకెట్ మీ భాషలో సిద్ధమవుతోంది…", failed: "ప్యాకెట్ తెరవలేకపోయాం. మళ్ళీ ప్రయత్నించండి.",
    print: "ప్రింట్ / PDF సేవ్", whatsapp: "WhatsApp లో పంపండి", read: "మొత్తం ప్యాకెట్ వినండి", stop: "ఆపండి", listen: "వినండి",
    english: "English (ఆఫీసు కోసం)", own: "తెలుగు", sample: "డెమో ప్యాకెట్: నమూనా కాగితాలతో తయారైంది, నిజమైనవి కావు.",
    preparedBy: "మీరు చెప్పిన మాటలతో పెన్షన్ సాథీ తయారు చేసింది", ref: "సూచన",
    applicant: "దరఖాస్తుదారు", husband: "దివంగత భర్త", place: "జిల్లా / రాష్ట్రం", age: "వయస్సు", children: "పిల్లలు", work: "భర్త పని",
    docsWith: "మీ దగ్గర ఉన్న కాగితాలు", none: "ఇంకా ఏమీ లేవు", totalLbl: "మీ మొత్తం హక్కు (సంవత్సరానికి + ఒకసారి)", schemes: "పథకాలు",
    where: "ఎక్కడికి వెళ్ళాలి", carry: "పథకాలు, తీసుకెళ్ళాల్సిన కాగితాలు", applyAt: "ఎక్కడ దరఖాస్తు చేయాలి", statusLbl: "స్థితి",
    oneTime: "ఒకసారి", perYear: "/ సంవత్సరం", risks: "దరఖాస్తులు సాధారణంగా ఈ కారణాల వల్ల ఆగుతాయి", missing: "పోయిన కాగితాలు తిరిగి పొందడం",
    decl: "పేరులో తేడా — స్వీయ ప్రకటన", footer: "పెన్షన్ సాథీ ప్రభుత్వ నియమాల ఆధారంగా సలహా ఇస్తుంది. తుది నిర్ణయం ఆఫీసుదే.",
    ready: "దరఖాస్తుకు సిద్ధం", needs_documents: "ఒక కాగితం ఫోటో కావాలి", action_needed: "ఆఫీసుకు వెళ్ళాలి",
    shared: "WhatsApp తెరుచుకుంది", notTranslated: "కొంత సమాచారం ఇంకా ఆంగ్లంలో ఉంది (AI అనువాదం అందుబాటులో లేదు).",
    late: "దివంగత", waSchemes: "పథకాలు", waPapers: "తీసుకెళ్ళాల్సినవి", waDecl: "పేరులో తేడా ఉంది — స్వీయ ప్రకటన ప్యాకెట్‌లో ఉంది",
  },
  en: {
    title: "Claim packet", preparing: "Preparing your packet…", failed: "Could not open this packet. Please try again.",
    print: "Print / Save as PDF", whatsapp: "Share on WhatsApp", read: "Read the packet aloud", stop: "Stop", listen: "Listen",
    english: "English (for the office)", own: "English", sample: "Demo packet: built from sample documents, not real ones.",
    preparedBy: "Prepared by Pension Saathi from the applicant's spoken answers", ref: "Reference",
    applicant: "Applicant", husband: "Late husband", place: "District / State", age: "Age", children: "Children", work: "Husband's work",
    docsWith: "Documents already with her", none: "none yet", totalLbl: "Total she is entitled to (yearly + one-time)", schemes: "schemes",
    where: "Where to go", carry: "Schemes and papers to carry", applyAt: "Apply at", statusLbl: "Status",
    oneTime: "one-time", perYear: "/ year", risks: "Common rejection reasons", missing: "Getting missing papers back",
    decl: "Name mismatch — self-declaration", footer: "Pension Saathi gives guidance from public scheme rules. Final eligibility is decided by the office.",
    ready: "Ready to file", needs_documents: "Needs a photo of a document", action_needed: "Needs an office visit",
    shared: "WhatsApp opened", notTranslated: "", late: "Late", waSchemes: "Schemes", waPapers: "Papers to carry", waDecl: "Name mismatch found — self-declaration is in the packet",
  },
};

const OWN_LABEL: Record<string, string> = { hi: "हिन्दी", te: "తెలుగు", ta: "தமிழ்", kn: "ಕನ್ನಡ", mr: "मराठी" };
const inr = (n: number) => "₹" + n.toLocaleString("en-IN");

export default function PacketPage({ params }: { params: Promise<{ widowId: string }> }) {
  const { widowId } = use(params);
  const voice = useVoice("hi-IN");
  const [ownLang, setOwnLang] = useState<string | null>(null);
  const [view, setView] = useState<string | null>(null); // language being shown
  const [packets, setPackets] = useState<Record<string, Packet>>({});
  const [error, setError] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);

  const load = useCallback(
    (lang?: string) => {
      setError(false);
      fetch(`${API_URL}/widow/${widowId}/packet?k=${encodeURIComponent(new URLSearchParams(window.location.search).get("k") || "")}${lang ? `&lang=${lang}` : ""}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((p: Packet) => {
          setPackets((old) => ({ ...old, [p.lang]: p }));
          if (!lang) {
            setOwnLang(p.lang);
            setView(p.lang);
          }
        })
        .catch(() => setError(true));
    },
    [widowId]
  );

  useEffect(() => {
    load();
    fetch(`${API_URL}/voice/capabilities`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => c && voice.setPreferServer(!!c.server_tts))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useEffect(() => {
    if (!voice.speaking && !voice.loading) setSpeakingKey(null);
  }, [voice.speaking, voice.loading]);

  const packet = view ? packets[view] : null;
  const ui = T[(view && view in T ? view : "en") as L];

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const switchTo = (lang: string) => {
    setView(lang);
    if (!packets[lang]) load(lang);
  };

  if (error)
    return (
      <div className="p-8 text-center">
        <p className="text-red-700">{T.en.failed}</p>
        <button onClick={() => load(view ?? undefined)} className="btn mt-4 rounded-full bg-aubergine px-5 py-2 text-white">
          ↻ Retry
        </button>
      </div>
    );
  if (!packet)
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-8 text-center text-aubergine">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-soft-pink border-t-gold" />
        <p className="text-lg">{(ownLang && T[ownLang as L]?.preparing) || T.hi.preparing}</p>
        <p className="text-sm text-gray-500">{T.en.preparing}</p>
      </div>
    );

  const p = packet.profile;
  const L_ = (packet.lang in T ? packet.lang : "en") as L;
  const speechLang = (`${packet.lang}-IN`) as VoiceLang;
  const amountLabel = (s: PacketScheme) => (ONE_TIME_SCHEME_IDS.has(s.scheme_id) ? T[L_].oneTime : T[L_].perYear);
  const place = [p.district, p.state].filter(Boolean).join(", ");

  const say = (key: string, text: string) => {
    voice.unlockAudio();
    if (speakingKey === key) {
      voice.stopSpeaking();
      setSpeakingKey(null);
      return;
    }
    voice.stopSpeaking();
    voice.setLang(speechLang);
    setSpeakingKey(key);
    voice.speak(text, true);
  };

  const schemeSpeech = (s: PacketScheme, i: number) =>
    L_ === "hi"
      ? `${i + 1}. ${s.name}: ${inr(s.amount)} ${amountLabel(s)}. आवेदन: ${s.office}। साथ ले जाएँ: ${s.documents.map((d) => d.doc).join(", ")}।`
      : L_ === "te"
        ? `${i + 1}. ${s.name}: ${inr(s.amount)} ${amountLabel(s)}. దరఖాస్తు: ${s.office}. తీసుకెళ్ళండి: ${s.documents.map((d) => d.doc).join(", ")}.`
        : `${i + 1}. ${s.name}: ${inr(s.amount)} ${amountLabel(s)}. Apply at ${s.office}. Carry: ${s.documents.map((d) => d.doc).join(", ")}.`;

  const wholeSpeech = () => {
    const head =
      L_ === "hi"
        ? `${p.name || "बहन"} जी, आपके पैकेट में ${packet.schemes.length} योजनाएँ हैं, कुल लगभग ${inr(packet.total)}। सबसे पहले ${packet.offices[0]?.office || "दफ़्तर"} जाइए।`
        : L_ === "te"
          ? `${p.name || "అక్కా"} గారు, మీ ప్యాకెట్‌లో ${packet.schemes.length} పథకాలు ఉన్నాయి, మొత్తం సుమారు ${inr(packet.total)}. ముందుగా ${packet.offices[0]?.office || "ఆఫీసు"} కి వెళ్ళండి.`
          : `${p.name || "Sister"}, your packet has ${packet.schemes.length} schemes, about ${inr(packet.total)} in total. First go to ${packet.offices[0]?.office || "the office"}.`;
    return [head, ...packet.schemes.slice(0, 3).map(schemeSpeech)].join(" ");
  };

  const whatsappText = () => {
    const t = T[L_];
    const lines = [
      `*${L_ === "hi" ? "पेंशन साथी" : L_ === "te" ? "పెన్షన్ సాథీ" : "Pension Saathi"} — ${t.title}*`,
      "",
      `*${p.name || "—"}*${place ? ` · ${place}` : ""}`,
      `*${t.totalLbl}:* ${inr(packet.total)} (${packet.schemes.length} ${t.schemes})`,
      "",
      `*${t.waSchemes}:*`,
      ...packet.schemes.map((s, i) => `${i + 1}. ${s.name} — ${inr(s.amount)} ${amountLabel(s)}`),
      "",
      `*${t.where}:*`,
      ...packet.offices.map((o) => `• ${o.office}`),
    ];
    const docs = Array.from(new Set(packet.schemes.flatMap((s) => s.documents.map((d) => d.doc)))).slice(0, 6);
    if (docs.length) lines.push("", `*${t.waPapers}:*`, ...docs.map((d) => `• ${d}`));
    if (packet.declaration) lines.push("", `! ${t.waDecl}`);
    lines.push("", `${typeof window !== "undefined" ? window.location.href : ""}`, "", `— ${L_ === "hi" ? "पेंशन साथी से भेजा गया" : L_ === "te" ? "పెన్షన్ సాథీ నుండి పంపబడింది" : "Sent from Pension Saathi"}`);
    return lines.join("\n");
  };

  const shareWhatsApp = () => {
    window.open(`https://wa.me/?text=${encodeURIComponent(whatsappText())}`, "_blank", "noopener");
    flash(ui.shared);
  };

  const t = ui;
  return (
    <main className="mx-auto max-w-3xl bg-white p-6 text-gray-900 print:p-0">
      <div className="sticky top-0 z-10 -mx-6 mb-6 flex flex-wrap items-center gap-2 bg-white/95 px-6 py-3 shadow-sm backdrop-blur print:hidden">
        <button onClick={() => window.print()} className="btn inline-flex items-center gap-2 rounded-full bg-aubergine px-5 py-2 text-white">
          <Icon name="printer" className="h-4 w-4" />{t.print}
        </button>
        <button onClick={shareWhatsApp} className="btn inline-flex items-center gap-2 rounded-full bg-wa-green px-5 py-2 text-white">
          <Icon name="send" className="h-4 w-4" />{t.whatsapp}
        </button>
        <button
          onClick={() => say("all", wholeSpeech())}
          className={`btn inline-flex items-center gap-2 rounded-full px-5 py-2 ${speakingKey === "all" ? "animate-pulse bg-gold text-white" : "bg-soft-pink text-aubergine"}`}
        >
          <Icon name={speakingKey === "all" ? "stop" : "volume"} className="h-4 w-4" />{speakingKey === "all" ? t.stop : t.read}
        </button>
        {ownLang && ownLang !== "en" && (
          <div className="ml-auto flex overflow-hidden rounded-full border border-aubergine text-sm">
            <button
              onClick={() => switchTo(ownLang)}
              className={`btn px-3 py-1.5 ${view === ownLang ? "bg-aubergine text-white" : "text-aubergine"}`}
            >
              {OWN_LABEL[ownLang] || ownLang}
            </button>
            <button
              onClick={() => switchTo("en")}
              className={`btn px-3 py-1.5 ${view === "en" ? "bg-aubergine text-white" : "text-aubergine"}`}
            >
              {T[(ownLang in T ? ownLang : "en") as L].english}
            </button>
          </div>
        )}
      </div>

      {toast && (
        <div className="fixed bottom-6 left-1/2 z-20 -translate-x-1/2 rounded-full bg-aubergine px-5 py-2 text-white shadow-lg print:hidden">
          {toast}
        </div>
      )}

      {packet.is_sample && <p className="mb-4 rounded bg-yellow-50 p-2 text-sm text-yellow-800">{t.sample}</p>}
      {!packet.translated && packet.lang !== "en" && t.notTranslated && (
        <p className="mb-4 rounded bg-blue-50 p-2 text-sm text-blue-800">{t.notTranslated}</p>
      )}

      <header className="border-b-4 border-aubergine pb-3">
        <h1 className="text-2xl font-bold text-aubergine">{t.title} · {T.en.title}</h1>
        <p className="text-sm text-gray-600">
          {t.preparedBy} · {new Date(packet.generated_at).toLocaleDateString("en-IN")} · {t.ref}: PS-{packet.widow_id.toUpperCase()}
        </p>
      </header>

      <section className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
        <div><b>{t.applicant}:</b> {p.name || "—"}</div>
        <div><b>{t.husband}:</b> {p.husband_name || "—"}</div>
        <div><b>{t.place}:</b> {place || "—"}</div>
        <div><b>{t.age}:</b> {p.age ?? "—"}</div>
        <div><b>{t.children}:</b> {p.children_count ?? "—"}</div>
        <div><b>{t.work}:</b> {p.husband_occupation || "—"}</div>
        <div className="col-span-2"><b>{t.docsWith}:</b> {packet.documents_on_file.join(", ").replace(/_/g, " ") || t.none}</div>
      </section>

      <section className="mt-5 rounded-lg bg-soft-pink p-4">
        <div className="text-sm text-gray-600">{t.totalLbl}</div>
        <div className="text-3xl font-bold text-aubergine">{inr(packet.total)}</div>
        <div className="text-sm text-gray-600">{packet.schemes.length} {t.schemes}</div>
      </section>

      <section className="mt-5">
        <h2 className="text-lg font-bold text-aubergine"><Icon name="pin" className="mr-1 inline h-5 w-5 text-saffron" />{t.where}</h2>
        {packet.offices.map((o) => (
          <div key={o.office} className="mt-2 text-sm">
            <b>{o.office}</b> — {o.schemes.join(", ")}
          </div>
        ))}
      </section>

      <section className="mt-5">
        <h2 className="text-lg font-bold text-aubergine"><Icon name="form" className="mr-1 inline h-5 w-5 text-saffron" />{t.carry}</h2>
        {packet.schemes.map((s, i) => {
          const key = `s${i}`;
          const active = speakingKey === key;
          return (
            <div
              key={s.scheme_id}
              className={`mt-3 break-inside-avoid rounded-lg border p-3 text-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-gold hover:shadow-md ${active ? "border-gold bg-amber-50 shadow-md" : "border-gray-200"}`}
            >
              <div className="flex items-start justify-between gap-3">
                <b>{i + 1}. {s.name}</b>
                <div className="flex items-center gap-2">
                  <span className="whitespace-nowrap font-bold text-aubergine">
                    {inr(s.amount)} {amountLabel(s)}
                  </span>
                  <button
                    onClick={() => say(key, schemeSpeech(s, i))}
                    aria-label={t.listen}
                    title={t.listen}
                    className={`btn inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs print:hidden ${active ? "animate-pulse bg-gold text-white" : "bg-soft-pink text-aubergine"}`}
                  >
                    <Icon name={active ? "stop" : "volume"} className="h-4 w-4" />{active ? t.stop : t.listen}
                  </button>
                </div>
              </div>
              {s.name_en && view !== "en" && <div className="text-xs text-gray-500">{s.name_en.split(" / ").pop()}</div>}
              <div className="mt-1 text-gray-600">{s.benefit}</div>
              <div className="mt-1"><b>{t.applyAt}:</b> {s.where_to_apply}</div>
              <div><b>{t.statusLbl}:</b> {t[s.readiness] || s.readiness}{s.tracking_id ? ` · ${s.tracking_id}` : ""}</div>
              <ul className="mt-1 list-disc pl-5">
                {s.documents.map((d) => (
                  <li key={d.doc}>
                    ☐ {d.doc}
                    {d.hint ? <span className="text-gray-500"> — {d.hint}</span> : null}
                  </li>
                ))}
              </ul>
              {s.watch_out.length > 0 && (
                <div className="mt-1 text-xs text-red-700"><Icon name="alert" className="mr-1 inline h-3.5 w-3.5" />{t.risks}: {s.watch_out.join("; ")}</div>
              )}
            </div>
          );
        })}
      </section>

      {packet.recovery_steps.length > 0 && (
        <section className="mt-5 break-inside-avoid">
          <h2 className="text-lg font-bold text-aubergine"><Icon name="search" className="mr-1 inline h-5 w-5 text-saffron" />{t.missing}</h2>
          {packet.recovery_steps.map((r) => (
            <div key={r.doc} className="mt-2 text-sm">
              <b>{r.doc}:</b> {r.where}. <span className="text-gray-600">{r.bring}</span>
            </div>
          ))}
        </section>
      )}

      {packet.declaration && (
        <section className="mt-6 break-before-page">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-aubergine"><Icon name="scroll" className="mr-1 inline h-5 w-5 text-saffron" />{t.decl}</h2>
            <button
              onClick={() => say("decl", packet.declaration || "")}
              className={`btn inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs print:hidden ${speakingKey === "decl" ? "animate-pulse bg-gold text-white" : "bg-soft-pink text-aubergine"}`}
            >
              <Icon name={speakingKey === "decl" ? "stop" : "volume"} className="h-4 w-4" />{speakingKey === "decl" ? t.stop : t.listen}
            </button>
          </div>
          <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-gray-300 p-4 font-serif text-sm">{packet.declaration}</pre>
        </section>
      )}

      <footer className="mt-8 border-t pt-2 text-xs text-gray-500">{t.footer}</footer>
    </main>
  );
}
