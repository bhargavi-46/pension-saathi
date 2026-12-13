"use client";

import { Icon } from "@/components/Icon";

/**
 * Pre-filled application sheets, one per scheme she qualifies for, ready to
 * print and carry to the counter. Filled from what she said + her papers.
 * Where a department prescribes its own form, the operator copies these
 * details onto it — the sheet says so plainly.
 */

import { use, useEffect, useState } from "react";
import { API_URL } from "@/lib/api";

interface FormScheme {
  scheme_id: string;
  name: string;
  name_en?: string;
  amount: number;
  period: string | null;
  tier: string;
  children: number;
  to_check: string | null;
  where_to_apply: string | null;
  office: string;
  documents: { doc: string }[];
  source_url: string | null;
  tracking_id: string | null;
}
interface FormPacket {
  profile: {
    name: string | null; state: string | null; district: string | null; age: number | null;
    children_count: number | null; husband_occupation: string | null; husband_name?: string;
  };
  case_code: string;
  schemes: FormScheme[];
  documents_on_file: string[];
  is_sample: boolean;
}

const inr = (n: number) => "₹" + n.toLocaleString("en-IN");
const blank = (v: unknown) => (v === null || v === undefined || v === "" ? "______________________" : String(v));

function Row({ label, value }: { label: string; value: unknown }) {
  return (
    <tr>
      <td className="w-56 border border-stone-400 px-2 py-1.5 text-sm text-stone-600">{label}</td>
      <td className="border border-stone-400 px-2 py-1.5 font-medium">{blank(value)}</td>
    </tr>
  );
}

export default function FormsPage({ params }: { params: Promise<{ widowId: string }> }) {
  const { widowId } = use(params);
  const [p, setP] = useState<FormPacket | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const k = new URLSearchParams(window.location.search).get("k") || "";
    fetch(`${API_URL}/widow/${widowId}/packet?lang=en&k=${encodeURIComponent(k)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setP)
      .catch(() => setError(true));
  }, [widowId]);

  if (error) return <main className="p-6">This link is not valid. Open it from Saathi on her phone.</main>;
  if (!p) return <main className="p-6">Loading…</main>;

  const today = new Date().toLocaleDateString("en-IN");
  const forms = p.schemes.filter((s) => s.tier !== "possible");
  const onFile = new Set(p.documents_on_file.map((d) => d.toLowerCase()));

  return (
    <main className="mx-auto max-w-3xl bg-white p-4 text-[#1c1917] print:p-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <p className="text-sm text-stone-600">
          {forms.length} application sheet{forms.length === 1 ? "" : "s"} · case code <b className="font-mono">{p.case_code}</b>
        </p>
        <button onClick={() => window.print()} className="rounded-xl bg-[#b45309] px-4 py-2 font-semibold text-white">
          <Icon name="printer" className="h-4 w-4" />Print all
        </button>
      </div>

      {forms.length === 0 && <p>No confirmed schemes yet — answer Saathi&apos;s questions first.</p>}

      {forms.map((s, i) => (
        <section key={s.scheme_id} className={`mb-10 border-2 border-stone-800 p-5 ${i ? "print:break-before-page" : ""}`}>
          <p className="text-xs uppercase tracking-wide text-stone-500">Application — prepared with Pension Saathi</p>
          <h1 className="mt-1 text-xl font-bold">{s.name_en || s.name}</h1>
          <p className="mb-3 text-sm text-stone-600">
            To: {s.office} · Benefit: {s.amount ? (s.period === "one_time" ? inr(s.amount) + " (one time)" : inr(s.amount) + " a year") : "as per scheme"}
            {s.children ? ` · for ${s.children} child${s.children > 1 ? "ren" : ""}` : ""}
          </p>

          <h2 className="mb-1 mt-3 font-semibold">A. Applicant</h2>
          <table className="w-full border-collapse">
            <tbody>
              <Row label="Full name" value={p.profile.name} />
              <Row label="Age" value={p.profile.age} />
              <Row label="District, State" value={[p.profile.district, p.profile.state].filter(Boolean).join(", ")} />
              <Row label="Number of children" value={p.profile.children_count} />
              <Row label="Aadhaar no. (last 4)" value="" />
              <Row label="Bank account no. / IFSC" value="" />
              <Row label="Mobile no." value="" />
            </tbody>
          </table>

          <h2 className="mb-1 mt-4 font-semibold">B. Late husband</h2>
          <table className="w-full border-collapse">
            <tbody>
              <Row label="Name" value={p.profile.husband_name} />
              <Row label="Occupation" value={p.profile.husband_occupation} />
              <Row label="Date of death" value="" />
              <Row label="Death certificate no." value="" />
            </tbody>
          </table>

          <h2 className="mb-1 mt-4 font-semibold">C. Documents enclosed</h2>
          <ul className="space-y-1 text-sm">
            {s.documents.map((d) => {
              const have = [...onFile].some((f) => d.doc.toLowerCase().includes(f.replace(/_/g, " ")));
              return (
                <li key={d.doc} className="flex gap-2">
                  <span className="inline-block h-4 w-4 border border-stone-700 text-center text-xs leading-4">{have ? "✓" : ""}</span>
                  {d.doc}
                </li>
              );
            })}
          </ul>

          <h2 className="mb-1 mt-4 font-semibold">D. Declaration</h2>
          <p className="text-sm">
            I declare that the information above is true. I am not receiving another benefit that this scheme does not allow.
            I agree to the use of my Aadhaar for this application.
          </p>
          <div className="mt-6 grid grid-cols-2 gap-6 text-sm">
            <div>Date: {today}<br />Place: {blank(p.profile.district)}</div>
            <div className="text-right">
              <div className="ml-auto h-16 w-40 border border-dashed border-stone-500" />
              Signature / left thumb impression
            </div>
          </div>

          <div className="mt-6 border-t-2 border-dashed border-stone-500 pt-3 text-sm">
            <p className="font-semibold">For office use</p>
            <div className="mt-2 grid grid-cols-2 gap-4">
              <div>Acknowledgement no.: {s.tracking_id || "______________"}<br />Received on: ____________</div>
              <div className="text-right">
                <div className="ml-auto h-16 w-40 border border-stone-500 text-xs text-stone-400">stamp</div>
                Officer&apos;s signature &amp; seal
              </div>
            </div>
          </div>

          <p className="mt-4 text-[11px] text-stone-500">
            Saathi case {p.case_code}. If the department has its own prescribed form, copy these details onto it.
            {s.source_url ? ` Scheme rules: ${s.source_url}` : ""}
            {p.is_sample ? " — Demo case with sample papers." : ""}
          </p>
        </section>
      ))}
    </main>
  );
}
