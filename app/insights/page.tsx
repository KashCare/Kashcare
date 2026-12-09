"use client";

import { useMemo, useState } from "react";
import WorkspaceShell from "../components/workspace/workspace-shell";
import { BandChip, useScoredSubmissions } from "../components/assessments/shared";
import { Badge, Card, PageHeader, Segmented, StatCard } from "../components/ui";
import { ColumnChart } from "../components/ui/column-chart";
import { higherIsBetter, scales, type ScaleId } from "../lib/assessments";
import { DEMO_TODAY, clientById, rupees, sampleClients } from "../lib/demo-data";
import { addDays, fmt, useSessions, weekStartOf } from "../lib/practice";

type Range = "3 months" | "6 months";

// Illustrative history for the demo practice (sample data, not real activity).
const weeklySessions = [8, 9, 7, 10, 9, 11, 10, 12, 11, 10, 12, 13, 11, 12, 14, 12, 13, 15, 12, 14, 13, 15, 14, 9];
const monthlyRevenue = [
  { month: "2026-07-01", value: 38400 },
  { month: "2026-08-01", value: 45600 },
  { month: "2026-09-01", value: 52800 },
  { month: "2026-10-01", value: 49200 },
  { month: "2026-11-01", value: 61800 },
  { month: "2026-12-01", value: 21900 },
];

const compactRupees = (value: number) => (value >= 1000 ? `₹${Math.round(value / 1000)}K` : `₹${value}`);

export default function InsightsPage() {
  const [range, setRange] = useState<Range>("3 months");
  const sessions = useSessions();
  const submissions = useScoredSubmissions();
  const weeks = range === "3 months" ? 12 : 24;
  const currentWeek = weekStartOf(DEMO_TODAY);

  const weekly = weeklySessions.slice(-weeks).map((value, index, list) => {
    const start = addDays(currentWeek, (index - (list.length - 1)) * 7);
    const isCurrent = index === list.length - 1;
    return { label: fmt(start, { day: "numeric", month: "short" }), value, detail: isCurrent ? "week so far" : undefined };
  });
  const revenue = monthlyRevenue.slice(range === "3 months" ? -3 : -6).map((item, index, list) => ({
    label: fmt(item.month, { month: "short" }),
    value: item.value,
    detail: index === list.length - 1 ? "month to date" : undefined,
  }));

  const outcomes = useMemo(() => {
    const rows: { clientId: string; scaleId: ScaleId; first: (typeof submissions)[number]; latest: (typeof submissions)[number]; attempts: number }[] = [];
    for (const client of sampleClients) {
      for (const scaleId of Object.keys(scales) as ScaleId[]) {
        const series = submissions.filter((item) => item.clientId === client.id && item.scaleId === scaleId);
        if (series.length < 2) continue;
        rows.push({ clientId: client.id, scaleId, latest: series[0], first: series[series.length - 1], attempts: series.length });
      }
    }
    return rows;
  }, [submissions]);

  const improved = outcomes.filter((row) => {
    const diff = row.latest.score - row.first.score;
    return higherIsBetter(row.scaleId) ? diff > 0 : diff < 0;
  }).length;

  const past = sessions.filter((session) => session.date < DEMO_TODAY && session.status !== "scheduled");
  const attendance = past.length ? Math.round((past.filter((session) => session.status === "completed").length / past.length) * 100) : 0;
  const weeklyAvg = Math.round((weekly.slice(0, -1).reduce((sum, item) => sum + item.value, 0) / Math.max(1, weekly.length - 1)) * 10) / 10;
  const revenueTotal = revenue.reduce((sum, item) => sum + item.value, 0);

  return (
    <WorkspaceShell active="insights">
      <div className="ka-container">
        <PageHeader
          eyebrow="Business"
          title="Practice insights"
          description="How your practice and your clients are doing. Charts use sample history for this demo practice."
          actions={<Segmented label="Time range" options={["3 months", "6 months"] as Range[]} value={range} onChange={setRange} />}
        />

        <div className="ka-stats">
          <StatCard label="Active clients" value={sampleClients.length} icon="clients" hint="In care this month" href="/clients" />
          <StatCard label="Sessions a week" value={weeklyAvg} icon="calendar" hint={`Average, last ${range}`} />
          <StatCard label="Attendance" value={`${attendance}%`} icon="check" hint={`${past.length} recent sessions`} />
          <StatCard
            label="Clients improving"
            value={`${improved} of ${outcomes.length}`}
            icon="chart"
            hint="Measures with 2+ attempts"
            delta={outcomes.length ? `${Math.round((improved / outcomes.length) * 100)}%` : undefined}
            deltaTone="positive"
          />
        </div>

        <div className="ka-grid-2">
          <Card title="Sessions per week" description={`Last ${weeks} weeks · current week is partial`} padded>
            <ColumnChart data={weekly} label={`Sessions per week, last ${weeks} weeks`} format={(value) => `${value} session${value === 1 ? "" : "s"}`} compact={(value) => String(value)} />
          </Card>
          <Card title="Revenue by month" description={`${rupees(revenueTotal)} over ${range} · current month to date`} padded>
            <ColumnChart data={revenue} label={`Revenue by month, last ${range}`} format={rupees} compact={compactRupees} />
          </Card>
        </div>

        <Card title="Outcomes by client" description="First and latest score on each measure. Scores support, never replace, clinical judgement.">
          <div className="ka-table-wrap">
            <table className="ka-dtable">
              <caption className="sr-only">Outcomes by client</caption>
              <thead>
                <tr>
                  <th scope="col">Client</th>
                  <th scope="col">Measure</th>
                  <th scope="col" className="is-hide-sm">First</th>
                  <th scope="col">Latest</th>
                  <th scope="col" className="is-num">Change</th>
                </tr>
              </thead>
              <tbody>
                {outcomes.map((row) => {
                  const diff = row.latest.score - row.first.score;
                  const better = higherIsBetter(row.scaleId) ? diff > 0 : diff < 0;
                  return (
                    <tr key={row.clientId + row.scaleId}>
                      <td><strong className="ka-nowrap">{clientById(row.clientId)?.name}</strong></td>
                      <td>{scales[row.scaleId].shortName} <small className="ka-row-sub">{row.attempts} attempts</small></td>
                      <td className="is-hide-sm"><BandChip band={row.first.band} score={row.first.score} /></td>
                      <td><BandChip band={row.latest.band} score={row.latest.score} /></td>
                      <td className="is-num">
                        <Badge tone={diff === 0 ? "neutral" : better ? "success" : "warning"}>
                          {diff === 0 ? "No change" : `${diff > 0 ? "+" : "−"}${Math.abs(diff)} · ${better ? "improved" : "worse"}`}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </WorkspaceShell>
  );
}
