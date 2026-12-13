"use client";

/**
 * Agent console for judges: the conversation, every agent step on a timeline,
 * and the case numbers — all honest. "Filed" means the counter recorded a
 * receipt; "received" means she or the counter said the money came. The
 * pre-seeded demo case is labelled as a simulation.
 */

import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon, Spinner, type IconName } from "@/components/Icon";
import { api, API_URL, caseKey, type ChatMessage, type Claim } from "@/lib/api";

interface Ev { id: number; agent_name: string; action: string; details: Record<string, unknown> | null; created_at: string }

const AGENTS: { id: string; label: string; icon: IconName; color: string; match: (a: string) => boolean }[] = [
  { id: "voice", label: "Voice", icon: "mic", color: "bg-saffron", match: (a) => a === "voice" },
  { id: "discovery", label: "Discovery", icon: "search", color: "bg-teal", match: (a) => a === "discovery" || a === "career" },
  { id: "document", label: "Document", icon: "file", color: "bg-[#6f8fd6]", match: (a) => a === "document" },
  { id: "counter", label: "Counter", icon: "building", color: "bg-[#c78bb3]", match: (a) => a === "filing" || a.startsWith("audit") },
  { id: "tracking", label: "Follow-up", icon: "clock", color: "bg-[#e07a5f]", match: (a) => a === "tracking" },
];
const agentOf = (name: string) => AGENTS.find((a) => a.match(name)) || { id: name, label: name, icon: "info" as IconName, color: "bg-white/40" };
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu;
const FILED = new Set(["filed", "pending_office", "approved", "tracking"]);

export default function DashboardPage({ params }: { params: Promise<{ widowId: string }> }) {
  const { widowId } = use(params);
  const isDemo = widowId === "demo-widow";
  const [events, setEvents] = useState<Ev[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [state, setState] = useState<"loading" | "live" | "denied" | "offline">("loading");
  const [open, setOpen] = useState<number | null>(null);
  const lastId = useRef(0);
  const chatBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stop = false;
    const k = caseKey();
    const tick = async () => {
      try {
        const r = await fetch(`${API_URL}/agent/actions/${widowId}?after=${lastId.current}${k ? `&k=${encodeURIComponent(k)}` : ""}`, { cache: "no-store" });
        if (r.status === 403) { setState("denied"); return; }
        if (!r.ok) throw new Error();
        const { events: fresh } = (await r.json()) as { events: Ev[] };
        if (fresh.length) {
          lastId.current = fresh[fresh.length - 1].id;
          setEvents((prev) => [...prev, ...fresh.filter((e) => !prev.some((p) => p.id === e.id))]);
        }
        const [m, c] = await Promise.all([api.getMessages(widowId), api.getClaims(widowId)]);
        setMessages(m.messages);
        setClaims(c.claims);
        setState("live");
      } catch {
        setState((s) => (s === "denied" ? s : "offline"));
      }
      if (!stop) setTimeout(tick, 3000);
    };
    tick();
    return () => { stop = true; };
  }, [widowId]);

  // Scroll only the conversation panel, never the page.
  useEffect(() => { const el = chatBox.current; if (el) el.scrollTop = el.scrollHeight; }, [messages.length]);

  const confirmed = claims.filter((c) => c.status !== "possible");
  const possible = claims.filter((c) => c.status === "possible");
  const filed = claims.filter((c) => FILED.has(c.status)).length;
  const received = claims.filter((c) => c.status === "received").length;
  const yearly = confirmed.reduce((a, c) => a + (c.estimated_annual_value || 0), 0);
  const recent = Date.now() - 8000;
  const activeAgents = new Set(events.filter((e) => new Date(e.created_at).getTime() > recent).map((e) => agentOf(e.agent_name).id));

  if (state === "denied") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-ivory p-6 text-center">
        <div className="max-w-md rounded-3xl bg-white p-8 ring-1 ring-line">
          <Icon name="lock" className="mx-auto h-10 w-10 text-plum" />
          <h1 className="mt-3 font-serif text-2xl font-semibold text-plum">This case is private</h1>
          <p className="mt-2 text-muted">Open the console from her app (AI Agent Brain → Full agent console), which carries her private link.</p>
          <Link href="/dashboard/demo-widow" className="mt-5 inline-flex rounded-full bg-plum px-5 py-2.5 font-semibold text-white">Open the demo case</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh flex-col bg-[#1e0c18] text-white lg:h-dvh lg:overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-plum px-4 py-3">
        <div className="flex items-center gap-3">
          <Link href="/" aria-label="Back to the app" className="rounded-full bg-white/10 p-2"><Icon name="left" className="h-4 w-4" /></Link>
          <div>
            <h1 className="font-serif text-lg font-semibold">Agent console</h1>
            <div className="font-mono text-xs text-white/60">{widowId}</div>
          </div>
          {isDemo && (
            <span className="rounded-full bg-saffron px-3 py-1 text-xs font-bold text-plum">Simulated demo case — status moves by itself</span>
          )}
        </div>
        <div className="flex items-center gap-2 text-sm text-white/80">
          <span className={`h-2.5 w-2.5 rounded-full ${state === "live" ? "bg-[#7fd6b5]" : state === "loading" ? "bg-saffron" : "bg-danger"}`} />
          {state === "live" ? "Live" : state === "loading" ? "Connecting…" : "Server not reachable — retrying"}
        </div>
      </header>

      <section className="grid grid-cols-2 gap-3 border-b border-white/10 px-4 py-4 sm:grid-cols-5">
        {[
          ["Confirmed schemes", String(confirmed.length), "text-[#7fd6b5]"],
          ["Need a check", String(possible.length), "text-saffron"],
          ["Yearly value (confirmed)", "₹" + yearly.toLocaleString("en-IN"), "text-saffron"],
          ["Filed at a counter", String(filed), "text-white"],
          ["Money received", String(received), "text-white"],
        ].map(([label, value, color]) => (
          <div key={label} className="rounded-2xl bg-white/[0.06] p-3 ring-1 ring-white/10">
            <div className="text-xs text-white/60">{label}</div>
            <div className={`font-serif text-2xl font-semibold ${color}`}>{value}</div>
          </div>
        ))}
      </section>

      <div className="flex flex-wrap gap-2 px-4 pt-4" aria-label="Agents">
        {AGENTS.map((a) => (
          <span key={a.id} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm ring-1 ${activeAgents.has(a.id) ? "bg-white/15 ring-saffron" : "ring-white/15 text-white/70"}`}>
            <span className={`flex h-5 w-5 items-center justify-center rounded-full ${a.color} text-plum`}><Icon name={a.icon} className="h-3 w-3" strokeWidth={2.5} /></span>
            {a.label}{activeAgents.has(a.id) && <span className="h-1.5 w-1.5 rounded-full bg-saffron animate-pulse-dot" />}
          </span>
        ))}
      </div>

      <div className="grid min-h-0 flex-1 gap-4 p-4 lg:grid-cols-[1fr_1.4fr]">
        <section className="flex max-h-[420px] min-h-[260px] flex-col overflow-hidden rounded-3xl bg-white/[0.04] ring-1 ring-white/10 lg:max-h-none">
          <h2 className="border-b border-white/10 px-4 py-2.5 text-sm font-semibold text-white/80">Her conversation</h2>
          <div ref={chatBox} className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
            {state === "loading" && <div className="flex justify-center p-6"><Spinner className="h-6 w-6 text-saffron" /></div>}
            {state !== "loading" && messages.length === 0 && <p className="p-6 text-center text-sm text-white/50">No conversation yet.</p>}
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[88%] rounded-2xl px-3 py-2 text-sm leading-relaxed ${m.role === "user" ? "rounded-br-sm bg-teal text-white" : "rounded-bl-sm bg-white/10"}`}>
                  {m.content.replace(EMOJI, "")}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="flex min-h-[260px] flex-col overflow-hidden rounded-3xl bg-white/[0.04] ring-1 ring-white/10">
          <h2 className="border-b border-white/10 px-4 py-2.5 text-sm font-semibold text-white/80">What the agents did</h2>
          <ol className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {state !== "loading" && events.length === 0 && <li className="p-6 text-center text-sm text-white/50">Waiting for the first step…</li>}
            {events.map((e, i) => {
              const a = agentOf(e.agent_name);
              return (
                <li key={e.id} className="relative flex gap-3 pb-4">
                  {i < events.length - 1 && <span className="absolute left-[13px] top-7 h-full w-px bg-white/15" aria-hidden="true" />}
                  <span className={`relative z-10 flex h-7 w-7 flex-none items-center justify-center rounded-full ${a.color} text-plum`}><Icon name={a.icon} className="h-3.5 w-3.5" strokeWidth={2.5} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2 text-xs text-white/50">
                      <span className="font-semibold uppercase tracking-wide text-white/70">{a.label}</span>
                      <time>{new Date(e.created_at).toLocaleTimeString()}</time>
                    </div>
                    <p className="mt-0.5 text-[15px] leading-relaxed">{e.action.replace(EMOJI, "").trim()}</p>
                    {e.details && (
                      <button onClick={() => setOpen(open === e.id ? null : e.id)} className="mt-1 text-xs font-semibold text-saffron underline-offset-4 hover:underline">
                        {open === e.id ? "Hide details" : "Show details"}
                      </button>
                    )}
                    {open === e.id && e.details && (
                      <pre className="mt-2 overflow-x-auto rounded-xl bg-black/40 p-3 text-[11px] text-white/80">{JSON.stringify(e.details, null, 2)}</pre>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
      <p className="px-4 pb-4 text-xs text-white/50">
        “Filed” counts only applications with a receipt number recorded at a counter. Real cases are never moved automatically.
      </p>
    </main>
  );
}
