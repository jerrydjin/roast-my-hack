-- One-off: removes the single-event v1 schema so 0001_init.sql can create
-- the multi-event one. DELETES all hacks, players, positions and trades.
drop table if exists public.trades, public.positions, public.players, public.hacks, public.admins, public.market cascade;
drop function if exists public.buy(uuid, numeric);
drop function if exists public.ensure_player();
drop function if exists public.enforce_hack_limit() cascade;
