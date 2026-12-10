"use client";

import { useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { RoastCard } from "@/components/RoastCard";
import { currentPrices, netWorth, pct } from "@/lib/lmsr";
import { signIn, useMarket, useSession } from "@/lib/useMarket";
import type { Hack } from "@/lib/types";

const MAX = 3;

export default function Home() {
  // Supabase is only touched in effects, so prerendering never needs its env vars.
  const session = useSession();

  if (session === undefined) return <Shell />;
  if (!session) return <Landing />;
  return <Dashboard session={session} />;
}

function Shell({ children }: { children?: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-10">{children}</main>
  );
}

function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" className="h-5 w-5" fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

function Landing() {
  const authError =
    typeof window !== "undefined" && new URLSearchParams(window.location.search).has("auth_error");
  return (
    <Shell>
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <p className="mb-4 text-6xl">🔥</p>
        <h1 className="text-6xl font-black tracking-tight sm:text-8xl">
          ROAST <span className="fire-text">MY HACK</span>
        </h1>
        <p className="mt-6 max-w-md text-lg text-zinc-400">
          Paste your repo. Get cooked by a brutal senior engineer. Then bet on who actually wins.
        </p>
        <button
          onClick={() => signIn()}
          className="mt-10 inline-flex items-center gap-3 rounded-full bg-white px-8 py-4 text-lg font-bold text-black transition hover:scale-105 hover:bg-orange-100"
        >
          <GitHubMark /> Sign in with GitHub
        </button>
        {authError && <p className="mt-4 text-sm text-red-400">Sign-in failed. Try again.</p>}
        <Link href="/board" className="mt-6 text-sm text-zinc-500 underline-offset-4 hover:underline">
          Just watching? Open the board →
        </Link>
      </div>
    </Shell>
  );
}

function Dashboard({ session }: { session: Session }) {
  const supabase = supabaseBrowser();
  const login: string = session.user.user_metadata.user_name;
  const avatar: string | undefined = session.user.user_metadata.avatar_url;

  const [repoUrl, setRepoUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latest, setLatest] = useState<{ hack: Hack; cached: boolean } | null>(null);
  const market = useMarket();
  const prices = useMemo(() => currentPrices(market.hacks), [market.hacks]);
  const mine = market.hacks.filter((h) => h.submitted_by === login).reverse();
  const me = market.players.find((p) => p.user_login === login);
  const coins = me ? Number(me.coins) : 100;
  const myPositions = market.positions.filter((p) => p.user_login === login && Number(p.shares) > 0);
  const worth = netWorth(coins, myPositions, prices);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/roast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Something broke");
      setLatest(body);
      setRepoUrl("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const left = Math.max(0, MAX - mine.length);

  return (
    <Shell>
      <nav className="flex items-center justify-between">
        <h1 className="text-xl font-black tracking-tight">
          ROAST <span className="fire-text">MY HACK</span>
        </h1>
        <div className="flex items-center gap-4">
          <Link href="/board" className="text-sm font-semibold text-orange-400 hover:underline">
            Board →
          </Link>
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {avatar && <img src={avatar} alt="" className="h-8 w-8 rounded-full" />}
            <span className="text-sm text-zinc-300">@{login}</span>
          </div>
          <button
            onClick={() => supabase.auth.signOut()}
            className="text-xs text-zinc-500 hover:text-zinc-300"
          >
            Sign out
          </button>
        </div>
      </nav>

      <section className="mt-14">
        <h2 className="text-4xl font-black tracking-tight sm:text-5xl">Drop your repo.</h2>
        <p className="mt-2 text-zinc-400">
          Public GitHub repos only. {left} of {MAX} roasts left.
        </p>
        <form onSubmit={submit} className="mt-6 flex flex-col gap-3 sm:flex-row">
          <input
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            placeholder="https://github.com/you/your-hack"
            required
            disabled={busy}
            className="flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-lg outline-none placeholder:text-zinc-600 focus:border-orange-500"
          />
          <button
            disabled={busy || !repoUrl.trim()}
            className="rounded-xl bg-orange-500 px-6 py-3 text-lg font-black text-black transition hover:bg-orange-400 disabled:opacity-50"
          >
            {busy ? "Cooking…" : "Roast it 🔥"}
          </button>
        </form>
        {error && <p className="mt-3 text-red-400">{error}</p>}
      </section>

      <section className="mt-10 grid grid-cols-2 gap-4">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
          <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">Coins</p>
          <p className="mt-1 text-4xl font-black tabular-nums text-yellow-300">🪙 {coins.toFixed(1)}</p>
        </div>
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
          <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">Net worth</p>
          <p className="mt-1 text-4xl font-black tabular-nums">{worth.toFixed(1)}</p>
        </div>
      </section>

      {myPositions.length > 0 && (
        <section className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-zinc-500">Your positions</h3>
          <table className="w-full text-left text-sm">
            <thead className="text-zinc-500">
              <tr>
                <th className="pb-2 font-medium">Hack</th>
                <th className="pb-2 text-right font-medium">Shares</th>
                <th className="pb-2 text-right font-medium">Win %</th>
                <th className="pb-2 text-right font-medium">Value</th>
              </tr>
            </thead>
            <tbody>
              {myPositions.map((pos) => {
                const hack = market.hacks.find((h) => h.id === pos.hack_id);
                const p = prices.get(pos.hack_id) ?? 0;
                return (
                  <tr key={pos.hack_id} className="border-t border-zinc-800">
                    <td className="py-2 font-semibold">{hack?.repo_name ?? "?"}</td>
                    <td className="py-2 text-right tabular-nums">{Number(pos.shares).toFixed(1)}</td>
                    <td className="py-2 text-right tabular-nums">{pct(p)}</td>
                    <td className="py-2 text-right tabular-nums text-yellow-300">
                      {(Number(pos.shares) * p).toFixed(1)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {latest && (
        <section className="mt-10">
          {latest.cached && (
            <p className="mb-2 text-sm text-zinc-500">Already roasted. Here&apos;s the verdict:</p>
          )}
          <RoastCard hack={latest.hack} big />
        </section>
      )}

      {mine.length > 0 && (
        <section className="mt-12">
          <h3 className="mb-4 text-sm font-bold uppercase tracking-widest text-zinc-500">
            Your hacks
          </h3>
          <div className="flex flex-col gap-4">
            {mine.map((h) => (
              <RoastCard key={h.id} hack={h} />
            ))}
          </div>
        </section>
      )}
    </Shell>
  );
}
