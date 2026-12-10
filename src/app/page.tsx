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
        <button onClick={openCreate} className="btn-ink hidden px-4 py-1.5 text-sm sm:block">
          Start a market
        </button>
      </Nav>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-20 sm:px-6">
        <section className="grid items-end gap-10 border-b-2 border-ink py-12 lg:grid-cols-[1fr_300px] lg:py-16">
          <div>
            <h1 className="hed text-7xl sm:text-8xl lg:text-9xl">Who wins the hackathon?</h1>
            <p className="mt-5 max-w-xl font-serif text-xl leading-snug sm:text-2xl">
              An AI critic roasts every repo and sets the odds. The room bets against it.
            </p>
            <button onClick={openCreate} className="btn-ink mt-7 px-6 py-3">
              Start a market
            </button>
          </div>
          <ol className="space-y-2 text-sm">
            {[
              "Put the board on the projector",
              "Hackers submit repos and get roasted",
              "Everyone bets 100 coins",
              "Judges pick; winning shares pay 1 coin",
            ].map((step, i) => (
              <li key={step} className="flex gap-3">
                <span className="hed w-4 text-base text-press">{i + 1}</span>
                {step}
              </li>
            ))}
          </ol>
        </section>

        <h2 className="hed mt-10 text-3xl">Markets</h2>

        {events === null ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="card h-48 animate-pulse" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="card mt-4 py-12 text-center">
            <p className="hed text-3xl">No markets yet</p>
            <button onClick={openCreate} className="btn-ink mt-4 px-5 py-2 text-sm">
              Start the first one
            </button>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
    <Link
      href={`/e/${ev.slug}`}
      className="card group flex min-h-48 flex-col p-4 transition hover:-translate-y-0.5 hover:shadow-[4px_4px_0_#141210]"
    >
      <div className="flex items-start gap-3">
        <h3 className="hed line-clamp-2 flex-1 text-2xl">{ev.name}</h3>
        {ev.resolved_at ? (
          <span className="meta shrink-0">Resolved</span>
        ) : (
          <span className="flex shrink-0 items-center gap-1.5 text-xs font-bold text-press">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-press" />
            LIVE
          </span>
        )}
      </div>
      <ul className="mt-3 space-y-2 text-sm">
        {top.length === 0 && <li className="meta">No hacks yet</li>}
        {top.map((h) => (
          <li key={h.id} className="flex items-center gap-2">
            <Avatar src={h.avatar_url} size={20} />
            <span className="min-w-0 flex-1 truncate">{shortName(h.repo_name)}</span>
            {ev.winner_id === h.id && <span className="text-xs font-bold">Won</span>}
            <span className="w-12 text-right font-bold tabular-nums">{pct(prices.get(h.id))}</span>
          </li>
        ))}
      </ul>
      <p className="meta mt-auto flex justify-between pt-4 text-xs">
        <span>
          {coins(ev.volume)} vol · {ev.traders} traders
        </span>
        <span>{ev.hacks.length} hacks</span>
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
        className="paper w-full max-w-md border-2 border-ink p-6 shadow-[8px_8px_0_#141210]"
      >
        <h2 className="hed text-3xl">New market</h2>
        <p className="meta mt-1">100 coins each, 3 repos per person. You pick the winner.</p>
        <label className="mt-6 block text-sm font-semibold">Hackathon name</label>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Supabase Builder Day SF"
          className="field mt-1 w-full py-2 font-serif text-xl placeholder:text-muted/60"
        />
        <label className="mt-5 block text-sm font-semibold">Link</label>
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
          <button type="button" onClick={onClose} className="meta hover:text-ink">
            Cancel
          </button>
          <button
            disabled={busy || name.trim().length < 3 || finalSlug.length < 3}
            className="btn-ink px-5 py-2"
          >
            {busy ? "Creating…" : "Create market"}
          </button>
        </div>
      </form>
    </div>
  );
}
