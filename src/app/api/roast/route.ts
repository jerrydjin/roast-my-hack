import { NextResponse } from "next/server";
import { supabaseAdmin, supabaseServer, githubIdentity } from "@/lib/supabase/server";
import { canonicalUrl, fetchRepoFacts, parseRepoUrl, RepoError } from "@/lib/github";
import { roastRepo } from "@/lib/llm";

const MAX_SUBMISSIONS = 3;
const err = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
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

  // Same repo again → cached roast, no LLM call, doesn't count against the limit.
  const { data: existing } = await admin.from("hacks").select("*").eq("repo_url", repoUrl).maybeSingle();
  if (existing) return NextResponse.json({ hack: existing, cached: true });

  const { count } = await admin
    .from("hacks")
    .select("id", { count: "exact", head: true })
    .eq("submitted_by", me.login);
  if ((count ?? 0) >= MAX_SUBMISSIONS) return err(`Max ${MAX_SUBMISSIONS} repos per person`, 429);

  let roast: string, cookedScore: number, repoName: string;
  try {
    const facts = await fetchRepoFacts(ref);
    repoName = facts.fullName;
    ({ roast, cookedScore } = await roastRepo(facts));
  } catch (e) {
    if (e instanceof RepoError) return err(e.message, e.status);
    console.error(e);
    return err("The roaster choked. Try again.", 502);
  }

  const { data: hack, error } = await admin
    .from("hacks")
    .insert({
      submitted_by: me.login,
      avatar_url: me.avatarUrl,
      repo_url: repoUrl,
      repo_name: repoName,
      roast,
      cooked_score: cookedScore,
    })
    .select()
    .single();

  if (error) {
    if (error.code === "23505") {
      // Someone submitted the same repo concurrently: return theirs.
      const { data } = await admin.from("hacks").select("*").eq("repo_url", repoUrl).single();
      return NextResponse.json({ hack: data, cached: true });
    }
    if (error.message.includes("submission limit")) return err(`Max ${MAX_SUBMISSIONS} repos per person`, 429);
    console.error(error);
    return err("Couldn't save the roast", 500);
  }
  return NextResponse.json({ hack, cached: false });
}
