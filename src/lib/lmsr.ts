import type { Hack, Position, Side, Trade } from "./types";

/** price_i = exp(q_i/b) / sum_j exp(q_j/b), with a log-sum-exp shift. */
export function lmsrPrices(qs: Map<string, number>, b: number): Map<string, number> {
  const out = new Map<string, number>();
  if (qs.size === 0) return out;
  const m = Math.max(...[...qs.values()].map((q) => q / b));
  let z = 0;
  for (const q of qs.values()) z += Math.exp(q / b - m);
  for (const [id, q] of qs) out.set(id, Math.exp(q / b - m) / z);
  return out;
}

/** The AI's odds for the current field: prices at everyone's opening q, before any trades. */
export function aiPrices(hacks: Hack[], b: number) {
  return lmsrPrices(new Map(hacks.map((h) => [h.id, Number(h.opening_q ?? 0)])), b);
}

export function currentPrices(hacks: Hack[], b: number) {
  return lmsrPrices(new Map(hacks.map((h) => [h.id, Number(h.q)])), b);
}

/**
 * Preview any trade on hack i. With S = Σ e_j, e_i = exp(q_i/b), O = S − e_i:
 *   buy Yes for s:   x = b·ln(1 + S(e^{s/b} − 1)/e_i)        q_i += x
 *   buy No for s:    x = b·ln((S·e^{s/b} − e_i)/O)             q_i −= x
 *   sell x Yes:      get b·ln(S / (O + e_i·e^{−x/b}))          q_i −= x
 *   sell x No:       get x − b·ln((O + e_i·e^{x/b}) / S)       q_i += x
 * Matches the server's buy()/sell(). `amount` is coins for buys and shares for sells.
 * `after` is the hack's Yes price afterwards; `avg` is coins per share.
 */
export function previewTrade(
  hacks: Hack[],
  id: string,
  side: Side,
  action: "buy" | "sell",
  amount: number,
  b: number,
) {
  const none = { shares: 0, coins: 0, after: 0, avg: 0 };
  const qs = new Map(hacks.map((h) => [h.id, Number(h.q)]));
  const qi = qs.get(id);
  if (qi === undefined || !(amount > 0)) return none;
  const m = Math.max(...[...qs.values()].map((q) => q / b));
  let S = 0;
  for (const q of qs.values()) S += Math.exp(q / b - m);
  const ei = Math.exp(qi / b - m);
  const O = S - ei;
  if (side === "no" && !(O > 0)) return none; // No needs another hack to win

  let shares: number, coins: number, dq: number;
  if (action === "buy") {
    coins = amount;
    shares =
      side === "yes"
        ? b * Math.log(1 + (S * (Math.exp(amount / b) - 1)) / ei)
        : b * Math.log((S * Math.exp(amount / b) - ei) / O);
    dq = side === "yes" ? shares : -shares;
  } else {
    shares = amount;
    coins =
      side === "yes"
        ? b * Math.log(S / (O + ei * Math.exp(-amount / b)))
        : amount - b * Math.log((O + ei * Math.exp(amount / b)) / S);
    dq = side === "yes" ? -shares : shares;
  }
  qs.set(id, qi + dq);
  return { shares, coins, after: lmsrPrices(qs, b).get(id) ?? 0, avg: shares > 0 ? coins / shares : 0 };
}

/**
 * Replays hack launches (each enters at its AI opening q) and trades in time order to
 * rebuild price history. Returns time-stamped points per hack.
 */
export function priceHistory(hacks: Hack[], trades: Trade[], b: number) {
  type Ev = { t: number; hack: string; shares: number; launch: boolean };
  const events: Ev[] = [
    ...hacks.map((h) => ({
      t: Date.parse(h.created_at),
      hack: h.id,
      shares: Number(h.opening_q ?? 0),
      launch: true,
    })),
    ...trades.map((tr) => ({
      t: Date.parse(tr.created_at),
      hack: tr.hack_id,
      // Effect on q: Yes moves it by +shares, No by −shares (sells carry negative shares).
      shares: tr.side === "no" ? -Number(tr.shares) : Number(tr.shares),
      launch: false,
    })),
  ].sort((a, b2) => a.t - b2.t || Number(b2.launch) - Number(a.launch));

  const q = new Map<string, number>();
  const series = new Map<string, { t: number; p: number }[]>(hacks.map((h) => [h.id, []]));
  for (const ev of events) {
    if (!series.has(ev.hack)) continue;
    q.set(ev.hack, (q.get(ev.hack) ?? 0) + ev.shares);
    for (const [id, p] of lmsrPrices(q, b)) series.get(id)!.push({ t: ev.t, p });
  }
  return series;
}

/** Value of one position: Yes at p, No at 1 − p. Hacks missing from `prices` count as 0 (e.g. after resolution). */
export function positionValue(p: Position, prices: Map<string, number>) {
  const pr = prices.get(p.hack_id);
  if (pr === undefined) return 0;
  return Number(p.shares) * pr + Number(p.no_shares ?? 0) * (1 - pr);
}

/** coins + positions valued at current win probability (empty prices once resolved: winnings are in coins). */
export function netWorth(coins: number, positions: Position[], prices: Map<string, number>) {
  return positions.reduce((sum, p) => sum + positionValue(p, prices), coins);
}

export const pct = (p: number | undefined) => {
  const v = (p ?? 0) * 100;
  return v > 0 && v < 1 ? "<1%" : v > 99 && v < 100 ? ">99%" : `${Math.round(v)}%`;
};
export const cents = (p: number | undefined) => `${Math.max(0.1, (p ?? 0) * 100).toFixed(1)}¢`;
export const coins = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n.toFixed(n < 10 ? 2 : 1);

/** Live LMSR prices, or 100% / 0% once the market has a winner. */
export function marketPrices(event: { b: number | string; winner_id: string | null } | null, hacks: Hack[]) {
  if (event?.winner_id) return new Map(hacks.map((h) => [h.id, h.id === event.winner_id ? 1 : 0]));
  return currentPrices(hacks, Number(event?.b ?? 100));
}

/** Prices to value open positions at: none once resolved (winnings are already in coins). */
export function valuationPrices(event: { resolved_at: string | null } | null, prices: Map<string, number>) {
  return event?.resolved_at ? new Map<string, number>() : prices;
}
