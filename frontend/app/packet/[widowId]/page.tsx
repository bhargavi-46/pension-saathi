"use client";

/**
 * Office-ready claim packet. She never has to read this — it is for the
 * clerk, the CSC operator or the ASHA worker helping her. Print it or save
 * it as a PDF and carry it to the office.
 */

import { use, useEffect, useState } from "react";
import { API_URL, ONE_TIME_SCHEME_IDS } from "@/lib/api";

interface PacketScheme {
  scheme_id: string;
  name: string;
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
  name_issues: { doc_a: string; name_a: string; doc_b: string; name_b: string }[];
  declaration: string | null;
  recovery_steps: { doc: string; where: string; bring: string }[];
  is_sample: boolean;
}

const inr = (n: number) => "₹" + n.toLocaleString("en-IN");
const READY_LABEL = {
  ready: "Ready to file",
  needs_documents: "Needs a photo of a document",
  action_needed: "Needs an office visit",
};

export default function PacketPage({ params }: { params: Promise<{ widowId: string }> }) {
  const { widowId } = use(params);
  const [packet, setPacket] = useState<Packet | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/widow/${widowId}/packet`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setPacket)
      .catch(() => setError("Could not load this packet."));
  }, [widowId]);

  if (error) return <p className="p-8 text-red-700">{error}</p>;
  if (!packet) return <p className="p-8 text-gray-500">Preparing the packet…</p>;

  const p = packet.profile;
  const lang = (p.language || "hi-IN").split("-")[0];
  const summary =
    `Pension Saathi claim packet for ${p.name || "her"} (${[p.district, p.state].filter(Boolean).join(", ")}): ` +
    `${packet.schemes.length} schemes, about ${inr(packet.total)}. ` +
    packet.schemes.slice(0, 5).map((s) => `${s.name.split(" / ").pop()} ${inr(s.amount)}`).join("; ");

  const readAloud = () => {
    const spoken =
      lang === "hi"
        ? `${p.name || "बहन"} जी, आपके पैकेट में ${packet.schemes.length} योजनाएँ हैं, कुल लगभग ${inr(packet.total)}। इसे प्रिंट करके ${packet.offices[0]?.office || "दफ़्तर"} ले जाइए।`
        : lang === "te"
          ? `${p.name || "అక్కా"} గారు, మీ ప్యాకెట్‌లో ${packet.schemes.length} పథకాలు ఉన్నాయి, మొత్తం సుమారు ${inr(packet.total)}. దీన్ని ప్రింట్ చేసి ఆఫీసుకు తీసుకెళ్ళండి.`
          : `${p.name || "Sister"}, your packet has ${packet.schemes.length} schemes, about ${inr(packet.total)} in total. Print it and take it to ${packet.offices[0]?.office || "the office"}.`;
    const u = new SpeechSynthesisUtterance(spoken);
    u.lang = `${lang}-IN`;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  };

  return (
    <main className="mx-auto max-w-3xl bg-white p-6 text-gray-900 print:p-0">
      <div className="mb-6 flex flex-wrap gap-2 print:hidden">
        <button onClick={() => window.print()} className="rounded-full bg-aubergine px-5 py-2 text-white">
          🖨️ Print / Save as PDF
        </button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(summary)}`}
          target="_blank"
          rel="noreferrer"
          className="rounded-full bg-wa-green px-5 py-2 text-white"
        >
          Share on WhatsApp
        </a>
        <button onClick={readAloud} className="rounded-full bg-soft-pink px-5 py-2 text-aubergine">
          🔊 Read aloud
        </button>
      </div>

      {packet.is_sample && (
        <p className="mb-4 rounded bg-yellow-50 p-2 text-sm text-yellow-800">
          Demo packet: built from sample documents, not real ones.
        </p>
      )}

      <header className="border-b-4 border-aubergine pb-3">
        <h1 className="text-2xl font-bold text-aubergine">Claim packet · दावा पैकेट</h1>
        <p className="text-sm text-gray-600">
          Prepared by Pension Saathi on {new Date(packet.generated_at).toLocaleDateString("en-IN")} from the applicant&apos;s
          spoken answers. Reference: PS-{packet.widow_id.toUpperCase()}
        </p>
      </header>

      <section className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
        <div><b>Applicant:</b> {p.name || "—"}</div>
        <div><b>Late husband:</b> {p.husband_name || "—"}</div>
        <div><b>District / State:</b> {[p.district, p.state].filter(Boolean).join(", ") || "—"}</div>
        <div><b>Age:</b> {p.age ?? "—"}</div>
        <div><b>Children:</b> {p.children_count ?? "—"}</div>
        <div><b>Husband&apos;s work:</b> {p.husband_occupation || "—"}</div>
        <div className="col-span-2"><b>Documents already with her:</b> {packet.documents_on_file.join(", ").replace(/_/g, " ") || "none yet"}</div>
      </section>

      <section className="mt-5 rounded-lg bg-soft-pink p-4">
        <div className="text-sm text-gray-600">Total she is entitled to (yearly + one-time)</div>
        <div className="text-3xl font-bold text-aubergine">{inr(packet.total)}</div>
        <div className="text-sm text-gray-600">{packet.schemes.length} schemes</div>
      </section>

      <section className="mt-5">
        <h2 className="text-lg font-bold text-aubergine">Where to go</h2>
        {packet.offices.map((o) => (
          <div key={o.office} className="mt-2 text-sm">
            <b className="capitalize">{o.office}</b> — {o.schemes.join(", ")}
          </div>
        ))}
      </section>

      <section className="mt-5">
        <h2 className="text-lg font-bold text-aubergine">Schemes and papers to carry</h2>
        {packet.schemes.map((s, i) => (
          <div key={s.scheme_id} className="mt-3 break-inside-avoid rounded-lg border border-gray-200 p-3 text-sm">
            <div className="flex justify-between gap-3">
              <b>{i + 1}. {s.name}</b>
              <span className="whitespace-nowrap font-bold text-aubergine">
                {inr(s.amount)} {ONE_TIME_SCHEME_IDS.has(s.scheme_id) ? "one-time" : "/ year"}
              </span>
            </div>
            <div className="text-gray-600">{s.benefit}</div>
            <div className="mt-1"><b>Apply at:</b> {s.where_to_apply}</div>
            <div><b>Status:</b> {READY_LABEL[s.readiness] || s.readiness}{s.tracking_id ? ` · ${s.tracking_id}` : ""}</div>
            <ul className="mt-1 list-disc pl-5">
              {s.documents.map((d) => (
                <li key={d.doc}>
                  ☐ {d.doc}
                  {d.hint ? <span className="text-gray-500"> — {d.hint}</span> : null}
                </li>
              ))}
            </ul>
            {s.watch_out.length > 0 && (
              <div className="mt-1 text-xs text-red-700">Common rejection reasons: {s.watch_out.join("; ")}</div>
            )}
          </div>
        ))}
      </section>

      {packet.recovery_steps.length > 0 && (
        <section className="mt-5 break-inside-avoid">
          <h2 className="text-lg font-bold text-aubergine">Getting missing papers back</h2>
          {packet.recovery_steps.map((r) => (
            <div key={r.doc} className="mt-2 text-sm">
              <b>{r.doc}:</b> {r.where}. <span className="text-gray-600">{r.bring}</span>
            </div>
          ))}
        </section>
      )}

      {packet.declaration && (
        <section className="mt-6 break-before-page">
          <h2 className="text-lg font-bold text-aubergine">Name mismatch — self-declaration</h2>
          <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-gray-300 p-4 font-serif text-sm">
            {packet.declaration}
          </pre>
        </section>
      )}

      <footer className="mt-8 border-t pt-2 text-xs text-gray-500">
        Pension Saathi gives guidance from public scheme rules. Final eligibility is decided by the office.
      </footer>
    </main>
  );
}
