import Link from "next/link";
import type { ReactNode } from "react";
import { BookingForm } from "./booking-form";
import { fill, type BookingText } from "@/app/lib/i18n/booking";
import { privacyNotice, type PrivacyContact } from "@/app/lib/privacy-notice";
import type { ConsentLanguage } from "@/app/lib/consent-templates";
import type { PublicBookingPage, PublicClinician, PublicSlot } from "@/app/lib/server/booking";
import { addDays, istDateOf } from "@/app/lib/schedule";

/**
 * Public booking screens. Plain server-rendered pages: choosing a time is a
 * link, so they work on any phone and with JavaScript off (the form needs it
 * only to show errors inline).
 */

const dayFmt = (lang: string) => new Intl.DateTimeFormat(`${lang}-IN`, { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
const timeFmt = (lang: string) => new Intl.DateTimeFormat(`${lang}-IN`, { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

export function slotLabel(t: BookingText, slot: string) {
  return `${dayFmt(t.langCode).format(new Date(slot))}, ${timeFmt(t.langCode).format(new Date(slot))}`;
}

export function BookingShell({ t, practice, children }: { t: BookingText; practice?: { slug: string; name: string; city: string | null }; children: ReactNode }) {
  return (
    <div className="kb-page" lang={t.langCode}>
      <header className="kb-head">
        {practice ? (
          <Link href={`/book/${practice.slug}`} className="kb-practice">
            <strong>{practice.name}</strong>
            {practice.city && <small>{practice.city}</small>}
          </Link>
        ) : (
          <strong className="kb-practice">KashCare</strong>
        )}
      </header>
      <main className="kb-main">{children}</main>
      <footer className="kb-foot">
        <span>{t.timesIn}</span>
        <Link href="/book/cancel">{t.cancelLink}</Link>
        {practice && <Link href={`/book/${practice.slug}/privacy`}>{t.privacyLink}</Link>}
        <span>{t.poweredBy}</span>
      </footer>
    </div>
  );
}

export function BookingUnavailable({ t }: { t: BookingText }) {
  return (
    <BookingShell t={t}>
      <section className="kb-card">
        <h1>{t.notFoundTitle}</h1>
        <p>{t.notFoundBody}</p>
      </section>
    </BookingShell>
  );
}

export function PracticeBookingView({ t, page }: { t: BookingText; page: PublicBookingPage }) {
  return (
    <BookingShell t={t} practice={page.practice}>
      <h1 className="kb-title">{fill(t.bookAt, { practice: page.practice.name })}</h1>
      {page.practice.intro && <p className="kb-intro">{page.practice.intro}</p>}
      <h2 className="kb-subtitle">{t.chooseClinician}</h2>
      {page.clinicians.length === 0 ? (
        <p className="kb-card">{t.noTimes}</p>
      ) : (
        <ul className="kb-clinicians">
          {page.clinicians.map((c) => (
            <li key={c.slug}>
              <Link href={`/book/${page.practice.slug}/${c.slug}`} className="kb-card kb-clinician">
                <span className="kb-avatar" aria-hidden="true">
                  {c.name
                    .split(/\s+/)
                    .filter((part) => !/^dr\.?$/i.test(part))
                    .slice(0, 2)
                    .map((part) => part[0])
                    .join("")}
                </span>
                <span>
                  <strong>{c.name}</strong>
                  <small>
                    {fill(t.minutes, { minutes: c.minutes })} · {c.modes.map((m) => t.modes[m]).join(", ")}
                  </small>
                  {c.intro && <span className="kb-clinician__intro">{c.intro}</span>}
                </span>
                <span className="kb-link">{t.seeTimes} →</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </BookingShell>
  );
}

export function ClinicianBookingView({
  t,
  page,
  clinician,
  slots,
  from,
  today,
  selected,
}: {
  t: BookingText;
  page: PublicBookingPage;
  clinician: PublicClinician;
  slots: PublicSlot[];
  from: string;
  today: string;
  selected: PublicSlot | null;
}) {
  const base = `/book/${page.practice.slug}/${clinician.slug}`;
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const byDay = new Map(days.map((d) => [d, slots.filter((s) => istDateOf(s.startsAt) === d)]));
  const hasAny = slots.length > 0;
  const time = timeFmt(t.langCode);
  const day = dayFmt(t.langCode);

  return (
    <BookingShell t={t} practice={page.practice}>
      <h1 className="kb-title">{fill(t.bookWith, { name: clinician.name })}</h1>
      <p className="kb-meta">
        {fill(t.minutes, { minutes: clinician.minutes })} · {clinician.modes.map((m) => t.modes[m]).join(", ")}
      </p>
      {clinician.intro && <p className="kb-intro">{clinician.intro}</p>}

      {selected ? (
        <BookingForm
          t={t}
          practice={page.practice.slug}
          practiceName={page.practice.name}
          clinician={clinician.slug}
          slot={selected.startsAt}
          slotLabel={slotLabel(t, selected.startsAt)}
          modes={selected.modes}
          changeHref={`${base}?from=${from}`}
        />
      ) : (
        <section className="kb-card" aria-labelledby="kb-times">
          <div className="kb-week">
            <h2 id="kb-times">{t.chooseTime}</h2>
            <nav aria-label={t.chooseTime}>
              {from > today ? (
                <Link className="kb-link" href={`${base}?from=${addDays(from, -7) < today ? today : addDays(from, -7)}`}>
                  ← {t.earlier}
                </Link>
              ) : (
                <span className="kb-link is-disabled" aria-disabled="true">
                  ← {t.earlier}
                </span>
              )}
              <Link className="kb-link" href={`${base}?from=${addDays(from, 7)}`}>
                {t.later} →
              </Link>
            </nav>
          </div>
          {!hasAny && <p className="kb-hint">{t.noTimesThisWeek}</p>}
          <ol className="kb-days">
            {days.map((d) => {
              const list = byDay.get(d) ?? [];
              if (list.length === 0) return null;
              return (
                <li key={d}>
                  <h3>{day.format(new Date(`${d}T12:00:00+05:30`))}</h3>
                  <ul className="kb-slots">
                    {list.map((s) => (
                      <li key={s.startsAt}>
                        <Link href={`${base}?from=${from}&slot=${encodeURIComponent(s.startsAt)}#details`} className="kb-slot" aria-label={slotLabel(t, s.startsAt)}>
                          {time.format(new Date(s.startsAt))}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </BookingShell>
  );
}

/** A practice's privacy notice (DPDP), in English or Hindi, with its grievance contact. */
export function PrivacyNoticeView({ t, contact, slug, language }: { t: BookingText; contact: PrivacyContact; slug: string; language: ConsentLanguage }) {
  const notice = privacyNotice(contact, language);
  const other: ConsentLanguage = language === "hi" ? "en" : "hi";
  return (
    <BookingShell t={t} practice={{ slug, name: contact.name, city: contact.city }}>
      <article className="kb-notice" lang={language}>
        <p className="kb-notice__lang" lang={other}>
          <Link href={`/book/${slug}/privacy${other === "hi" ? "?lang=hi" : ""}`}>{other === "hi" ? "हिन्दी में पढ़ें" : "Read in English"}</Link>
        </p>
        <h1 className="kb-title">{notice.title}</h1>
        <p className="kb-intro">{notice.intro}</p>
        {notice.sections.map((section) => (
          <section key={section.heading} className="kb-notice__section">
            <h2>{section.heading}</h2>
            <ul>
              {section.body.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        ))}
        <section className="kb-card kb-notice__contact" aria-labelledby="kb-grievance">
          <h2 id="kb-grievance">{notice.contactHeading}</h2>
          {contact.officer || contact.email || contact.phone ? (
            <dl>
              {contact.officer && (
                <div>
                  <dt>{notice.labels.officer}</dt>
                  <dd>{contact.officer}</dd>
                </div>
              )}
              {contact.email && (
                <div>
                  <dt>{notice.labels.email}</dt>
                  <dd>
                    <a href={`mailto:${contact.email}`}>{contact.email}</a>
                  </dd>
                </div>
              )}
              {contact.phone && (
                <div>
                  <dt>{notice.labels.phone}</dt>
                  <dd>
                    <a href={`tel:${contact.phone}`}>{contact.phone}</a>
                  </dd>
                </div>
              )}
            </dl>
          ) : (
            <p>{notice.noContact}</p>
          )}
        </section>
      </article>
    </BookingShell>
  );
}
