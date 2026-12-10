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
-- "No" shares on a hack: each pays 1 coin if that hack does NOT win.
alter table public.positions add column if not exists no_shares numeric not null default 0;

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
-- side: which share was traded. Sells are negative shares and negative cost (coins received).
-- Effect on the hack's q: yes → +shares, no → −shares.
alter table public.trades add column if not exists side text not null default 'yes' check (side in ('yes', 'no'));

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

-- LMSR trading within the hack's event.
--   C(q)    = b * ln(sum_i exp(q_i / b))
--   price_i = exp(q_i / b) / sum_j exp(q_j / b)
--   D(dx)   = C(q + dx e_i) - C(q)
-- Yes on i: x shares cost D(x).                       q_i += x
-- No on i:  x shares = one share of every OTHER outcome. Since C(q + x·1) = C(q) + x,
--           that costs x + D(-x).                      q_i -= x
-- Selling is the exact reverse: yes pays back -D(-x), no pays back x - D(x).
-- Buys binary-search x for the spend (cost is monotonic in x).

drop function if exists public.buy(uuid, numeric);

-- Shared preamble: auth, locks, wallet, and the LMSR terms for hack i.
create or replace function public.trade_setup(
  p_hack_id uuid, p_side text,
  out v_login text, out v_event_id uuid, out v_b numeric, out v_coins numeric,
  out v_q numeric, out v_m numeric, out v_others numeric, out v_base numeric, out v_n int
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
begin
  v_login := public.current_login();
  if v_login is null then
    raise exception 'not signed in with GitHub' using errcode = '28000';
  end if;
  if p_side is null or p_side not in ('yes', 'no') then
    raise exception 'side must be yes or no' using errcode = '22023';
  end if;

  select e.* into v_event from public.events e
  join public.hacks h on h.event_id = e.id
  where h.id = p_hack_id;
  if not found then
    raise exception 'hack not found' using errcode = 'P0002';
  end if;

  -- Lock order (shared with resolve/reset): event, its hacks, then players.
  perform 1 from public.events e where e.id = v_event.id for update;
  if (select e.resolved_at from public.events e where e.id = v_event.id) is not null then
    raise exception 'market is closed' using errcode = 'P0001';
  end if;
  perform 1 from public.hacks h where h.event_id = v_event.id order by h.id for update;

  select count(*)::int into v_n from public.hacks h where h.event_id = v_event.id;
  if p_side = 'no' and v_n < 2 then
    raise exception 'No needs at least two hacks in the market' using errcode = 'P0001';
  end if;

  perform public.join_event(v_event.id);
  select p.coins into v_coins from public.players p
  where p.event_id = v_event.id and p.user_login = v_login for update;

  select h.q into v_q from public.hacks h where h.id = p_hack_id;
  select max(h.q) / v_event.b into v_m from public.hacks h where h.event_id = v_event.id;
  select coalesce(sum(exp(h.q / v_event.b - v_m)), 0) into v_others
  from public.hacks h where h.event_id = v_event.id and h.id <> p_hack_id;
  v_base := ln(v_others + exp(v_q / v_event.b - v_m));
  v_event_id := v_event.id;
  v_b := v_event.b;
end;
$$;
revoke all on function public.trade_setup(uuid, text) from public, anon, authenticated;

-- Price of hack i's Yes after a trade.
create or replace function public.yes_price(p_event_id uuid, p_hack_id uuid, b numeric)
returns numeric
language sql
stable
set search_path = ''
as $$
  select exp(h.q / b - mx.m) / s.total
  from public.hacks h,
       (select max(x.q) / b as m from public.hacks x where x.event_id = p_event_id) mx,
       lateral (select sum(exp(y.q / b - mx.m)) as total
                from public.hacks y where y.event_id = p_event_id) s
  where h.id = p_hack_id;
$$;

-- Spend coins on Yes or No shares of a hack. price is the hack's Yes price afterwards.
create or replace function public.buy(hack_id uuid, spend numeric, side text default 'yes')
returns table (shares numeric, cost numeric, coins numeric, price numeric)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  t   record;
  b   numeric;
  sgn numeric;               -- +1 yes, -1 no: direction q_i moves
  lo  numeric := 0;
  hi  numeric;
  mid numeric;
  c   numeric;
begin
  if spend is null or spend <= 0 then
    raise exception 'spend must be positive' using errcode = '22023';
  end if;
  select * into t from public.trade_setup(buy.hack_id, buy.side);
  b := t.v_b;
  if t.v_coins < spend then
    raise exception 'not enough coins (have %, need %)', round(t.v_coins, 2), spend
      using errcode = 'P0001';
  end if;
  sgn := case when buy.side = 'yes' then 1 else -1 end;

  -- cost(x): yes D(x), no x + D(-x). Both increase in x; this hi always costs more than spend
  -- (yes: closed form + 1; no: cost(x) >= x·(1 - p_i)).
  if buy.side = 'yes' then
    hi := spend + b * ln(1 + t.v_others / exp(t.v_q / b - t.v_m)) + 1;
  else
    hi := spend * (1 + exp(t.v_q / b - t.v_m) / t.v_others) + 1;
  end if;
  for i in 1..300 loop
    mid := (lo + hi) / 2;
    c := b * (ln(t.v_others + exp((t.v_q + sgn * mid) / b - t.v_m)) - t.v_base)
         + case when buy.side = 'no' then mid else 0 end;
    if c > spend then hi := mid; else lo := mid; end if;
    exit when hi - lo < 1e-9;
  end loop;
  shares := lo;
  cost := spend;

  update public.hacks h set q = h.q + sgn * shares where h.id = buy.hack_id;
  update public.players p set coins = p.coins - spend
  where p.event_id = t.v_event_id and p.user_login = t.v_login
  returning p.coins into coins;

  insert into public.positions (event_id, user_login, hack_id, shares, no_shares)
  values (t.v_event_id, t.v_login, buy.hack_id,
          case when buy.side = 'yes' then shares else 0 end,
          case when buy.side = 'no' then shares else 0 end)
  on conflict (user_login, hack_id)
  do update set shares = public.positions.shares + excluded.shares,
                no_shares = public.positions.no_shares + excluded.no_shares;

  insert into public.trades (event_id, user_login, hack_id, side, shares, cost)
  values (t.v_event_id, t.v_login, buy.hack_id, buy.side, shares, spend);

  price := public.yes_price(t.v_event_id, buy.hack_id, b);
  return next;
end;
$$;

-- Sell Yes or No shares of a hack back to the market at the current LMSR price.
create or replace function public.sell(hack_id uuid, shares numeric, side text default 'yes')
returns table (sold numeric, proceeds numeric, coins numeric, price numeric)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  t    record;
  b    numeric;
  held numeric;
  x    numeric;
begin
  if sell.shares is null or sell.shares <= 0 then
    raise exception 'shares must be positive' using errcode = '22023';
  end if;
  select * into t from public.trade_setup(sell.hack_id, sell.side);
  b := t.v_b;

  select case when sell.side = 'yes' then pos.shares else pos.no_shares end into held
  from public.positions pos
  where pos.user_login = t.v_login and pos.hack_id = sell.hack_id
  for update;
  held := coalesce(held, 0);
  -- Allow tiny float slack so "sell all" always works.
  if sell.shares > held + 1e-6 then
    raise exception 'you only hold % % shares', round(held, 2), sell.side using errcode = 'P0001';
  end if;
  x := least(sell.shares, held);

  if sell.side = 'yes' then
    proceeds := -b * (ln(t.v_others + exp((t.v_q - x) / b - t.v_m)) - t.v_base);
    update public.hacks h set q = h.q - x where h.id = sell.hack_id;
    update public.positions pos set shares = pos.shares - x
    where pos.user_login = t.v_login and pos.hack_id = sell.hack_id;
  else
    proceeds := x - b * (ln(t.v_others + exp((t.v_q + x) / b - t.v_m)) - t.v_base);
    update public.hacks h set q = h.q + x where h.id = sell.hack_id;
    update public.positions pos set no_shares = pos.no_shares - x
    where pos.user_login = t.v_login and pos.hack_id = sell.hack_id;
  end if;
  proceeds := greatest(proceeds, 0);
  sold := x;

  update public.players p set coins = p.coins + proceeds
  where p.event_id = t.v_event_id and p.user_login = t.v_login
  returning p.coins into coins;

  insert into public.trades (event_id, user_login, hack_id, side, shares, cost)
  values (t.v_event_id, t.v_login, sell.hack_id, sell.side, -x, -proceeds);

  price := public.yes_price(t.v_event_id, sell.hack_id, b);
  return next;
end;
$$;

-- Event creator picks the winner, market closes. Pays 1 coin per Yes share on the
-- winner and per No share on every other hack.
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
  set coins = p.coins + pay.total
  from (
    select pos.user_login,
           sum(case when pos.hack_id = resolve.hack_id then pos.shares else pos.no_shares end) as total
    from public.positions pos
    where pos.event_id = v_event.id
    group by pos.user_login
  ) pay
  where p.event_id = v_event.id
    and p.user_login = pay.user_login
    and pay.total > 0;

  update public.events e set winner_id = resolve.hack_id, resolved_at = now()
  where e.id = v_event.id;

  select h.repo_name into v_name from public.hacks h where h.id = resolve.hack_id;
  select v_name,
         count(distinct pos.user_login) filter (
           where (pos.hack_id = resolve.hack_id and pos.shares > 0)
              or (pos.hack_id <> resolve.hack_id and pos.no_shares > 0))::int,
         coalesce(sum(case when pos.hack_id = resolve.hack_id then pos.shares else pos.no_shares end), 0)
  into winner, holders, paid
  from public.positions pos
  where pos.event_id = v_event.id;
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
revoke all on function public.buy(uuid, numeric, text)    from public, anon;
revoke all on function public.sell(uuid, numeric, text)   from public, anon;
revoke all on function public.resolve(uuid)               from public, anon;
revoke all on function public.reset_market(uuid)          from public, anon;
grant execute on function public.current_login()          to authenticated;
grant execute on function public.current_avatar()         to authenticated;
grant execute on function public.create_event(text, text) to authenticated;
grant execute on function public.join_event(uuid)         to authenticated;
grant execute on function public.buy(uuid, numeric, text)  to authenticated;
grant execute on function public.sell(uuid, numeric, text) to authenticated;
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
