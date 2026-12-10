"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { Avatar } from "@/components/Avatar";
import { CookedPill, CookedStamp, headlineOf, roastBody, shortName } from "@/components/Cooked";
import { Sparkline } from "@/components/Sparkline";
import { coins, marketPrices, netWorth, pct, priceHistory, valuationPrices } from "@/lib/lmsr";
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
      <header className="mx-6 border-b-2 border-ink pb-4 pt-8 text-center lg:mx-12">
        <h1 className="font-blackletter text-6xl leading-none lg:text-7xl">The Daily Roast</h1>
        <p className="meta mt-3 flex flex-wrap items-center justify-center gap-x-4 lg:text-base">
          <span className="font-semibold text-ink">{event?.name ?? "…"}</span>
          {today && <span>{today}</span>}
          <span>{coins(volume)} coins traded</span>
          <span>{players.length} traders</span>
          {closed ? (
            <span className="font-semibold text-ink">Final</span>
          ) : (
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-press" /> Live, {room.online} reading
            </span>
          )}
        </p>
      </header>

      <div className="flex flex-1 flex-col gap-12 px-6 pt-10 lg:flex-row lg:px-12">
        <section className="min-w-0 flex-1">
          {market.status === "ready" && !lead && (
            <div className="py-16 text-center">
              <p className="kicker">Developing story</p>
              <p className="hed mt-4 text-7xl lg:text-8xl">No hacks filed yet</p>
              <p className="mt-6 font-serif text-2xl italic text-muted">
                Scan the code, paste your repo, and get roasted in front of everyone.
              </p>
            </div>
          )}

          {/* ── Lead story: the market favourite (or the winner) ── */}
          {lead && (
            <article className="grid gap-x-14 gap-y-8 xl:grid-cols-[1fr_auto]">
              <div className="min-w-0">
                <p className="kicker text-sm">
                  {winner?.id === lead.id ? "Winner" : `Front runner · ${pct(prices.get(lead.id))} to win`}
                </p>
                <h2 className="hed mt-3 max-w-[18ch] text-6xl lg:text-7xl 2xl:text-8xl">{headlineOf(lead)}</h2>
                <div className="meta mt-5 flex items-center gap-2.5 lg:text-base">
                  <Avatar src={lead.avatar_url} size={28} />
                  <span>
                    <span className="font-semibold text-ink">{lead.repo_name}</span>, filed by @{lead.submitted_by}
                  </span>
                </div>
                <p className="dropcap mt-5 max-w-3xl font-serif text-2xl leading-snug 2xl:text-[1.7rem]">
                  {roastBody(lead.roast)}
                </p>
              </div>
              <div className="flex flex-col items-start gap-6 xl:w-72 xl:items-center xl:pt-6">
                <CookedStamp score={lead.cooked_score} className="hidden text-8xl xl:inline-flex" />
                <Price hackId={lead.id} p={prices.get(lead.id) ?? 0} pts={points(lead.id)} />
                {!closed && (
                  <div className="flex gap-2 xl:w-full">
                    {AMOUNTS.map((amt) => (
                      <button
                        key={amt}
                        onClick={() => onBuy(lead, amt)}
                        className="btn-ink flex-1 whitespace-nowrap px-3 py-2.5"
                      >
                        Buy {amt}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </article>
          )}

          {/* ── The rest of the field ── */}
          {rest.length > 0 && (
            <>
              <p className="kicker mt-14 border-t border-ink/15 pt-6">Also in this edition</p>
              <div className="mt-5 grid grid-cols-1 gap-x-10 gap-y-10 md:grid-cols-2 2xl:grid-cols-3">
                {rest.map((hack, i) => (
                  <article key={hack.id}>
                    <p className="kicker">
                      No. {i + 2} · {pct(prices.get(hack.id))}
                      {winner?.id === hack.id && " · winner"}
                    </p>
                    <h3 className="hed mt-2 text-3xl 2xl:text-4xl">{headlineOf(hack)}</h3>
                    <p className="meta mt-2 lg:text-base">
                      {shortName(hack.repo_name)}, @{hack.submitted_by} · <CookedPill score={hack.cooked_score} />
                    </p>
                    <p className="mt-2 line-clamp-3 font-serif text-lg leading-snug">{roastBody(hack.roast)}</p>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>

        {/* ── Sidebar ── */}
        <aside className="flex w-full flex-col gap-12 lg:w-72">
          <div>
            <p className="kicker">Scan to trade</p>
            {url && (
              <div className="mt-3 w-fit">
                <QRCodeSVG value={url} size={180} bgColor="#efe9dc" fgColor="#141210" />
              </div>
            )}
            <p className="meta mt-2 break-all">{url.replace(/^https?:\/\//, "")}</p>
          </div>

          <div>
            <p className="kicker">The rich list</p>
            {leaders.length === 0 && <p className="mt-3 font-serif italic text-muted">Nobody has traded yet.</p>}
            <ol className="mt-3 space-y-2.5">
              {leaders.map((p, i) => (
                <li key={p.user_login} className="flex items-center gap-3">
                  <span className="meta w-4 tabular-nums">{i + 1}</span>
                  <Avatar src={p.avatar_url} size={24} />
                  <span className="min-w-0 flex-1 truncate font-semibold">@{p.user_login}</span>
                  <span className="font-semibold tabular-nums">{p.worth.toFixed(1)}</span>
                </li>
              ))}
            </ol>
          </div>

          {mostCooked && (
            <div>
              <p className="kicker">Most cooked</p>
              <p className="mt-2 font-serif text-lg font-semibold leading-snug">{headlineOf(mostCooked)}</p>
              <p className="meta mt-1">
                {shortName(mostCooked.repo_name)} · <CookedPill score={mostCooked.cooked_score} />
              </p>
            </div>
          )}
        </aside>
      </div>

      {/* ── Market wire (live trade ticker) ── */}
      {tickerItems.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center overflow-hidden bg-ink text-paper">
          <span className="kicker relative z-10 shrink-0 bg-ink px-6 py-3 text-paper/60">Market wire</span>
          <div className="ticker flex w-max gap-10 whitespace-nowrap py-3 text-base">
            {[...tickerItems, ...tickerItems].map((t, i) => {
              const h = hacks.find((x) => x.id === t.hack_id);
              return (
                <span key={`${t.id}-${i}`}>
                  <b>@{t.user_login}</b> bought {h ? shortName(h.repo_name) : "?"}{" "}
                  <span className="text-paper/50">{Number(t.cost).toFixed(0)} coins</span>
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
            <p className="rise hed inline-block bg-press px-4 py-1 text-3xl text-white">Stop the presses</p>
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
              <CookedStamp
                score={revealing.cooked_score}
                className="slam shrink-0 text-[9rem]"
                style={{ animationDelay: "2.2s" }}
              />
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

/** Price, its move over the last few market events, and a sparkline. Flashes when it changes. */
function Price({ hackId, p, pts }: { hackId: string; p: number; pts: number[] }) {
  const from = pts[Math.max(0, pts.length - 6)];
  const delta = pts.length > 1 ? (pts[pts.length - 1] - from) * 100 : 0;

  // Flash only when the price moves, not on first render.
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
    <span className="flex items-center gap-3">
      <span ref={el} className="hed text-6xl tabular-nums">
        {pct(p)}
      </span>
      <span className="flex flex-col items-start gap-1">
        {Math.abs(delta) >= 0.1 && (
          <span className={`text-sm font-semibold ${delta > 0 ? "text-up" : "text-press"}`}>
            {delta > 0 ? "+" : "−"}
            {Math.abs(delta).toFixed(1)}
          </span>
        )}
        <Sparkline values={pts} className="h-8 w-20" />
      </span>
    </span>
  );
}

function WinnerBanner({ hack }: { hack: Hack }) {
  const [show, setShow] = useState(true);
  if (!show) return null;
  return (
    <div className="paper fixed inset-0 z-50 flex items-center justify-center p-10" onClick={() => setShow(false)}>
      <div className="w-full max-w-6xl text-center">
        <p className="slam hed inline-block bg-press px-6 py-2 text-5xl text-white">Extra! Extra!</p>
        <h2 className="rise hed mt-8 text-9xl lg:text-[11rem]" style={{ animationDelay: "0.3s" }}>
          {shortName(hack.repo_name)} wins
        </h2>
        <div className="rise kicker mt-8 flex items-center justify-center gap-4 text-xl" style={{ animationDelay: "0.6s" }}>
          <Avatar src={hack.avatar_url} size={64} />
          Filed by @{hack.submitted_by}
        </div>
        <p className="rise mt-6 font-serif text-3xl italic text-muted" style={{ animationDelay: "0.9s" }}>
          Market resolved. Every winning share paid one coin. Click to close.
        </p>
      </div>
    </div>
  );
}
