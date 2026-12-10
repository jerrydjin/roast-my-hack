# 🔥 Cooked

*The AI says you're cooked. The room decides.*

Polymarket-style prediction markets for any hackathon. Create a market, and every repo submitted to it gets roasted by an AI senior engineer, whose cooked score sets that hack's opening odds. The room then trades on whether the critic got it right, live, with LMSR pricing that runs entirely in Postgres.

- `/`: every market, showing its top outcomes, volume and traders. Anyone signed in can create one.
- `/e/<slug>`: the market page. It has the price chart, outcome rows with % chance and **Yes ¢ / No ¢** buttons, a Buy/Sell trade panel (amount, avg price, shares, "to win" or "you get"), a portfolio with one-click Sell, activity, top traders, repo submission and emoji reactions.
- `/e/<slug>/board`: the big screen. It shows live cards sorted by win %, sparklines, 👑 Market Favourite and 🔥 Most Cooked, a full-screen takeover for each new roast, a 🏆 winner takeover, the richest traders, "N trading now" (Realtime Presence), emoji reactions sent from phones (Realtime Broadcast), a trade ticker, and a QR code linking to the market.

Stack: Next.js 16 (App Router, TypeScript, Tailwind), Supabase (GitHub OAuth, Postgres, Realtime) and any OpenAI-compatible LLM.

## Setup

### 1. Supabase project + GitHub OAuth

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard) and create a new project. Note the project ref (`<ref>.supabase.co`).
2. On GitHub, open **Settings → Developer settings → OAuth Apps → New OAuth App**:
   - Homepage URL: `http://localhost:3000` (later, your production URL)
   - Authorization callback URL: `https://<ref>.supabase.co/auth/v1/callback`
   - Copy the **Client ID**, then generate and copy a **Client secret**.
3. In Supabase, open **Authentication → Sign In / Providers → GitHub**, turn it on, paste the Client ID and secret, and save.
4. In Supabase, open **Authentication → URL Configuration**:
   - Site URL: `http://localhost:3000` (later, the production URL)
   - Redirect URLs: `http://localhost:3000/**` plus `https://<your-domain>/**`
5. In Supabase, open **SQL Editor** and run [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql). It's safe to run more than once.
   If the project still has the old single-market schema, run [`supabase/dev/drop_v1.sql`](supabase/dev/drop_v1.sql) first. It deletes that data.
6. In Supabase, open **Project Settings → API keys** and copy the URL, the anon key and the service_role key.

### 2. Environment variables

Copy `.env.example` to `.env.local`:

| Variable | Where | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | browser + server | `https://<ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser + server | anon / publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | inserts roasts (clients can't write `hacks`) |
| `LLM_API_KEY` | server only | any OpenAI-compatible API |
| `LLM_BASE_URL` | server only | e.g. `https://api.openai.com/v1` |
| `LLM_MODEL` | server only | e.g. `gpt-4o-mini` |
| `GITHUB_TOKEN` | server only, **set it for events** | A fine-grained token with public-repo read only. Without it GitHub allows 60 requests/hour per IP, and each roast uses 5, so a room runs out in minutes. |

### 3. Run

```bash
npm install
npm run dev
```

To deploy, set the same env vars on your host and add its URL to the OAuth app and to Supabase's redirect URLs.

## Running an event

1. Sign in, click **Create market**, and name it after your hackathon. You are its creator.
2. Put `/e/<slug>/board` on the projector. The QR code takes people to the market page.
3. People sign in, paste their repo (up to 3 each), and trade with their 100 coins.
4. When judging ends, click **Resolve** on the winning row (only the creator can see it). Each winning share pays 🪙 1 and trading closes. **Reset market** wipes all trades and refills wallets if you need a re-run.

## How it works

**Roasts** (`src/app/api/roast/route.ts`):
- Same repo again in the same market: returns the saved roast, with no LLM call.
- Repo already roasted in another market: reuses that roast.
- Otherwise: fetches the README (first 1500 chars), up to 40 top-level files, the last 10 commits, the languages and `created_at` from GitHub, and asks the LLM for a short tabloid headline (stored in `hacks.headline`, shown as the story headline) and a roast under 60 words ending in `Cooked score: X/10`.
- Rows are inserted with the service role key. A trigger enforces the per-market cap and blocks new hacks after resolution.

**Market** (`supabase/migrations/0001_init.sql`): each event is its own LMSR market with b = 100.

- **The critic sets the opening odds.** On insert, a trigger sets `opening_q = 0.15 · b · (5 − cooked_score)` and starts `q` there. A 2/10 opens about 2.5× likelier than an 8/10 (71% vs 29% head to head). Every page shows "critic X% · room ±Y", which is how far the crowd has moved from the AI. `reset_market` returns hacks to these opening odds.

- `C(q) = b · ln Σ exp(q_i / b)`, `price_i = exp(q_i / b) / Σ exp(q_j / b)`
- Every hack has Yes and No shares. Yes pays 1 coin if it wins; No pays 1 coin if it doesn't. A No share on hack i is one share of every other hack, and since `C(q + x·1) = C(q) + x` it's stored as `q_i −= x`, at cost `x + C(q − x·e_i) − C(q)`.
- `buy(hack_id, spend, side = 'yes')`:
  - Locks the event, its hacks and the buyer's wallet.
  - Binary-searches the number of shares whose cost equals `spend`.
  - In one transaction: checks coins, deducts them, updates `q`, upserts the position (`shares` / `no_shares`) and logs the trade. A log-sum-exp shift keeps large `q` stable. No needs at least two hacks.
- `sell(hack_id, shares, side = 'yes')`: the exact reverse of a buy at the current price. Sells are logged with negative shares and cost.
- `create_event`, `join_event` (makes the 100-coin wallet), `resolve` (creator only: pays 1 coin per Yes share on the winner and per No share on every other hack, then closes the market) and `reset_market`.
- Identity comes from `auth.identities` (written by GitHub), not from the user-editable `user_metadata`.
- RLS: every table is readable by everyone, so boards work signed out. No client can write directly; all writes go through the RPCs above or the server route.
- Realtime publishes `events`, `hacks`, `players`, `positions` and `trades`. Presence and Broadcast run on a `room:<event>` channel.

The client rebuilds price history by replaying launches and trades (`src/lib/lmsr.ts`). It previews all four trades with closed forms (`previewTrade`), which give the same numbers as the server.

## Tests

```bash
node scripts/test-sql.mjs
```

This runs the migration twice in an in-memory Postgres (PGlite) with a stubbed `auth` schema, and checks:
- event creation and slug rules
- the per-market cap and per-market repo uniqueness
- that the LMSR cost equals the spend and the share count matches the closed form
- that the critic's opening odds come from the cooked score, trades price correctly from them, and reset restores them
- that prices sum to 1, and that each market's wallets and prices are kept separate
- that bad trades are rejected and resolution pays only the winners
- Buy No pricing, buy-then-sell round trips on Yes and No, partial sells, overselling, and payouts to No holders of losing hacks
- that a closed market blocks trades and new submissions
- reset, stability with large spends, and the realtime publication
