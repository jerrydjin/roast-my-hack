"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { loginOf, signIn, useSession } from "@/lib/useMarket";
import { Avatar } from "./Avatar";

export function Logo({ className = "text-3xl" }: { className?: string }) {
  return (
    <Link href="/" className={`font-blackletter leading-none ${className}`} title="Roast My Hack">
      The Daily Roast
    </Link>
  );
}

export function Nav({ children }: { children?: ReactNode }) {
  const session = useSession();
  const login = loginOf(session);
  return (
    <nav className="paper sticky top-0 z-30 border-b-[6px] border-double border-ink">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Logo />
        <span className="kicker hidden text-muted md:inline">Roast My Hack · all the code that&apos;s fit to mock</span>
        <div className="flex-1" />
        {children}
        {session === undefined ? null : session ? (
          <div className="flex items-center gap-3">
            <Avatar src={session.user.user_metadata.avatar_url} size={30} />
            <span className="kicker hidden sm:inline">@{login}</span>
            <button
              onClick={() => supabaseBrowser().auth.signOut()}
              className="kicker text-muted underline-offset-4 hover:text-press hover:underline"
            >
              Sign out
            </button>
          </div>
        ) : (
          <button onClick={() => signIn(window.location.pathname)} className="btn-ink px-4 py-2 text-sm">
            Sign in with GitHub
          </button>
        )}
      </div>
    </nav>
  );
}
