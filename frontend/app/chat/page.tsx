"use client";

/**
 * /chat used to be a separate text-chat demo that simulated filing and
 * payments ("applied online", "money landed"). Saathi never does either by
 * itself, so this route now opens the one real flow — voice or typing — at /.
 */

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Icon, Spinner } from "@/components/Icon";

export default function ChatMoved() {
  const router = useRouter();
  useEffect(() => {
    const id = setTimeout(() => router.replace("/"), 2500);
    return () => clearTimeout(id);
  }, [router]);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-ivory p-6 text-ink">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center ring-1 ring-line">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-plum text-saffron"><Icon name="chat" className="h-7 w-7" /></span>
        <h1 className="mt-4 font-serif text-2xl font-semibold text-plum">Chat is now part of Saathi</h1>
        <p className="mt-2 text-muted">
          Speak or type in the same place — tap &ldquo;Type instead&rdquo; under the microphone. Taking you there now.
        </p>
        <div className="mt-5 flex items-center justify-center gap-2 text-sm text-muted"><Spinner className="h-4 w-4 text-saffron" />Opening Saathi…</div>
        <Link href="/" className="mt-5 inline-flex items-center gap-2 rounded-full bg-plum px-6 py-3 font-semibold text-white">
          <Icon name="mic" className="h-5 w-5 text-saffron" />Open Saathi now
        </Link>
      </div>
    </main>
  );
}
