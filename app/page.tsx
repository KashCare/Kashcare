import Link from "next/link";
import type { ReactNode } from "react";
import ProductPreview from "./components/product-preview";

type IconName =
  | "clients"
  | "calendar"
  | "notes"
  | "assessment"
  | "treatment"
  | "billing"
  | "progress"
  | "analytics"
  | "shield"
  | "lock"
  | "spark";

const iconArt: Record<IconName, ReactNode> = {
  clients: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
      <path d="M16 5.3a3 3 0 0 1 0 5.8M17 14a5 5 0 0 1 3.5 4.8" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M7 3v4M17 3v4M3 10h18M8 14h2M14 14h2M8 17h2" />
    </>
  ),
  notes: (
    <>
      <path d="M6 3h9l4 4v14H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
      <path d="M14 3v5h5M8 12h8M8 16h8" />
    </>
  ),
  assessment: (
    <>
      <path d="M4 19V5M4 19h17" />
      <path d="m7 15 4-4 3 2 5-6" />
      <circle cx="7" cy="15" r="1" />
      <circle cx="11" cy="11" r="1" />
      <circle cx="14" cy="13" r="1" />
      <circle cx="19" cy="7" r="1" />
    </>
  ),
  treatment: (
    <>
      <path d="M12 20s-7-4.4-8.5-9A4.8 4.8 0 0 1 12 6.3 4.8 4.8 0 0 1 20.5 11C19 15.6 12 20 12 20Z" />
      <path d="M8.5 12h2l1.2-2.2 1.7 4.4 1.1-2.2h1" />
    </>
  ),
  billing: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 10h18M7 15h4" />
    </>
  ),
  progress: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.5 11 15l5-6" />
    </>
  ),
  analytics: (
    <>
      <path d="M4 19V5M4 19h17" />
      <rect x="7" y="12" width="3" height="5" rx="1" />
      <rect x="12" y="9" width="3" height="8" rx="1" />
      <rect x="17" y="6" width="3" height="11" rx="1" />
    </>
  ),
  shield: (
    <>
      <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 1 1 8 0v3M12 14v3" />
    </>
  ),
  spark: (
    <>
      <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" />
      <path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" />
    </>
  ),
};

function LineIcon({ name }: { name: IconName }) {
  return (
    <svg
      aria-hidden="true"
      className="line-icon"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.7"
      viewBox="0 0 24 24"
    >
      {iconArt[name]}
    </svg>
  );
}

const features: {
  icon: IconName;
  title: string;
  description: string;
}[] = [
  {
    icon: "clients",
    title: "Client management",
    description:
      "Keep profiles and practice information organised in a clear, dedicated workspace.",
  },
  {
    icon: "calendar",
    title: "Appointment scheduling",
    description:
      "See upcoming sessions and keep the rhythm of your practice in view.",
  },
  {
    icon: "notes",
    title: "Session notes",
    description:
      "Bring session documentation into a structured workflow designed for practitioners.",
  },
  {
    icon: "assessment",
    title: "Psychological assessments",
    description:
      "Keep assessment workflows and related practice information together.",
  },
  {
    icon: "treatment",
    title: "Treatment planning",
    description:
      "Organise goals and care plans alongside the rest of your practice workflow.",
  },
  {
    icon: "billing",
    title: "Billing and payments",
    description:
      "Keep administrative billing tasks connected to your day-to-day operations.",
  },
  {
    icon: "progress",
    title: "Progress tracking",
    description:
      "Review care-related updates in a more consistent, organised way.",
  },
  {
    icon: "analytics",
    title: "Practice analytics",
    description:
      "Get a useful overview of practice activity without adding more admin work.",
  },
];

const audiences = [
  ["Psychologists", "A calmer home for the routines around client care."],
  ["Psychotherapists", "Keep session workflows and practice details in one place."],
  ["Counsellors", "Spend less effort switching between administrative tasks."],
  ["Psychiatrists", "Organise the everyday details of an independent practice."],
  ["Mental healthcare clinics", "Create a shared view of practice operations."],
];

const steps = [
  {
    number: "01",
    title: "Set up your practice",
    description:
      "Create your account and add the basic details that shape your workspace.",
  },
  {
    number: "02",
    title: "Organise your day",
    description:
      "Bring client and appointment workflows into a clearer routine.",
  },
  {
    number: "03",
    title: "Stay focused on care",
    description:
      "Keep practice administration in view while you focus on your work.",
  },
];

const faqs = [
  {
    question: "What is KashCare?",
    answer:
      "KashCare is a practice-management product for mental healthcare professionals. It is being shaped around the everyday administrative workflows of a practice.",
  },
  {
    question: "Who can use KashCare?",
    answer:
      "The product is designed for psychologists, psychotherapists, counsellors, psychiatrists, and mental healthcare clinics.",
  },
  {
    question: "How does client management work?",
    answer:
      "KashCare is being developed to help organise client and practice information in one workspace. The dashboard preview on this page uses sample content only.",
  },
  {
    question: "Can practitioners manage appointments?",
    answer:
      "Appointment scheduling is part of the product direction. Available functionality may change as KashCare is developed.",
  },
  {
    question: "Is client information protected?",
    answer:
      "The app includes Supabase authentication and session handling. No certification or regulatory compliance is claimed. Verify your project’s access policies and privacy requirements before entering real client information.",
  },
  {
    question: "How do I get started?",
    answer:
      "Create an account from the Get Started button. You can then continue through the existing KashCare signup and onboarding flow.",
  },
];

export default function Home() {
  return (
    <div className="landing-page">
      <header className="landing-header">
        <nav className="landing-nav landing-container" aria-label="Main navigation">
          <Link className="brand-lockup" href="/" aria-label="KashCare home">
            <span className="brand-glyph" aria-hidden="true">
              <svg viewBox="0 0 32 32" fill="none">
                <path
                  d="M8 23.5c8.8-.2 15.7-5.3 16.4-15.1C15.2 8.8 9.7 13.4 8 23.5Z"
                  fill="currentColor"
                />
                <path d="M9 24c3-4.1 6.6-7.3 12-10" stroke="white" strokeWidth="1.5" />
              </svg>
            </span>
            <span>KashCare<span className="brand-period">.</span></span>
          </Link>

          <div className="desktop-nav">
            <a href="#features">Features</a>
            <a href="#solutions">Solutions</a>
            <a href="#how-it-works">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#about">About</a>
            <a href="#contact">Contact</a>
          </div>

          <div className="nav-actions">
            <Link className="nav-login" href="/login">Login</Link>
            <Link className="button button-small button-primary nav-cta" href="/signup">
              Get started
            </Link>
            <details className="mobile-nav">
              <summary aria-label="Open navigation menu">
                <span />
                <span />
                <span />
              </summary>
              <div className="mobile-nav-panel">
                <a href="#features">Features</a>
                <a href="#solutions">Solutions</a>
                <a href="#how-it-works">How it works</a>
                <a href="#pricing">Pricing</a>
                <a href="#about">About</a>
                <a href="#contact">Contact</a>
                <Link href="/login">Login</Link>
              </div>
            </details>
          </div>
        </nav>
      </header>

      <main>
        <section className="hero-section hero-centered">
          <div className="hero-orb hero-orb-one" aria-hidden="true" />
          <div className="hero-orb hero-orb-two" aria-hidden="true" />
          <div className="landing-container hero-grid">
            <div className="hero-copy">
              <p className="eyebrow"><span className="eyebrow-dot" /> Practice management, reimagined</p>
              <h1 className="hero-title">
                <span className="hero-title-first">Better Practice.</span>
                <span className="hero-title-second">Better Care.</span>
              </h1>
              <p className="hero-description">
                Everything you need to manage your mental healthcare practice,
                all in one place.
              </p>
              <div className="hero-actions">
                <Link className="button button-primary" href="/signup">
                  Get started <span aria-hidden="true">→</span>
                </Link>
                <a className="button button-secondary" href="#platform">
                  Explore platform <span aria-hidden="true">↓</span>
                </a>
              </div>
              <div className="hero-note">
                <span className="note-mark"><LineIcon name="shield" /></span>
                <span>Thoughtful tools for the work behind better care.</span>
              </div>
            </div>
            <div className="hero-visual" id="platform">
              <div className="visual-blob visual-blob-back" aria-hidden="true" />
              <ProductPreview />
              <div className="floating-note">
                <span className="floating-note-mark"><LineIcon name="spark" /></span>
                <span><strong>One considered workspace</strong><small>Illustrative product preview</small></span>
              </div>
            </div>
          </div>
          <a className="scroll-cue" href="#features">
            <span /> Discover KashCare
          </a>
        </section>

        <section className="product-proof-strip" aria-label="KashCare product focus">
          <div className="landing-container product-proof-inner">
            <div className="product-proof-intro">
              <p className="eyebrow">Designed around care work</p>
              <p>One thoughtful view of the practice behind each session.</p>
            </div>
            <ul className="product-proof-items">
              <li><span aria-hidden="true">01</span> Individual practices</li>
              <li><span aria-hidden="true">02</span> Clinic workflows</li>
              <li><span aria-hidden="true">03</span> Sample data only</li>
            </ul>
          </div>
        </section>

        <section className="features-section section-pad" id="features">
          <div className="landing-container">
            <div className="section-heading">
              <p className="eyebrow">A connected practice</p>
              <h2>Everything in one workspace.</h2>
              <p>
                A considered set of tools for the everyday details of running a
                mental healthcare practice.
              </p>
            </div>
            <div className="feature-grid">
              {features.map((feature, index) => (
                <article className="feature-card" key={feature.title}>
                  <div className="feature-card-top">
                    <span className="feature-icon"><LineIcon name={feature.icon} /></span>
                    <span className="feature-index">0{index + 1}</span>
                  </div>
                  <h3>{feature.title}</h3>
                  <p>{feature.description}</p>
                  <span className="feature-arrow" aria-hidden="true">↗</span>
                </article>
              ))}
            </div>
            <p className="availability-note">
              KashCare is evolving. Product areas and availability may change
              as the platform develops.
            </p>
          </div>
        </section>

        <section className="audience-section section-pad" id="solutions">
          <div className="landing-container audience-grid">
            <div className="audience-intro">
              <p className="eyebrow">Who we serve</p>
              <h2>Built around the people who care.</h2>
              <p>
                From an independent practice to a growing clinic, KashCare is
                designed for the varied work of mental healthcare.
              </p>
              <a className="text-link" href="#how-it-works">See how it works <span aria-hidden="true">→</span></a>
            </div>
            <div className="audience-list">
              {audiences.map(([title, description], index) => (
                <article className="audience-item" key={title}>
                  <span className="audience-number">0{index + 1}</span>
                  <div>
                    <h3>{title}</h3>
                    <p>{description}</p>
                  </div>
                  <span className="audience-chevron" aria-hidden="true">↗</span>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="process-section section-pad" id="how-it-works">
          <div className="landing-container">
            <div className="section-heading section-heading-centered">
              <p className="eyebrow">A simpler flow</p>
              <h2>Make room for the work that matters.</h2>
              <p>Start with the essentials. Build a more organised practice, one step at a time.</p>
            </div>
            <div className="steps-grid">
              {steps.map((step, index) => (
                <article className="step-card" key={step.number}>
                  <div className="step-marker">
                    <span>{step.number}</span>
                    {index < steps.length - 1 && <i aria-hidden="true" />}
                  </div>
                  <h3>{step.title}</h3>
                  <p>{step.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="benefits-section section-pad" id="about">
          <div className="landing-container benefits-grid">
            <div className="benefits-art" aria-hidden="true">
              <div className="benefit-orbit orbit-outer" />
              <div className="benefit-orbit orbit-inner" />
              <div className="benefit-center">
                <span className="benefit-leaf">
                  <svg viewBox="0 0 32 32" fill="none">
                    <path d="M8 23.5c8.8-.2 15.7-5.3 16.4-15.1C15.2 8.8 9.7 13.4 8 23.5Z" fill="currentColor" />
                    <path d="M9 24c3-4.1 6.6-7.3 12-10" stroke="white" strokeWidth="1.5" />
                  </svg>
                </span>
                <span>care, with clarity</span>
              </div>
              <div className="orbit-label orbit-label-top">More organised</div>
              <div className="orbit-label orbit-label-bottom">Less admin</div>
            </div>
            <div className="benefits-copy">
              <p className="eyebrow">Built around better care</p>
              <h2>A simpler way to organise your professional practice.</h2>
              <p className="benefits-lede">
                The right tools should make the work around care feel clearer,
                not more complicated.
              </p>
              <ul className="benefit-list">
                <li><span><LineIcon name="progress" /></span>Less time spent juggling administrative tasks</li>
                <li><span><LineIcon name="clients" /></span>Client and practice information in one place</li>
                <li><span><LineIcon name="calendar" /></span>A more considered view of appointments</li>
                <li><span><LineIcon name="notes" /></span>Structured workflows for practice documentation</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="privacy-section section-pad" id="privacy">
          <div className="landing-container privacy-panel">
            <div className="privacy-copy">
              <p className="eyebrow eyebrow-light">Carefully considered</p>
              <h2>Trust starts with thoughtful choices.</h2>
              <p>
                Mental healthcare information deserves care at every step.
                KashCare is being built with privacy in mind, and we believe
                clear expectations matter.
              </p>
            </div>
            <div className="privacy-points">
              <div className="privacy-point">
                <span><LineIcon name="lock" /></span>
                <div><h3>Secure sign-in</h3><p>Authentication and session handling are part of the application foundation.</p></div>
              </div>
              <div className="privacy-point">
                <span><LineIcon name="shield" /></span>
                <div><h3>Review access carefully</h3><p>Configure and verify database access policies before adding real client information.</p></div>
              </div>
              <p className="privacy-disclaimer">
                No certification or regulatory compliance is claimed. Review
                your deployment and applicable privacy obligations before use.
              </p>
            </div>
          </div>
        </section>

        <section className="pricing-section section-pad" id="pricing">
          <div className="landing-container">
            <div className="section-heading section-heading-centered">
              <p className="eyebrow">Plans for your practice</p>
              <h2>Simple plans. Details coming soon.</h2>
              <p>We’re still shaping the right plan for each kind of practice. No placeholder prices, just clarity.</p>
            </div>
            <div className="pricing-grid">
              <article className="price-card">
                <span className="price-label">FOR INDIVIDUAL PRACTICES</span>
                <h3>Solo practice</h3>
                <p>A focused workspace for independent mental healthcare professionals.</p>
                <div className="price-placeholder">Pricing to be announced</div>
                <Link className="button button-secondary price-button" href="/signup">Get started <span aria-hidden="true">→</span></Link>
                <span className="price-footnote">Plan details are being finalised.</span>
              </article>
              <article className="price-card price-card-featured">
                <span className="price-label">FOR TEAMS</span>
                <h3>Clinic</h3>
                <p>A shared starting point for clinics organising their practice workflows.</p>
                <div className="price-placeholder">Pricing to be announced</div>
                <Link className="button button-light price-button" href="/signup">Get started <span aria-hidden="true">→</span></Link>
                <span className="price-footnote">Plan details are being finalised.</span>
              </article>
            </div>
          </div>
        </section>

        <section className="faq-section section-pad">
          <div className="landing-container faq-grid">
            <div className="faq-intro">
              <p className="eyebrow">A few helpful details</p>
              <h2>Questions, answered.</h2>
              <p>As KashCare develops, we’ll keep this information clear and up to date.</p>
              <Link className="text-link" href="/signup">Get started <span aria-hidden="true">→</span></Link>
            </div>
            <div className="faq-list">
              {faqs.map((faq) => (
                <details className="faq-item" key={faq.question}>
                  <summary>{faq.question}<span aria-hidden="true" /></summary>
                  <p>{faq.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="closing-section" id="contact">
          <div className="landing-container closing-card">
            <div className="closing-decoration" aria-hidden="true">
              <span /><span /><span />
            </div>
            <p className="eyebrow eyebrow-light">Your practice, thoughtfully organised</p>
            <h2>Spend more time on care.<br /><span>Less time on administration.</span></h2>
            <p>Take the next step toward a calmer way to manage your practice.</p>
            <Link className="button button-light" href="/signup">Get started <span aria-hidden="true">→</span></Link>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="landing-container footer-main">
          <div className="footer-brand">
            <Link className="brand-lockup brand-lockup-footer" href="/">
              <span className="brand-glyph" aria-hidden="true">
                <svg viewBox="0 0 32 32" fill="none">
                  <path d="M8 23.5c8.8-.2 15.7-5.3 16.4-15.1C15.2 8.8 9.7 13.4 8 23.5Z" fill="currentColor" />
                  <path d="M9 24c3-4.1 6.6-7.3 12-10" stroke="white" strokeWidth="1.5" />
                </svg>
              </span>
              <span>KashCare<span className="brand-period">.</span></span>
            </Link>
            <p>A calmer way to manage a mental healthcare practice.</p>
            <a className="company-link" href="https://kashsam.ai" target="_blank" rel="noreferrer">
              A Kashsam Data Solutions product <span aria-hidden="true">↗</span>
            </a>
          </div>
          <div className="footer-links">
            <div>
              <h3>Explore</h3>
              <a href="#features">Features</a>
              <a href="#solutions">Who it serves</a>
              <a href="#how-it-works">How it works</a>
              <a href="#pricing">Pricing</a>
            </div>
            <div>
              <h3>Company</h3>
              <a href="#about">About KashCare</a>
              <a href="#contact">Contact</a>
              <Link href="/login">Login</Link>
              <Link href="/signup">Get started</Link>
            </div>
            <div>
              <h3>Information</h3>
              <a href="#privacy">Privacy policy information</a>
              <a href="#terms">Terms and conditions · coming soon</a>
              <span className="footer-legal-note" id="terms">
                Legal documents will be published before use with real client
                information.
              </span>
            </div>
          </div>
        </div>
        <div className="landing-container footer-bottom">
          <span>© KashCare · Kashsam Data Solutions</span>
          <span>Concept preview · Sample interface data only</span>
        </div>
      </footer>
    </div>
  );
}
