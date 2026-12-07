import Link from "next/link";
import { Icon, LeafMark, type IconName } from "./components/home/icons";
import PracticeDashboard from "./components/home/practice-dashboard";
import ClientProfilePreview from "./components/home/client-profile-preview";
import WorkflowTabs from "./components/home/workflow-tabs";
import PricingToggle from "./components/home/pricing-toggle";

const navLinks = [
  ["Practice", "#practice"],
  ["Clinical intelligence", "#clinical-intelligence"],
  ["For professionals", "#audiences"],
  ["Pricing", "#pricing"],
] as const;

const practiceFeatures: { icon: IconName; title: string; text: string; points: string[] }[] = [
  {
    icon: "calendar",
    title: "Bookings",
    text: "Make scheduling effortless for you and your clients.",
    points: ["Calendar and availability", "Appointment status tracking", "Reminders and client booking"],
  },
  {
    icon: "notes",
    title: "Sessions",
    text: "Keep session history and documentation connected.",
    points: ["Structured session records", "Previous and upcoming sessions", "Session notes and history"],
  },
  {
    icon: "bell",
    title: "Follow-ups",
    text: "Maintain continuity of care without loose ends.",
    points: ["Scheduled follow-ups", "Pending reminder tracking", "Follow-up status and history"],
  },
  {
    icon: "rupee",
    title: "Billing",
    text: "Stay clear on payments and practice revenue.",
    points: ["Professional invoices", "Payment and dues tracking", "Billing history and revenue"],
  },
];

const clinicalFeatures: { icon: IconName; title: string; text: string; points: string[] }[] = [
  {
    icon: "notes",
    title: "Psychological assessment tools",
    text: "Organise validated tools and client assessments in one place.",
    points: ["GAD-7 and PHQ-9", "Digital administration", "Client-wise history and score tracking"],
  },
  {
    icon: "spark",
    title: "Automated analysis",
    text: "Turn assessment scores into clear, reviewable summaries.",
    points: ["Automated score calculation", "Severity ranges where validated", "Changes across repeated assessments"],
  },
  {
    icon: "chart",
    title: "Comprehensive reports",
    text: "Create structured reports for clinical review.",
    points: ["Scores and interpretations", "Visual comparisons", "PDF export where supported"],
  },
  {
    icon: "clients",
    title: "Clinical recommendations",
    text: "Support preparation and treatment planning with reviewable insights.",
    points: ["Evidence-informed suggestions", "Areas for further exploration", "Practitioner review and approval"],
  },
];

const audiences: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "clients",
    title: "Independent psychologists & counsellors",
    text: "Build a clear, organised practice with client, session and assessment workflows in one calm workspace.",
  },
  {
    icon: "team",
    title: "Mental health clinics",
    text: "Coordinate practitioners, appointments, client records and practice operations from a shared view.",
  },
  {
    icon: "school",
    title: "Therapists & mental health professionals",
    text: "Support individual and institutional care with structured tools that adapt to the way you work.",
  },
];

const faqs = [
  {
    q: "Is KashCare only for appointment booking?",
    a: "No. Booking is one part of a broader practice system that also includes sessions, follow-ups, billing, assessments, progress tracking and clinical reports.",
  },
  {
    q: "Can it support individual practitioners and clinics?",
    a: "Yes. KashCare is designed for independent professionals as well as clinics that need shared calendars and team workflows.",
  },
  {
    q: "Does KashCare diagnose or prescribe medication?",
    a: "No. Assessment outputs and recommendations are decision-support information for practitioner review and do not replace professional clinical judgement.",
  },
  {
    q: "Are assessment tools and reports available now?",
    a: "The homepage describes the product direction. Specific assessment tools, report exports and integrations may be planned or in phased implementation.",
  },
  {
    q: "How is client information protected?",
    a: "The application uses secure authentication and session handling. Data access and retention must be configured and reviewed before real client information is added.",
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
            {navLinks.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
          </div>
          <div className="kc-nav__actions">
            <Link className="kc-nav__signin" href="/login">Sign in</Link>
            <Link className="kc-btn kc-btn--primary kc-btn--sm" href="/signup">Get started</Link>
            <details className="kc-nav__menu">
              <summary aria-label="Open menu"><span /><span /></summary>
              <div className="kc-nav__sheet">
                {navLinks.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
                <Link href="/login">Sign in</Link>
              </div>
            </details>
          </div>
        </nav>
      </header>

      <main>
        <section className="kc-hero">
          <div className="kc-wrap kc-hero__copy">
            <span className="kc-pill"><span className="kc-pill__dot" />Practice management &amp; clinical intelligence</span>
            <h1 className="kc-h1">Run your practice smarter. <span className="kc-grad-text">Deliver care with greater clarity.</span></h1>
            <p className="kc-hero__sub">
              Everything you need to manage clients, streamline appointments, conduct psychological assessments,
              generate insightful reports, and support informed clinical decisions — <strong>all in one place.</strong>
            </p>
            <div className="kc-hero__ctas">
              <Link className="kc-btn kc-btn--primary kc-btn--lg" href="/signup">
                Get started <Icon name="arrow" className="kc-btn__arrow" />
              </Link>
              <a className="kc-btn kc-btn--ghost kc-btn--lg" href="#features">Explore features</a>
            </div>
            <ul className="kc-hero__trust">
              <li><Icon name="check" />One connected workspace</li>
              <li><Icon name="check" />Built for mental health professionals</li>
              <li><Icon name="check" />Illustrative product preview</li>
            </ul>
          </div>

          <div className="kc-hero__visual">
            <PracticeDashboard />
          </div>
        </section>

        <section className="kc-strip" aria-label="Who KashCare is for">
          <div className="kc-wrap">
            <p>Built for mental health professionals</p>
            <ul>
              <li><Icon name="clients" />Psychologists</li>
              <li><Icon name="notes" />Counsellors</li>
              <li><Icon name="spark" />Therapists</li>
              <li><Icon name="team" />Clinics</li>
              <li><Icon name="school" />Schools &amp; universities</li>
            </ul>
          </div>
        </section>

        <section className="kc-section" id="practice">
          <div className="kc-wrap">
            <div className="kc-head kc-head--center">
              <span className="kc-eyebrow">Practice management</span>
              <h2 className="kc-h2">Your entire practice, organised in one place.</h2>
              <p className="kc-lead">Spend less time managing administrative tasks and more time focusing on your clients.</p>
            </div>
            <div className="kc-feature-cards kc-feature-cards--4">
              {practiceFeatures.map((feature) => (
                <article className="kc-feature-card" key={feature.title}>
                  <span className="kc-feature-card__icon"><Icon name={feature.icon} /></span>
                  <h3>{feature.title}</h3>
                  <p>{feature.text}</p>
                  <ul className="kc-checks">
                    {feature.points.map((point) => <li key={point}><Icon name="check" />{point}</li>)}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="kc-section kc-section--tint" id="features">
          <div className="kc-wrap">
            <div className="kc-head kc-head--center">
              <span className="kc-eyebrow">A connected workflow</span>
              <h2 className="kc-h2">Every practice detail, moving in one direction.</h2>
            </div>
            <WorkflowTabs />
          </div>
        </section>

        <section className="kc-section" id="clinical-intelligence">
          <div className="kc-wrap">
            <div className="kc-head kc-head--center">
              <span className="kc-eyebrow">Clinical intelligence</span>
              <h2 className="kc-h2">Go beyond practice management. Bring intelligence into your clinical workflow.</h2>
              <p className="kc-lead">Access psychological assessment tools, automated scoring, structured analysis and comprehensive reports to support your clinical work.</p>
            </div>
            <div className="kc-feature-cards kc-feature-cards--4">
              {clinicalFeatures.map((feature) => (
                <article className="kc-feature-card kc-feature-card--clinical" key={feature.title}>
                  <span className="kc-feature-card__icon"><Icon name={feature.icon} /></span>
                  <h3>{feature.title}</h3>
                  <p>{feature.text}</p>
                  <ul className="kc-checks">
                    {feature.points.map((point) => <li key={point}><Icon name="check" />{point}</li>)}
                  </ul>
                </article>
              ))}
            </div>
            <p className="kc-clinical-note">
              <Icon name="shield" />
              Insights and recommendations are decision-support information for practitioner review, not autonomous diagnosis, prescriptions or a replacement for professional clinical judgement.
            </p>
          </div>
        </section>

        <section className="kc-section kc-section--tint" id="clients">
          <div className="kc-wrap kc-feature">
            <div className="kc-feature__copy">
              <span className="kc-eyebrow">Client management</span>
              <h2 className="kc-h2">Every client. Every session. Every milestone.</h2>
              <p className="kc-lead">Keep client history, documentation and progress connected in a clear, secure profile.</p>
              <ul className="kc-checks">
                <li><Icon name="check" />Centralised client profiles</li>
                <li><Icon name="check" />Session and assessment history</li>
                <li><Icon name="check" />Notes, milestones and follow-ups</li>
                <li><Icon name="check" />Client progress tracking</li>
              </ul>
            </div>
            <ClientProfilePreview />
          </div>
        </section>

        <section className="kc-section" id="analytics">
          <div className="kc-wrap kc-feature kc-feature--reverse">
            <div className="kc-insight">
              <div className="kc-insight__head"><span>Practice analytics</span><em>Illustrative data</em></div>
              <div className="kc-insight__kpis">
                <div><small>Total clients</small><strong>128</strong><span className="up">+8 this month</span></div>
                <div><small>Sessions</small><strong>64</strong><span className="up">+12%</span></div>
                <div><small>Revenue</small><strong>₹1.1L</strong><span className="up">+8%</span></div>
              </div>
              <div className="kc-analytics-grid">
                <div>
                  <small>Client progress</small>
                  <div className="kc-mini-bars" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
                </div>
                <div>
                  <small>Practice activity</small>
                  <div className="kc-donut" aria-hidden="true"><span>82%</span></div>
                </div>
              </div>
            </div>
            <div className="kc-feature__copy">
              <span className="kc-eyebrow">Smart dashboard &amp; analytics</span>
              <h2 className="kc-h2">See your practice at a glance.</h2>
              <p className="kc-lead">Understand capacity, follow-ups, revenue and client progress through a focused practice overview.</p>
              <ul className="kc-checks">
                <li><Icon name="check" />New and active clients</li>
                <li><Icon name="check" />Upcoming and completed sessions</li>
                <li><Icon name="check" />Pending follow-ups and monthly revenue</li>
                <li><Icon name="check" />Assessment and progress analytics</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="kc-section kc-section--tint" id="audiences">
          <div className="kc-wrap">
            <div className="kc-head kc-head--center">
              <span className="kc-eyebrow">Who KashCare is for</span>
              <h2 className="kc-h2">For individual professionals and connected clinics.</h2>
            </div>
            <div className="kc-audience-cards">
              {audiences.map((audience) => (
                <article className="kc-audience-card" key={audience.title}>
                  <span><Icon name={audience.icon} /></span>
                  <h3>{audience.title}</h3>
                  <p>{audience.text}</p>
                  <Link className="kc-link" href="/signup">Get started <Icon name="arrow" /></Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="kc-section" id="privacy">
          <div className="kc-wrap kc-privacy">
            <div>
              <span className="kc-eyebrow">Privacy &amp; security</span>
              <h2 className="kc-h2">Your clients&apos; trust comes first.</h2>
            </div>
            <div className="kc-privacy__points">
              <article><Icon name="shield" /><div><h3>Confidential client records</h3><p>Organise sensitive information with care and clear access boundaries.</p></div></article>
              <article><Icon name="lock" /><div><h3>Secure authentication</h3><p>Use secure sign-in and session handling across your practice.</p></div></article>
              <article><Icon name="team" /><div><h3>Role-based access</h3><p>Control the information available to practitioners and team members.</p></div></article>
              <p className="kc-fineprint">Only verified application capabilities are described here. No certification or regulatory compliance claim is made.</p>
            </div>
          </div>
        </section>

        <section className="kc-section kc-section--tint" id="pricing">
          <div className="kc-wrap">
            <div className="kc-head kc-head--center">
              <span className="kc-eyebrow">Pricing</span>
              <h2 className="kc-h2">Simple plans for every practice.</h2>
              <p className="kc-lead">We are finalising pricing for individual practices and clinics.</p>
            </div>
            <PricingToggle />
          </div>
        </section>

        <section className="kc-section" id="faq">
          <div className="kc-wrap kc-faq">
            <div className="kc-head">
              <span className="kc-eyebrow">FAQ</span>
              <h2 className="kc-h2">Questions, answered.</h2>
              <p className="kc-lead">Clear answers for practitioners evaluating KashCare.</p>
            </div>
            <div className="kc-faq__list">
              {faqs.map((faq) => (
                <details className="kc-faq__item" key={faq.q}>
                  <summary>{faq.q}<span className="kc-faq__chev" aria-hidden="true" /></summary>
                  <p>{faq.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="kc-section kc-section--tight">
          <div className="kc-wrap">
            <div className="kc-cta">
              <h2>Everything your practice needs, all in one place.</h2>
              <p>From appointments and billing to assessments and clinical insights, bring your entire practice together.</p>
              <div className="kc-hero__ctas">
                <Link className="kc-btn kc-btn--light kc-btn--lg" href="/signup">Get started <Icon name="arrow" /></Link>
                <a className="kc-btn kc-btn--outline-light kc-btn--lg" href="#features">Explore KashCare</a>
              </div>
              <strong>Manage your practice. Understand your clients. Make every session count.</strong>
            </div>
          </div>
        </section>
      </main>

      <footer className="kc-footer">
        <div className="kc-wrap kc-footer__grid">
          <div className="kc-footer__brand">
            <Link className="kc-logo" href="/"><span className="kc-logo__mark"><LeafMark /></span>KashCare</Link>
            <p>A practice management and clinical intelligence platform for mental health professionals.</p>
            <a className="kc-link" href="https://kashsam.ai" target="_blank" rel="noreferrer">A Kashsam Data Solutions product <Icon name="arrow" /></a>
          </div>
          <div><h3>Product</h3><a href="#practice">Practice management</a><a href="#clinical-intelligence">Clinical intelligence</a><a href="#pricing">Pricing</a></div>
          <div><h3>Account</h3><Link href="/signup">Get started</Link><Link href="/login">Sign in</Link><Link href="/forgot-password">Reset password</Link></div>
          <div><h3>Information</h3><a href="#privacy">Privacy &amp; security</a><span>Terms · coming soon</span></div>
        </div>
        <div className="kc-wrap kc-footer__bottom"><span>© KashCare · Kashsam Data Solutions</span><span>Product previews use illustrative data only</span></div>
      </footer>
    </div>
  );
}
