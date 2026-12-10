import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next");
  const dest = next?.startsWith("/") && !next.startsWith("//") ? next : "/";

  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // Create the player row (100 coins) on first sign-in.
      await supabase.rpc("ensure_player");
      return NextResponse.redirect(`${origin}${dest}`);
    }
    console.error(error);
  }
  return NextResponse.redirect(`${origin}/?auth_error=1`);
}
