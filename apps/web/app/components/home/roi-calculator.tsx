"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Icon } from "./icons";

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const PRO_MONTHLY_INR = 999;

export default function RoiCalculator() {
  const sessionsId = useId();
  const feeId = useId();
  const adminId = useId();

  const [sessionsPerWeek, setSessionsPerWeek] = useState(18);
  const [feeInr, setFeeInr] = useState(1500);
  const [adminMinutes, setAdminMinutes] = useState(18);

  const monthlySessions = Math.round(sessionsPerWeek * 4.3);
  const hoursSaved = Math.round(((monthlySessions * adminMinutes * 0.65) / 60) * 10) / 10;
  const recoveredSessions = Math.max(1, Math.round(monthlySessions * 0.035));
  const recoveredRevenue = recoveredSessions * feeInr;
  const capacitySessions = Math.max(1, Math.floor(hoursSaved * 0.25));
  const capacityRevenue = capacitySessions * feeInr;
  const totalMonthlyValue = recoveredRevenue + capacityRevenue;
  const roiMultiple = Math.max(1, Math.round(totalMonthlyValue / PRO_MONTHLY_INR));

  return (
    <div className="kc-roi" aria-label="Practice ROI calculator">
      <div className="kc-roi__controls">
        <div className="kc-roi__field">
          <div className="kc-roi__label-row">
            <label htmlFor={sessionsId}>Sessions per week</label>
            <span className="kc-roi__val">{sessionsPerWeek} / week</span>
          </div>
          <input
            id={sessionsId}
            className="kc-roi__range"
            type="range"
            min={5}
            max={45}
            step={1}
            value={sessionsPerWeek}
            onChange={(e) => setSessionsPerWeek(Number(e.target.value))}
          />
          <div className="kc-roi__ticks" aria-hidden="true">
            <span>5</span>
            <span>25</span>
            <span>45</span>
          </div>
        </div>

        <div className="kc-roi__field">
          <div className="kc-roi__label-row">
            <label htmlFor={feeId}>Average fee per session</label>
            <span className="kc-roi__val">{inr.format(feeInr)}</span>
          </div>
          <input
            id={feeId}
            className="kc-roi__range"
            type="range"
            min={500}
            max={4000}
            step={100}
            value={feeInr}
            onChange={(e) => setFeeInr(Number(e.target.value))}
          />
          <div className="kc-roi__ticks" aria-hidden="true">
            <span>₹500</span>
            <span>₹2,000</span>
            <span>₹4,000</span>
          </div>
        </div>

        <div className="kc-roi__field">
          <div className="kc-roi__label-row">
            <label htmlFor={adminId}>Admin time per session today</label>
            <span className="kc-roi__val">{adminMinutes} mins</span>
          </div>
          <input
            id={adminId}
            className="kc-roi__range"
            type="range"
            min={5}
            max={30}
            step={1}
            value={adminMinutes}
            onChange={(e) => setAdminMinutes(Number(e.target.value))}
          />
          <div className="kc-roi__ticks" aria-hidden="true">
            <span>5 mins</span>
            <span>18 mins</span>
            <span>30 mins</span>
          </div>
        </div>
      </div>

      <div className="kc-roi__results" aria-live="polite">
        <div className="kc-roi__metrics">
          <article className="kc-roi__metric kc-roi__metric--highlight">
            <span className="kc-roi__metric-label">Estimated monthly value returned</span>
            <strong className="kc-roi__metric-value">{inr.format(totalMonthlyValue)} / mo</strong>
            <span className="kc-roi__metric-sub">
              ~{roiMultiple}x return on Pro ({inr.format(PRO_MONTHLY_INR)}/mo) · pays for itself in 1 session
            </span>
          </article>

          <article className="kc-roi__metric">
            <span className="kc-roi__metric-label">Hours saved for patient care</span>
            <strong className="kc-roi__metric-value">{hoursSaved} hrs / mo</strong>
            <span className="kc-roi__metric-sub">Pre-session forms + structured notes</span>
          </article>

          <article className="kc-roi__metric">
            <span className="kc-roi__metric-label">Missed sessions recovered</span>
            <strong className="kc-roi__metric-value">
              {recoveredSessions} / mo ({inr.format(recoveredRevenue)})
            </strong>
            <span className="kc-roi__metric-sub">Reminders + waitlist + 21-day alerts</span>
          </article>
        </div>

        <div className="kc-roi__actions">
          <p className="kc-roi__note">
            Illustrative estimate assuming 65% admin reduction and 25% of saved hours reinvested.
          </p>
          <Link className="kc-btn kc-btn--primary kc-btn--sm" href="/signup">
            Start free <Icon name="arrow" className="kc-btn__arrow" />
          </Link>
        </div>
      </div>
    </div>
  );
}
