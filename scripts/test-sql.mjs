// Runs the migration in an in-memory Postgres (PGlite) with a stub of
// Supabase's auth schema, then exercises the hack limit and the LMSR buy().
// Usage: node scripts/test-sql.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
const B = 100;

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.identities (user_id uuid, provider text, identity_data jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create publication supabase_realtime;
`);
await db.exec(readFileSync(new URL("../supabase/migrations/0001_init.sql", import.meta.url), "utf8"));
// Idempotent: running it twice must not fail.
await db.exec(readFileSync(new URL("../supabase/migrations/0001_init.sql", import.meta.url), "utf8"));

const users = {
  alice: "00000000-0000-0000-0000-00000000000a",
  bob: "00000000-0000-0000-0000-00000000000b",
};
for (const [login, id] of Object.entries(users)) {
  await db.query(
    `insert into auth.identities values ($1, 'github', jsonb_build_object('user_name', $2::text, 'avatar_url', 'https://x/' || $2))`,
    [id, login],
  );
}
const as = (login) => db.exec(`select set_config('test.uid', '${users[login] ?? ""}', false)`);

const addHack = (by, n) =>
  db.query(
    `insert into hacks (submitted_by, repo_url, repo_name, roast, cooked_score)
     values ($1, $2, $3, 'roast', 5) returning id`,
    [by, `https://github.com/${by}/r${n}`, `${by}/r${n}`],
  );

// ── Phase 1: max 3 submissions per user ──
const h1 = (await addHack("alice", 1)).rows[0].id;
const h2 = (await addHack("alice", 2)).rows[0].id;
await addHack("alice", 3);
await assert.rejects(addHack("alice", 4), /submission limit/);
await assert.rejects(addHack("bob", 1).then(() => addHack("bob", 1)), /duplicate key/);
console.log("ok  hack limit + unique repo_url");

// ── Phase 2: buy() ──
const prices = async () => {
  const { rows } = await db.query(`select id, q::float8 as q from hacks`);
  const z = rows.reduce((s, r) => s + Math.exp(r.q / B), 0);
  return Object.fromEntries(rows.map((r) => [r.id, Math.exp(r.q / B) / z]));
};
const C = (qs) => B * Math.log(qs.reduce((s, q) => s + Math.exp(q / B), 0));

await as(null);
await assert.rejects(db.query(`select * from buy($1, 10)`, [h1]), /not signed in/);

await as("alice");
const qBefore = (await db.query(`select q::float8 as q from hacks order by id`)).rows.map((r) => r.q);
const p0 = (await prices())[h1];
assert.ok(Math.abs(p0 - 1 / 4) < 1e-9, "4 hacks at q=0 → 25% each");

const r = (await db.query(`select shares::float8, cost::float8, coins::float8, price::float8 from buy($1, 25)`, [h1])).rows[0];
const qAfter = (await db.query(`select q::float8 as q from hacks order by id`)).rows.map((r) => r.q);
const paid = C(qAfter) - C(qBefore);
assert.ok(Math.abs(paid - 25) < 1e-6, `LMSR cost of shares should equal spend, got ${paid}`);
// Closed form check: x = b ln(1 + S(e^{s/b}-1)/e_i), S=4, e_i=1
const expected = B * Math.log(1 + 4 * (Math.exp(25 / B) - 1));
assert.ok(Math.abs(r.shares - expected) < 1e-6, `shares ${r.shares} vs ${expected}`);
assert.equal(r.cost, 25);
assert.equal(r.coins, 75);
assert.ok(r.price > p0 && Math.abs(r.price - (await prices())[h1]) < 1e-9);
console.log(`ok  buy 25 → ${r.shares.toFixed(3)} shares, price ${(p0 * 100).toFixed(1)}% → ${(r.price * 100).toFixed(1)}%`);

const sum = Object.values(await prices()).reduce((a, b) => a + b, 0);
assert.ok(Math.abs(sum - 1) < 1e-9, "prices sum to 1");

await db.query(`select * from buy($1, 10)`, [h1]);
const pos = (await db.query(`select shares::float8 from positions where user_login='alice' and hack_id=$1`, [h1])).rows[0];
assert.ok(pos.shares > r.shares, "position accumulates");
const trades = (await db.query(`select count(*)::int as n from trades`)).rows[0].n;
assert.equal(trades, 2);
console.log("ok  positions upsert + trades logged");

await assert.rejects(db.query(`select * from buy($1, 66)`, [h2]), /not enough coins/);
await assert.rejects(db.query(`select * from buy($1, 0)`, [h2]), /spend must be positive/);
await assert.rejects(db.query(`select * from buy(gen_random_uuid(), 5)`), /hack not found/);
const coins = (await db.query(`select coins::float8 from players where user_login='alice'`)).rows[0].coins;
assert.equal(coins, 65, "failed buys don't charge");
console.log("ok  rejects overspend / zero / unknown hack without charging");

// New hack at q=0 renormalises prices.
await as("bob");
const before = (await prices())[h1];
await addHack("bob", 9);
const after = (await prices())[h1];
assert.ok(after < before);
const bobBuy = (await db.query(`select coins::float8 from buy($1, 50)`, [h2])).rows[0];
assert.equal(bobBuy.coins, 50, "bob auto-created with 100 coins");
console.log("ok  new hack renormalises; player auto-created on first buy");

// Big trades stay numerically stable.
await db.exec(`update players set coins = 1e6 where user_login = 'bob'`);
const big = (await db.query(`select shares::float8, price::float8 from buy($1, 5000)`, [h2])).rows[0];
assert.ok(Number.isFinite(big.shares) && big.price > 0.99 && big.price <= 1);
console.log(`ok  large spend stable (price ${(big.price * 100).toFixed(3)}%)`);

const pub = (await db.query(`select tablename from pg_publication_tables where pubname='supabase_realtime' order by 1`)).rows.map((r) => r.tablename);
assert.deepEqual(pub, ["hacks", "players", "positions", "trades"]);
console.log("ok  realtime publication:", pub.join(", "));

console.log("\nall SQL checks passed");
