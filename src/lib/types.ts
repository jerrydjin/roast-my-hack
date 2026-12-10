export type Hack = {
  id: string;
  submitted_by: string;
  avatar_url: string | null;
  repo_url: string;
  repo_name: string;
  roast: string;
  cooked_score: number;
  q: number | string;
  created_at: string;
};

export type Player = { user_login: string; avatar_url: string | null; coins: number | string };
export type Position = { user_login: string; hack_id: string; shares: number | string };
export type Trade = {
  id: string;
  user_login: string;
  hack_id: string;
  shares: number | string;
  cost: number | string;
  created_at: string;
};
