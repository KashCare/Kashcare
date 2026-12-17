import type { AssessmentResult } from "@kashcare/shared";
import { useEffect, useRef, useState } from "react";

import { formatDate } from "@/lib/format";

const FALLBACK_WIDTH = 560;
const HEIGHT = 180;
const PAD = { top: 16, right: 44, bottom: 26, left: 36 };

type Props = {
  label: string;
  minScore: number;
  maxScore: number;
  /** Oldest first. */
  results: AssessmentResult[];
};

/**
 * Totals over time for one scale. One series, so no legend; the latest total
 * is labelled, every point has a tooltip, and the table beside it carries the
 * exact values. No bands are drawn: the chart shows scores, not judgements.
 */
/** The element's width in CSS pixels, so the chart draws at 1:1 and its text stays a fixed size. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function ScoreChart({ label, minScore, maxScore, results }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const [ref, WIDTH] = useWidth<HTMLDivElement>();
  const times = results.map((r) => new Date(r.administeredAt).getTime());
  const first = Math.min(...times);
  const last = Math.max(...times);
  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (t: number) => (last === first ? PAD.left + plotW / 2 : PAD.left + ((t - first) / (last - first)) * plotW);
  const y = (score: number) => PAD.top + plotH - ((score - minScore) / (maxScore - minScore || 1)) * plotH;
  const points = results.map((r, i) => ({ r, cx: x(times[i]), cy: y(r.totalScore) }));
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.cx.toFixed(1)},${p.cy.toFixed(1)}`).join(" ");
  const mid = Math.round((minScore + maxScore) / 2);
  const latest = points[points.length - 1];
  const shown = active === null ? null : points[active];

  return (
    <div className="relative" ref={ref}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width={WIDTH}
        height={HEIGHT}
        className="block max-w-full overflow-visible"
        role="group"
        aria-label={`${label} totals over time, ${minScore} to ${maxScore}. Exact values are in the table.`}
        onMouseLeave={() => setActive(null)}
      >
        {[minScore, mid, maxScore].map((tick) => (
          <g key={tick} aria-hidden="true">
            <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} className="stroke-border" strokeWidth={1} />
            <text x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted text-[11px] tabular-nums">
              {tick}
            </text>
          </g>
        ))}
        <g aria-hidden="true">
          <text x={PAD.left} y={HEIGHT - 6} className="fill-muted text-[11px]">
            {formatDate(results[0].administeredAt)}
          </text>
          {results.length > 1 && (
            <text x={WIDTH - PAD.right} y={HEIGHT - 6} textAnchor="end" className="fill-muted text-[11px]">
              {formatDate(results[results.length - 1].administeredAt)}
            </text>
          )}
        </g>
        {points.length > 1 && <path d={path} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" aria-hidden="true" />}
        {points.map((p, i) => (
          <g key={p.r.id}>
            <circle cx={p.cx} cy={p.cy} r={4} className="fill-primary stroke-surface" strokeWidth={2} aria-hidden="true" />
            <circle
              cx={p.cx}
              cy={p.cy}
              r={12}
              fill="transparent"
              tabIndex={0}
              role="img"
              aria-label={`${formatDate(p.r.administeredAt)}: ${p.r.totalScore} of ${p.r.maxScore}${p.r.severityBand ? `, ${p.r.severityBand}` : ""}`}
              className="cursor-default outline-none focus-visible:stroke-primary"
              strokeWidth={2}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
            />
          </g>
        ))}
        <text x={latest.cx + 10} y={latest.cy} dy="0.32em" className="fill-foreground text-[12px] font-semibold tabular-nums" aria-hidden="true">
          {latest.r.totalScore}
        </text>
      </svg>
      {shown && (
        <div
          className={`pointer-events-none absolute z-10 -translate-y-full whitespace-nowrap rounded-sm border border-border bg-surface px-2.5 py-1.5 text-xs shadow-md ${
            shown.cx > WIDTH - 90 ? "-translate-x-full" : shown.cx < 90 ? "" : "-translate-x-1/2"
          }`}
          style={{ left: shown.cx, top: shown.cy - 10 }}
          aria-hidden="true"
        >
          <p className="font-semibold text-foreground">{formatDate(shown.r.administeredAt)}</p>
          <p className="tabular-nums text-foreground-2">
            {shown.r.totalScore} of {shown.r.maxScore}
            {shown.r.severityBand ? ` · ${shown.r.severityBand}` : ""}
          </p>
        </div>
      )}
    </div>
  );
}
