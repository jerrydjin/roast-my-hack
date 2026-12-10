import type { Hack, Position, Trade } from "./types";

export const B = 100;

/** price_i = exp(q_i/b) / sum_j exp(q_j/b), computed with a log-sum-exp shift. */
export function lmsrPrices(qs: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  if (qs.size === 0) return out;
  const m = Math.max(...[...qs.values()].map((q) => q / B));
  let z = 0;
  for (const q of qs.values()) z += Math.exp(q / B - m);
  for (const [id, q] of qs) out.set(id, Math.exp(q / B - m) / z);
  return out;
}

export function currentPrices(hacks: Hack[]) {
  return lmsrPrices(new Map(hacks.map((h) => [h.id, Number(h.q)])));
}

/**
 * Replays hack launches (each enters at q = 0) and trades in time order to
 * rebuild every hack's price history. Returns the last `maxPoints` per hack.
 */
export function priceHistory(hacks: Hack[], trades: Trade[], maxPoints = 40) {
  type Ev = { t: number; hack: string; shares: number; launch: boolean };
  const events: Ev[] = [
    ...hacks.map((h) => ({ t: Date.parse(h.created_at), hack: h.id, shares: 0, launch: true })),
    ...trades.map((tr) => ({
      t: Date.parse(tr.created_at),
      hack: tr.hack_id,
      shares: Number(tr.shares),
      launch: false,
    })),
  ].sort((a, b) => a.t - b.t || Number(b.launch) - Number(a.launch)); // launches first on ties

  const q = new Map<string, number>();
  const series = new Map<string, number[]>(hacks.map((h) => [h.id, []]));
  for (const ev of events) {
    if (!series.has(ev.hack)) continue;
    q.set(ev.hack, (q.get(ev.hack) ?? 0) + ev.shares);
    const p = lmsrPrices(q);
    for (const [id, price] of p) series.get(id)!.push(price);
  }
  for (const [id, s] of series) if (s.length > maxPoints) series.set(id, s.slice(-maxPoints));
  return series;
}

/** coins + mark-to-market value of positions (shares × current win probability). */
export function netWorth(coins: number, positions: Position[], prices: Map<string, number>) {
  return positions.reduce((sum, p) => sum + Number(p.shares) * (prices.get(p.hack_id) ?? 0), coins);
}

export const pct = (p: number | undefined) => `${((p ?? 0) * 100).toFixed(1)}%`;
