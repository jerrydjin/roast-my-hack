import type { CSSProperties } from "react";
import type { Hack } from "@/lib/types";

/** The roast without its trailing "Cooked score: X/10" line (the stamp shows that). */
export function roastBody(roast: string) {
  return roast.replace(/\s*cooked score:\s*[\d.]+\s*\/\s*10\.?\s*$/i, "").trim();
}

/** The LLM's tabloid headline, or one made from the repo name for older roasts. */
export function headlineOf(hack: Pick<Hack, "headline" | "repo_name">) {
  if (hack.headline) return hack.headline;
  const name = hack.repo_name.split("/").pop() ?? hack.repo_name;
  return name.replace(/[-_.]+/g, " ");
}

/** Short repo name ("owner/repo" → "repo"). */
export const shortName = (repoName: string) => repoName.split("/").pop() ?? repoName;

/** Red rubber stamp. Size it with font-size on the parent or className. */
export function CookedStamp({
  score,
  className = "",
  style,
}: {
  score: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span className={`stamp ${className}`} style={style} title="Cooked score">
      <span>{score}/10</span>
      <span className="stamp-label">COOKED</span>
    </span>
  );
}

/** Inline version for tables and bylines. */
export function CookedPill({ score }: { score: number }) {
  const hot = score >= 7;
  return (
    <span
      className={`kicker inline-block border-2 px-1 leading-tight ${
        hot ? "border-press bg-press text-white" : "border-press text-press"
      }`}
    >
      {score}/10 cooked
    </span>
  );
}
