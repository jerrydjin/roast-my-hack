"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Nav } from "@/components/Nav";
import { Avatar } from "@/components/Avatar";
import { CookedPill, CookedStamp, CriticDelta, headlineOf, roastBody, shortName } from "@/components/Cooked";
import { PriceChart } from "@/components/PriceChart";
import { aiPrices, cents, coins, marketPrices, netWorth, pct, previewBuy, priceHistory, valuationPrices } from "@/lib/lmsr";
import {
  buy,
  joinEvent,
  loginOf,
  resetMarket,
  resolveMarket,
  signIn,
  useMarket,
  useRoom,
  useSession,
} from "@/lib/useMarket";
import type { Hack } from "@/lib/types";

export const REACTIONS = ["🔥", "😂", "💀", "🚀", "👀"];

/** Section heading: Anton label with a rule running off to the right. */
function SectionHead({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <h2 className="hed shrink-0 text-2xl">{children}</h2>
      <span className="h-px flex-1 bg-ink/40" />
    </div>
  );
}

export function EventView() {
  const { slug } = useParams<{ slug: string }>();
  const market = useMarket(slug);
  const session = useSession();
  const login = loginOf(session);
  const { event, hacks, trades, players, positions } = market;
  const b = Number(event?.b ?? 100);
  const room = useRoom(event?.id, login, "trader");

  const prices = useMemo(() => marketPrices(event, hacks), [event, hacks]);
  const ranked = useMemo(
    () => [...hacks].sort((x, y) => (prices.get(y.id) ?? 0) - (prices.get(x.id) ?? 0)),
    [hacks, prices],
  );
  const history = useMemo(() => priceHistory(hacks, trades, b), [hacks, trades, b]);
  const critic = useMemo(() => aiPrices(hacks, b), [hacks, b]);
  const volume = trades.reduce((s, t) => s + Number(t.cost), 0);
  const me = players.find((p) => p.user_login === login);
  const isCreator = !!login && login === event?.created_by;
  const closed = !!event?.resolved_at;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = hacks.find((h) => h.id === selectedId) ?? ranked[0] ?? null;
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<"activity" | "holders">("activity");

  // Signed-in visitors get a wallet (and a leaderboard row) on arrival.
  useEffect(() => {
    if (event && login && market.status === "ready" && !players.some((p) => p.user_login === login)) {
      joinEvent(event.id).catch(() => {});
    }
  }, [event, login, market.status, players]);

  if (market.status === "missing") {
    return (
      <>
        <Nav />
        <main className="mx-auto max-w-xl flex-1 px-6 py-24 text-center">
          <h1 className="hed mt-2 text-6xl">No market at /e/{slug}</h1>
          <Link href="/" className="mt-6 inline-block font-serif text-xl italic text-press underline">
            Back to today&apos;s markets
          </Link>
        </main>
      </>
    );
  }
  if (!event) {
    return (
      <>
        <Nav />
        <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-10">
          <div className="h-96 animate-pulse bg-paper-dark" />
        </main>
      </>
    );
  }

  const chartSeries = ranked.slice(0, 4).map((h) => ({ id: h.id, points: history.get(h.id) ?? [] }));
  const labels = new Map(hacks.map((h) => [h.id, shortName(h.repo_name)]));
  const winner = hacks.find((h) => h.id === event.winner_id);

  return (
    <>
      <Nav>
        <Link href={`/e/${event.slug}/board`} className="btn-ghost hidden px-3 py-1.5 text-sm sm:block">
          Big screen
        </Link>
      </Nav>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-8 sm:px-6">
        <header className="border-b border-ink/30 pb-5">
          <h1 className="hed text-5xl sm:text-6xl lg:text-7xl">Who wins {event.name}?</h1>
          <p className="mt-2 font-serif text-xl italic">The critic roasts and sets the odds. The room bets against it.</p>
          <p className="meta mt-3 flex flex-wrap items-center gap-x-3">
            {closed ? (
              <span>Resolved</span>
            ) : (
              <span className="flex items-center gap-1.5 text-xs font-bold text-press">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-press" />
                LIVE
              </span>
            )}
            <span>{coins(volume)} vol</span>
            <span>{players.length} traders</span>
            <span>{room.online} watching</span>
            <span>by @{event.created_by}</span>
          </p>
        </header>

        {winner && (
          <div className="rise mt-6 flex items-center gap-5 bg-ink p-5 text-paper">
            <Avatar src={winner.avatar_url} size={56} />
            <div>
              <p className="hed text-4xl">{shortName(winner.repo_name)} wins</p>
              <p className="text-sm opacity-70">Each winning share paid 1 coin.</p>
            </div>
          </div>
        )}

        <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_360px]">
          <div className="min-w-0">
            <section>
              <SectionHead>The odds</SectionHead>
              <div className="mt-4">
                {hacks.length ? (
                  <PriceChart series={chartSeries} labels={labels} />
                ) : (
                  <div className="meta flex h-48 items-center justify-center">
                    No hacks yet
                  </div>
                )}
              </div>
            </section>

            <section className="mt-10">
              <SectionHead>The field</SectionHead>
              {ranked.length === 0 && <p className="meta py-6">No hacks yet</p>}
              <div className={ranked.length ? "card mt-4 divide-y divide-ink/20" : ""}>
              {ranked.map((h, i) => (
                <OutcomeRow
                  key={h.id}
                  rank={i + 1}
                  hack={h}
                  price={prices.get(h.id) ?? 0}
                  criticPrice={critic.get(h.id) ?? 0}
                  isOpen={open === h.id}
                  isSelected={selected?.id === h.id}
                  isWinner={event.winner_id === h.id}
                  closed={closed}
                  canResolve={isCreator && !closed}
                  onToggle={() => setOpen(open === h.id ? null : h.id)}
                  onBuy={() => setSelectedId(h.id)}
                />
              ))}
              </div>
            </section>

            {!closed && (
              <SubmitRepo
                eventId={event.id}
                signedIn={!!session}
                max={event.max_hacks_per_user}
                mine={hacks.filter((h) => h.submitted_by === login).length}
              />
            )}

            <section className="mt-10">
              <div className="flex items-end gap-6 border-b border-ink/40">
                {(["activity", "holders"] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTab(t)}
                    className={`hed -mb-px border-b-2 pb-1 text-xl ${
                      tab === t ? "border-press" : "border-transparent text-muted hover:text-ink"
                    }`}
                  >
                    {t === "holders" ? "Leaderboard" : "Activity"}
                  </button>
                ))}
              </div>
              {tab === "activity" ? (
                <Activity trades={trades} hacks={hacks} players={players} />
              ) : (
                <Holders players={players} positions={positions} prices={valuationPrices(event, prices)} />
              )}
            </section>

            {isCreator && (
              <p className="meta mt-8">
                Your market. Resolve the winner from its row.{" "}
                <button
                  onClick={() =>
                    confirm("Reset the market? This deletes every trade and refills all wallets.") &&
                    resetMarket(event.id).catch((e) => alert(e.message))
                  }
                  className="font-semibold text-press underline"
                >
                  Reset market
                </button>
              </p>
            )}
          </div>

          <aside className="flex flex-col gap-6 lg:sticky lg:top-24 lg:h-fit">
            <TradePanel
              hacks={hacks}
              selected={selected}
              price={selected ? prices.get(selected.id) ?? 0 : 0}
              b={b}
              balance={me ? Number(me.coins) : Number(event.starting_coins)}
              signedIn={!!session}
              closed={closed}
            />
            {session && (
              <Portfolio
                login={login!}
                coinsLeft={me ? Number(me.coins) : Number(event.starting_coins)}
                positions={positions.filter((p) => p.user_login === login && Number(p.shares) > 0)}
                hacks={hacks}
                prices={prices}
                valuation={valuationPrices(event, prices)}
              />
            )}
            <div>
              <p className="meta">React on the big screen</p>
              <div className="mt-1 flex justify-between">
                {REACTIONS.map((e) => (
                  <button
                    key={e}
                    onClick={() => room.react(e)}
                    className="px-3 py-1 text-2xl transition hover:scale-125 active:scale-90"
                    title="Send to the big screen"
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </main>
    </>
  );
}

function OutcomeRow({
  rank,
  hack,
  price,
  criticPrice,
  isOpen,
  isSelected,
  isWinner,
  closed,
  canResolve,
  onToggle,
  onBuy,
}: {
  rank: number;
  hack: Hack;
  price: number;
  criticPrice: number;
  isOpen: boolean;
  isSelected: boolean;
  isWinner: boolean;
  closed: boolean;
  canResolve: boolean;
  onToggle: () => void;
  onBuy: () => void;
}) {
  return (
    <div className={isSelected ? "bg-paper-dark/60" : ""}>
      <div className="flex cursor-pointer items-center gap-3 px-3 py-3 hover:bg-paper-dark/40" onClick={onToggle}>
        <span className="w-4 shrink-0 text-sm font-semibold tabular-nums text-muted">{rank}</span>
        <Avatar src={hack.avatar_url} size={36} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">
            {shortName(hack.repo_name)}
            {isWinner && <span className="ml-2 bg-ink px-1.5 text-xs text-paper">Winner</span>}
          </p>
          <div className="mt-0.5 flex items-center gap-2 text-sm">
            <CookedPill score={hack.cooked_score} />
            <span className="truncate font-serif italic text-muted">{headlineOf(hack)}</span>
          </div>
        </div>
        <div className="w-24 shrink-0 text-right">
          <span className="hed block text-2xl tabular-nums">{pct(price)}</span>
          <CriticDelta room={price} critic={criticPrice} />
        </div>
        <div className="hidden w-36 justify-end gap-2 sm:flex" onClick={(e) => e.stopPropagation()}>
          {canResolve && (
            <button
              onClick={() =>
                confirm(`Resolve the market: ${hack.repo_name} wins? This pays out and closes trading.`) &&
                resolveMarket(hack.id).catch((e) => alert(e.message))
              }
              className="btn-ghost px-2 py-1 text-xs"
            >
              Resolve
            </button>
          )}
          {!closed && (
            <button
              onClick={onBuy}
              className={isSelected ? "btn-ink bg-press px-3 py-1.5 text-sm" : "btn-ink px-3 py-1.5 text-sm"}
            >
              Buy {cents(price)}
            </button>
          )}
        </div>
      </div>
      {isOpen && (
        <div className="rise flex items-start gap-6 px-3 pb-5 sm:pl-[4.75rem]">
          <div className="flex-1">
            <p className="whitespace-pre-line font-serif text-lg leading-relaxed">{roastBody(hack.roast)}</p>
            <a
              href={hack.repo_url}
              target="_blank"
              rel="noreferrer"
              className="meta mt-2 inline-block underline underline-offset-4 hover:text-ink"
            >
              @{hack.submitted_by}/{shortName(hack.repo_name)} ↗
            </a>
            {!closed && (
              <button onClick={onBuy} className="btn-ink ml-4 px-3 py-1 sm:hidden">
                Buy {cents(price)}
              </button>
            )}
          </div>
          <CookedStamp score={hack.cooked_score} className="mr-2 mt-1 hidden shrink-0 text-4xl sm:inline-flex" />
        </div>
      )}
    </div>
  );
}

function TradePanel({
  hacks,
  selected,
  price,
  b,
  balance,
  signedIn,
  closed,
}: {
  hacks: Hack[];
  selected: Hack | null;
  price: number;
  b: number;
  balance: number;
  signedIn: boolean;
  closed: boolean;
}) {
  const [amount, setAmount] = useState("10");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const spend = Number(amount);
  const preview = selected && spend > 0 ? previewBuy(hacks, selected.id, spend, b) : null;

  async function submit() {
    if (!selected) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await buy(selected.id, spend);
      setMsg({ text: `Bought ${Number(r.shares).toFixed(1)} shares. Now ${pct(Number(r.price))}.` });
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  }

  if (!selected) return <div className="card meta p-4">Nothing to trade yet</div>;

  return (
    <div className="card p-4">
      <div className="flex items-center gap-3">
        <Avatar src={selected.avatar_url} size={32} />
        <p className="hed min-w-0 flex-1 truncate text-xl">{shortName(selected.repo_name)}</p>
        <span className="hed text-2xl tabular-nums">{pct(price)}</span>
      </div>

      <div className="mt-4 flex items-center justify-between text-sm">
        <span className="font-semibold">Amount</span>
        <span className="meta">Balance {balance.toFixed(2)}</span>
      </div>
      <div className="field mt-1 flex items-baseline gap-2 focus-within:border-press">
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
          className="hed w-full bg-transparent py-1 text-right text-4xl outline-none"
        />
        <span className="meta">coins</span>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2">
        {[10, 25, 50].map((n) => (
          <button key={n} onClick={() => setAmount(String(n))} className="btn-ghost py-1 text-sm">
            {n}
          </button>
        ))}
        <button onClick={() => setAmount(String(Math.floor(balance * 100) / 100))} className="btn-ghost py-1 text-sm">
          Max
        </button>
      </div>

      {preview && (
        <dl className="mt-4 space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Avg price</dt>
            <dd className="font-semibold tabular-nums">{cents(preview.avg)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">Shares</dt>
            <dd className="font-semibold tabular-nums">{preview.shares.toFixed(2)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted">New chance</dt>
            <dd className="font-semibold tabular-nums">
              {pct(price)} → {pct(preview.after)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between border-t border-ink/30 pt-2">
            <dt className="font-semibold">To win</dt>
            <dd className="hed text-2xl tabular-nums text-up">
              {preview.shares.toFixed(2)}{" "}
              <span className="text-sm">(+{Math.round((preview.shares / spend - 1) * 100)}%)</span>
            </dd>
          </div>
        </dl>
      )}

      {closed ? (
        <div className="meta mt-4 bg-paper-dark py-3 text-center">Market closed</div>
      ) : signedIn ? (
        <button
          onClick={submit}
          disabled={busy || !(spend > 0) || spend > balance}
          className="btn-ink mt-4 w-full py-2.5"
        >
          {busy ? "Buying…" : spend > balance ? "Not enough coins" : `Buy Yes · ${cents(price)}`}
        </button>
      ) : (
        <button onClick={() => signIn(window.location.pathname)} className="btn-ink mt-4 w-full py-2.5">
          Sign in to trade
        </button>
      )}
      {msg && <p className={`mt-3 text-sm font-semibold ${msg.bad ? "text-press" : "text-up"}`}>{msg.text}</p>}
    </div>
  );
}

function Portfolio({
  coinsLeft,
  positions,
  hacks,
  prices,
  valuation,
}: {
  login: string;
  coinsLeft: number;
  positions: { hack_id: string; shares: number | string }[];
  hacks: Hack[];
  prices: Map<string, number>;
  valuation: Map<string, number>;
}) {
  const value = positions.reduce((s, p) => s + Number(p.shares) * (valuation.get(p.hack_id) ?? 0), 0);
  return (
    <div className="card p-4">
      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="meta">Cash</p>
          <p className="hed text-2xl tabular-nums">{coinsLeft.toFixed(2)}</p>
        </div>
        <div>
          <p className="meta">Net worth</p>
          <p className="hed text-2xl tabular-nums">{(coinsLeft + value).toFixed(2)}</p>
        </div>
      </div>
      {positions.length > 0 && (
        <ul className="mt-3 space-y-2 border-t border-ink/30 pt-3 text-sm">
          {positions.map((p) => {
            const h = hacks.find((x) => x.id === p.hack_id);
            const pr = prices.get(p.hack_id) ?? 0;
            return (
              <li key={p.hack_id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-semibold">{h ? shortName(h.repo_name) : "?"}</span>
                <span className="tabular-nums text-muted">
                  {Number(p.shares).toFixed(1)} @ {cents(pr)}
                </span>
                <span className="hed w-14 text-right text-lg tabular-nums">{(Number(p.shares) * pr).toFixed(1)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Activity({
  trades,
  hacks,
  players,
}: {
  trades: { id: string; user_login: string; hack_id: string; shares: number | string; cost: number | string; created_at: string }[];
  hacks: Hack[];
  players: { user_login: string; avatar_url: string | null }[];
}) {
  const recent = [...trades].reverse().slice(0, 25);
  if (!recent.length) return <p className="meta py-6">No trades yet</p>;
  return (
    <ul className="divide-y divide-ink/20">
      {recent.map((t) => {
        const h = hacks.find((x) => x.id === t.hack_id);
        const p = players.find((x) => x.user_login === t.user_login);
        return (
          <li key={t.id} className="rise flex items-center gap-3 py-2.5 text-sm">
            <Avatar src={p?.avatar_url} size={22} />
            <span className="min-w-0 flex-1 truncate">
              <b>@{t.user_login}</b> <span className="text-muted">bought</span>{" "}
              <b>{h ? shortName(h.repo_name) : "?"}</b>
            </span>
            <span className="font-semibold tabular-nums">{Number(t.cost).toFixed(0)}</span>
            <span className="meta w-14 shrink-0 text-right text-xs">{ago(t.created_at)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Holders({
  players,
  positions,
  prices,
}: {
  players: { user_login: string; avatar_url: string | null; coins: number | string }[];
  positions: { user_login: string; hack_id: string; shares: number | string; event_id: string }[];
  prices: Map<string, number>;
}) {
  const rows = players
    .map((p) => ({
      ...p,
      worth: netWorth(
        Number(p.coins),
        positions.filter((x) => x.user_login === p.user_login),
        prices,
      ),
    }))
    .sort((a, b) => b.worth - a.worth)
    .slice(0, 20);
  if (!rows.length) return <p className="meta py-6">No traders yet</p>;
  return (
    <ol className="divide-y divide-ink/20">
      {rows.map((p, i) => (
        <li key={p.user_login} className="flex items-center gap-3 py-2.5 text-sm">
          <span className="w-5 font-semibold tabular-nums text-muted">{i + 1}</span>
          <Avatar src={p.avatar_url} size={22} />
          <span className="flex-1 truncate font-semibold">@{p.user_login}</span>
          <span className="font-bold tabular-nums">{p.worth.toFixed(1)}</span>
        </li>
      ))}
    </ol>
  );
}

function SubmitRepo({ eventId, signedIn, max, mine }: { eventId: string; signedIn: boolean; max: number; mine: number }) {
  const [repoUrl, setRepoUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ hack: Hack; cached: boolean } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/roast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl, eventId }),
      });
      // A platform timeout or crash page isn't JSON; don't surface the parse error.
      const body = await res.json().catch(() => ({
        error:
          res.status === 504
            ? "The roaster took too long. Try again."
            : `The server replied with an error (${res.status}). Try again.`,
      }));
      if (!res.ok || body.error) throw new Error(body.error ?? "Something broke");
      setResult(body);
      setRepoUrl("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card mt-6 p-4">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="hed text-2xl">Submit your hack</h2>
        {signedIn && <span className="meta">{Math.max(0, max - mine)} of {max} left</span>}
      </div>
      {signedIn ? (
        <form onSubmit={submit} className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <input
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            placeholder="github.com/you/your-hack"
            disabled={busy}
            className="field flex-1 py-1.5 text-lg placeholder:text-muted/60"
          />
          <button disabled={busy || !repoUrl.trim()} className="btn-ink px-5 py-2">
            {busy ? "Roasting…" : "Roast it"}
          </button>
        </form>
      ) : (
        <button onClick={() => signIn(window.location.pathname)} className="btn-ink mt-3 px-5 py-2 text-sm">
          Sign in with GitHub to submit
        </button>
      )}
      {error && <p className="mt-3 font-semibold text-press">{error}</p>}
      {result && (
        <div className="rise mt-4 border-t border-ink/30 pt-4">
          <p className="meta">{result.cached ? "Already in this market" : "Just roasted"}</p>
          <div className="flex items-start gap-6">
            <div className="flex-1">
              <p className="hed mt-1 text-3xl">{headlineOf(result.hack)}</p>
              <p className="mt-2 whitespace-pre-line font-serif text-lg leading-relaxed">
                {roastBody(result.hack.roast)}
              </p>
            </div>
            <CookedStamp score={result.hack.cooked_score} className="slam mt-2 shrink-0 text-5xl" />
          </div>
        </div>
      )}
    </section>
  );
}

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return `${Math.floor(s)}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}
