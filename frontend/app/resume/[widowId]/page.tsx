"use client";

/**
 * Speak-to-Resume: a clean one-page resume built from what she told Saathi.
 * Blanks ("____") are things she still needs to fill in by hand. Print → PDF.
 */

import { use, useEffect, useState } from "react";
import { Icon, Spinner } from "@/components/Icon";
import { API_URL } from "@/lib/api";

interface Resume {
  name: string; location: string; phone: string; objective: string; summary: string;
  education: { level: string; detail: string }[];
  experience: { role: string; duration: string; details: string[] }[];
  skills: string[]; languages: string[]; career_break: string | null; to_fill: string[];
}

export default function ResumePage({ params }: { params: Promise<{ widowId: string }> }) {
  const { widowId } = use(params);
  const [r, setR] = useState<Resume | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const k = new URLSearchParams(window.location.search).get("k") || "";
    fetch(`${API_URL}/career/${widowId}/resume?lang=en&k=${encodeURIComponent(k)}`, { cache: "no-store" })
      .then(async (res) => (res.ok ? res.json() : Promise.reject(new Error((await res.json()).detail || "Could not load"))))
      .then(setR)
      .catch((e) => setErr(String(e.message || e)));
  }, [widowId]);

  if (err) return <main className="flex min-h-dvh items-center justify-center bg-ivory p-6 text-red-800">{err}</main>;
  if (!r) return <main className="flex min-h-dvh items-center justify-center bg-ivory"><Spinner className="h-8 w-8 text-plum" /></main>;

  const H = ({ children }: { children: React.ReactNode }) => (
    <h2 className="mt-6 border-b-2 border-marigold pb-1 font-serif text-lg font-semibold uppercase tracking-wider text-plum">{children}</h2>
  );

  return (
    <main className="min-h-dvh bg-ivory px-4 py-8 print:bg-white print:p-0">
      <div className="no-print mx-auto mb-4 flex max-w-[800px] items-center justify-between">
        <span className="font-serif text-lg font-semibold text-plum">Pension Saathi · Second Innings</span>
        <button onClick={() => window.print()} className="flex items-center gap-2 rounded-full bg-plum px-5 py-2.5 font-semibold text-white">
          <Icon name="printer" className="h-4 w-4" />Print / Save PDF
        </button>
      </div>
      <article className="mx-auto max-w-[800px] bg-white p-10 text-[15px] leading-relaxed text-ink shadow-[0_20px_50px_-30px_rgba(61,20,43,0.5)] print:shadow-none">
        <header>
          <h1 className="font-serif text-4xl font-semibold text-plum">{r.name || "Your name"}</h1>
          <div className="mt-1 text-muted">{[r.location, r.phone || "Phone: ____________"].filter(Boolean).join("  ·  ")}</div>
        </header>
        <H>Objective</H>
        <p className="mt-2">{r.objective}.</p>
        <H>Summary</H>
        <p className="mt-2">{r.summary}</p>
        {r.experience.length > 0 && (
          <>
            <H>Experience</H>
            {r.experience.map((e) => (
              <div key={e.role} className="mt-2">
                <div className="flex justify-between font-semibold"><span>{e.role}</span><span className="text-muted">{e.duration}</span></div>
                <div className="text-muted">Employer: ____________</div>
                <ul className="mt-1 list-disc pl-5">{e.details.map((d) => <li key={d}>{d}</li>)}</ul>
              </div>
            ))}
            {r.career_break && <p className="mt-2 italic text-muted">{r.career_break}</p>}
          </>
        )}
        {r.education.length > 0 && (
          <>
            <H>Education</H>
            {r.education.map((e) => <div key={e.level} className="mt-2"><b>{e.level}</b> — {e.detail}</div>)}
          </>
        )}
        <H>Skills</H>
        <div className="mt-2 flex flex-wrap gap-2">{r.skills.map((s) => <span key={s} className="rounded-full bg-soft-pink px-3 py-1 text-sm text-plum">{s}</span>)}</div>
        <H>Languages</H>
        <p className="mt-2">{r.languages.join(", ")}</p>
      </article>
      {r.to_fill.length > 0 && (
        <p className="no-print mx-auto mt-4 flex max-w-[800px] gap-2 text-sm text-muted">
          <Icon name="info" className="mt-0.5 h-4 w-4 flex-none" />Fill in by hand before sending: {r.to_fill.join(", ")}. Built only from what she said — nothing is made up.
        </p>
      )}
    </main>
  );
}
