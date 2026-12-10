import { NextResponse } from "next/server";
import { supabaseAdmin, supabaseServer, githubIdentity } from "@/lib/supabase/server";
import { canonicalUrl, fetchRepoFacts, parseRepoUrl, RepoError } from "@/lib/github";
import { roastRepo } from "@/lib/llm";

const err = (error: string, status: number) => NextResponse.json({ error }, { status });

// Fetching the repo and roasting it takes ~5-15s; give the platform room.
export const maxDuration = 60;

const REQUIRED_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "LLM_API_KEY",
  "LLM_MODEL",
] as const;

/** Always answer in JSON, so the client can show a real message instead of a parse error. */
export async function POST(req: Request) {
  const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`/api/roast: missing env vars ${missing.join(", ")}`);
    return err(`Server isn't configured: missing ${missing.join(", ")}`, 500);
  }
  try {
    return await roast(req);
  } catch (e) {
    console.error(e);
    return err("Something broke on our end. Try again.", 500);
  }
}

async function roast(req: Request) {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const me = user && githubIdentity(user);
  if (!me) return err("Sign in with GitHub first", 401);

  const body = await req.json().catch(() => ({}));
  const ref = parseRepoUrl(String(body.repoUrl ?? ""));
  if (!ref) return err("That doesn't look like a GitHub repo URL", 400);
  const repoUrl = canonicalUrl(ref);

  const admin = supabaseAdmin();
  const { data: event } = await admin.from("events").select("*").eq("id", String(body.eventId ?? "")).maybeSingle();
  if (!event) return err("Market not found", 404);
  if (event.resolved_at) return err("This market is closed", 409);
  const max: number = event.max_hacks_per_user;

  // Same repo again in this market → cached roast, no LLM call, doesn't count against the limit.
  const { data: existing } = await admin
    .from("hacks")
    .select("*")
    .eq("event_id", event.id)
    .eq("repo_url", repoUrl)
    .maybeSingle();
  if (existing) return NextResponse.json({ hack: existing, cached: true });

  const { count } = await admin
    .from("hacks")
    .select("id", { count: "exact", head: true })
    .eq("event_id", event.id)
    .eq("submitted_by", me.login);
  if ((count ?? 0) >= max) return err(`Max ${max} repos per person`, 429);

  let roast: string, cookedScore: number, repoName: string, headline: string | null;
  try {
    // Roasted in another market already? Reuse it: no GitHub or LLM calls.
    const { data: elsewhere } = await admin
      .from("hacks")
      .select("*")
      .eq("repo_url", repoUrl)
      .limit(1)
      .maybeSingle();
    if (elsewhere) {
      ({ repo_name: repoName, roast, cooked_score: cookedScore } = elsewhere);
      headline = elsewhere.headline ?? null;
    } else {
      const facts = await fetchRepoFacts(ref);
      repoName = facts.fullName;
      ({ roast, cookedScore, headline } = await roastRepo(facts));
    }
  } catch (e) {
    if (e instanceof RepoError) return err(e.message, e.status);
    console.error(e);
    return err("The roaster choked. Try again.", 502);
  }

  const row = {
    event_id: event.id,
    submitted_by: me.login,
    avatar_url: me.avatarUrl,
    repo_url: repoUrl,
    repo_name: repoName,
    roast,
    cooked_score: cookedScore,
  };
  let { data: hack, error } = await admin
    .from("hacks")
    .insert({ ...row, headline })
    .select()
    .single();
  // Database not migrated yet (no headline column): save the roast without it.
  if (error?.code === "PGRST204" && error.message.includes("headline")) {
    ({ data: hack, error } = await admin.from("hacks").insert(row).select().single());
  }

  if (error) {
    if (error.code === "23505") {
      // Someone submitted the same repo concurrently: return theirs.
      const { data } = await admin
        .from("hacks")
        .select("*")
        .eq("event_id", event.id)
        .eq("repo_url", repoUrl)
        .single();
      return NextResponse.json({ hack: data, cached: true });
    }
    if (error.message.includes("submission limit")) return err(`Max ${max} repos per person`, 429);
    if (error.message.includes("market is closed")) return err("This market is closed", 409);
    console.error(error);
    return err("Couldn't save the roast", 500);
  }
  return NextResponse.json({ hack, cached: false });
}
