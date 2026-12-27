"use client";

import { useMemo, useState } from "react";
import { formatPKR } from "@/lib/convert";

export interface ChartPoint {
  t: number;
  price: number;
}

/** Lightweight responsive SVG line/area chart with hover readout. */
export default function PriceChart({ points, label }: { points: ChartPoint[]; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 260;
  const PAD = { top: 16, right: 12, bottom: 28, left: 12 };

  const { path, area, min, max, coords } = useMemo(() => {
    if (points.length === 0) return { path: "", area: "", min: 0, max: 0, coords: [] as { x: number; y: number }[] };
    const prices = points.map((p) => p.price);
    let lo = Math.min(...prices);
    let hi = Math.max(...prices);
    if (lo === hi) {
      lo *= 0.999;
      hi *= 1.001;
    }
    const span = hi - lo;
    lo -= span * 0.08;
    hi += span * 0.08;
    const innerW = W - PAD.left - PAD.right;
    const innerH = H - PAD.top - PAD.bottom;
    const cs = points.map((p, i) => ({
      x: PAD.left + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW),
      y: PAD.top + (1 - (p.price - lo) / (hi - lo)) * innerH,
    }));
    const line = cs.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const areaPath = `${line} L${cs[cs.length - 1].x.toFixed(1)},${H - PAD.bottom} L${cs[0].x.toFixed(1)},${H - PAD.bottom} Z`;
    return { path: line, area: areaPath, min: Math.min(...prices), max: Math.max(...prices), coords: cs };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points]);

  if (points.length === 0) {
    return <p className="py-10 text-center text-sm text-slate-400">No chart data yet.</p>;
  }

  const up = points[points.length - 1].price >= points[0].price;
  const stroke = up ? "#34d399" : "#f87171";
  const active = hover !== null ? points[hover] : points[points.length - 1];
  const fmtDate = (t: number) =>
    new Date(t).toLocaleDateString("en-PK", { day: "numeric", month: "short" }) +
    " " +
    new Date(t).toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit" });

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-semibold text-slate-100">
          {label}: {formatPKR(active.price)}
        </span>
        <span className="text-slate-400">{fmtDate(active.t)}</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label={`${label} price chart, low ${formatPKR(min)}, high ${formatPKR(max)}`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const x = ((e.clientX - rect.left) / rect.width) * W;
          let best = 0;
          let bestDist = Infinity;
          coords.forEach((c, i) => {
            const d = Math.abs(c.x - x);
            if (d < bestDist) {
              bestDist = d;
              best = i;
            }
          });
          setHover(best);
        }}
      >
        <defs>
          <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.35" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#chartFill)" />
        <path d={path} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinejoin="round" />
        {hover !== null && coords[hover] && (
          <>
            <line
              x1={coords[hover].x}
              x2={coords[hover].x}
              y1={PAD.top}
              y2={H - PAD.bottom}
              stroke="#64748b"
              strokeDasharray="4 4"
            />
            <circle cx={coords[hover].x} cy={coords[hover].y} r="4.5" fill={stroke} stroke="#070b14" strokeWidth="2" />
          </>
        )}
        <text x={PAD.left} y={H - 8} fill="#94a3b8" fontSize="12">
          {new Date(points[0].t).toLocaleDateString("en-PK", { day: "numeric", month: "short" })}
        </text>
        <text x={W - PAD.right} y={H - 8} fill="#94a3b8" fontSize="12" textAnchor="end">
          {new Date(points[points.length - 1].t).toLocaleDateString("en-PK", {
            day: "numeric",
            month: "short",
          })}
        </text>
      </svg>
      <div className="flex justify-between text-xs text-slate-400">
        <span>Low {formatPKR(min)}</span>
        <span>High {formatPKR(max)}</span>
      </div>
    </div>
  );
}
