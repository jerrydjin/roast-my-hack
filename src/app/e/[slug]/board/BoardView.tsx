"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { Avatar } from "@/components/Avatar";
import { CookedPill, CookedStamp, CriticDelta, headlineOf, roastBody, shortName } from "@/components/Cooked";
import { Sparkline } from "@/components/Sparkline";
import { aiPrices, cents, coins, marketPrices, netWorth, pct, priceHistory, valuationPrices } from "@/lib/lmsr";
import { buy, loginOf, signIn, useMarket, useRoom, useSession } from "@/lib/useMarket";
import type { Hack } from "@/lib/types";

const AMOUNTS = [10, 25, 50];

export function BoardView() {
  const { slug } = useParams<{ slug: string }>();
  const market = useMarket(slug);
  const session = useSession();
  const login = loginOf(session);
  const { event, hacks, trades, players, positions } = market;
  const b = Number(event?.b ?? 100);
  const room = useRoom(event?.id, login, "board");

  const [url, setUrl] = useState("");
  const [today, setToday] = useState("");
  useEffect(() => {
    // window and the local date are only available after mount
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(`${window.location.origin}/e/${slug}`);
    setToday(
      new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }),
    );
  }, [slug]);

  const prices = useMemo(() => marketPrices(event, hacks), [event, hacks]);
  const history = useMemo(() => priceHistory(hacks, trades, b), [hacks, trades, b]);
  const critic = useMemo(() => aiPrices(hacks, b), [hacks, b]);
  const ranked = useMemo(
    () => [...hacks].sort((x, y) => (prices.get(y.id) ?? 0) - (prices.get(x.id) ?? 0)),
    [hacks, prices],
  );
  const mostCooked = useMemo(
    () => hacks.reduce<Hack | null>((best, h) => (!best || h.cooked_score > best.cooked_score ? h : best), null),
    [hacks],
  );
  const leaders = useMemo(
    () =>
      players
        .map((p) => ({
          ...p,
          worth: netWorth(
            Number(p.coins),
            positions.filter((x) => x.user_login === p.user_login),
            valuationPrices(event, prices),
          ),
        }))
        .sort((x, y) => y.worth - x.worth)
        .slice(0, 5),
    [players, positions, prices, event],
  );
  const volume = trades.reduce((s, t) => s + Number(t.cost), 0);

  // ── Full-screen reveal for roasts that land while the board is open ──
  const seen = useRef<Set<string> | null>(null);
  const [queue, setQueue] = useState<Hack[]>([]);
  useEffect(() => {
    if (market.status !== "ready") return;
    if (!seen.current) {
      seen.current = new Set(hacks.map((h) => h.id)); // don't replay old roasts on load
      return;
    }
    const fresh = hacks.filter((h) => !seen.current!.has(h.id));
    if (fresh.length) {
      fresh.forEach((h) => seen.current!.add(h.id));
      setQueue((q) => [...q, ...fresh]);
    }
  }, [hacks, market.status]);
  const revealing = queue[0];
  useEffect(() => {
    if (!revealing) return;
    const t = setTimeout(() => setQueue((q) => q.slice(1)), 9000);
    return () => clearTimeout(t);
  }, [revealing]);

  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  async function onBuy(hack: Hack, spend: number) {
    if (!session) return signIn(`/e/${slug}/board`);
    try {
      const r = await buy(hack.id, spend);
      setToast({ text: `Bought ${Number(r.shares).toFixed(1)} ${shortName(hack.repo_name)} → ${pct(Number(r.price))}` });
    } catch (e) {
      setToast({ text: (e as Error).message, bad: true });
    }
  }

  if (market.status === "missing") {
    return (
      <main className="flex flex-1 items-center justify-center p-10">
        <p className="hed text-6xl">No market at /e/{slug}</p>
      </main>
    );
  }

  const closed = !!event?.resolved_at;
  const winner = hacks.find((h) => h.id === event?.winner_id);
  const tickerItems = [...trades].reverse().slice(0, 15);
  const points = (id: string) => (history.get(id) ?? []).map((x) => x.p).slice(-40);
  const [lead, ...rest] = ranked;

  return (
    <main className="relative flex min-h-screen flex-col overflow-x-clip pb-20">
      {/* ── Masthead ── */}
      <header className="px-6 pt-6 lg:px-10">
        <h1 className="text-center font-blackletter text-6xl leading-none lg:text-7xl">The Daily Roast</h1>
        <p className="mt-2 text-center font-serif text-xl italic lg:text-2xl">The critic roasts and sets the odds. The room bets against it.</p>
        <div className="kicker mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-y-2 border-ink py-2 text-sm">
          <span className="truncate">{event?.name ?? "…"} edition</span>
          <span className="hidden md:inline">{today}</span>
          <span className="flex items-center gap-4">
            <span>{coins(volume)} coins traded</span>
            <span>{players.length} traders</span>
            {closed ? (
              <span className="bg-ink px-2 text-paper">Final</span>
            ) : (
              <span className="flex items-center gap-1.5 bg-press px-2 text-white">
                <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> Live · {room.online} reading
              </span>
            )}
          </span>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-8 px-6 pt-6 lg:flex-row lg:px-10">
        <section className="min-w-0 flex-1">
          {market.status === "ready" && !lead && (
            <div className="py-16 text-center">
              <p className="hed mt-3 text-7xl lg:text-9xl">No hacks filed yet</p>
              <p className="mt-6 font-serif text-2xl italic text-muted">
                Scan the code, paste your repo, and get roasted in front of everyone.
              </p>
            </div>
          )}

          {/* ── Lead story: the market favourite (or the winner) ── */}
          {lead && (
            <article className="grid gap-x-10 gap-y-6 xl:grid-cols-[1fr_auto]">
              <div className="min-w-0">
                <p className="kicker text-base text-press">
                  {winner?.id === lead.id
                    ? "Winner · market resolved"
                    : `Front runner · ${pct(prices.get(lead.id))} to win`}
                  {mostCooked?.id === lead.id && " · most cooked"}
                </p>
                <h2 className="hed mt-2 max-w-[20ch] text-6xl lg:text-7xl 2xl:text-8xl">{headlineOf(lead)}</h2>
                <div className="kicker mt-4 flex items-center gap-3 text-sm">
                  <Avatar src={lead.avatar_url} size={32} />
                  <span>
                    {lead.repo_name} · filed by @{lead.submitted_by}
                  </span>
                </div>
                <p className="dropcap mt-4 max-w-4xl font-serif text-2xl leading-snug 2xl:text-[1.7rem]">
                  {roastBody(lead.roast)}
                </p>
              </div>
              <div className="flex flex-col items-start gap-4 xl:w-80 xl:items-center xl:pl-8">
                <CookedStamp score={lead.cooked_score} className="hidden text-8xl xl:mt-4 xl:inline-flex" />
                <div>
                  <Price hackId={lead.id} p={prices.get(lead.id) ?? 0} pts={points(lead.id)} big />
                  <CriticDelta room={prices.get(lead.id) ?? 0} critic={critic.get(lead.id) ?? 0} className="mt-1 lg:text-base" />
                </div>
                {!closed && (
                  <div className="flex gap-2 xl:w-full">
                    {AMOUNTS.map((amt) => (
                      <button key={amt} onClick={() => onBuy(lead, amt)} className="btn-ink flex-1 whitespace-nowrap px-3 py-2 text-lg">
                        Buy {amt}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </article>
          )}

          {/* ── The rest of the field, in columns ── */}
          {rest.length > 0 && (
            <>
              <div className="mt-8 flex items-center gap-4">
                <span className="hed text-2xl">Also in this edition</span>
                <span className="h-0.5 flex-1 bg-ink" />
              </div>
              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3">
                {rest.map((hack, i) => (
                  <article
                    key={hack.id}
                    className="flex flex-col border-ink/40 py-4 md:px-5 md:[&:nth-child(2n)]:border-l 2xl:[&:nth-child(2n)]:border-l-0 2xl:[&:not(:nth-child(3n+1))]:border-l"
                  >
                    <p className="kicker text-press">
                      #{i + 2} · {pct(prices.get(hack.id))} to win
                      {winner?.id === hack.id && " · winner"}
                      {mostCooked?.id === hack.id && " · most cooked"}
                    </p>
                    <h3 className="hed mt-1 text-4xl">{headlineOf(hack)}</h3>
                    <p className="kicker mt-2 flex items-center gap-2 text-muted">
                      <Avatar src={hack.avatar_url} size={22} />
                      <span className="truncate">
                        {shortName(hack.repo_name)} · @{hack.submitted_by}
                      </span>
                    </p>
                    <p className="mt-2 line-clamp-4 font-serif text-lg leading-snug">{roastBody(hack.roast)}</p>
                    <div className="mt-auto flex items-center gap-3 pt-3">
                      <CookedPill score={hack.cooked_score} />
                      <div>
                        <Price hackId={hack.id} p={prices.get(hack.id) ?? 0} pts={points(hack.id)} />
                        <CriticDelta room={prices.get(hack.id) ?? 0} critic={critic.get(hack.id) ?? 0} />
                      </div>
                      {!closed && (
                        <div className="ml-auto flex gap-1">
                          {AMOUNTS.map((amt) => (
                            <button
                              key={amt}
                              onClick={() => onBuy(hack, amt)}
                              className="btn-ghost px-2 py-0.5 text-base"
                              title={`Buy ${amt} at ${cents(prices.get(hack.id))}`}
                            >
                              +{amt}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>

        {/* ── Sidebar ── */}
        <aside className="flex w-full flex-col gap-6 lg:w-80 lg:border-l-2 lg:border-ink lg:pl-8">
          <div className="text-center">
            <p className="hed text-3xl">Scan to trade</p>
            <p className="font-serif italic text-muted">and get your own repo roasted</p>
            {url && (
              <div className="mx-auto mt-3 w-fit border-2 border-ink bg-paper p-2">
                <QRCodeSVG value={url} size={200} bgColor="#efe9dc" fgColor="#141210" />
              </div>
            )}
            <p className="kicker mt-2 break-all text-muted">{url.replace(/^https?:\/\//, "")}</p>
          </div>

          <div>
            <h2 className="hed border-b-2 border-ink pb-1 text-3xl">The rich list</h2>
            {leaders.length === 0 && <p className="mt-2 font-serif italic text-muted">Nobody has traded yet.</p>}
            <table className="mt-1 w-full">
              <tbody>
                {leaders.map((p, i) => (
                  <tr key={p.user_login} className="border-b border-ink/30">
                    <td className="hed w-7 py-2 text-xl text-muted">{i + 1}</td>
                    <td className="py-2">
                      <span className="flex items-center gap-2 font-semibold">
                        <Avatar src={p.avatar_url} size={26} />
                        <span className="truncate">@{p.user_login}</span>
                      </span>
                    </td>
                    <td className="hed py-2 text-right text-xl tabular-nums">{p.worth.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="kicker mt-2 text-muted">Cash + shares at today&apos;s prices</p>
          </div>

          {mostCooked && (
            <div className="relative border-t-2 border-ink pt-2">
              <h2 className="hed text-3xl">Most cooked</h2>
              <p className="mt-1 pr-24 font-serif text-lg font-bold leading-tight">{headlineOf(mostCooked)}</p>
              <p className="kicker mt-1 text-muted">{shortName(mostCooked.repo_name)}</p>
              <CookedStamp score={mostCooked.cooked_score} className="absolute right-1 top-4 text-4xl" />
            </div>
          )}
        </aside>
      </div>

      {/* ── Market wire (live trade ticker) ── */}
      {tickerItems.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex overflow-hidden bg-ink text-paper">
          <span className="hed relative z-10 shrink-0 bg-press px-4 py-3 text-xl text-white">Market wire</span>
          <div className="ticker flex w-max gap-12 whitespace-nowrap py-3 pl-6 font-display text-xl uppercase tracking-wide">
            {[...tickerItems, ...tickerItems].map((t, i) => {
              const h = hacks.find((x) => x.id === t.hack_id);
              return (
                <span key={`${t.id}-${i}`}>
                  @{t.user_login} buys {h ? shortName(h.repo_name) : "?"}{" "}
                  <span className="text-[#8fd19e]">▲ {Number(t.cost).toFixed(0)} coins</span>
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Emoji reactions (Realtime Broadcast) */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-0">
        {room.reactions.map((r) => (
          <span
            key={r.id}
            className="float-up absolute bottom-10 text-6xl"
            style={{ left: `${(parseInt(r.id, 36) % 80) + 10}%` }}
          >
            {r.emoji}
          </span>
        ))}
      </div>

      {/* ── New roast: stop the presses ── */}
      {revealing && (
        <div
          key={revealing.id}
          className="paper fixed inset-0 z-50 flex items-center justify-center p-10"
          onClick={() => setQueue((q) => q.slice(1))}
        >
          <div className="w-full max-w-6xl">
            <p className="rise hed inline-block bg-press px-4 py-1 text-3xl text-white">New roast</p>
            <h2 className="rise hed mt-6 text-8xl lg:text-[9rem]" style={{ animationDelay: "0.15s" }}>
              {headlineOf(revealing)}
            </h2>
            <div className="rise kicker mt-6 flex items-center gap-4 text-lg" style={{ animationDelay: "0.4s" }}>
              <Avatar src={revealing.avatar_url} size={56} />
              {revealing.repo_name} · filed by @{revealing.submitted_by}
            </div>
            <div className="mt-8 flex items-start gap-10">
              <p
                className="rise dropcap flex-1 font-serif text-3xl leading-snug lg:text-4xl"
                style={{ animationDelay: "0.8s" }}
              >
                {roastBody(revealing.roast)}
              </p>
              <div className="flex shrink-0 flex-col items-center gap-5">
                <CookedStamp
                  score={revealing.cooked_score}
                  className="slam text-[9rem]"
                  style={{ animationDelay: "2.2s" }}
                />
                <p className="rise hed text-center text-4xl" style={{ animationDelay: "3s" }}>
                  Critic opens it at {pct(critic.get(revealing.id))}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Winner: extra edition ── */}
      {winner && !revealing && <WinnerBanner hack={winner} />}

      {toast && (
        <div
          className={`hed fixed bottom-20 left-1/2 z-50 -translate-x-1/2 px-6 py-3 text-xl ${
            toast.bad ? "bg-press text-white" : "bg-ink text-paper"
          }`}
        >
          {toast.text}
        </div>
      )}
    </main>
  );
}

/** Price, its move over the last few market events, and a sparkline. Flashes red when it changes. */
function Price({ hackId, p, pts, big = false }: { hackId: string; p: number; pts: number[]; big?: boolean }) {
  const from = pts[Math.max(0, pts.length - 6)];
  const delta = pts.length > 1 ? (pts[pts.length - 1] - from) * 100 : 0;

  // Flash red when the price moves, not on first render.
  const el = useRef<HTMLSpanElement>(null);
  const last = useRef<{ id: string; p: number } | null>(null);
  useEffect(() => {
    const prev = last.current;
    last.current = { id: hackId, p };
    if (prev && prev.id === hackId && prev.p !== p) {
      el.current?.animate([{ background: "#e1251b", color: "#fff" }, { background: "transparent" }], {
        duration: 1200,
        easing: "ease-out",
      });
    }
  }, [hackId, p]);

  return (
    <span className="flex items-center gap-2">
      <span ref={el} className={`hed tabular-nums ${big ? "text-6xl" : "text-2xl"}`}>
        {pct(p)}
      </span>
      {Math.abs(delta) >= 0.1 && (
        <span className={`hed ${big ? "text-2xl" : "text-sm"} ${delta > 0 ? "text-up" : "text-press"}`}>
          {delta > 0 ? "▲" : "▼"}
          {Math.abs(delta).toFixed(1)}
        </span>
      )}
      <Sparkline values={pts} className={big ? "h-10 w-24" : "h-6 w-14"} />
    </span>
  );
}

function WinnerBanner({ hack }: { hack: Hack }) {
  const [show, setShow] = useState(true);
  if (!show) return null;
  return (
    <div className="paper fixed inset-0 z-50 flex items-center justify-center p-10" onClick={() => setShow(false)}>
      <div className="w-full max-w-6xl text-center">
        <p className="slam hed inline-block bg-press px-6 py-2 text-5xl text-white">Market resolved</p>
        <h2 className="rise hed mt-8 text-9xl lg:text-[11rem]" style={{ animationDelay: "0.3s" }}>
          {shortName(hack.repo_name)} wins
        </h2>
        <div className="rise kicker mt-8 flex items-center justify-center gap-4 text-xl" style={{ animationDelay: "0.6s" }}>
          <Avatar src={hack.avatar_url} size={64} />
          Filed by @{hack.submitted_by}
        </div>
        <p className="rise mt-6 font-serif text-3xl italic text-muted" style={{ animationDelay: "0.9s" }}>
          Every winning share paid one coin. Click to close.
        </p>
      </div>
    </div>
  );
}
