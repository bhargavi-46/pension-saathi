"use client";

/**
 * Building blocks for the landing page: scroll reveals, the greeting marquee,
 * and the small "product shots" inside the feature grid. Everything is static
 * at rest and respects prefers-reduced-motion (globals.css).
 */

import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "@/components/Icon";

/** Fades content up the first time it scrolls into view. */
export function Reveal({ children, delay = 0, className = "" }: { children: React.ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return setShown(true);
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setShown(true); io.disconnect(); } }, { rootMargin: "0px 0px -8% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`${className} transition-all duration-700 ease-out ${shown ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"}`}
      style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

/** "Namaste" in the languages Saathi speaks, scrolling slowly. */
export function Marquee({ items }: { items: string[] }) {
  const row = [...items, ...items];
  return (
    <div className="relative overflow-hidden border-y border-plum/10 bg-white/60 py-4" aria-hidden="true">
      <div className="marquee flex w-max gap-10 whitespace-nowrap">
        {row.map((x, i) => (
          <span key={i} className="flex items-center gap-10 font-serif text-2xl text-plum/80">
            {x}<span className="h-1.5 w-1.5 rounded-full bg-saffron" />
          </span>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-ivory to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-ivory to-transparent" />
    </div>
  );
}

/** A small floating proof chip around the hero phone. */
export function FloatChip({ icon, title, sub, className = "", delay = 0 }: { icon: IconName; title: string; sub: string; className?: string; delay?: number }) {
  return (
    <div className={`float-chip absolute z-10 hidden items-center gap-2.5 rounded-2xl bg-white/90 px-3.5 py-2.5 shadow-[0_18px_40px_-20px_rgba(53,22,44,0.55)] ring-1 ring-plum/10 backdrop-blur lg:flex ${className}`}
      style={{ animationDelay: `${delay}s` }}>
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-plum text-saffron"><Icon name={icon} className="h-4 w-4" /></span>
      <span className="leading-tight"><span className="block text-sm font-semibold text-ink">{title}</span><span className="block text-xs text-muted">{sub}</span></span>
    </div>
  );
}

/** One feature tile in the bento grid, with a small visual inside. */
export function Tile({ icon, title, body, children, className = "", dark = false }: {
  icon: IconName; title: string; body: string; children?: React.ReactNode; className?: string; dark?: boolean;
}) {
  return (
    <div className={`group relative flex flex-col overflow-hidden rounded-[28px] p-6 ring-1 transition-transform duration-300 hover:-translate-y-1 ${
      dark ? "bg-plum text-white ring-white/10" : "bg-white text-ink ring-line"} ${className}`}>
      <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${dark ? "bg-white/10 text-saffron" : "bg-rose text-plum"}`}><Icon name={icon} className="h-5 w-5" /></span>
      <h3 className={`mt-4 font-serif text-xl font-semibold leading-snug ${dark ? "text-white" : "text-ink"}`}>{title}</h3>
      <p className={`mt-1.5 text-[15px] leading-relaxed ${dark ? "text-white/75" : "text-muted"}`}>{body}</p>
      {children && <div className="mt-5 flex-1">{children}</div>}
    </div>
  );
}

export function MiniChips({ items, dark = false }: { items: string[]; dark?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((x) => (
        <span key={x} className={`rounded-lg px-2.5 py-1 text-sm font-semibold ${dark ? "bg-white/10 text-white" : "bg-teal-soft text-ink"}`}>{x}</span>
      ))}
    </div>
  );
}

export function MiniBar({ confirmed, upTo, label }: { confirmed: number; upTo: number; label: string }) {
  return (
    <div>
      <div className="flex items-baseline gap-2"><span className="font-serif text-3xl font-semibold text-saffron">₹{confirmed.toLocaleString("en-IN")}</span><span className="text-sm text-white/70">{label}</span></div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-saffron" style={{ width: `${(confirmed / upTo) * 100}%` }} /></div>
    </div>
  );
}

export function MiniTicket({ code, label }: { code: string; label: string }) {
  return (
    <div className="relative rounded-2xl bg-ivory px-4 py-3 ring-2 ring-dashed ring-plum/20">
      <span className="absolute -left-2.5 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-white ring-2 ring-plum/10" />
      <span className="absolute -right-2.5 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-white ring-2 ring-plum/10" />
      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">{label}</div>
      <div className="font-mono text-2xl font-bold tracking-[0.3em] text-plum">{code}</div>
    </div>
  );
}
