import { Suspense } from "react";
import { notFound } from "next/navigation";
import WorkspaceShell from "@/app/components/workspace/workspace-shell";
import TodayView from "@/app/components/practice/today-view";
import ClientDirectory from "@/app/components/practice/client-directory";
import ClientProfileView from "@/app/components/practice/client-profile-view";
import EpisodeView from "@/app/components/practice/episode-view";
import NoteEditor from "@/app/components/practice/note-editor";
import AuditView from "@/app/components/practice/audit-view";
import CalendarView from "@/app/components/practice/calendar-view";
import { AvailabilityView, BookingRequestsView, WaitlistView } from "@/app/components/practice/schedule-views";
import { BookingShell, ClinicianBookingView, PracticeBookingView } from "@/app/components/booking/booking-views";
import { CancelForm } from "@/app/components/booking/booking-form";
import { bookingText } from "@/app/lib/i18n/booking";
import { DataRequestsView, PrivacySettingsView } from "@/app/components/practice/data-rights-views";
import { PrivacyNoticeView } from "@/app/components/booking/booking-views";
import { contactFromSettings } from "@/app/lib/privacy-contact";
import * as fx from "./fixtures";
import type { AuditFilters } from "@/app/lib/practice-types";

/**
 * Development only: renders the practice screens with fictional data so they
 * can be reviewed without a database. Returns 404 in production builds.
 * /dev/practice-preview?view=today|today-admin|clients|client|episode|episode-signed|
 *   episode-notes|episode-plan|episode-plan-empty|episode-assessments|note-draft|note-signed|note-amend|client-admin|audit|audit-client|audit-empty|
 *   calendar|calendar-day|calendar-team|calendar-mine|requests|waitlist|availability|
 *   data-requests|data-requests-clinician|data-requests-closed|privacy-settings|privacy-settings-readonly|client-restricted|
 *   book-practice|book-clinician|book-form|book-cancel|book-privacy|book-privacy-hi (public pages, no workspace frame)
 */
const NO_FILTERS: AuditFilters = { from: "", to: "", actor: "", action: "", entity: "", client: "", before: null };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function PreviewPage({ searchParams }: { searchParams: SearchParams }) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Suspense fallback={null}>
      <Preview searchParams={searchParams} />
    </Suspense>
  );
}

async function Preview({ searchParams }: { searchParams: SearchParams }) {
  const view = String((await searchParams).view ?? "today");
  if (view.startsWith("book-")) return <PublicPreview view={view} />;
  const active = view.startsWith("data-requests") || view.startsWith("privacy") ? "privacy" : view.startsWith("today") ? "home" : view.startsWith("note") ? "sessions" : view.startsWith("audit") ? "audit" : view.startsWith("calendar") || ["requests", "waitlist", "availability"].includes(view) ? "schedule" : "clients";
  let content;
  switch (view) {
    case "today-admin":
      content = <TodayView data={fx.adminToday} now={fx.PREVIEW_NOW} />;
      break;
    case "clients":
      content = (
        <ClientDirectory
          clients={fx.clients}
          filters={{ q: "", status: "active", clinician: "" }}
          clinicians={fx.clinicians}
          canCreate
          canPickClinician
          showClinicianColumn
          people={{ one: "Client", many: "Clients" }}
          today={fx.PREVIEW_DAY}
        />
      );
      break;
    case "client":
      content = <ClientProfileView data={fx.profile} today={fx.PREVIEW_DAY} />;
      break;
    case "client-admin":
      content = <ClientProfileView data={fx.adminProfile} today={fx.PREVIEW_DAY} />;
      break;
    case "data-requests":
      content = <DataRequestsView data={fx.dataRequestsPage} today={fx.PREVIEW_DAY} retentionYears={3} />;
      break;
    case "data-requests-clinician":
      content = <DataRequestsView data={{ ...fx.dataRequestsPage, practice: fx.practice, holds: null, canAdmin: false, missingContact: true }} today={fx.PREVIEW_DAY} retentionYears={3} />;
      break;
    case "data-requests-closed":
      content = <DataRequestsView data={{ ...fx.dataRequestsPage, requests: fx.closedRequests, filter: "closed", holds: [] }} today={fx.PREVIEW_DAY} retentionYears={3} />;
      break;
    case "privacy-settings":
      content = <PrivacySettingsView settings={fx.privacySettings} contact={contactFromSettings(fx.privacySettings)} origin="http://localhost:3000" canEdit />;
      break;
    case "privacy-settings-readonly":
      content = <PrivacySettingsView settings={{ ...fx.privacySettings, bookingLive: false }} contact={contactFromSettings(fx.privacySettings)} origin="http://localhost:3000" canEdit={false} />;
      break;
    case "client-restricted":
      content = <ClientProfileView data={fx.restrictedProfile} today={fx.PREVIEW_DAY} />;
      break;
    case "audit":
      content = <AuditView events={fx.auditEvents} filters={NO_FILTERS} members={fx.members} clientLabel={null} />;
      break;
    case "audit-client":
      content = <AuditView events={fx.auditEvents.filter((e) => e.clientId)} filters={{ ...NO_FILTERS, client: fx.profile.client.id }} members={fx.members} clientLabel="C-0001" />;
      break;
    case "audit-empty":
      content = <AuditView events={[]} filters={{ ...NO_FILTERS, action: "delete" }} members={fx.members} clientLabel={null} />;
      break;
    case "calendar":
      content = <CalendarView data={fx.calendarWeek} now={fx.PREVIEW_NOW.toISOString()} />;
      break;
    case "calendar-day":
      content = <CalendarView data={{ ...fx.calendarWeek, view: "day", days: [fx.PREVIEW_DAY], sessions: fx.calendarSessions.filter((s) => s.startsAt.startsWith(fx.PREVIEW_DAY)) }} now="2026-12-14T06:30:00.000Z" />;
      break;
    case "calendar-team":
      content = <CalendarView data={{ ...fx.calendarWeek, view: "team", days: [fx.PREVIEW_DAY], sessions: fx.calendarSessions.filter((s) => s.startsAt.startsWith(fx.PREVIEW_DAY)) }} now={fx.PREVIEW_NOW.toISOString()} />;
      break;
    case "calendar-mine":
      content = (
        <CalendarView
          data={{ ...fx.calendarWeek, practice: fx.practice, clinicianFilter: fx.clinicians[0].id, bookableClinicians: [fx.clinicians[0]], sessions: fx.calendarWeek.sessions.filter((s) => s.clinicianId === fx.clinicians[0].id) }}
          now={fx.PREVIEW_NOW.toISOString()}
        />
      );
      break;
    case "requests":
      content = <BookingRequestsView pending={fx.bookingRequests} recent={fx.handledRequests} clients={fx.clientOptions} />;
      break;
    case "waitlist":
      content = <WaitlistView entries={fx.waitlist} clients={fx.clientOptions} clinicians={fx.clinicians} bookable={fx.clinicians} today={fx.PREVIEW_DAY} />;
      break;
    case "availability":
      content = <AvailabilityView data={fx.availability} today={fx.PREVIEW_DAY} origin="http://localhost:3000" />;
      break;
    case "episode":
      content = <EpisodeView data={fx.episode} />;
      break;
    case "episode-signed":
      content = <EpisodeView data={{ ...fx.episode, intake: fx.episode.intake && { ...fx.episode.intake, status: "signed", signedAt: "2026-11-03T12:00:00+05:30" } }} />;
      break;
    case "episode-notes":
      content = <EpisodeView data={{ ...fx.episode, tab: "notes", intake: null, sessionOptions: [...fx.noteBaseSessions, { sessionId: "00000000-0000-4000-8000-000000000105", startsAt: "2026-12-10T16:00:00+05:30", endsAt: "2026-12-10T16:50:00+05:30", mode: "video", status: "completed", clinicianName: "Dr. Mehr Example", noteId: null }] }} />;
      break;
    case "episode-plan":
      content = <EpisodeView data={{ ...fx.episode, tab: "plan", intake: null, plan: fx.plan }} />;
      break;
    case "episode-plan-empty":
      content = <EpisodeView data={{ ...fx.episode, tab: "plan", intake: null, plan: null }} />;
      break;
    case "episode-assessments":
      content = <EpisodeView data={{ ...fx.episode, tab: "assessments", intake: null, assessments: { results: fx.results, definitions: fx.definitions } }} />;
      break;
    case "note-draft":
      content = <NoteEditor data={fx.noteDraft} />;
      break;
    case "note-signed":
      content = <NoteEditor data={fx.noteSigned} />;
      break;
    case "note-amend":
      content = <NoteEditor data={fx.noteAmend} />;
      break;
    default:
      content = <TodayView data={fx.today} now={fx.PREVIEW_NOW} />;
  }
  // A static stand-in for the signed-in account badge (PracticeShell needs a session).
  const account = (
    <span className="ka-topbar__profile">
      <span className="ka-avatar2 ka-avatar2--primary ka-avatar2--md" aria-hidden="true">
        DM
      </span>
      <span className="ka-topbar__who">
        <strong>Dr. Mehr Example</strong>
        <small>Clinician · Chinar Wellness Clinic (preview)</small>
      </span>
    </span>
  );
  return (
    <WorkspaceShell active={active} account={account}>
      {content}
    </WorkspaceShell>
  );
}

function PublicPreview({ view }: { view: string }) {
  const t = bookingText("en");
  const clinician = fx.publicPage.clinicians[0];
  switch (view) {
    case "book-clinician":
      return <ClinicianBookingView t={t} page={fx.publicPage} clinician={clinician} slots={fx.publicSlots} from={fx.PREVIEW_DAY} today={fx.PREVIEW_DAY} selected={null} />;
    case "book-form":
      return <ClinicianBookingView t={t} page={fx.publicPage} clinician={clinician} slots={fx.publicSlots} from={fx.PREVIEW_DAY} today={fx.PREVIEW_DAY} selected={fx.publicSlots[1]} />;
    case "book-privacy":
    case "book-privacy-hi":
      return <PrivacyNoticeView t={t} contact={contactFromSettings(fx.privacySettings)} slug={fx.privacySettings.practiceSlug} language={view === "book-privacy-hi" ? "hi" : "en"} />;
    case "book-cancel":
      return (
        <BookingShell t={t}>
          <h1 className="kb-title">{t.cancelTitle}</h1>
          <CancelForm t={t} />
        </BookingShell>
      );
    default:
      return <PracticeBookingView t={t} page={fx.publicPage} />;
  }
}
