# 🔥 Roast My Hack

A live hackathon app: sign in with GitHub, paste your repo, and an LLM roasts it. Then everyone trades on who wins in an LMSR prediction market, shown live on a big-screen board.

- `/`: sign in, submit a repo (max 3 each), see your roast, coins, net worth and positions
- `/board`: live roast cards sorted by win %, with sparklines, Buy 10/25/50 buttons, 👑 Market Favourite, 🔥 Most Cooked, the top 5 richest players and a QR code

Stack: Next.js 16 (App Router, TypeScript, Tailwind), Supabase (GitHub OAuth, Postgres, Realtime) and any OpenAI-compatible LLM. All market logic lives in Postgres.

## Setup

### 1. Supabase project + GitHub OAuth

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard) and create a new project. Note the project ref (`<ref>.supabase.co`).
2. On GitHub, open **Settings → Developer settings → OAuth Apps → New OAuth App**:
   - Homepage URL: `http://localhost:3000` (change it to the Vercel URL after deploying)
   - Authorization callback URL: `https://<ref>.supabase.co/auth/v1/callback`
   - Copy the **Client ID**, then generate and copy a **Client secret**.
3. In Supabase, open **Authentication → Sign In / Providers → GitHub**, turn it on, paste the Client ID and secret, and save.
4. In Supabase, open **Authentication → URL Configuration**:
   - Site URL: `http://localhost:3000` (later, the Vercel URL)
   - Redirect URLs: `http://localhost:3000/**` and `https://<your-app>.vercel.app/**`
5. In Supabase, open **SQL Editor** and run [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql). It's safe to run more than once.
6. In Supabase, open **Project Settings → API keys** and copy the URL, the anon key and the service_role key.

### 2. Environment variables

Copy `.env.example` to `.env.local` and fill it in:

| Variable | Where | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | browser + server | `https://<ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser + server | anon / publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | inserts roasts (clients can't write `hacks`) |
| `LLM_API_KEY` | server only | any OpenAI-compatible API |
| `LLM_BASE_URL` | server only | e.g. `https://api.openai.com/v1` |
| `LLM_MODEL` | server only | e.g. `gpt-4o-mini` |
| `GITHUB_TOKEN` | server only, optional | no scopes needed; lifts GitHub's 60 req/hr unauthenticated limit, which shared Vercel IPs hit fast |

### 3. Run

```bash
npm install
npm run dev
```

### 4. Deploy to Vercel

```bash
vercel
```

Add the same env vars in Vercel (Project → Settings → Environment Variables), then `vercel --prod`. Then put the production URL into the GitHub OAuth app's Homepage URL, Supabase's Site URL, and Supabase's Redirect URLs.

## How it works

**Roasts** (`src/app/api/roast/route.ts`): the route parses the URL and returns the cached row if that repo was already roasted, with no LLM call. Otherwise it checks the 3-per-user cap, fetches the README (first 1500 chars), up to 40 top-level files, the last 10 commit messages, the languages and `created_at` from the GitHub API, asks the LLM for a roast under 60 words ending in `Cooked score: X/10`, and inserts the result with the service role key. A trigger enforces the cap in the database too.

**Market** (`supabase/migrations/0001_init.sql`): LMSR with b = 100 across all hacks.

- `C(q) = b · ln Σ exp(q_i / b)`, `price_i = exp(q_i / b) / Σ exp(q_j / b)`
- `buy(hack_id, spend)` is a `security definer` RPC. It locks every hack row (prices depend on all of them) and the player row, binary-searches the shares where `C(q + x·e_i) − C(q) = spend`, checks coins, then in one transaction deducts coins, updates `hacks.q`, upserts `positions` and inserts a `trades` row. It uses a log-sum-exp shift so large `q` stays stable.
- New hacks enter at `q = 0`, and prices renormalise automatically.
- Identity comes from `auth.identities` (written by GitHub), not from the user-editable `user_metadata`.
- RLS: every table is readable by everyone, so the board works signed out. No client can write directly: rows change only through `buy()`, `ensure_player()` or the server route.
- Realtime is enabled on `hacks`, `trades`, `players` and `positions`.

The board rebuilds each hack's price history by replaying launches and trades (`src/lib/lmsr.ts`), and values positions at the current win probability.

## Tests

```bash
node scripts/test-sql.mjs
```

This runs the migration in an in-memory Postgres (PGlite) with a stubbed `auth` schema. It checks the submission cap, that the LMSR cost equals the spend, the closed-form share count, that prices sum to 1, position and trade bookkeeping, rejected trades not charging, renormalisation when a hack is added, large-spend stability, and the realtime publication.
