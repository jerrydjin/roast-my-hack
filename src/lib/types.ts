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
export type Position = { event_id: string; user_login: string; hack_id: string; shares: Num };
export type Trade = {
  id: string;
  event_id: string;
  user_login: string;
  hack_id: string;
  shares: Num;
  cost: Num;
  created_at: string;
};
