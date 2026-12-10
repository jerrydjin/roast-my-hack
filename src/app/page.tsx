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
        <button onClick={openCreate} className="btn-ink hidden px-4 py-2 text-sm sm:block">
          Start a market
        </button>
      </Nav>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-20 sm:px-6">
        <section className="grid gap-10 border-b-4 border-ink py-12 lg:grid-cols-[1fr_320px] lg:py-16">
          <div>
            <p className="kicker text-base text-press">Extra! Extra!</p>
            <h1 className="hed mt-3 text-7xl sm:text-8xl lg:text-9xl">Who wins the hackathon?</h1>
            <p className="dropcap mt-6 max-w-2xl font-serif text-xl leading-relaxed sm:text-2xl">
              Every repo gets roasted by an AI senior engineer with no patience and a long memory for bad commit
              messages. Then the whole room bets on the winner in a live prediction market, splashed across the big
              screen.
            </p>
            <button onClick={openCreate} className="btn-ink mt-8 px-7 py-3 text-2xl">
              Start a market for your hackathon
            </button>
          </div>
          <aside className="box self-start p-5">
            <p className="hed text-2xl">How it works</p>
            <ol className="mt-3 space-y-3 font-serif text-lg leading-snug">
              <li>
                <b className="hed mr-2 text-press">1.</b>Start a market and put the board on the projector.
              </li>
              <li>
                <b className="hed mr-2 text-press">2.</b>Hackers paste their repo and get roasted live.
              </li>
              <li>
                <b className="hed mr-2 text-press">3.</b>Everyone gets 100 coins to bet on the winner.
              </li>
              <li>
                <b className="hed mr-2 text-press">4.</b>The judges pick. Winning shares pay one coin each.
              </li>
            </ol>
          </aside>
        </section>

        <div className="mt-8 flex items-center gap-4">
          <h2 className="hed text-3xl">Today&apos;s markets</h2>
          <span className="h-0.5 flex-1 bg-ink" />
        </div>

        {events === null ? (
          <div className="mt-4 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-56 animate-pulse bg-paper-dark" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="py-16 text-center">
            <p className="hed text-5xl">No markets yet</p>
            <button onClick={openCreate} className="mt-4 font-serif text-xl italic text-press underline">
              Start the first one
            </button>
          </div>
        ) : (
          <div className="mt-2 grid sm:grid-cols-2 lg:grid-cols-3">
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
      className="group flex flex-col border-b border-ink/40 py-5 sm:px-5 sm:[&:nth-child(2n)]:border-l lg:[&:nth-child(2n)]:border-l-0 lg:[&:not(:nth-child(3n+1))]:border-l"
    >
      <p className={`kicker ${ev.resolved_at ? "text-muted" : "text-press"}`}>
        {ev.resolved_at ? "Final result" : "● Live market"} · by @{ev.created_by}
      </p>
      <h3 className="hed mt-1 text-4xl group-hover:text-press">Who wins {ev.name}?</h3>
      <table className="mt-3 w-full text-sm">
        <tbody>
          {top.length === 0 && (
            <tr>
              <td className="font-serif italic text-muted">No hacks filed yet. Be the first to get roasted.</td>
            </tr>
          )}
          {top.map((h) => (
            <tr key={h.id} className="border-t border-ink/20">
              <td className="py-1.5">
                <span className="flex items-center gap-2 font-semibold">
                  <Avatar src={h.avatar_url} size={20} />
                  <span className="truncate">{shortName(h.repo_name)}</span>
                  {ev.winner_id === h.id && <span className="kicker bg-ink px-1 text-paper">Won</span>}
                </span>
              </td>
              <td className="hed py-1.5 text-right text-lg tabular-nums">{pct(prices.get(h.id))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="kicker mt-auto pt-3 text-muted">
        {coins(ev.volume)} coins traded · {ev.hacks.length} hacks · {ev.traders} traders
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
        className="paper w-full max-w-md border-4 border-double border-ink p-6 shadow-[8px_8px_0_#141210]"
      >
        <p className="kicker text-press">Classifieds</p>
        <h2 className="hed mt-1 text-4xl">New hackathon market</h2>
        <p className="mt-2 font-serif text-muted">
          Everyone gets 100 coins to trade and up to 3 repos to submit. You pick the winner at the end.
        </p>
        <label className="kicker mt-6 block">Hackathon name</label>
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
            className="btn-ink px-5 py-2 text-lg"
          >
            {busy ? "Going to press…" : "Create market"}
          </button>
        </div>
      </form>
    </div>
  );
}
