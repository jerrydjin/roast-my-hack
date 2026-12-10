"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { loginOf, signIn, useSession } from "@/lib/useMarket";
import { Avatar } from "./Avatar";

export function Logo({ className = "text-3xl" }: { className?: string }) {
  return (
    <Link href="/" className={`hed flex items-center gap-1.5 hover:text-press ${className}`} title="Cooked">
      <span className="h-2.5 w-2.5 rounded-full bg-press" />
      Cooked
    </Link>
  );
}

export function Nav({ children }: { children?: ReactNode }) {
  const session = useSession();
  const login = loginOf(session);
  return (
    <nav className="paper sticky top-0 z-30 border-b-2 border-ink">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Logo />
        <div className="flex-1" />
        {children}
        {session === undefined ? null : session ? (
          <div className="flex items-center gap-3">
            <Avatar src={session.user.user_metadata.avatar_url} size={30} />
            <span className="hidden text-sm font-semibold sm:inline">@{login}</span>
            <button
              onClick={() => supabaseBrowser().auth.signOut()}
              className="meta hover:text-ink"
            >
              Sign out
            </button>
          </div>
        ) : (
          <button onClick={() => signIn(window.location.pathname)} className="btn-ink px-4 py-1.5 text-sm">
            Sign in with GitHub
          </button>
        )}
      </div>
    </nav>
  );
}
