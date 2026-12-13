"use client";

/**
 * The landing page's "picture": a phone that plays one widow's whole journey
 * on a loop — she speaks, Wispr Flow hears her, Saathi checks the schemes,
 * and her plan appears (money for her, for her children, and work).
 * Sample story, labelled as such. Still frame under prefers-reduced-motion.
 */

import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";

type L = "hi" | "te" | "en";

const COPY: Record<L, {
  greet: string; said: string; heard: string; chips: string[]; check: string[]; owed: string; yearly: string;
  once: string; kids: string; jobs: string; sample: string; listening: string;
}> = {
  hi: {
    greet: "नमस्ते बहन, अपनी बात बताइए।",
    said: "मेरे पति रमेश मज़दूर थे, पिछले महीने गुज़र गए। गया, बिहार। उम्र 38, दो बच्चे, BPL कार्ड है…",
    heard: "Wispr Flow ने सुना", chips: ["सुनीता", "गया, बिहार", "38 साल", "2 बच्चे", "मज़दूर"],
    check: ["बात समझी", "69 योजनाएँ जाँचीं", "बच्चों और काम के रास्ते"],
    owed: "सुनीता का पक्का हक़", yearly: "हर साल", once: "एक बार", kids: "बच्चों के लिए (जाँच के बाद)", jobs: "काम के रास्ते",
    sample: "नमूना कहानी", listening: "सुन रही हूँ…",
  },
  te: {
    greet: "నమస్తే అక్కా, మీ గురించి చెప్పండి.",
    said: "నా భర్త రైతు, గత నెల చనిపోయారు. వరంగల్, తెలంగాణ. వయస్సు 42, ఇద్దరు పిల్లలు…",
    heard: "Wispr Flow విన్నది", chips: ["లక్ష్మి", "వరంగల్", "42 ఏళ్ళు", "2 పిల్లలు", "రైతు"],
    check: ["అర్థం చేసుకుంది", "69 పథకాలు చూసింది", "పిల్లలు, పని మార్గాలు"],
    owed: "లక్ష్మికి ఖచ్చితంగా", yearly: "ప్రతి సంవత్సరం", once: "ఒకసారి", kids: "పిల్లలకు (తనిఖీ తర్వాత)", jobs: "పని మార్గాలు",
    sample: "నమూనా కథ", listening: "వింటున్నాను…",
  },
  en: {
    greet: "Namaste, tell me about yourself.",
    said: "“Mere pati Ramesh mazdoor the… Gaya, Bihar. Umar 38, do bachche, BPL card hai…”",
    heard: "Heard by Wispr Flow", chips: ["Sunita", "Gaya, Bihar", "38 yrs", "2 children", "labourer"],
    check: ["Understood her", "Checked 69 schemes", "Children & work paths"],
    owed: "Surely Sunita's", yearly: "every year", once: "one time", kids: "for her children (after a check)", jobs: "work paths",
    sample: "Sample story", listening: "Listening…",
  },
};
const MONEY: Record<L, { yearly: number; once: number; kids: number; jobs: number }> = {
  hi: { yearly: 13200, once: 20000, kids: 96000, jobs: 4 },
  te: { yearly: 24192, once: 500000, kids: 96000, jobs: 5 },
  en: { yearly: 13200, once: 20000, kids: 96000, jobs: 4 },
};
const STEPS = 6; // 0 greet · 1 speaking · 2 heard · 3 checking · 4 plan · 5 hold
const DURATION = [1400, 2600, 2000, 2200, 4200, 1600];
const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

export function CountUp({ to, run }: { to: number; run: boolean }) {
  const [v, setV] = useState(run ? 0 : to);
  useEffect(() => {
    if (!run) return setV(to);
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 1100);
      setV(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, run]);
  return <>{inr(v)}</>;
}

export default function PhoneDemo({ lang }: { lang: L }) {
  const c = COPY[lang];
  const m = MONEY[lang];
  const [step, setStep] = useState(0);
  const [still, setStill] = useState(false);

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setStill(true);
      setStep(4);
    }
  }, []);
  useEffect(() => {
    if (still) return;
    const id = setTimeout(() => setStep((s) => (s + 1) % STEPS), DURATION[step]);
    return () => clearTimeout(id);
  }, [step, still]);
  useEffect(() => setStep(still ? 4 : 0), [lang, still]);

  const shown = (n: number) => step >= n || still;
  return (
    <div className="relative mx-auto w-[300px] max-w-full" aria-label={c.sample}>
      <div className="absolute -inset-6 -z-10 rounded-[60px] bg-[radial-gradient(circle_at_50%_30%,rgba(217,138,24,0.35),transparent_70%)]" />
      <div className="rounded-[44px] bg-[#1f0b17] p-3 shadow-[0_40px_80px_-30px_rgba(61,20,43,0.9)] ring-1 ring-black/20">
        <div className="relative h-[560px] overflow-hidden rounded-[34px] bg-ivory">
          {/* status bar */}
          <div className="flex items-center justify-between bg-plum px-5 pb-3 pt-3 text-white">
            <span className="font-serif text-[15px] font-semibold">Pension Saathi</span>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-marigold">{c.sample}</span>
          </div>
          <div className="flex flex-col gap-2.5 p-3.5 text-[13.5px] leading-snug">
            {/* Saathi greets */}
            <div className="fade-up flex gap-2">
              <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-plum font-serif text-xs text-marigold">स</span>
              <div className="rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-ink shadow-sm">{c.greet}</div>
            </div>
            {/* she speaks */}
            {shown(1) && (
              <div className="fade-up ml-8 rounded-2xl rounded-tr-sm bg-plum px-3 py-2 text-white">
                {step === 1 && !still ? (
                  <span className="flex items-center gap-2 text-white/80">
                    <span className="flex h-5 items-end gap-[3px]">
                      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                        <span key={i} className="eq-bar w-[3px] bg-marigold" style={{ animationDelay: `${i * 0.11}s` }} />
                      ))}
                    </span>
                    {c.listening}
                  </span>
                ) : c.said}
              </div>
            )}
            {/* heard by Wispr Flow */}
            {shown(2) && (
              <div className="fade-up rounded-2xl bg-white p-2.5 ring-1 ring-emerald/30">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald">
                  <Icon name="check" className="h-3.5 w-3.5" />{c.heard}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {c.chips.map((x) => <span key={x} className="rounded-lg bg-leaf-soft px-2 py-0.5 text-[12px] font-semibold text-ink">{x}</span>)}
                </div>
              </div>
            )}
            {/* checking */}
            {shown(3) && step < 4 && !still && (
              <div className="fade-up grid gap-1 rounded-2xl bg-white p-2.5 ring-1 ring-line">
                {c.check.map((x, i) => (
                  <div key={x} className="fade-up flex items-center gap-2 text-[12.5px]" style={{ animationDelay: `${i * 0.5}s` }}>
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-marigold text-white"><Icon name="check" className="h-2.5 w-2.5" strokeWidth={3} /></span>
                    {x}
                  </div>
                ))}
              </div>
            )}
            {/* the plan */}
            {shown(4) && (
              <div className="fade-up overflow-hidden rounded-2xl bg-plum p-3 text-white">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-white/60">{c.owed}</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="font-serif text-[28px] font-semibold leading-none text-marigold"><CountUp to={m.yearly} run={!still && step === 4} /></span>
                  <span className="text-[12px] text-white/70">{c.yearly}</span>
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="font-serif text-[20px] font-semibold leading-none">+ <CountUp to={m.once} run={!still && step === 4} /></span>
                  <span className="text-[12px] text-white/70">{c.once}</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-xl bg-white/10 p-2">
                    <Icon name="child" className="h-4 w-4 text-marigold" />
                    <div className="mt-1 font-serif text-[15px] font-semibold">{inr(m.kids)}</div>
                    <div className="text-[10.5px] leading-tight text-white/70">{c.kids}</div>
                  </div>
                  <div className="rounded-xl bg-white/10 p-2">
                    <Icon name="briefcase" className="h-4 w-4 text-[#7fd6b5]" />
                    <div className="mt-1 font-serif text-[15px] font-semibold">{m.jobs}</div>
                    <div className="text-[10.5px] leading-tight text-white/70">{c.jobs}</div>
                  </div>
                </div>
              </div>
            )}
          </div>
          {/* mic dock */}
          <div className="absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-ivory via-ivory to-transparent pb-4 pt-8">
            <span className={`relative flex h-14 w-14 items-center justify-center rounded-full text-white ${step === 1 && !still ? "bg-[#b8334a]" : "bg-plum"}`}>
              {step === 1 && !still && <span className="mic-ring bg-[#b8334a]" />}
              <Icon name="mic" className="h-6 w-6" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
