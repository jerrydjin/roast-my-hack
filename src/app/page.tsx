"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Nav } from "@/components/Nav";
import { Avatar } from "@/components/Avatar";
import { shortName } from "@/components/Cooked";
import { PriceChart } from "@/components/PriceChart";
import { marketPrices, pct, coins, priceHistory } from "@/lib/lmsr";
import { createEvent, signIn, useEvents, useMarket, useSession, type EventSummary } from "@/lib/useMarket";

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

  // The showpiece: the Supabase market while it's live, else the busiest open one.
  const featured = useMemo(() => {
    if (!events?.length) return null;
    const open = events.filter((e) => !e.resolved_at);
    const pool = open.length ? open : events;
    return (
      pool.find((e) => /supabase/i.test(e.name)) ??
      [...pool].sort((a, b) => b.volume - a.volume || b.hacks.length - a.hacks.length)[0]
    );
  }, [events]);
  const others = events?.filter((e) => e.id !== featured?.id) ?? null;
  // "Roast my hack" drops you on the featured market's roast box, if it's still open.
  const roastIn = featured && !featured.resolved_at ? featured : null;

  return (
    <>
      <Nav>
        <button onClick={openCreate} className="btn-ink hidden px-4 py-1.5 text-sm sm:block">
          Start a market
        </button>
      </Nav>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-20 sm:px-6">
        <section className="grid items-center gap-10 py-10 lg:grid-cols-[1fr_minmax(0,600px)] lg:py-14">
          <div>
            <h1 className="hed text-7xl sm:text-8xl">Who wins the hackathon?</h1>
            <p className="mt-5 max-w-xl font-serif text-xl leading-snug sm:text-2xl">
              An AI critic roasts every repo and sets the odds. The room bets against it.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
              {roastIn ? (
                <Link href={`/e/${roastIn.slug}#roast`} className="btn-ink px-6 py-3">
                  Roast my hack
                </Link>
              ) : events === null ? (
                <span className="btn-ink px-6 py-3 opacity-40">Roast my hack</span>
              ) : (
                <button onClick={openCreate} className="btn-ink px-6 py-3">
                  Start a market
                </button>
              )}
              {roastIn && (
                <button onClick={openCreate} className="meta underline underline-offset-4 hover:text-ink">
                  or start a market for your hackathon
                </button>
              )}
            </div>
          </div>
          {events === null ? (
            <div className="card h-96 animate-pulse" />
          ) : featured ? (
            <FeaturedMarket key={featured.id} ev={featured} />
          ) : (
            <div className="card py-16 text-center">
              <p className="hed text-3xl">No markets yet</p>
              <button onClick={openCreate} className="btn-ink mt-4 px-5 py-2 text-sm">
                Start the first one
              </button>
            </div>
          )}
        </section>

        {!!others?.length && (
          <>
            <h2 className="hed mt-4 border-t border-ink/30 pt-8 text-3xl">More markets</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {others.map((ev) => (
                <MarketCard key={ev.id} ev={ev} />
              ))}
            </div>
          </>
        )}
      </main>
      {creating && <CreateModal onClose={() => setCreating(false)} />}
    </>
  );
}

function FeaturedMarket({ ev }: { ev: EventSummary }) {
  const { hacks, trades } = useMarket(ev.slug);
  const b = Number(ev.b);
  const prices = marketPrices(ev, hacks);
  const history = useMemo(() => priceHistory(hacks, trades, b), [hacks, trades, b]);
  const top = [...hacks].sort((x, y) => (prices.get(y.id) ?? 0) - (prices.get(x.id) ?? 0)).slice(0, 4);
  const winner = hacks.find((h) => h.id === ev.winner_id);

  return (
    <Link href={`/e/${ev.slug}`} className="card group block p-5 transition hover:shadow-[6px_6px_0_#141210]">
      <div className="flex items-start gap-3">
        <h2 className="hed flex-1 text-3xl group-hover:text-press">{ev.name}</h2>
        {ev.resolved_at ? (
          <span className="meta shrink-0">Resolved</span>
        ) : (
          <span className="flex shrink-0 items-center gap-1.5 pt-1.5 text-xs font-bold text-press">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-press" />
            LIVE
          </span>
        )}
      </div>
      <div className="mt-4">
        {top.length ? (
          <PriceChart
            series={top.map((h) => ({ id: h.id, points: history.get(h.id) ?? [] }))}
            labels={new Map(hacks.map((h) => [h.id, shortName(h.repo_name)]))}
            height={200}
          />
        ) : (
          <p className="meta flex h-48 items-center justify-center">No hacks yet</p>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-ink/20 pt-3">
        <span className="meta">
          {winner ? `${shortName(winner.repo_name)} won · ` : ""}
          {coins(ev.volume)} vol · {ev.traders} traders · {hacks.length} hacks
        </span>
        <span className="btn-ink px-4 py-1.5 text-sm group-hover:bg-press">Open market</span>
      </div>
    </Link>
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
