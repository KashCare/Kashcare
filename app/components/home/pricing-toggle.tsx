"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "./icons";

type Plan = {
  name: string;
  blurb: string;
  monthlyPrice: string;
  annualPrice: string;
  cycleNote: string;
  annualNote?: string;
  features: string[];
  featured?: boolean;
  badge?: string;
};

const plans: Record<"individual" | "clinic", Plan[]> = {
  individual: [
    {
      name: "Starter",
      blurb: "For independent practitioners building their routine.",
      monthlyPrice: "₹0",
      annualPrice: "₹0",
      cycleNote: "/month · up to 5 active clients",
      features: [
        "Public self-booking page",
        "Client profiles and SOAP/DAP notes",
        "Auto-scored PHQ-9 and GAD-7",
        "DPDP-ready purpose-specific consent",
      ],
    },
    {
      name: "Pro",
      blurb: "For solo practices focused on care, not paperwork.",
      monthlyPrice: "₹999",
      annualPrice: "₹749",
      cycleNote: "/month",
      annualNote: "/month billed yearly",
      features: [
        "Everything in Starter, unlimited clients",
        "Zero-commission UPI and GST-ready invoices",
        "Automated WhatsApp reminders and 21-day alerts",
        "One-click progress, discharge and referral reports",
      ],
      featured: true,
      badge: "Recommended",
    },
  ],
  clinic: [
    {
      name: "Clinic",
      blurb: "For multi-therapist practices sharing operations safely.",
      monthlyPrice: "₹1,999",
      annualPrice: "₹1,599",
      cycleNote: "/month · up to 4 clinicians",
      annualNote: "/month billed yearly · up to 4 clinicians",
      features: [
        "Shared team calendar, leave and waitlist",
        "Role-based privacy (front desk never sees notes)",
        "Centralised UPI billing and note backlog view",
        "Immutable audit trail and CSV export",
      ],
      featured: true,
      badge: "For teams",
    },
    {
      name: "Institutions",
      blurb: "For schools, colleges and campus wellbeing teams.",
      monthlyPrice: "Custom",
      annualPrice: "Custom",
      cycleNote: "Annual campus plan",
      features: [
        "Campus coordinator and student workflows",
        "Database-enforced guardian consent for minors",
        "Multiple counsellors and longitudinal outcomes",
        "Dedicated onboarding and DPA documentation",
      ],
    },
  ],
};

export default function PricingToggle() {
  const [audience, setAudience] = useState<"individual" | "clinic">("individual");
  const [annual, setAnnual] = useState(true);

  return (
    <>
      <div className="kc-pricing-controls">
        <div className="kc-toggle" role="group" aria-label="Choose plan type">
          <button type="button" aria-pressed={audience === "individual"} onClick={() => setAudience("individual")}>
            Individual therapist
          </button>
          <button type="button" aria-pressed={audience === "clinic"} onClick={() => setAudience("clinic")}>
            Clinic or institution
          </button>
        </div>

        <div className="kc-toggle kc-toggle--compact" role="group" aria-label="Choose billing cycle">
          <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)}>
            Monthly
          </button>
          <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)}>
            Annual <span className="kc-plan__save">Save 25%</span>
          </button>
        </div>
      </div>

      <div className="kc-plans">
        {plans[audience].map((plan) => {
          const price = annual ? plan.annualPrice : plan.monthlyPrice;
          const note = annual && plan.annualNote ? plan.annualNote : plan.cycleNote;
          return (
            <article className={plan.featured ? "kc-plan kc-plan--featured" : "kc-plan"} key={plan.name}>
              <div className="kc-plan__top">
                <h3>{plan.name}</h3>
                {plan.badge && <span className="kc-plan__badge">{plan.badge}</span>}
              </div>
              <p>{plan.blurb}</p>
              <div className="kc-plan__price">
                <span>{price}</span>
                <span className="kc-plan__cycle">{note}</span>
              </div>
              <ul className="kc-checks">
                {plan.features.map((f) => (
                  <li key={f}><Icon name="check" />{f}</li>
                ))}
              </ul>
              <Link className={plan.featured ? "kc-btn kc-btn--primary kc-btn--block" : "kc-btn kc-btn--ghost kc-btn--block"} href="/signup">
                {plan.monthlyPrice === "Custom" ? "Request institutional demo" : "Start free"} <Icon name="arrow" className="kc-btn__arrow" />
              </Link>
            </article>
          );
        })}
      </div>
    </>
  );
}
