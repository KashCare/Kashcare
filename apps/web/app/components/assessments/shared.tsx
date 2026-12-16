'use client';

import { useMemo } from "react";
import { bandFor, hasRiskFlag, scales, scoreResponses, type Band, type ScaleId } from "../../lib/assessments";
import { historySubmissions, formatDate, type Submission } from "../../lib/demo-data";
import { selectSubmissions, useDemoStore } from "../../lib/demo-store";

export type ScoredSubmission = Submission & {
  score: number;
  band: Band;
  risk: boolean;
  previous?: ScoredSubmission;
};

// All submissions (sample history + ones made in this browser), newest first, scored.
export function useScoredSubmissions(): ScoredSubmission[] {
  const stored = useDemoStore(selectSubmissions);
  return useMemo(() => {
    const all = [...stored, ...historySubmissions].sort((a, b) =>
      b.completedOn.localeCompare(a.completedOn) || b.id.localeCompare(a.id),
    );
    const scored: ScoredSubmission[] = all.map((submission) => {
      const scale = scales[submission.scaleId];
      const score = scoreResponses(scale, submission.answers);
      return { ...submission, score, band: bandFor(scale, score), risk: hasRiskFlag(submission.scaleId, submission.answers) };
    });
    // Link each submission to the client's previous attempt on the same scale.
    for (let index = 0; index < scored.length; index += 1) {
      const current = scored[index];
      current.previous = scored.slice(index + 1).find(
        (other) => other.clientId === current.clientId && other.scaleId === current.scaleId,
      );
    }
    return scored;
  }, [stored]);
}

export function BandChip({ band, score, max }: { band: Band; score?: number; max?: number }) {
  return (
    <span className={`ka-band ka-band--${band.tone}`}>
      <i aria-hidden="true" />
      {score !== undefined && <b>{score}{max ? `/${max}` : ""}</b>}
      {band.label}
    </span>
  );
}

export function ChangeIndicator({ current, previous, scaleId }: { current: number; previous?: number; scaleId: ScaleId }) {
  if (previous === undefined) return <span className="ka-change">First attempt</span>;
  const diff = current - previous;
  if (diff === 0) return <span className="ka-change">No change since last attempt</span>;
  const better = scaleId === "rses" ? diff > 0 : diff < 0;
  return (
    <span className={`ka-change ${better ? "is-better" : "is-worse"}`}>
      {diff > 0 ? "▲" : "▼"} {Math.abs(diff)} points since last attempt ({better ? "improved" : "worsened"})
    </span>
  );
}

// Severity band fills come from the design tokens (see design-system.css).
const toneFill = (tone: Band["tone"]) => `var(--kc-sev-${tone}-bg)`;

export function ScoreTrendChart({ points, scaleId }: { points: { date: string; score: number }[]; scaleId: ScaleId }) {
  const scale = scales[scaleId];
  const width = 640;
  const height = 260;
  const pad = { top: 16, right: 120, bottom: 34, left: 36 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const y = (value: number) => pad.top + innerH - (value / scale.maxScore) * innerH;
  const x = (index: number) => pad.left + (points.length === 1 ? innerW / 2 : (index / (points.length - 1)) * innerW);

  if (points.length === 0) {
    return <p className="ka-empty">No {scale.shortName} attempts yet. Send one from Assessments to start tracking.</p>;
  }

  const path = points.map((point, index) => `${index === 0 ? "M" : "L"}${x(index)},${y(point.score)}`).join(" ");

  return (
    <figure className="ka-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${scale.shortName} scores over time`}>
        {scale.bands.map((band) => (
          <g key={band.label}>
            <rect
              x={pad.left}
              width={innerW}
              y={y(band.max + (band.max === scale.maxScore ? 0 : 0.5))}
              height={y(Math.max(band.min - 0.5, 0)) - y(band.max + (band.max === scale.maxScore ? 0 : 0.5))}
              style={{ fill: toneFill(band.tone) }}
            />
            <text x={pad.left + innerW + 8} y={(y(band.max) + y(band.min)) / 2 + 4} className="ka-chart__band-label">
              {band.label}
            </text>
          </g>
        ))}
        {[0, Math.round(scale.maxScore / 2), scale.maxScore].map((tick) => (
          <text key={tick} x={pad.left - 8} y={y(tick) + 4} textAnchor="end" className="ka-chart__tick">{tick}</text>
        ))}
        <path d={path} fill="none" stroke="var(--ease-app-brand)" strokeWidth="2.5" strokeLinejoin="round" />
        {points.map((point, index) => (
          <g key={`${point.date}-${index}`}>
            <circle cx={x(index)} cy={y(point.score)} r="5" fill="#fff" stroke="var(--ease-app-brand)" strokeWidth="2.5">
              <title>{`${formatDate(point.date)}: ${point.score}`}</title>
            </circle>
            <text x={x(index)} y={y(point.score) - 10} textAnchor="middle" className="ka-chart__value">{point.score}</text>
            {(index === 0 || index === points.length - 1 || points.length <= 6) && (
              <text x={x(index)} y={height - 10} textAnchor="middle" className="ka-chart__tick">
                {formatDate(point.date).slice(0, -5)}
              </text>
            )}
          </g>
        ))}
      </svg>
      <figcaption>
        Shaded areas are the {scale.shortName} severity bands. {scale.interpretationNote ?? "Lower scores mean fewer symptoms."}
      </figcaption>
    </figure>
  );
}

export function Disclaimer() {
  return <p className="ka-disclaimer" role="note">Screening scores support clinical judgement; they are not a diagnosis.</p>;
}
