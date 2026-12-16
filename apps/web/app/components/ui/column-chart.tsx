'use client';

// Single-series column chart. One hue (--kc-chart-1), so no legend: the card
// title names the series. Each column is focusable and shows its value on
// hover/focus; the latest and the highest column carry direct labels, and a
// table view keeps every value reachable without hovering.
import { useId, useState } from "react";

export type ColumnDatum = { label: string; value: number; detail?: string };

const niceMax = (max: number) => {
  if (max <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(max));
  const steps = [1, 2, 2.5, 5, 10];
  const step = steps.find((candidate) => candidate * pow >= max / 4) ?? 10;
  return Math.ceil(max / (step * pow)) * step * pow;
};

export function ColumnChart({
  data,
  format = (value) => value.toLocaleString("en-IN"),
  compact = format,
  label,
  height = 200,
}: {
  data: ColumnDatum[];
  format?: (value: number) => string;
  compact?: (value: number) => string;
  label: string;
  height?: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const tableId = useId();
  const top = niceMax(Math.max(...data.map((item) => item.value)));
  const ticks = [0, top / 2, top];
  const maxIndex = data.reduce((best, item, index) => (item.value > data[best].value ? index : best), 0);
  const labelled = new Set([maxIndex, data.length - 1]);

  return (
    <figure className="ka-colchart" aria-label={label}>
      <div className="ka-colchart__plot" style={{ height }}>
        <div className="ka-colchart__ticks" aria-hidden="true">
          {ticks.slice().reverse().map((tick) => (
            <span key={tick}>{compact(tick)}</span>
          ))}
        </div>
        <div className="ka-colchart__area">
          {ticks.map((tick) => (
            <i key={tick} className="ka-colchart__grid" style={{ bottom: `${(tick / top) * 100}%` }} aria-hidden="true" />
          ))}
          <ol className="ka-colchart__bars">
            {data.map((item, index) => (
              <li key={item.label}>
                <button
                  type="button"
                  className={`ka-colchart__hit${active === index ? " is-active" : ""}`}
                  aria-label={`${item.label}: ${format(item.value)}${item.detail ? `, ${item.detail}` : ""}`}
                  onPointerEnter={() => setActive(index)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(null)}
                >
                  <span className="ka-colchart__bar" style={{ height: `${(item.value / top) * 100}%` }}>
                    {labelled.has(index) && active === null && <em>{compact(item.value)}</em>}
                  </span>
                  {active === index && (
                    <span className="ka-colchart__tip" role="presentation">
                      <strong>{format(item.value)}</strong>
                      <span>{item.label}{item.detail ? ` · ${item.detail}` : ""}</span>
                    </span>
                  )}
                </button>
                <span className="ka-colchart__x" aria-hidden="true">{item.label}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <details className="ka-colchart__table">
        <summary>Show as table</summary>
        <table className="ka-dtable" id={tableId}>
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr><th scope="col">Period</th><th scope="col" className="is-num">Value</th></tr>
          </thead>
          <tbody>
            {data.map((item) => (
              <tr key={item.label}><td>{item.label}</td><td className="is-num ka-num">{format(item.value)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
