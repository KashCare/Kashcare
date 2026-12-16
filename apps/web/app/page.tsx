import type { Metadata } from "next";
import Link from "next/link";
import { Icon, LeafMark, type IconName } from "./components/home/icons";
import PracticeDashboard from "./components/home/practice-dashboard";
import PricingToggle from "./components/home/pricing-toggle";
import RoiCalculator from "./components/home/roi-calculator";
import WorkflowTabs from "./components/home/workflow-tabs";

export const metadata: Metadata = {
  title: "KashCare | Less paperwork, more focus on patient care",
  description:
    "Clinical-first practice management by Kashsam Data Solutions for Indian mental health professionals, clinics and campus counselling teams.",
};

const navigation = [
  ["Product", "#product"],
  ["How it works", "#workflow"],
  ["Patient care", "#care-first"],
  ["ROI", "#roi"],
  ["Pricing", "#pricing"],
  ["FAQs", "#faq"],
] as const;

const features: { icon: IconName; title: string; description: string }[] = [
  {
    icon: "calendar",
    title: "Self-booking without message tag",
    description:
      "Share one booking link with buffer rules, waitlists and Asia/Kolkata availability built in.",
  },
  {
    icon: "clients",
    title: "Episodes of care in one view",
    description:
      "Keep client profiles, treatment goals, session notes and guardian consents connected by episode.",
  },
  {
    icon: "notes",
    title: "Auto-scored PHQ-9 and GAD-7",
    description:
      "Send 2-minute check-in links before sessions and track severity bands across care.",
  },
  {
    icon: "chart",
    title: "Today triage, not inbox chaos",
    description:
      "Surface today's sessions, unsigned notes over 48 hours and clients idle for 21+ days.",
  },
];

const differentiators: {
  icon: IconName;
  tag: string;
  title: string;
  description: string;
}[] = [
  {
    icon: "chart",
    tag: "Measurement-based care",
    title: "Track real progress, not just attendance",
    description:
      "Link SOAP and DAP notes directly to treatment goals, monitor PHQ-9 and GAD-7 trends over time and generate one-click progress or referral reports.",
  },
  {
    icon: "clock",
    tag: "Continuity of care",
    title: "Catch silent drop-offs before clients disappear",
    description:
      "Structured episodes, safe clinician handovers, signed-note locking and 21-day follow-up alerts keep care consistent across solo practices and teams.",
  },
  {
    icon: "school",
    tag: "Minors & institutions",
    title: "Built for schools, colleges and child care too",
    description:
      "Database-enforced guardian authority for under-18 clients alongside dedicated campus coordinator workflows—not just adult private clinics.",
  },
  {
    icon: "shield",
    tag: "Ethical boundaries",
    title: "DPDP-ready privacy without review nagging",
    description:
      "Purpose-specific consent, zero-PHI application logs, front-desk isolation from clinical notes and zero automated public-review requests to therapy clients.",
  },
];

const audiences: { icon: IconName; title: string; description: string }[] = [
  {
    icon: "clients",
    title: "Independent practitioners",
    description:
      "Reclaim 12+ admin hours a month with self-booking, structured notes, UPI tracking and pre-session assessments.",
  },
  {
    icon: "team",
    title: "Clinics and care teams",
    description:
      "Shared calendars and centralised billing where front-desk staff never see confidential clinical records.",
  },
  {
    icon: "school",
    title: "Schools and institutions",
    description:
      "Student wellbeing workflows, campus coordinators and guardian-verified consent for minors.",
  },
];

const faqs = [
  {
    question: "Who is KashCare designed for?",
    answer:
      "KashCare is built for psychologists, counsellors, therapists, multi-clinician practices and school or college wellbeing teams—starting with Indian workflows (INR, UPI, WhatsApp) and ready to scale internationally.",
  },
  {
    question: "How does KashCare cut down session paperwork?",
    answer:
      "Clients book themselves and complete PHQ-9/GAD-7 check-ins via a link before arriving. Clinicians use SOAP/DAP templates linked to treatment goals, 48-hour backlog triage and one-click reports.",
  },
  {
    question: "How are privacy and consent handled (DPDP / HIPAA)?",
    answer:
      "KashCare is architected with strict tenant isolation, role-based separation between front desk and clinicians, purpose-specific versioned consent, guardian consent for minors and an append-only audit trail. Software supports compliance and does not constitute legal certification.",
  },
  {
    question: "Does KashCare provide diagnoses or treatment recommendations?",
    answer:
      "No. Assessment scores and severity bands support practitioner review and never replace professional clinical judgement.",
  },
];

export default function Home() {
  return (
    <div className="kc-home">
      <header className="kc-nav">
        <nav className="kc-nav__inner" aria-label="Main navigation">
          <Link className="kc-logo" href="/" aria-label="KashCare home">
            <span className="kc-logo__mark"><LeafMark /></span>
            KashCare
          </Link>
          <div className="kc-nav__links">
            {navigation.map(([label, href]) => (
              <a key={href} href={href}>{label}</a>
            ))}
          </div>
          <div className="kc-nav__actions">
            <Link className="kc-nav__signin" href="/login">Sign in</Link>
            <Link className="kc-btn kc-btn--primary kc-btn--sm" href="/signup">Start free</Link>
            <details className="kc-nav__menu">
              <summary aria-label="Open menu"><span /><span /></summary>
              <div className="kc-nav__sheet">
                {navigation.map(([label, href]) => (
                  <a key={href} href={href}>{label}</a>
                ))}
                <Link href="/login">Sign in</Link>
              </div>
            </details>
          </div>
        </nav>
      </header>

      <main>
        <section className="kc-hero">
          <div className="kc-wrap kc-hero__copy">
            <span className="kc-pill">
              <span className="kc-pill__dot" />
              Clinical-first practice management · India
            </span>
            <h1 className="kc-h1">
              Less paperwork.{" "}
              <span className="kc-grad-text">More presence in every session.</span>
            </h1>
            <p className="kc-hero__sub">
              Bring self-booking, DPDP-ready consent, structured SOAP/DAP notes,
              auto-scored PHQ-9/GAD-7 and UPI tracking into one calm workspace built
              for mental health teams.
            </p>
            <div className="kc-hero__ctas">
              <Link className="kc-btn kc-btn--primary kc-btn--lg" href="/signup">
                Start free workspace <Icon name="arrow" className="kc-btn__arrow" />
              </Link>
              <a className="kc-btn kc-btn--ghost kc-btn--lg" href="#roi">
                Calculate your ROI
              </a>
            </div>
            <ul className="kc-hero__trust">
              <li><Icon name="check" />Pays for itself in 1 recovered session</li>
              <li><Icon name="check" />Front desk never sees clinical notes</li>
              <li><Icon name="check" />DPDP 2023 &amp; MHCA 2017–aligned design</li>
            </ul>
          </div>
          <div className="kc-hero__visual" id="product">
            <PracticeDashboard />
          </div>
        </section>

        <section className="kc-strip" aria-label="Designed for care teams">
          <div className="kc-wrap">
            <p>Built by Kashsam Data Solutions for the people behind better care</p>
            <ul>
              <li><Icon name="clients" />Psychologists</li>
              <li><Icon name="notes" />Counsellors</li>
              <li><Icon name="spark" />Therapists</li>
              <li><Icon name="team" />Clinics</li>
              <li><Icon name="school" />Schools &amp; campuses</li>
            </ul>
          </div>
        </section>

        <section className="kc-section" id="practice">
          <div className="kc-wrap">
            <div className="kc-head kc-head--center">
              <span className="kc-eyebrow">One connected workspace</span>
              <h2 className="kc-h2">Cut admin clutter before and after every session.</h2>
              <p className="kc-lead">
                Keep scheduling, consent, notes and follow-ups together so your
                attention stays with the person in front of you.
              </p>
            </div>
            <div className="kc-feature-cards kc-feature-cards--4">
              {features.map((feature) => (
                <article className="kc-feature-card" key={feature.title}>
                  <span className="kc-feature-card__icon"><Icon name={feature.icon} /></span>
                  <h3>{feature.title}</h3>
                  <p>{feature.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="kc-section kc-section--tint" id="workflow">
          <div className="kc-wrap">
            <div className="kc-head kc-head--center">
              <span className="kc-eyebrow">How it works</span>
              <h2 className="kc-h2">A calm flow from booking to follow-up.</h2>
              <p className="kc-lead">
                Explore an illustrative workflow. Demo details are sample data only.
              </p>
            </div>
            <WorkflowTabs />
          </div>
        </section>

        <section className="kc-section" id="care-first">
          <div className="kc-wrap">
            <div className="kc-head kc-head--center">
              <span className="kc-eyebrow">Why KashCare</span>
              <h2 className="kc-h2">Designed around patient care, not just clinic admin.</h2>
              <p className="kc-lead">
                Beyond bookings and UPI receipts, KashCare protects clinical
                continuity, measurable outcomes and strict privacy boundaries.
              </p>
            </div>
            <div className="kc-diff-grid">
              {differentiators.map((item) => (
                <article className="kc-diff-card" key={item.title}>
                  <div className="kc-diff-card__top">
                    <span className="kc-feature-card__icon"><Icon name={item.icon} /></span>
                    <span className="kc-diff-card__tag">{item.tag}</span>
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="kc-section kc-section--tint" id="roi">
          <div className="kc-wrap">
            <div className="kc-head kc-head--center">
              <span className="kc-eyebrow">Practice ROI calculator</span>
              <h2 className="kc-h2">See how many hours and sessions KashCare returns.</h2>
              <p className="kc-lead">
                Adjust your weekly caseload, fee and current admin time to estimate
                monthly time saved and recovered capacity.
              </p>
            </div>
            <RoiCalculator />
          </div>
        </section>

        <section className="kc-section" id="pricing">
          <div className="kc-wrap">
            <div className="kc-head kc-head--center">
              <span className="kc-eyebrow">Simple INR pricing</span>
              <h2 className="kc-h2">Start free. Upgrade only when your practice grows.</h2>
              <p className="kc-lead">
                Zero commission on direct UPI payments. Built for solo practitioners,
                group clinics and educational institutions.
              </p>
            </div>
            <PricingToggle />
          </div>
        </section>

        <section className="kc-section kc-section--tint" id="audiences">
          <div className="kc-wrap">
            <div className="kc-head kc-head--center">
              <span className="kc-eyebrow">Who it is for</span>
              <h2 className="kc-h2">Built around the way care teams work.</h2>
            </div>
            <div className="kc-audience-cards">
              {audiences.map((audience) => (
                <article className="kc-audience-card" key={audience.title}>
                  <span><Icon name={audience.icon} /></span>
                  <h3>{audience.title}</h3>
                  <p>{audience.description}</p>
                  <Link className="kc-link" href="/signup">
                    Get started <Icon name="arrow" />
                  </Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="kc-section" id="privacy">
          <div className="kc-wrap kc-privacy">
            <div>
              <span className="kc-eyebrow">Privacy &amp; governance</span>
              <h2 className="kc-h2">Trust begins with enforceable boundaries.</h2>
              <p className="kc-lead">
                Built for Indian DPDP Act 2023 and MHCA 2017 workflows today, and
                architected to support regional HIPAA deployments as you expand.
              </p>
            </div>
            <div className="kc-privacy__points">
              <article>
                <Icon name="shield" />
                <div>
                  <h3>Purpose-specific &amp; minor consent</h3>
                  <p>Separate versioned consent for therapy, data, sharing and telehealth—with guardian-only consent for minors.</p>
                </div>
              </article>
              <article>
                <Icon name="lock" />
                <div>
                  <h3>Role isolation &amp; immutable audit trail</h3>
                  <p>Front desk and admin roles cannot read clinical notes, and every clinical read or sign event is logged.</p>
                </div>
              </article>
              <p className="kc-fineprint">
                The preview contains sample data only. Software supports compliance workflows and is not legal advice or formal certification.
              </p>
            </div>
          </div>
        </section>

        <section className="kc-section kc-section--tint" id="faq">
          <div className="kc-wrap kc-faq">
            <div className="kc-head">
              <span className="kc-eyebrow">FAQs</span>
              <h2 className="kc-h2">Questions, answered.</h2>
              <p className="kc-lead">A few things to know before you get started.</p>
            </div>
            <div className="kc-faq__list">
              {faqs.map((faq) => (
                <details className="kc-faq__item" key={faq.question}>
                  <summary>{faq.question}<span className="kc-faq__chev" aria-hidden="true" /></summary>
                  <p>{faq.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="kc-section kc-section--tight">
          <div className="kc-wrap">
            <div className="kc-cta">
              <h2>Make room for better care.</h2>
              <p>Start free with up to 5 active clients—no credit card required.</p>
              <div className="kc-hero__ctas">
                <Link className="kc-btn kc-btn--light kc-btn--lg" href="/signup">
                  Start free <Icon name="arrow" />
                </Link>
                <Link className="kc-btn kc-btn--outline-light kc-btn--lg" href="/login">
                  Sign in
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="kc-footer">
        <div className="kc-wrap kc-footer__grid">
          <div className="kc-footer__brand">
            <Link className="kc-logo" href="/">
              <span className="kc-logo__mark"><LeafMark /></span>KashCare
            </Link>
            <p>A clinical-first workspace for mental healthcare practices and campus teams.</p>
          </div>
          <div>
            <h3>Product</h3>
            <a href="#practice">Practice workflows</a>
            <a href="#care-first">Why KashCare</a>
            <a href="#roi">ROI calculator</a>
            <a href="#pricing">Pricing</a>
          </div>
          <div>
            <h3>Account</h3>
            <Link href="/signup">Create account</Link>
            <Link href="/login">Sign in</Link>
            <Link href="/forgot-password">Reset password</Link>
          </div>
          <div>
            <h3>Information</h3>
            <a href="#privacy">Privacy &amp; DPDP</a>
            <a href="#faq">FAQs</a>
            <span>Sample data only in the product preview</span>
          </div>
        </div>
        <div className="kc-wrap kc-footer__bottom">
          <span>© KashCare · Kashsam Data Solutions</span>
          <span>Designed for mental healthcare professionals</span>
        </div>
      </footer>
    </div>
  );
}
