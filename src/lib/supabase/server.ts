import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type User } from "@supabase/supabase-js";
import { cookies } from "next/headers";

/** Supabase client acting as the signed-in user (reads/writes auth cookies). */
export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => store.getAll(),
        setAll: (list) => {
          for (const { name, value, options } of list) store.set(name, value, options);
        },
      },
    },
  );
}

/** Service-role client. Bypasses RLS: server-only, never send to the browser. */
export function supabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/** GitHub login + avatar from the provider identity (not user-editable metadata). */
export function githubIdentity(user: User) {
  const id = user.identities?.find((i) => i.provider === "github");
  const data = (id?.identity_data ?? {}) as Record<string, string | undefined>;
  const login = data.user_name;
  if (!login) return null;
  return { login, avatarUrl: data.avatar_url ?? null };
}
