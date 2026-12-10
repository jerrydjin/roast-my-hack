"use client";
import { useEffect, useMemo, useState } from "react";

// Print palette: ink, press red, then muted inks that survive a cheap press.
export const SERIES_COLORS = ["#141210", "#e1251b", "#2f5d8a", "#b7791f", "#6b4c9a", "#7a7468"];

type Point = { t: number; p: number };

/** Multi-outcome step chart, 0–100% axis, styled like a newspaper market graphic. */
export function PriceChart({
  series,
  labels,
  height = 260,
}: {
  series: { id: string; points: Point[] }[];
  labels: Map<string, string>;
  height?: number;
}) {
  const W = 800;
  const H = height;
  const pad = { l: 8, r: 44, t: 12, b: 22 };

  // The x-axis runs to "now", refreshed every few seconds so lines extend live.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  const { t0, t1 } = useMemo(() => {
    const ts = series.flatMap((s) => s.points.map((p) => p.t));
    const end = Math.max(now, ...ts);
    const lo = ts.length ? Math.min(...ts) : end - 60_000;
    return { t0: lo, t1: Math.max(end, lo + 60_000) };
  }, [series, now]);

  const x = (t: number) => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
  const y = (p: number) => pad.t + (1 - p) * (H - pad.t - pad.b);

  const path = (pts: Point[]) => {
    if (!pts.length) return "";
    let d = `M${x(pts[0].t)},${y(pts[0].p)}`;
    for (let i = 1; i < pts.length; i++) d += ` H${x(pts[i].t)} V${y(pts[i].p)}`;
    return d + ` H${x(t1)}`;
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {series.map((s, i) => (
          <span key={s.id} className="flex items-center gap-1.5 font-semibold">
            <span className="h-1 w-4" style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }} />
            <span className="max-w-[14rem] truncate">{labels.get(s.id)}</span>
            <span className="font-display tabular-nums">
              {Math.round((s.points.at(-1)?.p ?? 0) * 100)}%
            </span>
          </span>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height }} preserveAspectRatio="none">
        {[0, 0.25, 0.5, 0.75, 1].map((g) => (
          <g key={g}>
            <line x1={pad.l} x2={W - pad.r} y1={y(g)} y2={y(g)} stroke="#14121026" strokeDasharray="2 4" />
            <text x={W - pad.r + 6} y={y(g) + 4} fontSize="11" fill="#6b6457">
              {g * 100}%
            </text>
          </g>
        ))}
        {series.map((s, i) => (
          <path
            key={s.id}
            d={path(s.points)}
            fill="none"
            stroke={SERIES_COLORS[i % SERIES_COLORS.length]}
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
        ))}
        {series.map((s, i) => {
          const last = s.points.at(-1);
          return last ? (
            <circle
              key={s.id}
              cx={x(t1)}
              cy={y(last.p)}
              r={5}
              stroke="#efe9dc"
              strokeWidth={2}
              fill={SERIES_COLORS[i % SERIES_COLORS.length]}
            />
          ) : null;
        })}
      </svg>
    </div>
  );
}
