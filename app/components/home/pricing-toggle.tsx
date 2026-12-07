"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "./icons";

type Plan = { name: string; blurb: string; features: string[]; featured?: boolean; badge?: string };

const plans: Record<"individual" | "clinic", Plan[]> = {
  individual: [
    {
      name: "Starter",
      blurb: "For therapists just setting up their own practice.",
      features: ["Booking page", "Client profiles and notes", "WhatsApp reminders"],
    },
    {
      name: "Pro",
      blurb: "For busy solo practices that want everything in one place.",
      features: ["Everything in Starter", "UPI payments and invoices", "Follow-ups and rebooking nudges", "Practice insights"],
      featured: true,
      badge: "Recommended",
    },
  ],
  clinic: [
    {
      name: "Clinic",
      blurb: "For clinics with a team of practitioners.",
      features: ["Shared calendar for your team", "Role-based access", "Centralised billing"],
      featured: true,
      badge: "For teams",
    },
    {
      name: "Institutions",
      blurb: "For schools, colleges and universities.",
      features: ["Student wellbeing workflows", "Multiple counsellors and campuses", "Onboarding support"],
    },
  ],
};

export default function PricingToggle() {
  const [audience, setAudience] = useState<"individual" | "clinic">("individual");

  return (
    <>
      <div className="kc-toggle" role="group" aria-label="Choose plan type">
        <button type="button" aria-pressed={audience === "individual"} onClick={() => setAudience("individual")}>
          Individual therapist
        </button>
        <button type="button" aria-pressed={audience === "clinic"} onClick={() => setAudience("clinic")}>
          Clinic or institution
        </button>
      </div>

      <div className="kc-plans">
        {plans[audience].map((plan) => (
          <article className={plan.featured ? "kc-plan kc-plan--featured" : "kc-plan"} key={plan.name}>
            <div className="kc-plan__top">
              <h3>{plan.name}</h3>
              {plan.badge && <span className="kc-plan__badge">{plan.badge}</span>}
            </div>
            <p>{plan.blurb}</p>
            <div className="kc-plan__price">Pricing coming soon</div>
            <ul className="kc-checks">
              {plan.features.map((f) => (
                <li key={f}><Icon name="check" />{f}</li>
              ))}
            </ul>
            <Link className={plan.featured ? "kc-btn kc-btn--primary kc-btn--block" : "kc-btn kc-btn--ghost kc-btn--block"} href="/signup">
              Get started <Icon name="arrow" className="kc-btn__arrow" />
            </Link>
          </article>
        ))}
      </div>
    </>
  );
}
