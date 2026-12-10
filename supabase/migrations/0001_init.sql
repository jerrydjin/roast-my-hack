-- Roast My Hack: prediction markets for any hackathon.
-- Run once in the Supabase SQL editor (safe to re-run; it never drops data).
--
-- Each event (hackathon) is its own LMSR market:
--   events  ─< hacks (outcomes)  ─< positions / trades
--   events  ─< players (per-event wallet, 100 coins)

-- ───────────────────────── Identity ─────────────────────────
-- GitHub login of the caller, from auth.identities (written by GitHub,
-- unlike user_metadata which the user can edit).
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

create or replace function public.current_avatar()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select i.identity_data ->> 'avatar_url'
  from auth.identities i
  where i.user_id = auth.uid() and i.provider = 'github'
  limit 1
$$;

-- ───────────────────────── Tables ─────────────────────────
create table if not exists public.events (
  id                 uuid primary key default gen_random_uuid(),
  slug               text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  name               text not null check (char_length(name) between 3 and 80),
  created_by         text not null,
  b                  numeric not null default 100 check (b > 0),   -- LMSR liquidity
  starting_coins     numeric not null default 100 check (starting_coins > 0),
  max_hacks_per_user int not null default 3 check (max_hacks_per_user > 0),
  winner_id          uuid,
  resolved_at        timestamptz,
  created_at         timestamptz not null default now()
);

create table if not exists public.hacks (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references public.events (id) on delete cascade,
  submitted_by text not null,
  avatar_url   text,
  repo_url     text not null,
  repo_name    text not null,
  roast        text not null,
  cooked_score int  not null check (cooked_score between 0 and 10),
  q            numeric not null default 0,   -- LMSR outstanding shares
  created_at   timestamptz not null default now(),
  unique (event_id, repo_url)
);
-- Tabloid headline for the roast (added later; nullable so older rows still work).
alter table public.hacks add column if not exists headline text;
-- AI opening odds: where the AI's cooked score put this hack before anyone traded.
alter table public.hacks add column if not exists opening_q numeric not null default 0;

create index if not exists hacks_event_idx on public.hacks (event_id, submitted_by);
create index if not exists hacks_repo_url_idx on public.hacks (repo_url);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_winner_fk') then
    alter table public.events add constraint events_winner_fk
      foreign key (winner_id) references public.hacks (id) on delete set null;
  end if;
end $$;

create table if not exists public.players (
  event_id   uuid not null references public.events (id) on delete cascade,
  user_login text not null,
  avatar_url text,
  coins      numeric not null default 100 check (coins >= 0),
  primary key (event_id, user_login)
);

create table if not exists public.positions (
  event_id   uuid not null,
  user_login text not null,
  hack_id    uuid not null references public.hacks (id) on delete cascade,
  shares     numeric not null default 0,
  primary key (user_login, hack_id),
  foreign key (event_id, user_login) references public.players (event_id, user_login) on delete cascade
);
create index if not exists positions_event_idx on public.positions (event_id);

create table if not exists public.trades (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null,
  user_login text not null,
  hack_id    uuid not null references public.hacks (id) on delete cascade,
  shares     numeric not null,
  cost       numeric not null,
  created_at timestamptz not null default now(),
  foreign key (event_id, user_login) references public.players (event_id, user_login) on delete cascade
);
create index if not exists trades_event_idx on public.trades (event_id, created_at);

-- ───────────────────────── Guards ─────────────────────────
-- Per-event submission cap (enforced here, not just in the API), no new
-- hacks once the market is resolved, and the AI sets the opening odds:
-- each cooked point away from 5 moves q by 0.15·b, so a 2/10 opens
-- e^0.9 ≈ 2.5× likelier than an 8/10. The room trades from there.
create or replace function public.enforce_hack_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_event public.events;
begin
  select * into v_event from public.events where id = new.event_id;
  if v_event.resolved_at is not null then
    raise exception 'market is closed' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('hack_limit:' || new.event_id || ':' || new.submitted_by));
  if (select count(*) from public.hacks
      where event_id = new.event_id and submitted_by = new.submitted_by) >= v_event.max_hacks_per_user then
    raise exception 'submission limit reached (% per user)', v_event.max_hacks_per_user
      using errcode = 'P0001';
  end if;
  new.opening_q := v_event.b * 0.15 * (5 - new.cooked_score);
  new.q := new.opening_q;
  return new;
end;
$$;

drop trigger if exists hacks_rules on public.hacks;
create trigger hacks_rules before insert on public.hacks
  for each row execute function public.enforce_hack_rules();

-- ───────────────────────── RPCs ─────────────────────────
create or replace function public.create_event(name text, slug text)
returns public.events
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login text := public.current_login();
  v_event public.events;
begin
  if v_login is null then
    raise exception 'not signed in with GitHub' using errcode = '28000';
  end if;
  if (select count(*) from public.events e where e.created_by = v_login) >= 5 then
    raise exception 'you can create at most 5 markets' using errcode = 'P0001';
  end if;
  begin
    insert into public.events (name, slug, created_by)
    values (trim(create_event.name), lower(trim(create_event.slug)), v_login)
    returning * into v_event;
  exception
    when unique_violation then
      raise exception 'that link is taken' using errcode = 'P0001';
    when check_violation then
      raise exception 'name must be 3-80 chars; link 3-40 chars of a-z, 0-9 and -'
        using errcode = '22023';
  end;
  return v_event;
end;
$$;

-- Join an event's market: creates the caller's wallet (starting coins).
create or replace function public.join_event(event_id uuid)
returns public.players
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login  text := public.current_login();
  v_player public.players;
begin
  if v_login is null then
    raise exception 'not signed in with GitHub' using errcode = '28000';
  end if;
  insert into public.players (event_id, user_login, avatar_url, coins)
  select e.id, v_login, public.current_avatar(), e.starting_coins
  from public.events e where e.id = join_event.event_id
  on conflict on constraint players_pkey do update set avatar_url = excluded.avatar_url
  returning * into v_player;
  if v_player is null then
    raise exception 'event not found' using errcode = 'P0002';
  end if;
  return v_player;
end;
$$;

-- LMSR buy within the hack's event.
--   C(q)    = b * ln(sum_i exp(q_i / b))
--   price_i = exp(q_i / b) / sum_j exp(q_j / b)
-- Spending s on outcome i buys x shares where C(q + x e_i) - C(q) = s,
-- found by binary search (C is monotonic in x).
create or replace function public.buy(hack_id uuid, spend numeric)
returns table (shares numeric, cost numeric, coins numeric, price numeric)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_login  text := public.current_login();
  v_event  public.events;
  b        numeric;
  v_coins  numeric;
  v_q      numeric;
  v_m      numeric;          -- max q / b (log-sum-exp shift)
  v_others numeric;          -- sum_{j != i} exp(q_j/b - m)
  v_base   numeric;          -- ln(sum_j exp(q_j/b - m))
  lo numeric := 0;
  hi numeric;
  mid numeric;
  c   numeric;
begin
  if v_login is null then
    raise exception 'not signed in with GitHub' using errcode = '28000';
  end if;
  if spend is null or spend <= 0 then
    raise exception 'spend must be positive' using errcode = '22023';
  end if;

  select e.* into v_event from public.events e
  join public.hacks h on h.event_id = e.id
  where h.id = buy.hack_id;
  if not found then
    raise exception 'hack not found' using errcode = 'P0002';
  end if;
  b := v_event.b;

  -- Lock order (shared with resolve/reset): event, its hacks, then players.
  perform 1 from public.events e where e.id = v_event.id for update;
  if (select e.resolved_at from public.events e where e.id = v_event.id) is not null then
    raise exception 'market is closed' using errcode = 'P0001';
  end if;
  perform 1 from public.hacks h where h.event_id = v_event.id order by h.id for update;

  perform public.join_event(v_event.id);
  select p.coins into v_coins from public.players p
  where p.event_id = v_event.id and p.user_login = v_login for update;
  if v_coins < spend then
    raise exception 'not enough coins (have %, need %)', round(v_coins, 2), spend
      using errcode = 'P0001';
  end if;

  select h.q into v_q from public.hacks h where h.id = buy.hack_id;
  select max(h.q) / b into v_m from public.hacks h where h.event_id = v_event.id;
  select coalesce(sum(exp(h.q / b - v_m)), 0) into v_others
  from public.hacks h where h.event_id = v_event.id and h.id <> buy.hack_id;
  v_base := ln(v_others + exp(v_q / b - v_m));

  -- cost(x) = b * (ln(others + exp((q_i + x)/b - m)) - base); this hi always costs > spend.
  hi := spend + b * ln(1 + v_others / exp(v_q / b - v_m)) + 1;
  for i in 1..200 loop
    mid := (lo + hi) / 2;
    c := b * (ln(v_others + exp((v_q + mid) / b - v_m)) - v_base);
    if c > spend then hi := mid; else lo := mid; end if;
    exit when hi - lo < 1e-9;
  end loop;
  shares := lo;
  cost := spend;

  update public.hacks h set q = h.q + shares where h.id = buy.hack_id;
  update public.players p set coins = p.coins - spend
  where p.event_id = v_event.id and p.user_login = v_login
  returning p.coins into coins;

  insert into public.positions (event_id, user_login, hack_id, shares)
  values (v_event.id, v_login, buy.hack_id, shares)
  on conflict (user_login, hack_id)
  do update set shares = public.positions.shares + excluded.shares;

  insert into public.trades (event_id, user_login, hack_id, shares, cost)
  values (v_event.id, v_login, buy.hack_id, shares, spend);

  select exp(h.q / b - mx.m) / s.total into price
  from public.hacks h,
       (select max(x.q) / b as m from public.hacks x where x.event_id = v_event.id) mx,
       lateral (select sum(exp(y.q / b - mx.m)) as total
                from public.hacks y where y.event_id = v_event.id) s
  where h.id = buy.hack_id;

  return next;
end;
$$;

-- Event creator picks the winner: 1 coin per winning share, market closes.
create or replace function public.resolve(hack_id uuid)
returns table (winner text, holders int, paid numeric)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_event public.events;
  v_name  text;
begin
  select e.* into v_event from public.events e
  join public.hacks h on h.event_id = e.id
  where h.id = resolve.hack_id;
  if not found then
    raise exception 'hack not found' using errcode = 'P0002';
  end if;
  if v_event.created_by is distinct from public.current_login() then
    raise exception 'only the market creator can resolve it' using errcode = '42501';
  end if;

  perform 1 from public.events e where e.id = v_event.id for update;
  if (select e.resolved_at from public.events e where e.id = v_event.id) is not null then
    raise exception 'market already resolved' using errcode = 'P0001';
  end if;
  perform 1 from public.hacks h where h.event_id = v_event.id order by h.id for update;

  update public.players p
  set coins = p.coins + pos.shares
  from public.positions pos
  where pos.event_id = v_event.id
    and pos.user_login = p.user_login
    and p.event_id = v_event.id
    and pos.hack_id = resolve.hack_id
    and pos.shares > 0;

  update public.events e set winner_id = resolve.hack_id, resolved_at = now()
  where e.id = v_event.id;

  select h.repo_name into v_name from public.hacks h where h.id = resolve.hack_id;
  select v_name, count(*)::int, coalesce(sum(pos.shares), 0)
  into winner, holders, paid
  from public.positions pos
  where pos.hack_id = resolve.hack_id and pos.shares > 0;
  return next;
end;
$$;

-- Event creator reopens the market: keeps hacks (back at the AI's opening odds),
-- wipes trades, refills wallets.
create or replace function public.reset_market(event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
begin
  select * into v_event from public.events e where e.id = reset_market.event_id for update;
  if not found then
    raise exception 'event not found' using errcode = 'P0002';
  end if;
  if v_event.created_by is distinct from public.current_login() then
    raise exception 'only the market creator can reset it' using errcode = '42501';
  end if;
  perform 1 from public.hacks h where h.event_id = v_event.id order by h.id for update;
  delete from public.trades t where t.event_id = v_event.id;
  delete from public.positions p where p.event_id = v_event.id;
  update public.hacks h set q = h.opening_q where h.event_id = v_event.id;
  update public.players p set coins = v_event.starting_coins where p.event_id = v_event.id;
  update public.events e set winner_id = null, resolved_at = null where e.id = v_event.id;
end;
$$;

-- ───────────────────────── RLS ─────────────────────────
-- Everything is readable (boards work signed out). Nothing is writable
-- directly: hacks come from the server (service role), the rest only
-- changes through the security-definer RPCs above.
alter table public.events    enable row level security;
alter table public.hacks     enable row level security;
alter table public.players   enable row level security;
alter table public.positions enable row level security;
alter table public.trades    enable row level security;

do $$
declare t text;
begin
  foreach t in array array['events', 'hacks', 'players', 'positions', 'trades'] loop
    execute format('drop policy if exists "%s readable" on public.%I', t, t);
    execute format('create policy "%s readable" on public.%I for select to anon, authenticated using (true)', t, t);
  end loop;
end $$;

revoke all on function public.current_login()             from public, anon;
revoke all on function public.current_avatar()            from public, anon;
revoke all on function public.create_event(text, text)    from public, anon;
revoke all on function public.join_event(uuid)            from public, anon;
revoke all on function public.buy(uuid, numeric)          from public, anon;
revoke all on function public.resolve(uuid)               from public, anon;
revoke all on function public.reset_market(uuid)          from public, anon;
grant execute on function public.current_login()          to authenticated;
grant execute on function public.current_avatar()         to authenticated;
grant execute on function public.create_event(text, text) to authenticated;
grant execute on function public.join_event(uuid)         to authenticated;
grant execute on function public.buy(uuid, numeric)       to authenticated;
grant execute on function public.resolve(uuid)            to authenticated;
grant execute on function public.reset_market(uuid)       to authenticated;

-- ───────────────────────── Realtime ─────────────────────────
do $$
declare t text;
begin
  foreach t in array array['events', 'hacks', 'players', 'positions', 'trades'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
