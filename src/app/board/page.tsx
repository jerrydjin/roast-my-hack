"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { RoastCard } from "@/components/RoastCard";
import { Sparkline } from "@/components/Sparkline";
import { currentPrices, netWorth, pct, priceHistory } from "@/lib/lmsr";
import { buy, signIn, useMarket, useSession } from "@/lib/useMarket";
import type { Hack } from "@/lib/types";

const AMOUNTS = [10, 25, 50];

export default function Board() {
  const market = useMarket();
  const session = useSession();
  const [origin, setOrigin] = useState("");
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    // window is only available after mount
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const prices = useMemo(() => currentPrices(market.hacks), [market.hacks]);
  const history = useMemo(
    () => priceHistory(market.hacks, market.trades),
    [market.hacks, market.trades],
  );
  const ranked = useMemo(
    () => [...market.hacks].sort((a, b) => (prices.get(b.id) ?? 0) - (prices.get(a.id) ?? 0)),
    [market.hacks, prices],
  );
  const mostCooked = useMemo(
    () =>
      market.hacks.reduce<Hack | null>(
        (best, h) => (!best || h.cooked_score > best.cooked_score ? h : best),
        null,
      ),
    [market.hacks],
  );
  const leaders = useMemo(
    () =>
      market.players
        .map((p) => ({
          ...p,
          worth: netWorth(
            Number(p.coins),
            market.positions.filter((x) => x.user_login === p.user_login),
            prices,
          ),
        }))
        .sort((a, b) => b.worth - a.worth)
        .slice(0, 5),
    [market.players, market.positions, prices],
  );

  const login: string | undefined = session?.user.user_metadata.user_name;
  const me = market.players.find((p) => p.user_login === login);

  async function onBuy(hack: Hack, spend: number) {
    if (!session) return signIn("/board");
    setPending(`${hack.id}:${spend}`);
    try {
      const r = await buy(hack.id, spend);
      setToast({ text: `Bought ${Number(r.shares).toFixed(1)} shares of ${hack.repo_name} → ${pct(r.price)}` });
    } catch (e) {
      setToast({ text: (e as Error).message, bad: true });
    } finally {
      setPending(null);
    }
  }

  return (
    <main className="flex min-h-screen flex-col gap-6 p-6 lg:flex-row lg:p-10">
      <section className="flex-1">
        <header className="mb-8 flex items-end justify-between gap-4">
          <div>
            <h1 className="text-5xl font-black tracking-tight lg:text-7xl">
              ROAST <span className="fire-text">MY HACK</span>
            </h1>
            <p className="mt-2 text-lg text-zinc-400">
              Live market · win probability via LMSR · 1 share pays 1 coin if it wins
            </p>
          </div>
          <div className="text-right text-sm text-zinc-400">
            {session ? (
              <>
                <div className="text-2xl font-black text-yellow-300">
                  🪙 {me ? Number(me.coins).toFixed(1) : "100.0"}
                </div>
                <div>@{login}</div>
              </>
            ) : (
              <button
                onClick={() => signIn("/board")}
                className="rounded-full bg-white px-5 py-2 font-bold text-black hover:bg-orange-100"
              >
                Sign in to trade
              </button>
            )}
          </div>
        </header>

        {market.loaded && ranked.length === 0 && (
          <div className="rounded-2xl border border-dashed border-zinc-700 p-16 text-center text-2xl text-zinc-500">
            No hacks yet. Scan the code and get roasted. 🔥
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {ranked.map((hack, i) => {
            const p = prices.get(hack.id);
            return (
              <RoastCard
                key={hack.id}
                hack={hack}
                big
                badge={
                  <>
                    {i === 0 && (
                      <span className="rounded-full bg-yellow-400 px-3 py-0.5 text-xs font-black uppercase text-black">
                        👑 Market Favourite
                      </span>
                    )}
                    {mostCooked?.id === hack.id && (
                      <span className="rounded-full bg-red-600 px-3 py-0.5 text-xs font-black uppercase text-white">
                        🔥 Most Cooked
                      </span>
                    )}
                  </>
                }
                aside={
                  <div className="shrink-0 text-right">
                    <div className="text-3xl font-black tabular-nums">{pct(p)}</div>
                    <Sparkline values={history.get(hack.id) ?? []} className="h-8 w-28" />
                  </div>
                }
                footer={
                  <div className="flex gap-2">
                    {AMOUNTS.map((amt) => (
                      <button
                        key={amt}
                        onClick={() => onBuy(hack, amt)}
                        disabled={pending !== null}
                        className="flex-1 rounded-xl bg-emerald-500/15 py-2 font-bold text-emerald-300 ring-1 ring-emerald-500/40 transition hover:bg-emerald-500 hover:text-black disabled:opacity-50"
                      >
                        {pending === `${hack.id}:${amt}` ? "…" : `Buy ${amt}`}
                      </button>
                    ))}
                  </div>
                }
              />
            );
          })}
        </div>
      </section>

      <aside className="flex w-full flex-col gap-6 lg:sticky lg:top-10 lg:h-fit lg:w-80">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
          <h2 className="mb-4 text-sm font-bold uppercase tracking-widest text-zinc-400">
            💰 Richest players
          </h2>
          {leaders.length === 0 && <p className="text-zinc-500">Nobody has traded yet.</p>}
          <ol className="flex flex-col gap-3">
            {leaders.map((p, i) => (
              <li key={p.user_login} className="flex items-center gap-3">
                <span className="w-5 text-lg font-black text-zinc-500">{i + 1}</span>
                {p.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.avatar_url} alt="" className="h-8 w-8 rounded-full" />
                ) : (
                  <div className="h-8 w-8 rounded-full bg-zinc-700" />
                )}
                <span className="flex-1 truncate font-semibold">@{p.user_login}</span>
                <span className="font-black tabular-nums text-yellow-300">{p.worth.toFixed(1)}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-xs text-zinc-500">Coins + positions at current win %.</p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 text-center">
          {origin && (
            <div className="mx-auto w-fit rounded-xl bg-white p-3">
              <QRCodeSVG value={origin} size={180} />
            </div>
          )}
          <p className="mt-3 font-bold">Scan to get roasted</p>
          <p className="text-sm text-zinc-500">{origin.replace(/^https?:\/\//, "")}</p>
        </div>

        <Link href="/" className="text-center text-sm text-zinc-500 hover:text-zinc-300">
          ← Submit a repo
        </Link>
      </aside>

      {toast && (
        <div
          className={`fixed bottom-6 left-1/2 -translate-x-1/2 rounded-full px-6 py-3 font-bold shadow-2xl ${
            toast.bad ? "bg-red-600 text-white" : "bg-emerald-500 text-black"
          }`}
        >
          {toast.text}
        </div>
      )}
    </main>
  );
}
