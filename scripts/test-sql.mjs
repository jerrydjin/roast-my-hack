// Runs the migration in an in-memory Postgres (PGlite) with a stub of
// Supabase's auth schema, then exercises events, caps, LMSR buy()/sell() on Yes and No, and resolution.
// Usage: node scripts/test-sql.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
const B = 100;
const sql = readFileSync(new URL("../supabase/migrations/0001_init.sql", import.meta.url), "utf8");

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.identities (user_id uuid, provider text, identity_data jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create publication supabase_realtime;
`);
await db.exec(sql);
await db.exec(sql); // re-runnable
console.log("ok  migration applies twice");

const users = { alice: "a", bob: "b", carol: "c" };
for (const [login, ch] of Object.entries(users)) {
  users[login] = `00000000-0000-0000-0000-00000000000${ch}`;
  await db.query(
    `insert into auth.identities values ($1, 'github', jsonb_build_object('user_name', $2::text, 'avatar_url', 'https://x/' || $2))`,
    [users[login], login],
  );
}
const as = (login) => db.exec(`select set_config('test.uid', '${login ? users[login] : ""}', false)`);
const one = async (q, p) => (await db.query(q, p)).rows[0];

// ── Events ──
await as(null);
await assert.rejects(db.query(`select * from create_event('Nope', 'nope')`), /not signed in/);
await as("alice");
const ev = await one(`select * from create_event('Supabase Builder Day', 'builder-day')`);
const ev2 = await one(`select * from create_event('Other Hack', 'other-hack')`);
await assert.rejects(db.query(`select * from create_event('Dup', 'builder-day')`), /link is taken/);
await assert.rejects(db.query(`select * from create_event('Bad', 'Bad Slug!')`), /3-40 chars/);
assert.equal(ev.created_by, "alice");
console.log("ok  create_event: creator, unique + valid slug");

const addHack = (event, by, n) =>
  db.query(
    `insert into hacks (event_id, submitted_by, repo_url, repo_name, roast, cooked_score)
     values ($1, $2, $3, $3, 'roast', 5) returning id`,
    [event, by, `https://github.com/${by}/r${n}`],
  ).then((r) => r.rows[0].id);

// ── Per-event cap and uniqueness ──
const h1 = await addHack(ev.id, "alice", 1);
const h2 = await addHack(ev.id, "bob", 1);
await addHack(ev.id, "alice", 2);
await addHack(ev.id, "alice", 3);
await assert.rejects(addHack(ev.id, "alice", 4), /submission limit/);
await addHack(ev2.id, "alice", 1); // same repo, other event: fine
await assert.rejects(addHack(ev.id, "bob", 1), /duplicate key/);
console.log("ok  per-event cap (3) + per-event unique repo");

// ── LMSR buy ──
const qs = async (event) => (await db.query(`select id, q::float8 as q from hacks where event_id=$1 order by id`, [event])).rows;
const C = (rows) => B * Math.log(rows.reduce((s, r) => s + Math.exp(r.q / B), 0));
const price = (rows, id) => Math.exp(rows.find((r) => r.id === id).q / B) / rows.reduce((s, r) => s + Math.exp(r.q / B), 0);

await as(null);
await assert.rejects(db.query(`select * from buy($1, 10)`, [h1]), /not signed in/);
await as("carol");
const before = await qs(ev.id);
assert.ok(Math.abs(price(before, h1) - 0.25) < 1e-9);
const otherBefore = await qs(ev2.id);
const r = await one(`select shares::float8, cost::float8, coins::float8, price::float8 from buy($1, 25)`, [h1]);
const after = await qs(ev.id);
assert.ok(Math.abs(C(after) - C(before) - 25) < 1e-6, "LMSR cost == spend");
const expected = B * Math.log(1 + 4 * (Math.exp(25 / B) - 1));
assert.ok(Math.abs(r.shares - expected) < 1e-6);
assert.equal(r.coins, 75);
assert.ok(Math.abs(r.price - price(after, h1)) < 1e-9);
assert.deepEqual(await qs(ev2.id), otherBefore, "other event untouched");
const wallet2 = await db.query(`select * from players where event_id=$1 and user_login='carol'`, [ev2.id]);
assert.equal(wallet2.rows.length, 0, "no wallet in other event");
console.log(`ok  buy 25 → ${r.shares.toFixed(3)} shares, 25.0% → ${(r.price * 100).toFixed(1)}%, other event isolated`);

await one(`select * from join_event($1)`, [ev2.id]);
const w = await one(`select coins::float8 from players where event_id=$1 and user_login='carol'`, [ev2.id]);
assert.equal(w.coins, 100, "separate 100-coin wallet per event");
await assert.rejects(db.query(`select * from buy($1, 76)`, [h2]), /not enough coins/);
await assert.rejects(db.query(`select * from buy($1, 0)`, [h2]), /spend must be positive/);
await assert.rejects(db.query(`select * from buy(gen_random_uuid(), 5)`), /hack not found/);
console.log("ok  per-event wallets; rejects overspend / zero / unknown");

await one(`select * from buy($1, 10)`, [h1]);
await as("bob");
await one(`select * from buy($1, 40)`, [h2]);
const all = await qs(ev.id);
assert.ok(Math.abs(all.reduce((s, row) => s + price(all, row.id), 0) - 1) < 1e-9, "prices sum to 1");

// ── Resolution ──
await assert.rejects(db.query(`select * from resolve($1)`, [h1]), /only the market creator/);
const carolPos = await one(`select shares::float8 from positions where user_login='carol' and hack_id=$1`, [h1]);
const carolCoins = (await one(`select coins::float8 from players where event_id=$1 and user_login='carol'`, [ev.id])).coins;
const bobCoins = (await one(`select coins::float8 from players where event_id=$1 and user_login='bob'`, [ev.id])).coins;
await as("alice");
const res = await one(`select winner, holders, paid::float8 from resolve($1)`, [h1]);
assert.equal(res.holders, 1);
assert.ok(Math.abs(res.paid - carolPos.shares) < 1e-9);
const carolAfter = (await one(`select coins::float8 from players where event_id=$1 and user_login='carol'`, [ev.id])).coins;
const bobAfter = (await one(`select coins::float8 from players where event_id=$1 and user_login='bob'`, [ev.id])).coins;
assert.ok(Math.abs(carolAfter - (carolCoins + carolPos.shares)) < 1e-9, "winner paid 1 per share");
assert.equal(bobAfter, bobCoins, "loser not paid");
await assert.rejects(db.query(`select * from resolve($1)`, [h2]), /already resolved/);
await as("bob");
await assert.rejects(db.query(`select * from buy($1, 1)`, [h2]), /market is closed/);
await assert.rejects(addHack(ev.id, "bob", 7), /market is closed/);
console.log(`ok  resolve: creator only, pays ${res.paid.toFixed(2)} to ${res.holders} holder, closes market`);

// ── Reset ──
await assert.rejects(db.query(`select reset_market($1)`, [ev.id]), /only the market creator/);
await as("alice");
await db.query(`select reset_market($1)`, [ev.id]);
const reset = await one(
  `select (select count(*) from trades where event_id=$1)::int t, (select count(*) from positions where event_id=$1)::int p,
          (select sum(q)::float8 from hacks where event_id=$1) q, (select min(coins)::float8 from players where event_id=$1) c,
          (select resolved_at from events where id=$1) r`, [ev.id]);
assert.deepEqual(reset, { t: 0, p: 0, q: 0, c: 100, r: null });
console.log("ok  reset_market: wipes trades/positions, refills wallets, reopens");

// ── AI opening odds ──
await as("alice");
const ev3 = await one(`select * from create_event('Odds Test', 'odds-test')`);
const mk = (by, score) =>
  db.query(
    `insert into hacks (event_id, submitted_by, repo_url, repo_name, roast, cooked_score)
     values ($1, $2, $3, $3, 'roast', $4) returning id, q::float8, opening_q::float8`,
    [ev3.id, by, `https://github.com/${by}/odds`, score],
  ).then((r) => r.rows[0]);
const fresh = await mk("bob", 2);   // barely cooked
const cooked = await mk("carol", 8); // well done
assert.equal(fresh.opening_q, 45);
assert.equal(cooked.opening_q, -45);
assert.equal(fresh.q, fresh.opening_q, "q starts at the AI's opening");
const o = await qs(ev3.id);
const pFresh = price(o, fresh.id);
assert.ok(Math.abs(pFresh - Math.exp(0.9) / (1 + Math.exp(0.9))) < 1e-9);
console.log(`ok  AI opening odds: 2/10 cooked opens ${(pFresh * 100).toFixed(1)}% vs 8/10 at ${((1 - pFresh) * 100).toFixed(1)}%`);
await as("bob");
const before3 = await qs(ev3.id);
await one(`select * from buy($1, 30)`, [cooked.id]);
const after3 = await qs(ev3.id);
assert.ok(Math.abs(C(after3) - C(before3) - 30) < 1e-6, "LMSR cost == spend from a non-zero start");
await as("alice");
await db.query(`select reset_market($1)`, [ev3.id]);
const back = (await db.query(`select (q = opening_q) ok from hacks where event_id=$1`, [ev3.id])).rows;
assert.ok(back.every((r) => r.ok), "reset returns to the AI's opening odds");
console.log("ok  trades price correctly from the AI opening; reset restores it");

// ── Buy No, Sell, and No payouts ──
await as("alice");
const ev4 = await one(`select * from create_event('Yes No', 'yes-no')`);
const hk = (by) =>
  db.query(
    `insert into hacks (event_id, submitted_by, repo_url, repo_name, roast, cooked_score)
     values ($1, $2, $3, $3, 'roast', 5) returning id`,
    [ev4.id, by, `https://github.com/${by}/yn`],
  ).then((r) => r.rows[0].id);
const A = await hk("alice");
const wallet = async (login, event = ev4.id) =>
  (await one(`select coins::float8 from players where event_id=$1 and user_login=$2`, [event, login])).coins;
const pos = async (login, hack) =>
  (await one(`select shares::float8 y, no_shares::float8 n from positions where user_login=$1 and hack_id=$2`, [login, hack])) ?? { y: 0, n: 0 };

await as("bob");
await assert.rejects(db.query(`select * from buy($1, 10, 'no')`, [A]), /at least two hacks/);
await assert.rejects(db.query(`select * from buy($1, 10, 'maybe')`, [A]), /side must be yes or no/);
await as("alice");
const Bk = await hk("bob");
const Ck = await hk("carol");

// Buy No: x shares cost x + C(q - x e_i) - C(q), and push i's price down.
await as("bob");
const n0 = await qs(ev4.id);
const bn = await one(`select shares::float8, cost::float8, price::float8 from buy($1, 20, 'no')`, [A]);
const n1 = await qs(ev4.id);
assert.ok(Math.abs(bn.shares + C(n1) - C(n0) - 20) < 1e-6, "No cost == spend");
assert.ok(bn.shares > 20, "No at under 1 coin buys more than 1 share per coin");
assert.ok(price(n1, A) < price(n0, A) && Math.abs(bn.price - price(n1, A)) < 1e-9, "No lowers the Yes price");
assert.ok(Math.abs((await pos("bob", A)).n - bn.shares) < 1e-9);
console.log(`ok  buy No 20 → ${bn.shares.toFixed(2)} No shares, A ${(price(n0, A) * 100).toFixed(1)}% → ${(bn.price * 100).toFixed(1)}%`);

// Round trips: selling everything you just bought gives back exactly what you paid.
for (const side of ["yes", "no"]) {
  await as("carol");
  await db.query(`select join_event($1)`, [ev4.id]);
  const w0 = await wallet("carol");
  const q0 = await qs(ev4.id);
  const b1 = await one(`select shares::float8 from buy($1, 25, $2)`, [Bk, side]);
  const s1 = await one(`select sold::float8, proceeds::float8, coins::float8 from sell($1, $2, $3)`, [Bk, b1.shares, side]);
  assert.ok(Math.abs(s1.proceeds - 25) < 1e-6, `${side} round trip proceeds`);
  assert.ok(Math.abs(s1.coins - w0) < 1e-6, `${side} round trip wallet`);
  const q1 = await qs(ev4.id);
  assert.ok(q0.every((r, i) => Math.abs(r.q - q1[i].q) < 1e-6), `${side} round trip restores q`);
  const p1 = await pos("carol", Bk);
  assert.ok(Math.abs(side === "yes" ? p1.y : p1.n) < 1e-9);
}
console.log("ok  sell Yes and sell No: a buy-then-sell round trip returns the spend and the prices");

// Partial sell pays the LMSR difference; can't oversell or sell what you don't hold.
await as("carol");
const cy = await one(`select shares::float8 from buy($1, 30)`, [Ck]);
const s0 = await qs(ev4.id);
const half = await one(`select proceeds::float8 from sell($1, $2)`, [Ck, cy.shares / 2]);
const s2 = await qs(ev4.id);
assert.ok(Math.abs(half.proceeds - (C(s0) - C(s2))) < 1e-6, "sell proceeds == C(before) - C(after)");
await assert.rejects(db.query(`select * from sell($1, $2)`, [Ck, cy.shares]), /only hold/);
await assert.rejects(db.query(`select * from sell($1, 1, 'no')`, [Ck]), /only hold/);
await assert.rejects(db.query(`select * from sell($1, 0)`, [Ck]), /shares must be positive/);
const tr = (await db.query(`select side, shares::float8, cost::float8 from trades where hack_id=$1 order by created_at`, [Ck])).rows;
assert.ok(tr.at(-1).shares < 0 && tr.at(-1).cost < 0 && tr.at(-1).side === "yes", "sells log negative shares and cost");
console.log(`ok  partial sell pays ${half.proceeds.toFixed(2)}, oversell rejected, sells logged negative`);

// Resolution pays Yes on the winner and No on every loser.
await as("carol");
const cn = await one(`select shares::float8 from buy($1, 10, 'no')`, [Bk]); // carol: No on B (B will lose)
await as("alice");
const ay = await one(`select shares::float8 from buy($1, 10)`, [A]); // alice: Yes on A
const pre = { alice: await wallet("alice"), bob: await wallet("bob"), carol: await wallet("carol") };
const carolYesC = (await pos("carol", Ck)).y; // carol's leftover Yes on C loses
const rz = await one(`select holders, paid::float8 from resolve($1)`, [A]);
assert.ok(Math.abs((await wallet("alice")) - (pre.alice + ay.shares)) < 1e-9, "Yes on winner pays 1/share");
assert.equal(await wallet("bob"), pre.bob, "No on the winner pays nothing");
assert.ok(Math.abs((await wallet("carol")) - (pre.carol + cn.shares)) < 1e-9, "No on a loser pays 1/share");
assert.ok(carolYesC > 0);
assert.equal(rz.holders, 2);
assert.ok(Math.abs(rz.paid - (ay.shares + cn.shares)) < 1e-9);
await as("carol");
await assert.rejects(db.query(`select * from sell($1, 1)`, [Ck]), /market is closed/);
console.log(`ok  resolve pays Yes on the winner + No on losers (${rz.paid.toFixed(2)} to ${rz.holders}), no selling after`);

// ── Stability ──
await as("bob");
await db.exec(`update players set coins = 1e6 where user_login='bob'`);
const big = await one(`select shares::float8, price::float8 from buy($1, 5000)`, [h2]);
assert.ok(Number.isFinite(big.shares) && big.price > 0.99 && big.price <= 1);
console.log(`ok  large spend stable (price ${(big.price * 100).toFixed(3)}%)`);

const pub = (await db.query(`select tablename from pg_publication_tables where pubname='supabase_realtime' order by 1`)).rows.map((x) => x.tablename);
assert.deepEqual(pub, ["events", "hacks", "players", "positions", "trades"]);
console.log("ok  realtime publication:", pub.join(", "));
console.log("\nall SQL checks passed");
