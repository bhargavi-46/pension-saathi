"use client";

/**
 * Counter screen — for the operator at a CSC / e-Mitra / Jan Seva Kendra or
 * the office desk. She brings her originals and says her 6-letter case code;
 * the operator sees what Saathi found, ticks the originals they have seen,
 * files on the official portal / at the window, and types in the
 * acknowledgement number. Every action is written to her case's audit log.
 */

import Link from "next/link";
import { useState } from "react";
import { API_URL } from "@/lib/api";

interface CounterClaim {
  id: number;
  scheme_id: string;
  name: string;
  status: string;
  value: number;
  period: string | null;
  to_check: string | null;
  documents: string[];
  how_to_apply: string | null;
  source_url: string | null;
  ack_number: string | null;
  office: string | null;
  expected_by: string | null;
}
interface CounterDoc { doc_type: string; source: string; verified: number; uploaded_at: string | null }
interface CounterCase {
  widow_id: string;
  profile: {
    name: string | null; state: string | null; district: string | null; age: number | null;
    children_count: number | null; husband_occupation: string | null; consent_at: string | null; case_code: string;
  };
  claims: CounterClaim[];
  documents: CounterDoc[];
  duplicates: { doc_type: string; other_cases: string[] }[];
}

const ORIGINALS: [string, string][] = [
  ["aadhaar", "Her Aadhaar"],
  ["death_certificate", "Husband's death certificate"],
  ["bank_passbook", "Her bank passbook"],
  ["ration_card", "Ration card (BPL / Antyodaya)"],
  ["income_certificate", "Income certificate"],
  ["marriage_proof", "Marriage proof / husband's name on a document"],
  ["child_documents", "Children's Aadhaar / birth certificates"],
];

const STATUS: Record<string, string> = {
  discovered: "Found — not filed yet",
  possible: "Possible — check first",
  filed: "Filed",
  pending_office: "With the officer",
  approved: "Approved",
  rejected: "Rejected",
  received: "Money received",
};

const inr = (n: number) => "₹" + n.toLocaleString("en-IN");

export default function CounterPage() {
  const [pin, setPin] = useState("");
  const [operator, setOperator] = useState("");
  const [code, setCode] = useState("");
  const [data, setData] = useState<CounterCase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState<Record<string, boolean>>({});
  const [ack, setAck] = useState<Record<number, { ack: string; office: string }>>({});

  async function call(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`${API_URL}/counter/case/${encodeURIComponent(code.trim().toUpperCase())}${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          "content-type": "application/json",
          "x-counter-pin": pin,
          "x-counter-operator": operator || "operator",
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.detail || `Error ${r.status}`);
      setData(j as CounterCase);
      const s: Record<string, boolean> = {};
      for (const d of (j as CounterCase).documents) if (d.verified >= 2) s[d.doc_type] = true;
      setSeen(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const docState = (t: string) => data?.documents.find((d) => d.doc_type === t);

  return (
    <main className="mx-auto max-w-4xl p-4 sm:p-6 text-[#1c1917]">
      <header className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Counter screen</h1>
          <p className="text-sm text-stone-600">
            For the CSC / e-Mitra / office operator. She tells you her 6-letter case code and brings her originals.
          </p>
        </div>
        <Link href="/" className="text-sm underline">← Saathi</Link>
      </header>

      <section className="mb-6 grid gap-3 rounded-2xl border border-stone-200 bg-white p-4 sm:grid-cols-4">
        <label className="text-sm">
          Counter PIN
          <input type="password" value={pin} onChange={(e) => setPin(e.target.value)}
            className="mt-1 w-full rounded-lg border px-3 py-2" placeholder="••••" />
        </label>
        <label className="text-sm">
          Your name / ID
          <input value={operator} onChange={(e) => setOperator(e.target.value)}
            className="mt-1 w-full rounded-lg border px-3 py-2" placeholder="CSC-VLE name" />
        </label>
        <label className="text-sm">
          Her case code
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
            className="mt-1 w-full rounded-lg border px-3 py-2 font-mono text-lg tracking-widest" placeholder="AB3K7Q" maxLength={8} />
        </label>
        <button disabled={busy || !pin || code.trim().length < 4} onClick={() => call("")}
          className="self-end rounded-xl bg-[#b45309] px-4 py-2.5 font-semibold text-white disabled:opacity-40">
          {busy ? "…" : "Open case"}
        </button>
        <p className="text-xs text-stone-500 sm:col-span-4">
          Demo PIN is set by the server (COUNTER_PIN). Every action you take here is recorded in her case log with your name.
        </p>
      </section>

      {error && <p className="mb-4 rounded-xl bg-red-50 p-3 text-red-800">⚠️ {error}</p>}

      {data && (
        <>
          <section className="mb-6 rounded-2xl border border-stone-200 bg-white p-4">
            <h2 className="mb-2 text-lg font-semibold">
              {data.profile.name || "—"} <span className="font-mono text-stone-500">· {data.profile.case_code}</span>
            </h2>
            <p className="text-sm text-stone-700">
              {[data.profile.district, data.profile.state].filter(Boolean).join(", ") || "—"} · age {data.profile.age ?? "—"} ·
              {" "}children {data.profile.children_count ?? "—"} · husband: {data.profile.husband_occupation || "—"}
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Consent to use her information: {data.profile.consent_at ? `given by voice on ${data.profile.consent_at.slice(0, 10)}` : "not recorded"}
            </p>
            {data.duplicates.length > 0 && (
              <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-800">
                ⚠️ A document in this case is also used in another case. Check carefully before filing.
              </p>
            )}
          </section>

          <section className="mb-6 rounded-2xl border border-stone-200 bg-white p-4">
            <h2 className="mb-1 text-lg font-semibold">1 · Originals you have seen</h2>
            <p className="mb-3 text-sm text-stone-600">
              Tick only papers you are holding in your hand. Aadhaar and death certificate are needed before filing.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {ORIGINALS.map(([t, label]) => {
                const d = docState(t);
                return (
                  <label key={t} className="flex items-start gap-2 rounded-lg border p-2 text-sm">
                    <input type="checkbox" className="mt-1 h-5 w-5" checked={!!seen[t]}
                      onChange={(e) => setSeen({ ...seen, [t]: e.target.checked })} />
                    <span>
                      {label}
                      <span className="block text-xs text-stone-500">
                        {d ? (d.verified >= 2 ? "✔ original seen" : d.source.includes("digilocker") ? "from DigiLocker (simulated)" : d.source === "sample" ? "sample paper (demo)" : "photo uploaded") : "not on file"}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            <button disabled={busy} onClick={() => call("/originals", { doc_types: Object.keys(seen).filter((k) => seen[k]) })}
              className="mt-3 rounded-xl bg-stone-900 px-4 py-2 font-semibold text-white disabled:opacity-40">
              Save — originals seen
            </button>
          </section>

          <section className="rounded-2xl border border-stone-200 bg-white p-4">
            <h2 className="mb-3 text-lg font-semibold">2 · File each scheme</h2>
            <div className="space-y-4">
              {data.claims.map((c) => (
                <div key={c.id} className="rounded-xl border p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-semibold">{c.name}</h3>
                    <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs">{STATUS[c.status] || c.status}</span>
                  </div>
                  <p className="text-sm text-stone-600">
                    {c.value ? (c.period === "one_time" ? inr(c.value) + " once" : inr(c.value) + " a year") : "non-cash benefit"}
                    {c.source_url && (
                      <> · <a href={c.source_url} target="_blank" rel="noreferrer" className="underline">official page</a></>
                    )}
                  </p>
                  {c.status === "possible" && c.to_check && (
                    <p className="mt-1 text-sm text-amber-800">Check first: {c.to_check}</p>
                  )}
                  {c.how_to_apply && <p className="mt-1 text-sm">How: {c.how_to_apply}</p>}
                  {c.documents.length > 0 && <p className="mt-1 text-xs text-stone-600">Papers: {c.documents.join(" · ")}</p>}

                  {c.ack_number ? (
                    <div className="mt-2 text-sm">
                      Acknowledgement <b className="font-mono">{c.ack_number}</b> · {c.office} · expected by {c.expected_by}
                      <div className="mt-2 flex flex-wrap gap-2">
                        {(["pending_office", "approved", "rejected", "received"] as const).map((s) => (
                          <button key={s} disabled={busy || c.status === s}
                            onClick={() => call("/status", { claim_id: c.id, status: s, note: "" })}
                            className="rounded-lg border px-3 py-1 text-xs disabled:opacity-40">
                            {STATUS[s]}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                      <input placeholder="Acknowledgement / application no." value={ack[c.id]?.ack || ""}
                        onChange={(e) => setAck({ ...ack, [c.id]: { ack: e.target.value, office: ack[c.id]?.office || "" } })}
                        className="rounded-lg border px-3 py-2 font-mono text-sm" />
                      <input placeholder="Office / portal (e.g. SBI Gaya branch)" value={ack[c.id]?.office || ""}
                        onChange={(e) => setAck({ ...ack, [c.id]: { ack: ack[c.id]?.ack || "", office: e.target.value } })}
                        className="rounded-lg border px-3 py-2 text-sm" />
                      <button disabled={busy || !ack[c.id]?.ack || !ack[c.id]?.office}
                        onClick={() => call("/file", { claim_id: c.id, ack_number: ack[c.id].ack, office: ack[c.id].office })}
                        className="rounded-lg bg-[#b45309] px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">
                        Mark filed
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          <p className="mt-4 text-xs text-stone-500">
            Saathi does not file on government portals by itself: you file on the official portal or at the office window,
            then enter the acknowledgement number here so she can track it by voice.
          </p>
        </>
      )}
    </main>
  );
}
