"use client";

/**
 * About Pension Saathi — what it does, for whom, and how the parts fit.
 * Every number here is real: the scheme count and languages are read live
 * from the backend, and the widow figure is cited.
 */

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/Icon";
import { API_URL } from "@/lib/api";

const AGENTS: { icon: IconName; name: string; desc: string }[] = [
  { icon: "mic", name: "Voice agent", desc: "Listens to her story in her language, says back what it understood, and asks only the questions that decide the money." },
  { icon: "search", name: "Discovery agent", desc: "Checks every scheme in the catalogue as confirmed, possible after a check, or not for her — plus children's support and job paths." },
  { icon: "file", name: "Document agent", desc: "Reads her papers on our own server, catches name mismatches across papers, drafts the affidavit, and encrypts what it reads." },
  { icon: "building", name: "Counter agent", desc: "Prepares filled forms and a claim packet behind a case code, so a CSC operator can check originals and file for her." },
  { icon: "clock", name: "Follow-up agent", desc: "Records receipt numbers from the counter, counts the usual days, checks with her, and writes a complaint letter if it's late." },
];

const STEPS: { icon: IconName; title: string; desc: string }[] = [
  { icon: "mic", title: "Speak", desc: "She tells her story once, in her own language. No form, no typing." },
  { icon: "search", title: "Discover", desc: "Saathi finds pensions, insurance, children's support and work — with the papers each needs." },
  { icon: "wallet", title: "Apply & follow", desc: "At the CSC her forms are ready. Saathi stays with her until the money comes." },
];

export default function About() {
  const [schemes, setSchemes] = useState<number | null>(null);
  const [langs, setLangs] = useState<number | null>(null);
  useEffect(() => {
    fetch(`${API_URL}/catalog`).then((r) => (r.ok ? r.json() : null)).then((c) => c && setSchemes(c.count)).catch(() => {});
    fetch(`${API_URL}/voice/capabilities`).then((r) => (r.ok ? r.json() : null))
      .then((c) => c && setLangs((c.languages?.full || []).length)).catch(() => {});
  }, []);

  return (
    <main className="min-h-dvh bg-ivory text-ink">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-plum text-saffron"><Icon name="mic" className="h-5 w-5" /></span>
          <span className="font-serif text-xl font-semibold text-plum">Pension Saathi</span>
        </Link>
        <Link href="/counter" className="text-sm font-semibold text-plum underline-offset-4 hover:underline">CSC counter</Link>
      </header>

      <section className="paper-grain bg-plum px-4 py-16 text-white sm:py-20">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[1.4fr_1fr] lg:items-end">
          <div>
            <p className="text-sm font-semibold text-saffron">पेंशन साथी · పెన్షన్ సాథీ · Pension Saathi</p>
            <h1 className="mt-3 font-serif text-4xl font-semibold leading-[1.08] sm:text-6xl">
              Every rupee she is owed.<br /><span className="text-saffron">Every door still open.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-white/80">
              A voice companion for widows in India. She speaks in her own language; Saathi finds the pensions,
              insurance, children&rsquo;s support and work she qualifies for, prepares her forms, and stays with her until
              the money comes.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href="/" className="inline-flex items-center justify-center gap-2 rounded-full bg-saffron px-7 py-3.5 font-semibold text-plum">
                <Icon name="mic" className="h-5 w-5" />Try it as a widow
              </Link>
              <Link href="/dashboard/demo-widow" className="inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 font-semibold text-white ring-1 ring-white/30">
                <Icon name="brain" className="h-5 w-5" />Judge dashboard demo
              </Link>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3">
            {[
              ["5.6 crore", "widowed people in India, 78% women", "Census 2011, via PIB"],
              [schemes ? String(schemes) : "—", "government schemes checked for her", "from myScheme.gov.in"],
              [langs ? String(langs) : "—", "languages she can speak in", "हिंदी · తెలుగు · English · +4"],
              ["1", "case code to show at the CSC counter", "her forms come pre-filled"],
            ].map(([n, label, src]) => (
              <div key={label} className="rounded-2xl bg-white/[0.07] p-4 ring-1 ring-white/10">
                <dt className="sr-only">{label}</dt>
                <dd className="font-serif text-3xl font-semibold text-saffron">{n}</dd>
                <dd className="mt-1 text-sm leading-snug text-white/85">{label}</dd>
                <dd className="mt-1 text-xs text-white/50">{src}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="font-serif text-3xl font-semibold text-plum">How it works</h2>
        <ol className="mt-6 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative rounded-3xl bg-white p-6 ring-1 ring-line">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-plum font-serif text-lg font-semibold text-saffron">{i + 1}</span>
                <Icon name={s.icon} className="h-6 w-6 text-teal" />
              </div>
              <h3 className="mt-4 font-serif text-xl font-semibold text-ink">{s.title}</h3>
              <p className="mt-1 leading-relaxed text-muted">{s.desc}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-rose px-4 py-14">
        <div className="mx-auto max-w-6xl">
          <h2 className="font-serif text-3xl font-semibold text-plum">Five agents, one case</h2>
          <p className="mt-2 max-w-2xl text-muted">Each agent hands the case to the next. Judges can watch every step live in the AI Agent Brain.</p>
          <div className="mt-6 grid gap-3 md:grid-cols-5">
            {AGENTS.map((a, i) => (
              <div key={a.name} className="relative rounded-3xl bg-white p-5 ring-1 ring-line">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-plum text-saffron"><Icon name={a.icon} className="h-5 w-5" /></span>
                <h3 className="mt-3 font-semibold text-ink">{a.name}</h3>
                <p className="mt-1 text-[15px] leading-relaxed text-muted">{a.desc}</p>
                {i < AGENTS.length - 1 && (
                  <span className="absolute -right-2.5 top-8 z-10 hidden h-5 w-5 items-center justify-center rounded-full bg-saffron text-plum md:flex" aria-hidden="true">
                    <Icon name="right" className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-6 px-4 py-14 md:grid-cols-2">
        <div>
          <h2 className="font-serif text-3xl font-semibold text-plum">What&rsquo;s real today</h2>
          <ul className="mt-4 grid gap-2.5">
            {[
              "Eligibility engine over the scheme catalogue, with sources and \"checked\" dates on every scheme",
              "Voice in 7 languages, with rules that understand her even when the AI is busy",
              "On-server reading of papers, name-mismatch check and affidavit draft; extracted details encrypted",
              "Case code, filled forms, claim packet and a PIN-protected counter screen",
            ].map((x) => <li key={x} className="flex gap-2.5"><Icon name="check" className="mt-1 h-5 w-5 flex-none text-teal" strokeWidth={2.5} />{x}</li>)}
          </ul>
        </div>
        <div>
          <h2 className="font-serif text-3xl font-semibold text-plum">Not yet</h2>
          <ul className="mt-4 grid gap-2.5">
            {[
              "DigiLocker is simulated — the app says so on screen",
              "No direct link to government systems: the counter files, and tracking is recorded by the counter and by her",
              "The demo dashboard's case moves by itself — it's a labelled simulation",
              "Wispr Flow listening switches on when an API key is added; today the browser listens",
            ].map((x) => <li key={x} className="flex gap-2.5"><Icon name="info" className="mt-1 h-5 w-5 flex-none text-saffron" />{x}</li>)}
          </ul>
        </div>
      </section>

      <footer className="border-t border-line bg-white px-4 py-10">
        <div className="mx-auto grid max-w-6xl gap-6 text-sm text-muted md:grid-cols-3">
          <div>
            <div className="font-serif text-lg font-semibold text-plum">Built with</div>
            <p className="mt-1">Next.js · FastAPI · SQLite · Tesseract OCR · Groq / Gemini · Sarvam voice · Wispr Flow Voice API · AES-GCM</p>
          </div>
          <div>
            <div className="font-serif text-lg font-semibold text-plum">Data</div>
            <p className="mt-1">Scheme rules from myScheme.gov.in and official department pages, each with its source link. Widow figure: Census 2011 via PIB.</p>
          </div>
          <div>
            <div className="font-serif text-lg font-semibold text-plum">Project</div>
            <p className="mt-1">Team Kairo (Devraj &amp; Bhargavi) · Scaler × Wispr Flow “India Runs on Voice” hackathon, 2026.</p>
            <p className="mt-2 flex gap-4">
              <a href="https://github.com/bhargavi-46/pension-saathi-voice" className="font-semibold text-plum underline-offset-4 hover:underline">Source code</a>
              <Link href="/" className="font-semibold text-plum underline-offset-4 hover:underline">Open the app</Link>
            </p>
          </div>
        </div>
      </footer>
    </main>
  );
}
