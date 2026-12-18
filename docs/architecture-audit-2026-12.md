# KashCare: technical audit and architecture proposal

*16 December 2026. Covers the `Kashcare` repository on `main`, including the uncommitted DPDP data-rights step.*

This responds to the brief "KashCare – complete product re-architecture & development". As the brief asks, it covers what exists today, what is missing, what should be kept, migrated or rebuilt, and a proposed order of work. **No code has been changed for it.** Implementation waits for the architecture decision in section 6.

---

## 1. Summary

- KashCare is no longer a static prototype. Over the last six build steps it has gained a **real, tested, multi-tenant clinical database**:
  - 30 tables with row-level security forced on every one;
  - an append-only audit trail;
  - consent, episodes, notes, treatment plans, assessments, scheduling, public booking and DPDP data rights.
- About half of the app's screens use that database. The other half (sessions, the assessment library, worksheets, reports, payments, insights) still run on **browser-only demo data**. They look finished but aren't functional. That's the biggest gap against the brief's rule "do not treat static demo data as real functionality".
- The brief asks for a new stack: a React + Vite frontend, a NestJS API and Prisma or Drizzle. **The database layer should be kept whichever stack is chosen.** It is the most valuable and most security-critical part of the code, and it is tested against the real migrations.
- My recommendation (section 6) is to keep the current Next.js + Supabase application and close the gaps in it. Moving to Vite + NestJS is workable, but only on the condition that the API still runs every query as the signed-in user, so database security keeps enforcing tenant isolation. Otherwise the move swaps a database-enforced guarantee for one that depends on application code.

---

## 2. What exists today (verified)

### Stack

| Layer | Today |
|---|---|
| Web app | Next.js 16.4 (App Router, server components, server actions), React 19.3, TypeScript |
| Styling | Hand-written CSS design system (`design-system.css`, `ui.css`, `workspace.css`, about 5,000 lines) plus about 9,300 lines of marketing and global CSS. Tailwind 4 is installed but barely used. Shared Kashsam fonts, radii and motion; teal palette. |
| Auth | Supabase Auth (email and password, password reset, optional MFA enforced in the database) |
| Database | Supabase Postgres. 10 SQL migrations (about 5,800 lines). Schemas: `kashcare` (tables and API functions), `kashcare_private` (helpers, never exposed), `kashcare_booking` (the only functions anonymous visitors can call) |
| Validation | Zod 4, with each schema shared by its form and server action |
| Tests | Vitest: 231 tests, about 160 of them database tests running the real migrations in PGlite as Supabase's `authenticated`, `anon` and `service_role` roles. Playwright: 103 tests on desktop and phone. |
| Size | About 20,600 lines of TypeScript/TSX |
| Dependencies | 7 runtime packages. `npm audit`: 0 known vulnerabilities (16 Dec 2026). |

### Database (real and tested)

- **Tenancy:**
  - three practice types: solo, clinic and campus. Locations exist for branches;
  - 7 roles: owner, clinic admin, clinician, front desk, campus coordinator, plus client and guardian (reserved);
  - invitations with hashed one-time tokens.
- **Isolation:**
  - every row carries `tenant_id`;
  - links are composite `(tenant_id, id)` foreign keys, so a reference into another practice is impossible;
  - RLS is forced on every table; anonymous users get nothing;
  - no hard deletes.
- **Clinical records:**
  - readable only through `read_*` functions, which check the care team and log every read;
  - signed notes are immutable, and changes are append-only amendments;
  - clinical records are soft-deleted with a reason.
- **Audit:** append-only, even for the service role. It records who, what, when, from where and why, and which fields changed but never their values.
- **Consent:** separate purposes (therapy, data processing, information sharing, telehealth), versioned wording, English and Hindi for the DPDP notice. A minor's consent has to come from a guardian with legal authority, and the database enforces this.
- **Scheduling:** sessions, group sessions, recurrence, availability, time off, waitlist, public booking pages with rate limits, and double-booking prevention in the database.
- **DPDP data rights:** request log, JSON export, erasure with a retention hold, and a public privacy notice.
- **Secrets:** the app always calls the database as the signed-in user. The service-role key is read only by the seed script, and a test enforces this.

### Screens

| Works on the database (with `NEXT_PUBLIC_KASHCARE_TENANCY=v1`) | Demo only (browser storage, no database) |
|---|---|
| Sign-up, onboarding, team and invitations | Sessions & notes overview page |
| Today dashboard (sessions, note queue, consent gaps, follow-ups, overdue invoices) | Assessment library, live administration, results |
| Clients: list, profile, lifecycle, guardians, consent | Worksheets & activities |
| Episodes: intake, notes (SOAP, DAP, free-form, closure), sign and amend, treatment plans and goals, PHQ-9 and GAD-7 within an episode | Reports builder |
| Calendar (day, week, team), booking requests, waitlist, hours and booking page | Payments / finances |
| Public booking and cancellation pages | Practice insights |
| Audit log viewer and CSV export | Role picker (`/choose-role`) |
| Privacy and data requests, client export and erasure, public privacy notice | `/form/<scale>` client self-check (not tied to a practice) |

The marketing site (home, pricing, ROI calculator) is static by design.

### Environment variables (names only)

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `NEXT_PUBLIC_KASHCARE_TENANCY` (public); `NEXT_PUBLIC_SITE_URL` (optional); `SUPABASE_SERVICE_ROLE_KEY` (seed script only); `KASHCARE_SEED_TARGET`, `KASHCARE_DEMO_PASSWORD` and `KASHCARE_PRODUCTION_SUPABASE_URL` (seed safety checks). **There is no `.env.local` yet, so none of this has run against a live Supabase project.** All database behaviour has been verified only in PGlite.

---

## 3. Gaps against the brief

| Area (brief section) | Today | Missing |
|---|---|---|
| Organisations (4) | Solo, clinic and campus practices; locations; roles; invitations | Workspace switcher (the app uses the user's first practice); per-branch access rules; practitioner profile pages |
| App shell (5) | Sidebar, top bar, mobile bottom navigation | Global search, notifications, quick actions; the separate "Clinical Notes", "Treatment Plans" and "Client Progress" sections (today these live inside episodes) |
| Clients (6) | Most fields, lifecycle, guardians, consent, episodes | Client timeline; document attachments (the table exists, but there's no storage bucket or upload); progress view |
| Assessment library (7) | PHQ-9 and GAD-7 scoring in the database; a demo catalogue with licence notes | Searchable catalogue in the database, versioned items and scoring, licence records, assignments with secure client links, subscales, PDF reports, history charts, practitioner observations and approval |
| Questionnaire builder (8) | `custom` assessment type in the schema | Builder UI, question types, conditional logic, versioning, clear labelling as "not a validated instrument" |
| Clinical notes (9) | Templates, sign and lock, amendments, link to sessions and goals | Practitioner-created templates; draft version history (only signed versions are preserved) |
| Treatment plans (10) | Goals, interventions, progress, review dates | Short- and long-term objectives, linking assessment findings to goals |
| Resources (11) | Demo catalogue only | Resource library with distribution rights, assignment, completion tracking |
| Client portal (12) | Roles reserved; no portal | Everything |
| Scheduling (13) | Mostly complete | Reminders (no message sending yet); external calendar sync |
| Billing (14) | Tables for invoices, items and payments; demo screen | Invoice workflow, packages, discounts, balances, reports, payment provider adapter. This was planned as Step 6. |
| Analytics (5, 19) | Demo screen | Real reports built from the database |
| AI assistance (15) | None (Phase 1 kept AI out on purpose) | Optional, modular, practitioner-approved drafting, only with consent and a data-processing agreement |
| API docs (3, 21) | None. Server actions and database functions are the API. | OpenAPI/Swagger if external consumers are needed |

---

## 4. Architectural problems and limitations

1. **Two parallel apps.** The demo store (`app/lib/demo-store.ts`, `demo-data.ts`) and the real database screens live side by side, switched by an environment flag. Demo screens look complete, which goes against brief rules 2 and 3. Each needs connecting to the database, or labelling "Demo" until it is.
2. **Assessments are defined twice.** Once in `app/lib/assessments.ts` for the demo, and once as `kashcare.assessments` rows (jsonb items and scoring) in the database. The database model has no separate versions, licences, assignments, subscales or reports.
3. **Single practice per user in the UI.** The data model supports several memberships, but the screens use the first one.
4. **Global CSS is large.** It's consistent, but the marketing stylesheet alone is about 5,900 lines. It works, but it's harder to maintain than component-scoped styles or Tailwind utilities.
5. **No outbound messaging.** Email is a mock adapter; there's no SMS or WhatsApp. Reminders and portal invitations depend on this.
6. **No background jobs.** Reminders, retention-due checks and report generation need a scheduled worker, such as Supabase cron or an Edge Function.
7. **Never run on live infrastructure.** The migrations, RLS and functions are tested in PGlite only, which is the main risk before any launch.

### Security review

| Strength | Gap |
|---|---|
| RLS forced on every table, with composite tenant keys | No HTTP security headers (Content-Security-Policy, frame-ancestors, HSTS, Referrer-Policy) in `next.config.ts` |
| Database checks roles again behind every server action | MFA is optional for every role |
| Audited reads of clinical records; append-only audit | No idle-session timeout |
| No PHI in logs; `log.ts` strips values and database error text | No application-level rate limiting on sign-in (relies on Supabase defaults) |
| Service-role key unused by the app; enforced by a test | Document storage not built (needs a private bucket and short-lived signed URLs) |
| Demo login disabled in production builds | Demo login has fixed credentials in code (dev only, but remove before launch) |
| 0 known dependency vulnerabilities | No backup and restore drill, and no incident or breach runbook |

---

## 5. Retain, migrate, rebuild

| Part | Decision | Why |
|---|---|---|
| Database schema, RLS, functions, triggers, migrations | **Retain** (extend for assessments, portal, billing) | Tested, tenant-safe, and independent of the frontend. Any frontend or API can sit on it. |
| Database and unit test suites | **Retain** | They are the safety net for every later change. |
| Brand, design tokens, Kashsam foundations | **Retain** | Required by the brief and by the earlier decision to share foundations with KashPadhai. |
| Database-backed screens (clients, episodes, notes, plans, calendar, booking, audit, privacy) | **Retain** (or port, if the stack changes) | Working and tested; the brief says not to destroy useful work. |
| Demo screens (assessment library, worksheets, reports, payments, insights, sessions overview) | **Rebuild** on the database | They don't persist anything; their layouts can be reused. |
| `app/lib/assessments.ts` scoring and catalogue | **Migrate** into versioned database records | One source of truth, so completed assessments stay reproducible. |
| Demo store and role picker | **Retire** once each screen is connected | Avoids two sources of truth. |
| Marketing site | **Retain** | Separate concern; can stay as it is under any app stack. |

---

## 6. The stack decision

The brief asks for React + Vite + TanStack Query, a NestJS REST API with Swagger, and Prisma or Drizzle. These are the trade-offs.

**What a separate API changes about security.**
- Today every query runs as the signed-in user, so Postgres itself refuses another practice's rows even if application code has a bug.
- A NestJS API usually connects as one privileged database user. Unless it switches to the caller's identity inside each transaction (`set local role authenticated` plus the caller's JWT claims), RLS stops protecting anything, and tenant isolation then depends on every query being written correctly.
- Drizzle can do the per-transaction switch cleanly. Prisma makes it awkward.
- Neither ORM can express the existing security-definer functions, triggers and policies, so the SQL migrations would stay hand-written either way.

**Options:**

| | A. Keep Next.js + Supabase (recommended) | B. Vite SPA + NestJS on the same database | C. Full rewrite as briefed (Prisma) |
|---|---|---|---|
| Database and RLS | Kept as is | Kept; NestJS calls the same functions as the user (Drizzle, per-request claims) | Re-modelled in Prisma; RLS likely bypassed |
| Existing screens | Kept and extended | Ported screen by screen; Next.js keeps marketing and public booking until replaced | Rebuilt |
| API docs | A versioned REST layer (route handlers + OpenAPI) added only where needed, such as the client portal, integrations and a future mobile app | Swagger from NestJS | Swagger from NestJS |
| Time to the brief's Phase 2–3 features | Shortest: work goes straight into features | Longer: about one phase spent reaching parity first | Longest, and loses tested security logic |
| Main risk | Next.js is outside the brief's preferred stack | Getting the per-request identity right; two deployables | Regressions in tenant isolation; months of rework |

**Recommendation: A.** The brief's goals (modular domains, independent layers, API documentation, testability) are already met or can be added incrementally. The database is the backend, with clear domain modules, and the web app stays thin. If a separate API is a firm requirement, for a mobile app or because the team prefers NestJS, choose **B**, not C. **B** keeps the database and tests unchanged and moves one module at a time.

---

## 7. Proposed sequence (from where the project is now)

The brief's Phase 1 (audit, architecture, database, auth, multi-tenancy) is largely done. The plan below maps the rest of the brief onto the current state. Each phase ends with typecheck, lint, unit, database and end-to-end tests, migration checks, role-permission tests and a mobile check, then stops for review.

| Phase | Scope |
|---|---|
| **0. Go live on a development database** | Your development Supabase keys; apply the migrations; run the seed; fix whatever differs from PGlite. Add security headers. Commit the DPDP step. |
| **1. Shell and honesty pass** | Workspace switcher, global search, notifications, quick actions. Every remaining demo screen is either connected or clearly labelled "Demo". |
| **2. Billing** (was Step 6) | Invoices from sessions, packages, discounts, payments (mock provider adapter), balances, GST fields, clinic financial reports. Private document storage with signed URLs (receipts and client documents). |
| **3. Assessment library** | Versioned catalogue (`assessments`, `assessment_versions`, `assessment_licences`, items, scoring configuration, subscales), favourites, assignment with secure client links, scoring engine driven by the stored configuration, reports with practitioner observations and approval, history charts, PDF. Ship only instruments whose licence permits digital use, with scoring taken from the published manuals. Licensed instruments can be imported only when a practice records its licence. |
| **4. Questionnaire builder, resources, client portal** | Builder with question types, conditions and versions, labelled as non-validated. Resource library with distribution rights. Client portal (appointments, assigned assessments, intake, homework, shared documents), with no access to private notes. Messaging adapter for reminders (neutral text only). |
| **5. Notes and plans depth, analytics** | Practitioner templates, draft version history, short- and long-term objectives, assessment findings linked to goals without turning scores into diagnoses. Real reports and analytics. |
| **6. Optional AI assistance and production readiness** | Drafting aids that are off by default, run only after practice consent and a data-processing agreement, and are never saved without practitioner approval. Backups and a restore drill, monitoring, breach runbook, load testing, seed data and README (was Step 7). |

---

## 8. Decisions (16 December 2026)

1. **Stack: option B.**
   - A new React + Vite therapist app and a NestJS REST API (with OpenAPI/Swagger), built on the **existing** database, migrations, row-level security and tests.
   - The API runs every query as the signed-in user (`set local role authenticated` plus the caller's JWT claims, per transaction, using Drizzle). Database security therefore keeps enforcing tenant isolation.
   - Next.js keeps the marketing site and public booking until those are replaced. Screens move to the new app one module at a time.
2. **Order:** the assessment library comes first after going live on a development database. Billing follows.
3. **Campus practices** stay, alongside individual practitioners and clinics.
4. **AI assistance** comes in the last phase only: off by default, enabled only with practice consent and a data-processing agreement, never saved without practitioner approval, and never producing diagnoses.

## 9. Foundation plan for option B (next phase, for review)

- **Repository:** an npm-workspaces monorepo.
  - `apps/web`: today's Next.js app, moved without behaviour changes.
  - `apps/app`: the new Vite therapist app.
  - `apps/api`: NestJS.
  - `packages/db`: the SQL migrations, PGlite test harness and generated Drizzle types.
  - `packages/shared`: Zod schemas, permission table and types, shared by the API and the app.
- **API identity:**
  - NestJS verifies the Supabase access token (JWKS) on each request;
  - it opens a transaction, sets `role authenticated` and `request.jwt.claims`, and then calls the existing `kashcare.*` functions and RLS-protected tables;
  - the service-role key is never used for user requests.
  - A test suite runs the API against PGlite to show that one practice can't read another's data through the API.
- **Frontend:**
  - React Router, TanStack Query, React Hook Form + Zod, Tailwind 4 and shadcn/ui, themed with the existing KashCare tokens (teal palette, Kashsam fonts, radii and motion);
  - the session is held by Supabase Auth in the browser;
  - the app talks only to the API.
- **Order of moves:**
  - foundation (repo, API identity, health checks, OpenAPI, CI checks);
  - the app shell and sign-in;
  - then the assessment library, built new in the new app;
  - then the existing modules (clients, scheduling, notes) ported one at a time, each keeping its tests green.
- **Prerequisite:** a development Supabase project and its keys in the environment, so the API can be verified against real Supabase Auth as well as PGlite.

## 10. Foundation phase: what was built (for review)

**Repository**
- npm-workspaces monorepo: `apps/web`, `apps/api`, `apps/app`, `packages/db`, `packages/shared`.
- The Next.js app moved with `git mv` and no behaviour changes; its unit, database and browser tests pass unchanged.
- The permission table now lives in `packages/shared` and is re-exported at its old path.

**API (`apps/api`, NestJS 12)**
- Supabase access tokens are verified against the project's JWKS (ES256/RS256 only).
- Each request runs in one transaction: `set local role authenticated` plus the verified claims, then RLS and the `kashcare.*` functions.
- Endpoints so far: `/health`, `/health/ready`, `GET /v1/me`, and a read-only `GET /v1/practices/:id/clients` (the isolation proof).
- Other built-in protections:
  - security headers;
  - a CORS allowlist;
  - a rate limit;
  - a 100 kB body limit;
  - errors that return stable codes only;
  - PHI-free logs.
- OpenAPI document at `/openapi.json`, also checked in as `apps/api/openapi.json`.

**Database**
- One new migration: the `kashcare_api` connection role.
  - It has login but no privileges of its own (`NOINHERIT`); it can only switch to `authenticated`.
  - No password is set in the migration.
  - It has not been run against any live database.

**App (`apps/app`, React + Vite)**
- Sign-in through `@supabase/auth-js` only, and a "your practices" page from `GET /v1/me`.
- Uses the KashCare tokens (a copy, with a test that keeps it identical to the web app's) and self-hosted Kashsam fonts.
- An honest "Not connected yet" state when it isn't configured.

**Tests and CI**
- API tests run the whole NestJS app over HTTP on PGlite with every migration applied. They cover:
  - tenant isolation;
  - care-team scope;
  - forged, expired, anonymous and service-role tokens;
  - injected tenant claims;
  - error and log hygiene.
- The protections were checked by breaking them on purpose: removing the role switch, or removing the membership check, fails the tests.
- The app's browser tests mock Supabase Auth and the API at the network layer, and block every other request.
- `.github/workflows/ci.yml` runs:
  - typecheck, lint and every test suite;
  - the builds and `npm audit`;
  - both browser suites;
  - the OpenAPI drift check.

**Decisions to confirm**
1. The API connects as `kashcare_api` rather than `postgres`. On the dev project, this needs the migration plus a password set by hand.
2. Supabase's asymmetric JWT signing keys are required; legacy HS256 secrets aren't supported. This avoids giving the API a secret that can also mint tokens.
3. The Drizzle schema and types are deferred to the assessment-library phase. The SQL migrations remain the source of truth, and the API's queries are plain parameterised SQL calls to the existing functions.

**Not done yet (next phase: app shell)**
- Navigation and a practice switcher.
- An idle timeout.
- MFA step-up in the new app.
- Route-level code splitting: the app bundle is 187 kB gzipped.
- Verification against the real dev Supabase project, which needs the keys.

## 11. App shell phase: what was built (for review)

**Database**
- One additive migration: `kashcare.mfa_required()`.
  - It tells the API whether the caller's session still needs the MFA step. Until that step is done, RLS hides the user's practices.
  - It reads nothing about other users.
  - It has not been run against any live database.

**API**
- `GET /v1/me` returns `mfaRequired`.
- A practice request at `aal1`, from a user with a verified factor, gets `401 mfa_required` rather than "not found".

**App**
- **Two-step verification:**
  - TOTP set-up, with a QR code and a setup key, plus removal after a confirmation dialog;
  - a code step at sign-in.
  - Supabase's QR data URI isn't percent-encoded, so it is encoded before display. A test shows the image breaks without this.
- **Shell:**
  - a sidebar on desktop and a bottom bar on phones;
  - navigation built from the permission table;
  - a practice switcher that keeps the current page;
  - a user with one practice goes straight into it.
- **Client list (read-only):**
  - search and a status filter, kept in the address;
  - consent badges;
  - "students" wording for campus practices;
  - empty states that tell "none yet" apart from "no match".
- **Session safety:**
  - a 15-minute idle sign-out with a 2-minute warning, shared across tabs;
  - cached data cleared on sign-out or a change of user;
  - an API session refusal signs the user out, with an explanation.
- **Loading:**
  - every page loads on demand;
  - libraries sit in long-lived chunks;
  - the entry chunk is 11 kB, and about 190 kB gzipped loads in total for the first page.

**Not done yet**
- Recovery codes for a lost phone, and a practice-level "require two-step verification" policy.
- Client detail pages and every write action: these come with each module's port.
- Verification against the real dev Supabase project.

## 12. Assessment library, part 1: what was built (for review)

Decisions (17 December 2026): split the library into two phases, approve the `standard` assessment type, ship PHQ-9, GAD-7 and Rosenberg first, and show a neutral notice for PHQ-9 item 9.

**Sources checked**
- **Rosenberg:** items, order, answer labels, values and reversed items (3, 5, 8, 9, 10) were taken from the University of Maryland's own pages, read on 17 December 2026.
  - UMD's FAQ says: "There are no discrete cut-off points to delineate high and low self-esteem". So Rosenberg is scored as a total only.
  - UMD's pages state no licence terms.
- **PHQ-9 and GAD-7:** the publisher's terms (phqscreeners.com/terms) say the content "is free for download and use as stated within the PHQ Screeners site". Commercial use and translations are not addressed.
- **All three scales:** each record carries its source, citation and licence note. None is marked as legally reviewed. `licence_reviewed_at` is set only once a lawyer confirms, and only by the service role.

**Database** (two additive migrations; not run against any live database)
- `20261219000100`: adds `standard` to `assessment_type`. It is permanent and was approved. It sits in its own file because Postgres can't use a new enum value in the transaction that adds it.
- `20261219000200`:
  - **Library details on each scale version:** short name, what it measures, description, source citation and URL, licence note, licence review date, flagged items, and retirement.
  - **Definition check:** every definition must be well formed. That covers items, the min and max, exactly one labelled option per value, reversed items, bands and flags.
  - **Frozen versions:** a version with results can't change its items, scoring, code or version. Library details can still change. A change to scoring needs a new version.
  - **Retired versions:** they keep their old results but take no new ones.
  - **Scoring:** the scorer adds reverse-scored items. Its rules and error messages are otherwise unchanged, so the web app is unaffected.
  - **Rosenberg** is added as a built-in `standard` scale with no bands. PHQ-9 item 9 is its flagged item.
  - **`list_client_assessments(practice, client, result?)`:** a client's results across their episodes. Only episodes the caller is assigned to are included. Every result returned is logged as a read, and the function lists flagged items.

**API**
- `GET /v1/practices/:id/assessments`: the library list.
- `GET /v1/practices/:id/assessments/:assessmentId`: one scale in full.
- `GET /v1/practices/:id/clients/:clientId`: client detail. It returns only the fields the app shows, and the read is logged.
- `GET` and `POST /v1/practices/:id/clients/:clientId/assessment-results`: list and record results.
  - Recording inserts as the signed-in user, so RLS and the triggers apply.
  - The database scores the result. Any score the caller sends is ignored.
- `POST …/assessment-results/:resultId/remove`: a soft delete with a reason, by the clinician who recorded the result. The result must belong to the client in the address.
- **Error codes:** the database's older error messages are mapped to stable codes and readable messages (`answers_incomplete`, `answer_out_of_range`, `episode_closed`, and others). Answers and scores are never logged.

**App**
- **Assessments library:** each scale shows what it measures, its item count, its score range ("total only" or "with published severity bands") and a "Licence not yet reviewed" badge.
- **Scale page:** how the scale is scored, the published bands, reverse-scored items, the instructions and items, and the source and licence note. The note is labelled as not legal advice.
- **Client page:**
  - the client's episodes;
  - results by scale, each with a chart of totals over time;
  - for each result: total, band, date, clinician, and the answers;
  - a "Remove this result" action, shown only to the clinician who recorded it.
- **Recording:**
  - choose a scale and the episode (only open episodes the user is assigned to);
  - saving is refused until every item is answered, and the missing items are named;
  - the saved result shows what the database recorded.
  - It works with the keyboard alone and on phones.
- **PHQ-9 item 9:** the notice states only what was answered, for example: Item 9 ("…") was answered "Several days". There is no advice and no automatic action.
- **Score display:** every score appears with "Scores support clinical judgement. They are not a diagnosis."

**Web app demo**
- The Rosenberg demo no longer shows the "below 15 = low self-esteem" band, which had no source. Its items and reversed items now match UMD.

**Tests**
- Database: 14 new tests (180 in total).
- API: 14 new tests (50 in total).
- App: 16 new unit tests (63 in total) and 6 new browser tests (22 in total).
- A deliberately broken check fails its test in each case: reverse scoring, the frozen-version rule, and the result-belongs-to-client check.

**Next phase (part 2)**
- Secure links for clients to complete assessments themselves. These need a security review.
- PDF reports.
- Further scales, each only after its licence and scoring source are checked.

## 13. Assessment library, part 2: what was built (for review)

Decisions (17 December 2026):
- the clinician copies the link and shares it themselves;
- every client sees a notice and helplines, whatever they answer;
- links last 7 days and work once;
- reports are print-ready pages that the browser saves as PDF, with nothing generated or stored on a server.

**Sources checked (17 December 2026)**
- **Tele MANAS:** the official site gives 14416 and 1-800 891 4416, "toll-free, 24x7", in 20 Indian languages.
- **112:** the official site describes it as India's Emergency Response Support System.
- Both numbers, with the date they were checked, are recorded beside the helpline component. They should be rechecked before launch.

**Database** (one additive migration, `20261220000100`; not run against any live database)
- **`kashcare.assessment_links` table:**
  - It stores a SHA-256 hash of each link's secret, never the secret itself. The secret is 64 hex characters (244 random bits) and is returned once, when the link is made.
  - RLS is enabled and forced, and the table has no grants and no policies. It is read and changed only through the functions below.
  - Checks: expiry within 30 days, and completed or cancelled, never both.
  - A completed or cancelled link can't be changed back.
  - Every change is audited.
- **Signed-in functions:**
  - `create_assessment_link`: the clinician must be assigned to an open episode, and the scale must be current.
  - `list_client_assessment_links`: the status of each link (waiting, completed, expired or cancelled).
  - `revoke_assessment_link`: cancels a link that is still waiting.
  - `log_assessment_report`: records that a report was opened, as an export.
- **Public functions,** in a separate `kashcare_links` schema that only `anon` and the service role can use:
  - `open(token)`: returns the practice name and the scale's questions, and nothing about the client.
  - `submit(token, answers)`: the database scores the answers and records the result under the clinician who sent the link, then marks the link used.
  - Signed-in users can't call these functions.
  - Every way a link can fail gives the same `link_unavailable` error: a wrong secret, used, cancelled, expired, a closed episode, a deleted client, a retired scale, or a sender who is no longer an active clinician. A wrong guess therefore reveals nothing.
  - Invalid answers are refused and the link stays usable.
- **Role change:** `kashcare_api` may now switch to `anon`, for the public endpoints only. The role test was updated to expect this.

**API**
- `GET`, `POST …/clients/:clientId/assessment-links` and `POST …/assessment-links/:linkId/cancel`: list, make and cancel links. The link must belong to the client in the address.
- `GET …/clients/:clientId/assessment-report`: the client's results for printing. Only the client's clinicians can open it, and each opening is logged as an export.
- `POST /v1/public/assessment-links/open` and `/submit`:
  - These are public and limited to 30 requests a minute.
  - They always run as `anon`, even if an Authorization header is sent.
  - The secret travels only in the request body, never in a URL, and it is never logged.
- **Results** now show whether the client completed them through a link (`viaLink`).

**App**
- **Client page:**
  - "Send a link": choose a scale (and the episode, if there is more than one). The link is shown once, with a Copy button and its expiry.
  - "Links sent": each link's status, and a cancel action for a link that is still waiting.
  - Results the client completed are marked "Completed by the client".
  - "Print report" opens the report.
- **`/complete` (the client's page):**
  - No account is needed.
  - The secret is in the address's `#` fragment, which browsers never send to a server. The page removes it from the address bar and history straight away.
  - A notice says the answers go only to their clinician and that no one is watching as they answer.
  - The helplines (Tele MANAS and 112) appear on every screen.
  - The client never sees a score.
  - A link that can't be used gets one plain message asking them to request a new one.
- **Report:** a print layout showing the practice, the client, who prepared it and when, and then for each scale:
  - a chart and a table of totals and bands;
  - whether each result was taken in session or by the client;
  - flagged items, worded as on the client page;
  - the source.
  - The "not a diagnosis" note is on every report. When printed, the app's navigation is hidden.

**Tests**
- Database: 16 new tests (196 in total).
- API: 11 new tests (61 in total).
- App: 15 new unit tests (78 in total) and 2 new browser tests (24 in total). One browser test goes from making a link, to the client completing it without signing in, to refusing it a second time, to the printed report.
- A deliberately broken check fails its test in each case: single use, and removing the secret from the address bar.

**Open points for review**
- **Security review of the link design.** Points to check: hash-only storage, the single uniform error, the request limit, and the `anon` grant to `kashcare_api`.
- **Legal review** of the client notice, the helpline wording and the scale licences.
- Links can't be used until the migrations are applied to the development database, which needs your confirmation.

## 14. Billing, part 1: what was built (for review)

Decisions (17 December 2026):
- billing is split in two;
- GST is optional and off by default;
- only owners, clinic admins and front desk create invoices and record payments;
- an issued invoice is corrected by voiding it and reissuing, never by editing.

**Database** (one migration, `20261221000100`; not run against any live database)
- **Writes go through functions only.** Direct insert, update and delete on `invoices`, `invoice_items` and `payments` are revoked. Reading is unchanged: billing roles see every invoice, and clinicians see their own clients'. Guard triggers back up the functions, so even the database owner can't change an issued invoice or a recorded payment.
- **Practice billing details:**
  - New tenant fields: address, SAC code, whether GST applies, and how many days invoices are due in.
  - The legal name, GSTIN, state and default fee can now be changed only through `update_billing_settings` (owners and clinic admins).
  - Checks: the GSTIN's first two digits must match the state, and GST needs every detail filled in.
- **Numbers on issue:**
  - A draft has no number.
  - Issuing gives the next number in that financial year's series (`INV/26-27/00001`), so issued numbers have no gaps. `invoices.number` is now nullable for drafts.
  - Issuing records the practice's and the client's details as they are at that moment.
  - The issue date can be today or up to 30 days back.
- **Totals and GST in the database:**
  - Waived lines are shown but not charged.
  - GST is 18%: CGST + SGST when the place of supply is the practice's state, IGST otherwise, rounded half up to the paisa.
  - Drafts follow the practice's current setting. Issued invoices keep their own.
- **Sessions:**
  - Only a client's completed or missed sessions can be billed.
  - A session can be on only one invoice that isn't void. A lock prevents two drafts taking the same session at once.
  - Lines are described from the session ("Individual session, 10 Dec 2026"), with no clinical detail.
- **Mistakes:**
  - A draft is discarded.
  - An issued invoice is voided with a reason, once no payment stands against it, and can then be reissued once as a new draft.
  - A payment recorded in error is reversed with a reason.
  - Nothing is deleted.
- **Payments** recorded by hand (cash, UPI, card, bank transfer) can't exceed what is owed. The invoice's status follows its payments.
- **`overdue_invoices`** now ignores reversed payments.
- **Test fixtures** now create invoices through the functions, and the isolation test expects "permission denied" for direct writes.

**API** (owners, admins and front desk write; clinicians read their own clients')
- **Billing settings:** `GET` and `PUT /v1/practices/:id/billing-settings`. Changing them needs the practice-update permission.
- **Unbilled sessions:** `GET …/clients/:clientId/unbilled-sessions`.
- **Invoices:**
  - `GET` and `POST …/invoices`; `GET` and `PUT …/invoices/:invoiceId`.
  - `POST` to `…/issue`, `…/discard`, `…/void` and `…/reissue`.
- **Payments:** `POST …/payments` and `POST …/payments/:paymentId/reverse`.
- **Checks:** the invoice must belong to the practice in the address. Every rule the database refuses comes back with a readable message.

**App**
- **Billing** (navigation item for billing roles): invoices filtered by Unpaid, Overdue, Drafts, Paid, Void or All, each with what is still owed.
- **New invoice:**
  - choose a client; their sessions not yet billed are added with the session fee;
  - lines can be added, removed or waived, with amounts in rupees;
  - optional due date and notes (with a warning not to include clinical details).
- **Invoice page:** laid out to print or save as PDF. "Tax invoice" with the GST breakdown when GST applies, "Invoice" otherwise. Actions:
  - Issue (with a date), Edit and Discard for a draft;
  - Record a payment and Void for an issued invoice;
  - Reverse for a payment;
  - Reissue for a void invoice.
- **Billing settings:** owners and admins edit them; front desk sees a summary. A note says whether GST applies is for the practice's accountant to decide.
- **Client page:** the client's invoices. Billing roles can start a new one.
- **Fix:** after signing in, the app now keeps the query part of the address it returns to (for example `?clientId=`).

**Tests**
- Database: 19 new tests (215 in total).
- API: 8 new tests (69 in total).
- App: 16 new unit tests (94 in total) and 2 new browser tests (26 in total).
- A deliberately broken check fails its test in each case: overpayment, billing a session twice, the issued-invoice lock, GST rounding, and keeping the query after sign-in.

**Open points for review**
- **Legal and tax review:**
  - GST treatment of the practice's services;
  - whether a GST-exempt practice should issue a "bill of supply" rather than an "Invoice";
  - the invoice format against GST rule 46.
- **Retention:** issued invoices keep the client's name for tax records, which are usually kept longer than the default 3-year clinical retention. Completing an erasure doesn't remove it. This needs a lawyer's view.
- **Part 2:** online payment through a mock gateway, refunds and billing reports.

## 15. Billing, part 2: what was built (for review)

Decisions (17 December 2026):
- online payment is a link that front desk copies and sends themselves;
- refunds can be full or partial, and always need a reason;
- the reports are Collections, Outstanding and ageing, and GST summary (no CSV download).

Payments go through a **mock gateway only**. No money moves, and no real gateway is connected.

**Database** (one migration, `20261222000100`; additive and re-runnable; not yet run against the dev project)
- **Payment links** (`payment_links`):
  - one link per issued invoice with something owing; only a SHA-256 hash of its secret is stored;
  - it lasts 7 days, can be cancelled, and making a new one cancels the old; voiding the invoice cancels it too;
  - billing roles can see when a link was made and until when it works, never its hash.
- **For clients, without an account** (`kashcare_pay`, anon only):
  - `open` shows the invoice: practice details, lines, totals, paid and owed. It never shows the client's name;
  - `start_checkout` records a *pending* online payment for what is owed, with a gateway order id. Only UPI or card, and at most 20 tries per link an hour;
  - every link that can't be used gives the same answer (`link_unavailable`).
- **For the gateway's callbacks** (`kashcare_gateway`):
  - payment captured or failed, and refund processed or failed;
  - callable only by a new role, `kashcare_payment_gateway`: no login, no table access, and the API's connection role is a member;
  - anon and signed-in users can't call these functions, and they can't update payments directly, so a payment can't be confirmed from the browser;
  - each callback is safe to receive twice;
  - a captured amount that doesn't match the order is refused.
- **Refunds** (`refunds`, written only through `refund_payment`):
  - any amount up to what is left on one payment, with a reason;
  - a hand-recorded payment is refunded by hand and counts at once (the person says how the money went back);
  - an online payment is refunded through the gateway and stays pending until the gateway confirms it. A pending refund holds its amount, and a failed one frees it again;
  - refunds are read by billing roles, and by the client's clinicians.
- **What has been paid** is now payments that stand, less refunds processed. A refund reopens the balance, and the invoice's status follows.
- **Rule changes:**
  - a payment with refunds can't be reversed;
  - an online payment is refunded, never reversed;
  - an invoice can be voided once nothing paid stands and no refund is still with the gateway.
- **Overpayment:** money the gateway captures after the invoice was already paid another way still counts, because it really moved. The invoice then shows it was overpaid, so the difference can be refunded.
- **Reports** (billing roles; empty for anyone else, including other practices):
  - `billing_collections`: received and refunded by day (India time) and method, up to a year at a time;
  - `billing_outstanding`: issued invoices with a balance, and days past due;
  - `billing_gst_summary`: issued invoices that aren't void, by month, with taxable value, CGST, SGST and IGST, up to two years.
- `guard_payments` now lets a pending online payment be captured (once, with its date) or fail, and nothing else. `record_payment`, `list_invoices`, `invoice_detail` and `overdue_invoices` all count refunds.

**API**
- **Staff endpoints:**
  - `POST …/invoices/:id/payment-link` returns the secret once;
  - `POST …/invoices/:id/payment-link/:linkId/cancel`;
  - `POST …/invoices/:id/payments/:paymentId/refunds`;
  - `GET …/billing-reports/collections?from&to`, `…/outstanding` and `…/gst-summary?from&to`. These need billing read for the whole practice, so clinicians get 403.
- **Public endpoints** (rate-limited; the secret goes only in the request body):
  - `POST /v1/public/payment-links/open` and `…/checkout`;
  - `POST /v1/public/mock-gateway/pay`. This stands in for the gateway's own checkout page.
- **Webhook:** `POST /v1/webhooks/mock-gateway`.
  - It checks an HMAC-SHA256 signature, computed over the timestamp and the exact raw body, compared in constant time. Signatures more than 5 minutes old are refused.
  - Only after that check does it act, as `kashcare_payment_gateway`.
  - It isn't in the public OpenAPI document.
- **How the mock gateway works:** it signs each event and sends it to the same handler the webhook uses. An online refund is saved as pending first, and the gateway is called after that transaction commits.
- **Config:**
  - `PAYMENT_GATEWAY=mock|off` defaults to `mock` in development and `off` in production. Setting `mock` in production refuses to start.
  - `MOCK_GATEWAY_SECRET` is optional; without it, a random key is made for each process.
  - When payments are off, links aren't made (503), the pay page says online payment isn't available, and the gateway routes return 404.
- **Fix (from part 1):** CORS didn't allow `PUT`, so saving billing settings and editing a draft would have failed in a real browser against the API. The browser tests use mocks, so they didn't catch it.
- **Message change:** `link_unavailable` now ends "Ask the practice for a new one", because it covers both kinds of link. The assessment page keeps its own wording.

**App**
- **Invoice page:**
  - **Payment link:** makes a link, shows it once to copy, and says that no real money moves yet. It also shows the link that works now, and offers to cancel it or make a new one.
  - **Refund:** on each payment. It checks the amount, needs a reason, and asks how the money went back for hand-recorded payments.
  - Refunds are listed under each payment, and online payments are marked "paid online".
  - When an invoice is overpaid, a warning says so, and the totals show "Overpaid".
- **`/pay#…`** (public, no account):
  - the secret is removed from the address bar;
  - it shows the invoice without the client's name, and a choice of UPI or card;
  - a clearly marked "Test payment gateway" panel offers Pay and Make it fail;
  - it says when a payment fails and nothing was taken, and shows "Paid. Thank you" once the payment is confirmed.
- **Billing → Reports:**
  - **Collections:** a date range, with received, refunded and net totals, by method and by day;
  - **Outstanding:** totals by age (not yet due, 1–30, 31–60, 61–90, over 90 days late), and the invoices, most overdue first;
  - **GST summary:** by financial year, by month, with totals. A note says it isn't a GST return.

**Tests**
- Database: 19 new tests (234 in total).
- API: 12 new tests (81 in total).
- Shared: 2 new tests (15 in total).
- App: 17 new unit tests (111 in total) and 2 new browser tests (28 in total, desktop and phone).
- A deliberately broken check fails its test in each case:
  - anon allowed to confirm a payment;
  - no cap on refunds;
  - refunds left out of the amount paid;
  - the client's name shown on the pay page;
  - the signature check turned off;
  - callbacks run as anon instead of the gateway role;
  - the secret kept in the address bar;
  - Reverse offered on an online payment.

**Open points for review**
- **Tax:** refunds don't change an issued invoice's GST. Whether a credit note is needed, and how the GST summary should treat refunds and invoices voided after filing, is for the practice's accountant.
- **Data rights:** the client data export (DPDP access request) lists payments but not yet refunds. *(Closed in section 17.)*
- **A real gateway** will need:
  - a choice of provider;
  - its own signature scheme in place of the mock's;
  - a retry for refunds left pending if the gateway can't be reached;
  - a security review of the link and webhook design.
- **Pending checkouts:** online attempts that are never completed stay recorded as pending. They don't count, and could be tidied up later.

## 16. Resource library: what was built (for review)

*18 December 2026. The first part of Phase 4. Choices: files and links; clients receive a resource through a secure link; every resource records its rights; the library starts empty.*

**Database** (one migration, `20261223000100`; additive and re-runnable; not yet run against the dev project)
- **`resources`:** a file or an https link, with a title, an optional description and source, and its rights:
  - our own work;
  - licensed to share with clients;
  - public domain or open licence;
  - for practitioners only.

  Rights are a text check, not an enum, so the list can change without an irreversible type change.
- **Who does what:**
  - every staff role reads the library;
  - owners, clinic admins and clinicians add to it;
  - a clinician edits or archives only what they added; owners and clinic admins can change anything.
- **Files:**
  - kept in `resource_files`, which nobody can read or change directly;
  - the type is read from the file's first bytes, not its name; PDF, PNG and JPEG only;
  - at most 10 MB a file and 100 MB a practice, checked with a lock so two uploads can't both slip under;
  - a file can't be replaced, only added again;
  - owners and clinic admins can **remove a file for good** (for example, one uploaded by mistake). It needs a reason, which goes to the audit log, and the record stays, archived.
- **`resource_shares`:** one link per share, for one resource and one client.
  - Only a hash of the secret is stored.
  - A link lasts 30 days by default (1 to 90), and can be opened many times. Opens are counted.
  - Only the client's clinicians (primary, or on an episode) can share, list and cancel. Front desk, owners and admins without a clinician role can't see what was shared, because it can say something about the client's care.
  - A link stops working when it's cancelled or expires, when the resource is archived, its file removed or its rights changed to practitioners only, when the client is deleted, or when the clinician who shared it leaves.
- **`kashcare_resources`:** the only functions a person without an account can call here.
  - `open` shows the practice name and the resource, never the client's name;
  - `file` returns the bytes;
  - every link that can't be used gives the same answer (`link_unavailable`);
  - signed-in users can't call them.

**Why files are in the database, not Supabase Storage**
- A client's link must be cancellable and must stop when it expires.
- With Storage, the server would need either the service-role key (which the API refuses to hold) or long-lived signed URLs (which can't be cancelled).
- In Postgres, files sit under the same tenant rules, audit and tests as everything else.
- The cost is database size: the 100 MB a practice cap keeps it bounded. Moving to object storage later would need a server-side signer approved in a security review.

**API**
- `v1/practices/:id/resources`:
  - list, with the practice's allowance used;
  - add a link (JSON), or a file (`/files`, multipart, capped at 10 MB before it reaches the database);
  - edit, archive, restore, remove a file;
  - download.
- Downloads are always attachments, with `nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` and `no-store`. File names are cleaned in the database and encoded for the header.
- `v1/practices/:id/clients/:clientId/resource-shares`: list, share, cancel.
- `v1/public/resource-links/open` and `/file`: run as `anon`, rate-limited to 30 a minute; the secret travels only in the request body.

**App**
- **Resources** in the navigation, for every staff role:
  - search, and "In the library" or "Archived";
  - how much of the 100 MB is used;
  - each resource shows its type and size or the link's site, who added it, its rights, its source, and how many client links are active;
  - **Add a resource:** a file or a link, with title, description, rights and source. Files are checked for type and size before upload. A reminder says to add only material the practice may use, and never client information;
  - **Edit**, **Archive** (warns that active client links stop), **Restore**, and **Remove file** (owners and clinic admins, with a reason).
- **Client page → Resources shared** (the client's clinicians only):
  - **Share a resource:** offers only shareable resources, a validity of 7, 30 or 90 days, and shows the link once to copy;
  - each share shows when it was shared, how often it was opened, and its status; active links can be cancelled.
- **`/resource#…`** (public, no account): the secret is removed from the address bar. It shows the practice and the resource with a Download button, or for a link an "Open the link" button that says it leaves KashCare. The helpline panel is shown, as on assessment links.

**Tests**
- Database: 19 new tests, and `resources` added to the tenant-isolation check (254 in total).
- API: 9 new tests (90 in total).
- Shared: 1 new test (16 in total).
- App: 23 new unit tests (134 in total) and 2 new browser tests (30 in total, desktop and phone).
- A deliberately broken check fails its test in each case:
  - a practitioner-only resource shared;
  - shares listed to any staff member;
  - the client's name shown on the public page;
  - a file served inline;
  - the secret kept in the address bar.

**Open points for review**
- **Copyright:** the rights field records what the practice says it holds; KashCare can't check it. The wording of the reminder is draft, for legal review.
- **Data rights:** the client data export (DPDP access request) doesn't yet list resources shared with the client (nor refunds, from billing part 2). *(Closed in section 17.)*
- **Storage:** the 100 MB a practice and 10 MB a file limits are a starting point. Larger needs, or video, would need object storage and a security review.
- **Virus scanning:** files are checked by type, size and first bytes, and only ever downloaded, but they aren't scanned for malware.
- **Client portal:** once it exists, shared resources should appear there too, alongside the links.

## 17. Client data export catch-up (for review)

*18 December 2026. The export for a DPDP access request had fallen behind the features built after it.*

- **One migration**, `20261224000100`, additive and re-runnable. It redefines `kashcare.export_client_data` with the same access rules. The format is now `kashcare-client-export-v2`.
- **Added for everyone who may export the client** (front office and care team):
  - each invoice's due date, subtotal, GST, void date and reason, and the lines billed;
  - for each payment: paid online or by hand, its reference, any reversal, and its refunds (amount, method, status, reason, when);
  - when payment links were made, expired or were cancelled.
- **Added for the client's care team only:**
  - assessment links sent on each episode (scale and dates);
  - resources shared with the client (title, link or file name, dates, and how often opened).
  - For everyone else, "not included" now names these too.
- **Never exported:** link secrets. Only their hashes are stored, and the export doesn't include those either.
- **Tests:** 2 new database tests (256 in total). Two deliberately broken checks fail their tests: refunds left out, and shared resources given to front desk.
- **Still open:** only the older web app offers the export download. The new app will need an export button when client records move to it.

## 18. Messages and reminders (for review)

*18 December 2026. Choices: WhatsApp and email, through mock senders only; agreement recorded per channel, apart from therapy consent; each practice chooses reminder timing; links can be sent from the app. Out of scope: a practice-wide message log, and cancellation notices.*

**Database** (one migration, `20261225000100`; additive and re-runnable; not yet run against the dev project)
- **`tenants.reminders`:** off (the default), `24h` or `24h_2h`. A text check, not an enum. Staff read it; owners and clinic admins change it.
- **`client_contact_preferences`:** WhatsApp yes/no, email yes/no, how the client agreed (in person, on the phone, in writing, online form; required when either is yes), who recorded it and when.
  - Anyone who can see the client reads and records it; changes are audited.
  - A channel can't be turned on without a phone number or email on file.
  - Kept apart from therapy consent, as the DPDP step decided: no new consent type.
- **`messages`:** every message with its channel, kind, address, neutral text and outcome (waiting, sent, not sent).
  - Nobody reads or changes the table directly. Only the outcome fields change, once, while a message is waiting.
  - The text is fixed by the database. It names the practice and the appointment time or link expiry, never a scale, a resource or anything clinical.
  - A link's secret is never stored: the text holds "[link]", and a check refuses any 64-character hex string.
- **Sending a link** (`send_link_message`): the secret must open a live link of that kind for that client, and the caller must be allowed to send it:
  - assessment links: a clinician assigned to the episode;
  - payment links: billing roles;
  - resource links: the client's care team.

  The client must have agreed to that channel. At most 20 link messages per client an hour.
- **Message history** (`list_client_messages`): front office sees reminders and payment links; only the care team also sees assessment and resource links.
- **The reminder job** runs as a new role, `kashcare_messenger` (no login, no table access). It can call only the two `kashcare_messaging` functions:
  - `claim_due_reminders` queues each due reminder once (a unique key per session, client, reminder and channel), so several API processes can run it. It then hands out a batch with `skip locked`.
  - A 24-hour reminder goes once a session is within 24 hours, but not if it's under 3 hours away. A 2-hour reminder goes only if the practice chose both, and not under 15 minutes before.
  - Only scheduled, uncancelled sessions; expected participants; active clients who agreed and have an address. Practices with reminders off, and demo practices, are skipped.
  - `record_result` marks it sent, or keeps it waiting after a failure until a third try fails.

**API**
- `GET/PUT /v1/practices/:p/reminder-settings`; `GET/PUT .../clients/:c/contact-preferences`; `GET .../clients/:c/messages`; `POST .../clients/:c/messages` (a link the caller just made).
- Sending is two short transactions with the send in between: queue (the database checks everything), send through the adapter, record the outcome. The address the client gets is built only in memory.
- **`MESSAGING=mock|off`:** mock is the default outside production and **refused in production**. The mock sender keeps the last 100 messages in memory and delivers nothing.
- `REMINDER_INTERVAL_SECONDS` (default 60; 0 turns the job off).
- Logs carry counts and outcomes only. No address, text or provider error is logged or stored; a failure is stored as a fixed sentence.

**App**
- A Messages section on the client page:
  - what the client agreed to, with only the end of the phone number and the shape of the email;
  - who recorded it and how they agreed;
  - a Change dialog;
  - the message history.
- "Send by WhatsApp" and "Send by email" in the three "link ready" boxes (assessment, payment, resource), for the channels the client agreed to.
- An Appointment reminders page, linked from the Clients page for owners and clinic admins. Other staff see it read-only.
- **Test mode is said everywhere a message appears:** the badge reads "Sent (test)" and the confirmation reads "recorded as sent … not delivered". This keeps staff from believing a client was told.

**Tests**
- 23 database tests (279 in all) and 6 API tests (100 in all).
- 14 app tests (148 in all) and 2 browser tests on desktop and phone (34 in all).
- Six deliberately broken checks fail their tests:
  - demo practices reminded;
  - clinical links shown to front desk;
  - payment links sent by non-billing staff;
  - failures retried forever;
  - the test-mode notice removed;
  - the reminders link shown to everyone.

**Still open**
- Real WhatsApp (Business API with approved templates) and email providers, with delivery receipts. Until then, nothing reaches clients.
- Legal review of the reminder and agreement wording, and of the WhatsApp template text once a provider is chosen.
- The new app has no session booking yet. Sessions booked through the web app still get reminders.
- The reminder text uses India time; practices elsewhere would need a time zone setting.

