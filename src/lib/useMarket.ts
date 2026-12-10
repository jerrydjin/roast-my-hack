"use client";
import { useEffect, useRef, useState } from "react";
import type { RealtimeChannel, Session } from "@supabase/supabase-js";
import { supabaseBrowser } from "./supabase/client";
import type { Hack, MarketEvent, Player, Position, Side, Trade } from "./types";

export type Market = {
  event: MarketEvent | null;
  hacks: Hack[];
  trades: Trade[];
  players: Player[];
  positions: Position[];
  status: "loading" | "ready" | "missing";
};

const empty: Market = { event: null, hacks: [], trades: [], players: [], positions: [], status: "loading" };

/** One event's market, kept live with Supabase Realtime (debounced refetch on any change). */
export function useMarket(slug: string): Market {
  const [market, setMarket] = useState<Market>(empty);

  useEffect(() => {
    const supabase = supabaseBrowser();
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let channel: RealtimeChannel | undefined;
    let onRefresh: (() => void) | undefined;

    (async () => {
      const { data: event } = await supabase.from("events").select("*").eq("slug", slug).maybeSingle();
      if (!live) return;
      if (!event) return setMarket({ ...empty, status: "missing" });

      const fetchAll = async () => {
        const [e, h, t, p, pos] = await Promise.all([
          supabase.from("events").select("*").eq("id", event.id).single(),
          supabase.from("hacks").select("*").eq("event_id", event.id).order("created_at"),
          supabase.from("trades").select("*").eq("event_id", event.id).order("created_at").limit(5000),
          supabase.from("players").select("*").eq("event_id", event.id),
          supabase.from("positions").select("*").eq("event_id", event.id),
        ]);
        if (!live) return;
        setMarket({
          event: e.data ?? event,
          hacks: h.data ?? [],
          trades: t.data ?? [],
          players: p.data ?? [],
          positions: pos.data ?? [],
          status: "ready",
        });
      };
      const schedule = () => {
        clearTimeout(timer);
        timer = setTimeout(fetchAll, 120);
      };

      await fetchAll();
      // Your own trades refresh at once; Realtime covers everyone else's (and can lag).
      onRefresh = schedule;
      window.addEventListener(REFRESH, onRefresh);
      const filter = `event_id=eq.${event.id}`;
      channel = supabase
        .channel(`market:${event.id}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "events", filter: `id=eq.${event.id}` }, schedule)
        .on("postgres_changes", { event: "*", schema: "public", table: "hacks", filter }, schedule)
        .on("postgres_changes", { event: "*", schema: "public", table: "trades", filter }, schedule)
        .on("postgres_changes", { event: "*", schema: "public", table: "players", filter }, schedule)
        .on("postgres_changes", { event: "*", schema: "public", table: "positions", filter }, schedule)
        .subscribe();
    })();

    return () => {
      live = false;
      clearTimeout(timer);
      if (onRefresh) window.removeEventListener(REFRESH, onRefresh);
      if (channel) supabase.removeChannel(channel);
    };
  }, [slug]);

  return market;
}

export type EventSummary = MarketEvent & { hacks: Hack[]; volume: number; traders: number };

/** All events with their outcomes and volume, live. */
export function useEvents() {
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  useEffect(() => {
    const supabase = supabaseBrowser();
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fetchAll = async () => {
      const [e, h, t, p] = await Promise.all([
        supabase.from("events").select("*").order("created_at", { ascending: false }),
        supabase.from("hacks").select("*"),
        supabase.from("trades").select("event_id, cost").limit(20000),
        supabase.from("players").select("event_id"),
      ]);
      if (!live) return;
      const hacks = (h.data ?? []) as Hack[];
      setEvents(
        ((e.data ?? []) as MarketEvent[]).map((ev) => ({
          ...ev,
          hacks: hacks.filter((x) => x.event_id === ev.id),
          volume: (t.data ?? []).filter((x) => x.event_id === ev.id).reduce((s, x) => s + Number(x.cost), 0),
          traders: (p.data ?? []).filter((x) => x.event_id === ev.id).length,
        })),
      );
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(fetchAll, 250);
    };
    fetchAll();
    const channel = supabase
      .channel("events-index")
      .on("postgres_changes", { event: "*", schema: "public", table: "events" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "hacks" }, schedule)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "trades" }, schedule)
      .subscribe();
    return () => {
      live = false;
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, []);
  return events;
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

export const loginOf = (session: Session | null | undefined): string | undefined =>
  session?.user.user_metadata.user_name;

export type Reaction = { id: string; emoji: string; from?: string };

/**
 * Realtime Presence (who's here) + Broadcast (emoji reactions) for one event.
 * Returns the live viewer count, recent reactions and a sender.
 */
export function useRoom(eventId: string | undefined, login: string | undefined, role: "board" | "trader") {
  const [online, setOnline] = useState(0);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!eventId) return;
    const supabase = supabaseBrowser();
    const key = `${login ?? "anon"}:${Math.random().toString(36).slice(2, 8)}`;
    const push = (r: Reaction) => {
      setReactions((list) => [...list.slice(-30), r]);
      setTimeout(() => setReactions((list) => list.filter((x) => x.id !== r.id)), 4000);
    };
    const channel = supabase.channel(`room:${eventId}`, {
      config: { presence: { key }, broadcast: { self: true } },
    });
    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState<{ role: string }>();
        setOnline(Object.values(state).filter((metas) => metas.some((m) => m.role !== "board")).length);
      })
      .on("broadcast", { event: "react" }, ({ payload }) =>
        push({ id: Math.random().toString(36).slice(2), emoji: payload.emoji, from: payload.from }),
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") channel.track({ role, login: login ?? null });
      });
    channelRef.current = channel;
    return () => {
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [eventId, login, role]);

  const react = (emoji: string) =>
    channelRef.current?.send({ type: "broadcast", event: "react", payload: { emoji, from: login } });

  return { online, reactions, react };
}

const REFRESH = "market:refresh";

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabaseBrowser().rpc(fn, args);
  if (error) throw new Error(error.message);
  window.dispatchEvent(new Event(REFRESH));
  return data as T;
}

export const buy = (hackId: string, spend: number, side: Side = "yes") =>
  rpc<{ shares: number; cost: number; coins: number; price: number }[]>("buy", { hack_id: hackId, spend, side }).then(
    (rows) => rows[0],
  );
export const sell = (hackId: string, shares: number, side: Side = "yes") =>
  rpc<{ sold: number; proceeds: number; coins: number; price: number }[]>("sell", {
    hack_id: hackId,
    shares,
    side,
  }).then((rows) => rows[0]);
export const resolveMarket = (hackId: string) => rpc("resolve", { hack_id: hackId });
export const resetMarket = (eventId: string) => rpc("reset_market", { event_id: eventId });
export const joinEvent = (eventId: string) => rpc("join_event", { event_id: eventId });
export const createEvent = (name: string, slug: string) =>
  rpc<MarketEvent>("create_event", { name, slug });

export function signIn(next = "/") {
  supabaseBrowser().auth.signInWithOAuth({
    provider: "github",
    options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
}
