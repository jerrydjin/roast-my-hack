export type Num = number | string; // Postgres numeric arrives as string or number

export type MarketEvent = {
  id: string;
  slug: string;
  name: string;
  created_by: string;
  b: Num;
  starting_coins: Num;
  max_hacks_per_user: number;
  winner_id: string | null;
  resolved_at: string | null;
  created_at: string;
};

export type Hack = {
  id: string;
  event_id: string;
  submitted_by: string;
  avatar_url: string | null;
  repo_url: string;
  repo_name: string;
  roast: string;
  headline: string | null;
  cooked_score: number;
  q: Num;
  opening_q?: Num; // AI opening odds (set from cooked_score)
  created_at: string;
};

export type Player = { event_id: string; user_login: string; avatar_url: string | null; coins: Num };
export type Side = "yes" | "no";
/** shares: Yes shares (pay 1 if the hack wins). no_shares: pay 1 if it doesn't. */
export type Position = { event_id: string; user_login: string; hack_id: string; shares: Num; no_shares?: Num };
export type Trade = {
  id: string;
  event_id: string;
  user_login: string;
  hack_id: string;
  side?: Side; // missing on rows from before Yes/No → "yes"
  shares: Num; // negative for sells
  cost: Num; // coins paid; negative for sells (coins received)
  created_at: string;
};
