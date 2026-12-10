-- Roast My Hack: full schema (Phase 1 + Phase 2)
-- Run once in the Supabase SQL editor (or `supabase db push`).

-- ───────────────────────── Identity helper ─────────────────────────
-- GitHub login of the signed-in user, read from auth.identities (set by
-- GitHub, not editable by the user, unlike user_metadata).
create or replace function public.current_login()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select i.identity_data ->> 'user_name'
  from auth.identities i
  where i.user_id = auth.uid() and i.provider = 'github'
  limit 1
$$;

-- ───────────────────────── Phase 1: hacks ─────────────────────────
create table if not exists public.hacks (
  id           uuid primary key default gen_random_uuid(),
  submitted_by text not null,
  avatar_url   text,
  repo_url     text not null unique,
  repo_name    text not null,
  roast        text not null,
  cooked_score int  not null check (cooked_score between 0 and 10),
  q            numeric not null default 0,   -- LMSR outstanding shares
  created_at   timestamptz not null default now()
);
create index if not exists hacks_submitted_by_idx on public.hacks (submitted_by);

-- Max 3 submissions per user, enforced in the database too.
create or replace function public.enforce_hack_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('hack_limit:' || new.submitted_by));
  if (select count(*) from public.hacks where submitted_by = new.submitted_by) >= 3 then
    raise exception 'submission limit reached (3 per user)' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists hacks_limit on public.hacks;
create trigger hacks_limit before insert on public.hacks
  for each row execute function public.enforce_hack_limit();

-- ───────────────────────── Phase 2: market ─────────────────────────
create table if not exists public.players (
  user_login text primary key,
  avatar_url text,
  coins      numeric not null default 100 check (coins >= 0)
);

create table if not exists public.positions (
  user_login text not null references public.players (user_login) on delete cascade,
  hack_id    uuid not null references public.hacks (id) on delete cascade,
  shares     numeric not null default 0,
  primary key (user_login, hack_id)
);

create table if not exists public.trades (
  id         uuid primary key default gen_random_uuid(),
  user_login text not null references public.players (user_login) on delete cascade,
  hack_id    uuid not null references public.hacks (id) on delete cascade,
  shares     numeric not null,
  cost       numeric not null,
  created_at timestamptz not null default now()
);
create index if not exists trades_created_at_idx on public.trades (created_at);

-- Create the caller's player row (100 coins) on first sign-in.
create or replace function public.ensure_player()
returns public.players
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login  text := public.current_login();
  v_avatar text;
  v_player public.players;
begin
  if v_login is null then
    raise exception 'not signed in with GitHub' using errcode = '28000';
  end if;

  select i.identity_data ->> 'avatar_url' into v_avatar
  from auth.identities i
  where i.user_id = auth.uid() and i.provider = 'github'
  limit 1;

  insert into public.players (user_login, avatar_url)
  values (v_login, v_avatar)
  on conflict (user_login) do update set avatar_url = excluded.avatar_url
  returning * into v_player;

  return v_player;
end;
$$;

-- LMSR buy, liquidity b = 100, across all hacks.
--   C(q)     = b * ln(sum_i exp(q_i / b))
--   price_i  = exp(q_i / b) / sum_j exp(q_j / b)
-- Spending s on outcome i buys x shares where C(q + x e_i) - C(q) = s.
-- We binary-search x (C is monotonic in x), as specified.
create or replace function public.buy(hack_id uuid, spend numeric)
returns table (shares numeric, cost numeric, coins numeric, price numeric)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  b        constant numeric := 100;
  v_login  text := public.current_login();
  v_coins  numeric;
  v_q      numeric;
  v_m      numeric;          -- max q / b (log-sum-exp shift)
  v_others numeric;          -- sum_{j != i} exp(q_j/b - m)
  v_base   numeric;          -- C(q) - b*m
  lo numeric := 0;
  hi numeric;
  mid numeric;
  c   numeric;
  i   int;
  v_cost numeric;
begin
  if v_login is null then
    raise exception 'not signed in with GitHub' using errcode = '28000';
  end if;
  if spend is null or spend <= 0 then
    raise exception 'spend must be positive' using errcode = '22023';
  end if;

  perform public.ensure_player();

  -- Lock every hack row (prices depend on all of them), in a fixed order.
  perform 1 from public.hacks h order by h.id for update;
  select h.q into v_q from public.hacks h where h.id = buy.hack_id;
  if not found then
    raise exception 'hack not found' using errcode = 'P0002';
  end if;

  select p.coins into v_coins from public.players p
  where p.user_login = v_login for update;
  if v_coins < spend then
    raise exception 'not enough coins (have %, need %)', round(v_coins, 2), spend
      using errcode = 'P0001';
  end if;

  select max(h.q) / b into v_m from public.hacks h;
  select coalesce(sum(exp(h.q / b - v_m)), 0) into v_others
  from public.hacks h where h.id <> buy.hack_id;
  v_base := ln(v_others + exp(v_q / b - v_m));

  -- cost(x) = b * (ln(others + exp((q_i + x)/b - m)) - base)
  -- Upper bound: x = spend + b*ln(1 + others/e_i) always costs >= spend.
  hi := spend + b * ln(1 + v_others / exp(v_q / b - v_m)) + 1;
  for i in 1..200 loop
    mid := (lo + hi) / 2;
    c := b * (ln(v_others + exp((v_q + mid) / b - v_m)) - v_base);
    if c > spend then hi := mid; else lo := mid; end if;
    exit when hi - lo < 1e-9;
  end loop;
  shares := lo;
  v_cost := spend;  -- cost(lo) is within 1e-9 shares of spend; charge exactly spend

  update public.hacks h set q = h.q + shares where h.id = buy.hack_id;
  update public.players p set coins = p.coins - v_cost where p.user_login = v_login
    returning p.coins into coins;

  insert into public.positions (user_login, hack_id, shares)
  values (v_login, buy.hack_id, shares)
  on conflict (user_login, hack_id)
  do update set shares = public.positions.shares + excluded.shares;

  insert into public.trades (user_login, hack_id, shares, cost)
  values (v_login, buy.hack_id, shares, v_cost);

  select exp(h.q / b - mx.m) / s.total into price
  from public.hacks h,
       (select max(q) / b as m from public.hacks) mx,
       lateral (select sum(exp(q / b - mx.m)) as total from public.hacks) s
  where h.id = buy.hack_id;

  cost := v_cost;
  return next;
end;
$$;

-- ───────────────────────── RLS ─────────────────────────
-- Everyone (including a signed-out big screen) can read. Nobody writes
-- directly: hacks are inserted by the server with the service role key,
-- market tables only change through buy() / ensure_player().
alter table public.hacks     enable row level security;
alter table public.players   enable row level security;
alter table public.positions enable row level security;
alter table public.trades    enable row level security;

drop policy if exists "hacks readable"     on public.hacks;
drop policy if exists "players readable"   on public.players;
drop policy if exists "positions readable" on public.positions;
drop policy if exists "trades readable"    on public.trades;
create policy "hacks readable"     on public.hacks     for select to anon, authenticated using (true);
create policy "players readable"   on public.players   for select to anon, authenticated using (true);
create policy "positions readable" on public.positions for select to anon, authenticated using (true);
create policy "trades readable"    on public.trades    for select to anon, authenticated using (true);

revoke all on function public.buy(uuid, numeric)  from public, anon;
revoke all on function public.ensure_player()     from public, anon;
revoke all on function public.current_login()     from public, anon;
grant execute on function public.buy(uuid, numeric) to authenticated;
grant execute on function public.ensure_player()    to authenticated;
grant execute on function public.current_login()    to authenticated;

-- ───────────────────────── Realtime ─────────────────────────
do $$
declare t text;
begin
  foreach t in array array['hacks', 'trades', 'players', 'positions'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
