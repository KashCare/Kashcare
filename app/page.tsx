import type { Metadata } from "next";
import Link from "next/link";
import { Icon, LeafMark, type IconName } from "./components/home/icons";
import PracticeDashboard from "./components/home/practice-dashboard";
import WorkflowTabs from "./components/home/workflow-tabs";

export const metadata: Metadata = {
  title: "KashCare | Practice management for mental healthcare",
  description:
    "A calmer workspace for mental health professionals to organise practice workflows, appointments, client care and assessments.",
};

const navigation = [
  ["Product", "#product"],
  ["How it works", "#workflow"],
  ["Who it is for", "#audiences"],
  ["FAQs", "#faq"],
] as const;

const features: { icon: IconName; title: string; description: string }[] = [
  {
    icon: "calendar",
    title: "Appointments that stay organised",
    description:
      "Keep availability, upcoming sessions and follow-up reminders together in one view.",
  },
  {
    icon: "clients",
    title: "Client workflows in context",
    description:
      "Bring profiles, session history and practice tasks into a considered workspace.",
  },
  {
    icon: "notes",
    title: "Assessments with practitioner review",
    description:
      "Keep assessment workflows easy to find, with results intended to support professional judgement.",
  },
  {
    icon: "chart",
    title: "A clearer view of your practice",
    description:
      "Review appointments, follow-ups and activity from a focused practice overview.",
  },
];

const audiences: { icon: IconName; title: string; description: string }[] = [
  {
    icon: "clients",
    title: "Independent practitioners",
    description:
      "A connected place to organise clients, sessions and the details around your practice.",
  },
  {
    icon: "team",
    title: "Clinics and care teams",
    description:
      "A shared workspace concept for coordinating practitioners and day-to-day operations.",
  },
  {
    icon: "school",
    title: "Schools and institutions",
    description:
      "Flexible workflows for counselling and student wellbeing teams.",
  },
];

const faqs = [
  {
    question: "Who is KashCare designed for?",
    answer:
      "KashCare is designed for mental health professionals, independent practices, clinics and institutional wellbeing teams.",
  },
  {
    question: "Can I explore the workspace before signing up?",
    answer:
      "Yes. The product preview on this page uses sample information and is available without an account.",
  },
  {
    question: "Does KashCare provide diagnoses or treatment recommendations?",
    answer:
      "No. Assessment information is intended to support practitioner review and does not replace professional judgement or constitute a diagnosis.",
  },
  {
    question: "Can I use the demo with real client information?",
    answer:
      "No. The demo contains illustrative information only. Review your workspace configuration and applicable privacy requirements before entering real client data.",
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
            <Link className="kc-btn kc-btn--primary kc-btn--sm" href="/signup">Create account</Link>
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
              Practice management for mental healthcare
            </span>
            <h1 className="kc-h1">
              Make more room for care.{" "}
              <span className="kc-grad-text">We&apos;ll help organise the rest.</span>
            </h1>
            <p className="kc-hero__sub">
              Bring appointments, client workflows, follow-ups and practice
              activity into one calm workspace built for mental health professionals.
            </p>
            <div className="kc-hero__ctas">
              <Link className="kc-btn kc-btn--primary kc-btn--lg" href="/signup">
                Create your workspace <Icon name="arrow" className="kc-btn__arrow" />
              </Link>
              <a className="kc-btn kc-btn--ghost kc-btn--lg" href="#product">
                Explore the product
              </a>
            </div>
            <ul className="kc-hero__trust">
              <li><Icon name="check" />For practitioners and care teams</li>
              <li><Icon name="check" />Sample workspace preview</li>
              <li><Icon name="check" />Professional judgement stays central</li>
            </ul>
          </div>
          <div className="kc-hero__visual" id="product">
            <PracticeDashboard />
          </div>
        </section>

        <section className="kc-strip" aria-label="Designed for care teams">
          <div className="kc-wrap">
            <p>A workspace for the people behind better care</p>
            <ul>
              <li><Icon name="clients" />Psychologists</li>
              <li><Icon name="notes" />Counsellors</li>
              <li><Icon name="spark" />Therapists</li>
              <li><Icon name="team" />Clinics</li>
              <li><Icon name="school" />Institutions</li>
            </ul>
          </div>
        </section>

        <section className="kc-section" id="practice">
          <div className="kc-wrap">
            <div className="kc-head kc-head--center">
              <span className="kc-eyebrow">One connected workspace</span>
              <h2 className="kc-h2">Less time switching tools. More clarity in your day.</h2>
              <p className="kc-lead">
                Keep the moving parts of your practice together, so important
                details are easier to find when you need them.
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
              <h2 className="kc-h2">A thoughtful flow from booking to follow-up.</h2>
              <p className="kc-lead">
                Explore an illustrative workflow. Demo details are not real client records.
              </p>
            </div>
            <WorkflowTabs />
          </div>
        </section>

        <section className="kc-section" id="audiences">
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

        <section className="kc-section kc-section--tint" id="privacy">
          <div className="kc-wrap kc-privacy">
            <div>
              <span className="kc-eyebrow">Carefully considered</span>
              <h2 className="kc-h2">Trust begins with clear boundaries.</h2>
              <p className="kc-lead">
                KashCare keeps professional review at the centre of clinical workflows.
              </p>
            </div>
            <div className="kc-privacy__points">
              <article>
                <Icon name="shield" />
                <div><h3>Practitioner-led decisions</h3><p>Tools are there to support professional work, not replace it.</p></div>
              </article>
              <article>
                <Icon name="lock" />
                <div><h3>Secure sign-in</h3><p>Accounts use secure authentication and session handling.</p></div>
              </article>
              <p className="kc-fineprint">
                The preview contains sample data only. No certification or regulatory compliance claim is made.
              </p>
            </div>
          </div>
        </section>

        <section className="kc-section" id="faq">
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
              <h2>Make your practice easier to manage.</h2>
              <p>Start with a workspace designed to bring the day together.</p>
              <div className="kc-hero__ctas">
                <Link className="kc-btn kc-btn--light kc-btn--lg" href="/signup">
                  Create account <Icon name="arrow" />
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
            <p>A considered workspace for mental healthcare practices and teams.</p>
          </div>
          <div><h3>Product</h3><a href="#practice">Practice workflows</a><a href="#workflow">How it works</a><a href="#privacy">Privacy</a></div>
          <div><h3>Account</h3><Link href="/signup">Create account</Link><Link href="/login">Sign in</Link><Link href="/forgot-password">Reset password</Link></div>
          <div><h3>Information</h3><a href="#faq">FAQs</a><span>Sample data only in the product preview</span></div>
        </div>
        <div className="kc-wrap kc-footer__bottom">
          <span>© KashCare · Kashsam Data Solutions</span>
          <span>Designed for mental healthcare professionals</span>
        </div>
      </footer>
    </div>
  );
}
