import type { Hack } from "@/lib/types";
import type { ReactNode } from "react";

export function cookedColor(score: number) {
  if (score >= 8) return "bg-red-600 text-white";
  if (score >= 5) return "bg-orange-500 text-black";
  return "bg-emerald-500 text-black";
}

export function RoastCard({
  hack,
  badge,
  aside,
  footer,
  big = false,
}: {
  hack: Hack;
  badge?: ReactNode;
  aside?: ReactNode;
  footer?: ReactNode;
  big?: boolean;
}) {
  return (
    <article className="relative rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 shadow-xl">
      {badge && <div className="absolute -top-3 left-4 flex gap-2">{badge}</div>}
      <header className="flex items-center gap-3">
        {hack.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={hack.avatar_url} alt="" className="h-10 w-10 rounded-full ring-2 ring-zinc-700" />
        ) : (
          <div className="h-10 w-10 rounded-full bg-zinc-700" />
        )}
        <div className="min-w-0 flex-1">
          <a
            href={hack.repo_url}
            target="_blank"
            rel="noreferrer"
            className={`block truncate font-bold hover:underline ${big ? "text-xl" : "text-lg"}`}
          >
            {hack.repo_name}
          </a>
          <p className="text-sm text-zinc-400">@{hack.submitted_by}</p>
        </div>
        {aside}
        <div
          className={`shrink-0 rounded-xl px-3 py-1 text-center font-black ${cookedColor(hack.cooked_score)}`}
          title="Cooked score"
        >
          <div className={big ? "text-2xl" : "text-xl"}>{hack.cooked_score}</div>
          <div className="text-[10px] uppercase tracking-wider">cooked</div>
        </div>
      </header>
      <p className={`mt-4 whitespace-pre-line leading-relaxed text-zinc-200 ${big ? "text-lg" : ""}`}>
        {hack.roast}
      </p>
      {footer && <div className="mt-4">{footer}</div>}
    </article>
  );
}
