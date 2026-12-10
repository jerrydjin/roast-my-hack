"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Nav } from "@/components/Nav";
import { Avatar } from "@/components/Avatar";
import { shortName } from "@/components/Cooked";
import { marketPrices, pct, coins } from "@/lib/lmsr";
import { createEvent, signIn, useEvents, useSession, type EventSummary } from "@/lib/useMarket";

const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

export default function Home() {
  const events = useEvents();
  const session = useSession();
  const [creating, setCreating] = useState(false);

  // Back from "sign in to create": open the form straight away.
  useEffect(() => {
    if (session && new URLSearchParams(window.location.search).has("create")) {
      window.history.replaceState(null, "", "/");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCreating(true);
    }
  }, [session]);

  const openCreate = () => (session ? setCreating(true) : signIn("/?create=1"));

  return (
    <>
      <Nav>
        <button onClick={openCreate} className="btn-ghost hidden px-4 py-2 text-sm sm:block">
          Start a market
        </button>
      </Nav>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-20 sm:px-6">
        <section className="grid gap-14 border-b-2 border-ink py-14 lg:grid-cols-[1fr_280px] lg:py-20">
          <div>
            <p className="kicker text-sm">Extra! Extra!</p>
            <h1 className="hed mt-4 max-w-[14ch] text-7xl sm:text-8xl">Who wins the hackathon?</h1>
            <p className="dropcap mt-8 max-w-2xl font-serif text-xl leading-relaxed sm:text-2xl">
              Every repo gets roasted by an AI senior engineer with no patience and a long memory for bad commit
              messages. Then the whole room bets on the winner in a live prediction market, splashed across the big
              screen.
            </p>
            <button onClick={openCreate} className="btn-ink mt-10 px-6 py-3">
              Start a market for your hackathon
            </button>
          </div>
          <aside className="self-end">
            <p className="kicker">How it works</p>
            <ol className="mt-4 space-y-3 font-serif text-lg leading-snug">
              {[
                "Start a market and put the board on the projector.",
                "Hackers paste their repo and get roasted live.",
                "Everyone gets 100 coins to bet on the winner.",
                "The judges pick. Winning shares pay one coin each.",
              ].map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span className="meta w-3 shrink-0 pt-0.5 tabular-nums">{i + 1}</span>
                  {step}
                </li>
              ))}
            </ol>
          </aside>
        </section>

        <h2 className="kicker mt-12">Today&apos;s markets</h2>

        {events === null ? (
          <div className="mt-6 grid gap-10 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-48 animate-pulse bg-ink/5" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="py-16 text-center">
            <p className="hed text-5xl">No markets yet</p>
            <button onClick={openCreate} className="mt-4 font-serif text-xl italic underline underline-offset-4">
              Start the first one
            </button>
          </div>
        ) : (
          <div className="mt-6 grid gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {events.map((ev) => (
              <MarketCard key={ev.id} ev={ev} />
            ))}
          </div>
        )}
      </main>
      {creating && <CreateModal onClose={() => setCreating(false)} />}
    </>
  );
}

function MarketCard({ ev }: { ev: EventSummary }) {
  const prices = marketPrices(ev, ev.hacks);
  const top = [...ev.hacks].sort((a, b) => (prices.get(b.id) ?? 0) - (prices.get(a.id) ?? 0)).slice(0, 3);
  return (
    <Link href={`/e/${ev.slug}`} className="group flex flex-col">
      <p className="kicker flex items-center gap-1.5">
        {!ev.resolved_at && <span className="h-1.5 w-1.5 rounded-full bg-press" />}
        {ev.resolved_at ? "Final result" : "Live"}
      </p>
      <h3 className="hed mt-2 text-3xl underline-offset-4 group-hover:underline">Who wins {ev.name}?</h3>
      <ul className="mt-4 space-y-1.5 text-sm">
        {top.length === 0 && (
          <li className="font-serif italic text-muted">No hacks filed yet. Be the first to get roasted.</li>
        )}
        {top.map((h) => (
          <li key={h.id} className="flex items-center gap-2">
            <Avatar src={h.avatar_url} size={18} />
            <span className="min-w-0 flex-1 truncate">
              {shortName(h.repo_name)}
              {ev.winner_id === h.id && <span className="text-muted"> · won</span>}
            </span>
            <span className="font-semibold tabular-nums">{pct(prices.get(h.id))}</span>
          </li>
        ))}
      </ul>
      <p className="meta mt-auto pt-4">
        {coins(ev.volume)} coins traded · {ev.hacks.length} hacks · {ev.traders} traders · by @{ev.created_by}
      </p>
    </Link>
  );
}

function CreateModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finalSlug = touched ? slug : slugify(name);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const ev = await createEvent(name, finalSlug);
      router.push(`/e/${ev.slug}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="paper w-full max-w-md p-8 shadow-2xl"
      >
        <p className="kicker">Classifieds</p>
        <h2 className="hed mt-2 text-3xl">New hackathon market</h2>
        <p className="mt-2 font-serif text-muted">
          Everyone gets 100 coins to trade and up to 3 repos to submit. You pick the winner at the end.
        </p>
        <label className="kicker mt-7 block">Hackathon name</label>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Supabase Builder Day SF"
          className="field mt-1 w-full py-2 font-serif text-xl placeholder:text-muted/60"
        />
        <label className="kicker mt-5 block">Link</label>
        <div className="field mt-1 flex items-center py-2 focus-within:border-press">
          <span className="font-serif text-muted">/e/</span>
          <input
            value={finalSlug}
            onChange={(e) => {
              setTouched(true);
              setSlug(slugify(e.target.value));
            }}
            className="w-full bg-transparent font-serif text-xl outline-none"
          />
        </div>
        {error && <p className="mt-3 font-semibold text-press">{error}</p>}
        <div className="mt-7 flex items-center justify-end gap-4">
          <button type="button" onClick={onClose} className="kicker text-muted hover:text-ink">
            Cancel
          </button>
          <button
            disabled={busy || name.trim().length < 3 || finalSlug.length < 3}
            className="btn-ink px-5 py-2.5"
          >
            {busy ? "Going to press…" : "Create market"}
          </button>
        </div>
      </form>
    </div>
  );
}
