"use client";
import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "./supabase/client";
import type { Hack, Player, Position, Trade } from "./types";

export type Market = {
  hacks: Hack[];
  trades: Trade[];
  players: Player[];
  positions: Position[];
  loaded: boolean;
};

const empty: Market = { hacks: [], trades: [], players: [], positions: [], loaded: false };

/** All market data, kept live with Supabase Realtime (refetch on any change). */
export function useMarket(): Market {
  const [market, setMarket] = useState<Market>(empty);

  useEffect(() => {
    const supabase = supabaseBrowser();
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const fetchAll = async () => {
      const [h, t, p, pos] = await Promise.all([
        supabase.from("hacks").select("*").order("created_at"),
        supabase.from("trades").select("*").order("created_at").limit(5000),
        supabase.from("players").select("*"),
        supabase.from("positions").select("*"),
      ]);
      if (!live) return;
      setMarket({
        hacks: h.data ?? [],
        trades: t.data ?? [],
        players: p.data ?? [],
        positions: pos.data ?? [],
        loaded: true,
      });
    };
    // Bursts of trades collapse into one refetch.
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(fetchAll, 150);
    };

    fetchAll();
    const channel = supabase
      .channel("market")
      .on("postgres_changes", { event: "*", schema: "public", table: "hacks" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "trades" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "players" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "positions" }, schedule)
      .subscribe();

    return () => {
      live = false;
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, []);

  return market;
}

export function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    const supabase = supabaseBrowser();
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return session;
}

export async function buy(hackId: string, spend: number) {
  const { data, error } = await supabaseBrowser().rpc("buy", { hack_id: hackId, spend });
  if (error) throw new Error(error.message);
  return data?.[0] as { shares: number; cost: number; coins: number; price: number };
}

export function signIn(next = "/") {
  supabaseBrowser().auth.signInWithOAuth({
    provider: "github",
    options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
}
