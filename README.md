# KashCare

A clinical-first practice management app for mental health professionals in India: solo practitioners, clinics and campus counselling centres.

> KashCare helps Indian mental health professionals document better, track outcomes, and stay compliant without slowing down care.

## Status

Phase 1 is being built in steps, each reviewed before the next:

- **Steps 1–5:** the database foundations (schema, access rules, roles, invitations, audit trail), clients and episodes, notes and treatment plans, consent, and scheduling with public booking.
- **DPDP data rights:** a request log, data export, erasure with retention, and a privacy notice in English and Hindi.
- **Foundation for the new app:**
  - a monorepo with a NestJS API and a React + Vite therapist app on the same database;
  - the API has health checks, `GET /v1/me` and a read-only client list, which proves tenant isolation through the API.
- **App shell for the new app:**
  - sign-in, and two-step verification with an authenticator app (set up on the Account page, asked for at sign-in);
  - a practice switcher, and navigation built from the user's role (sidebar on desktop, bottom bar on phones);
  - a read-only client list (students in campus practices) with search and status filters;
  - signing out after 15 minutes without activity, after a warning;
  - pages load on demand.
- **Assessment library, part 1:**
  - PHQ-9, GAD-7 and the Rosenberg Self-Esteem Scale, each with its source and licence position (not yet legally reviewed);
  - scored in the database exactly as published; Rosenberg is a total only, because its publisher gives no cut-offs;
  - clinicians record results in session from a client's page and see each client's results over time;
  - a result entered in error is removed with a reason; results can't be edited.
- **Assessment library, part 2:**
  - clinicians send a one-use link that lasts 7 days, and the client answers on their own device without an account;
  - the client sees a privacy notice and helplines (Tele MANAS 14416, 112), never a score;
  - a print-ready assessment report that the browser saves as PDF; each one opened is logged.
- **Billing, part 1:**
  - invoices from a client's completed sessions, numbered on issue per financial year;
  - totals and optional GST (off by default) calculated in the database;
  - payments recorded by hand; mistakes are voided or reversed with a reason, never edited;
  - print-ready invoices; only owners, admins and front desk can bill.
- **Billing, part 2:**
  - front desk copies a 7-day payment link; the client pays by UPI or card without an account, through a **mock gateway (no real money)**;
  - a payment counts only when the gateway's signed callback confirms it; the mock gateway is refused in production;
  - full or partial refunds with a reason; the amount owed goes back up;
  - reports: collections by day and method, outstanding invoices by age, and a GST summary by month.
- **Resource library:**
  - files (PDF, PNG or JPEG, up to 10 MB; 100 MB per practice) and https links, each with the rights the practice holds over it;
  - files are stored in the database, checked by their contents, and only ever downloaded, never shown inline;
  - a client's clinicians share a resource through a link that lasts 7 to 90 days, which the client opens without an account; resources marked for practitioners only can't be shared.
- **Data export catch-up (in review):** the DPDP export now includes invoice lines, refunds, payment links, and (for the care team) assessment links and shared resources. Link secrets are never exported.
- **Messages and reminders (in review):**
  - staff record whether each client agreed to messages by WhatsApp and by email, and how they agreed; nothing is sent without it;
  - owners and clinic admins choose appointment reminders: off (the default), 24 hours before, or 24 hours and 2 hours before;
  - assessment, payment and resource links can be sent from the "link ready" box; the stored message never holds the link;
  - **mock sender only:** messages are recorded but not delivered, and the app says so. The mock sender is refused in production.

The web app's screens that aren't yet connected to the database (sessions, assessments, reports, finances, insights) still run on browser-only demo data.

## Repository layout

An npm-workspaces monorepo:

| Folder | What it is |
|---|---|
| `apps/web` | The Next.js app: marketing site, public booking and privacy pages, and the current practitioner workspace. |
| `apps/api` | The KashCare API (NestJS). It runs every request as the signed-in user, so row-level security applies. OpenAPI document: `apps/api/openapi.json`. |
| `apps/app` | The new therapist app (React, Vite, React Router, TanStack Query, React Hook Form + Zod, Tailwind and shadcn/ui-style components). It talks only to the API. |
| `packages/db` | SQL migrations (`supabase/migrations/`) and the in-memory PGlite harness the database tests use. |
| `packages/shared` | Permission table, role labels and the API contract (Zod schemas), shared by all three apps. |

## Running locally

Needs Node 24 or later.

```bash
npm install
npm run dev            # web app, http://localhost:3000
npm run dev:api        # API, http://localhost:4000 (Swagger UI at /docs)
npm run dev:app        # therapist app, http://localhost:5180
```

The web app can run in two modes:

| Mode | How | What you get |
|---|---|---|
| **Demo (default)** | Use the demo sign-in on `/login`. | Sample data kept in your browser only. Nothing touches a database. |
| **Practice database** | Copy `apps/web/.env.example` to `apps/web/.env.local`, fill in a **development** Supabase project and set `NEXT_PUBLIC_KASHCARE_TENANCY=v1`. | Real sign-up, onboarding, team invitations and the audit trail. |

The API and the new app need a development project too. Copy `apps/api/.env.example` and `apps/app/.env.example` to `.env.local` in the same folders. Without them, the API refuses to start and the app shows "Not connected yet".

### Setting up a development database

Never point this at production.

1. Create a separate Supabase project for development. It must use the asymmetric JWT signing keys (the default for new projects): the API verifies tokens against the project's published keys and holds no shared secret.
2. Under *Settings → Data API → Exposed schemas*, add `kashcare` and `kashcare_booking` (the public booking and privacy-notice functions). Do **not** expose `kashcare_private`.
3. Apply the migrations in `packages/db/supabase/migrations/` in filename order, using the Supabase CLI (`supabase db push`, run from `packages/db`) or the SQL editor. They only add new objects and are safe to re-run.
4. For the API, set a password for the `kashcare_api` role in the SQL editor (`alter role kashcare_api with password '…'`). Never put the password in a migration. Then use that role in the API's `DATABASE_URL`.
5. Optionally, seed the fictional demo practice:
   ```bash
   KASHCARE_SEED_TARGET=development KASHCARE_DEMO_PASSWORD='at-least-12-chars' npm run db:seed:demo -w @kashcare/web
   ```

## Deploying (development)

There are three deployments, all pointing at the **dev** Supabase project:

- **Old web app (`apps/web`):** the existing Vercel project, with Root Directory `apps/web`.
- **Therapist app (`apps/app`):** a second Vercel project with Root Directory `apps/app`. `apps/app/vercel.json` sends every path to the app and adds security headers. Set these:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_PUBLISHABLE_KEY` (the publishable key, never the secret key)
  - `VITE_API_URL` (the Render API's address)
- **API (`apps/api`):** on Render, from `render.yaml` (New → Blueprint). Enter these in Render:
  - `DATABASE_URL`, connecting as the `kashcare_api` role;
  - `SUPABASE_URL`;
  - `APP_ORIGINS`, the therapist app's Vercel address.

  It runs with `NODE_ENV=development`, so payments and messages stay mock. The free plan sleeps when idle, and reminders don't run while it sleeps.

Production needs its own API service with `NODE_ENV=production`, and a production database that has every migration.

## Tests

```bash
npm test               # every unit, database and API test (Vitest)
npm run test:db        # migrations, tenant isolation, roles, audit, the API role
npm run test:e2e       # Playwright (desktop + phone) for the web app and the new app, uses your installed Chrome
npm run typecheck
npm run lint
```

CI (`.github/workflows/ci.yml`) runs all of these, the builds, `npm audit`, and a check that `apps/api/openapi.json` matches the code.

**How the database and API tests work**

- They run the real migrations in **PGlite**, an in-memory Postgres, with a small stand-in for Supabase's `auth` schema. They need no network and no live database.
- The checks run as Supabase's own roles: `authenticated`, `anon` and `service_role`.
- They cover tenant isolation across every table, the permission table, append-only audit, signed-note locking, guardian consent for minors, MFA, and invitation tokens.
- The API tests run the whole NestJS app over HTTP on the same PGlite database, with access tokens signed by a key made for the test run. They show that one practice can't read another's data through the API, and that forged, expired, anonymous and service-role tokens are refused.
- The new app's browser tests mock Supabase Auth and the API at the network layer, and block every other outside request.

## Architecture

- **Stack:**
  - web: Next.js (App Router);
  - API: NestJS on node-postgres;
  - app: React + Vite;
  - shared: Supabase Auth and Postgres, Zod, Vitest and Playwright.
- **Schemas:**
  - `kashcare` holds the tables and the API functions;
  - `kashcare_private` holds helpers that are never exposed through the API;
  - `kashcare_booking` holds the anonymous public booking functions.
- **Legacy objects are untouched:** the `public` schema and the legacy `create_my_workspace` function aren't changed or used.
- **Tenancy:**
  - every row carries `tenant_id`;
  - links between tables are composite `(tenant_id, id)` keys, so the database rejects a reference into another practice;
  - row-level security is enabled and forced on every table;
  - `anon` has no access, and no table can be hard-deleted.
- **Clinical records:**
  - episodes, notes, plans, goals, assessment results and documents can only be read through `kashcare.read_*` functions;
  - those functions check access and write a `read` audit event;
  - signed-in users can't select the content columns directly.
- **Atomic operations:**
  - creating a practice, accepting an invitation, signing a note and soft-deleting each run as one database function;
  - each one writes its audit event in the same transaction.
- **Two permission checks:**
  - the web app's server actions and the API check `packages/shared/src/permissions.ts` before calling the database;
  - the database checks again through row-level security and its functions;
  - tests keep the two in step.
- **The API's identity:**
  - every request needs a Supabase access token, verified against the project's published signing keys (ES256/RS256 only);
  - the API then runs the whole request in one transaction: `set local role authenticated`, with the verified claims in `request.jwt.claims`, exactly as Supabase's own REST layer does;
  - it connects as `kashcare_api`, a role with no privileges of its own, so a query that skipped that step would fail;
  - in production it refuses to start if its connection role can bypass row-level security, or if a service-role or secret key is in its environment;
  - errors return a stable code, never Postgres messages (which can quote personal data);
  - logs carry route patterns, statuses and request ids only: never query strings, bodies or tokens.
- **The new app:**
  - Supabase Auth is used for sign-in and two-step verification only, through `@supabase/auth-js` (the app has no database client);
  - a user with an authenticator app sees nothing until they enter a code; the database enforces the same rule, since their practices stay hidden at `aal1`;
  - cached practice data is dropped on sign-out or a change of user, and the API refusing a session signs the user out;
  - after 15 minutes without activity in any open tab, it signs out, after a 2-minute warning;
  - all data goes through the API;
  - a test enforces this, along with "no secrets in the browser" and "only the three public environment values".
- **Secrets:**
  - nothing calls the database with the service-role key at runtime;
  - only `apps/web/scripts/seed-demo.mjs` reads it, and tests enforce that.
- **Time and money:** timestamps are stored in UTC and shown in Asia/Kolkata. Money is stored in paise as integers.

The full schema and access table are in [docs/database/step-1-schema.md](docs/database/step-1-schema.md). The plan for the new stack is in [docs/architecture-audit-2026-12.md](docs/architecture-audit-2026-12.md).

## Roles

| Role | In short |
|---|---|
| Owner | Runs the practice, its team and billing. Sees clinical records only if they are also a clinician on that client's care team. |
| Clinic admin | Like owner, but can't grant the owner role. No clinical records. |
| Clinician | Sees and documents care for clients on their own care team. |
| Front desk | Client details, scheduling and billing. No clinical records. |
| Campus coordinator | Campus practices only. Student details and scheduling. No clinical records. |
| Client, guardian | Reserved for the client portal. No access in Phase 1. |

A solo practitioner holds both the owner and clinician roles.

## Privacy and compliance notes (DPDP Act 2023, MHCA 2017)

These notes describe design choices that support compliance. **KashCare doesn't claim any legal certification, and this isn't legal advice.** Practices remain responsible for their own obligations, and should take legal advice before using KashCare with real client data.

- **Purpose-specific consent (DPDP):**
  - consent is stored separately for therapy, data processing, information sharing and telehealth;
  - each record has its method, timestamp and who gave it;
  - consent can be withdrawn, but never edited or deleted after it's granted;
  - information sharing is blocked unless consent is active.
- **Minors (DPDP §9, MHCA):** a client under 18 can only give consent through a guardian who is linked to them with legal authority. The database enforces this.
- **Confidentiality (MHCA §23):**
  - front desk, coordinators, admins and owners who aren't clinicians can't read clinical records;
  - every read of a clinical record is logged.
- **Accountability:**
  - the audit trail can only be added to: no one can change or delete it, including the service role and the database owner;
  - it records who did what, when, from where, and why;
  - it records which fields changed, never their values;
  - retention is at least one year, and nothing is ever deleted.
- **Data minimisation in logs:** application logs go through `app/lib/log.ts`, which only lets through ids, codes and counts, and never database error text.
- **Privacy notice (DPDP Rule 3):**
  - each practice has a public privacy notice at `/book/<practice>/privacy`, in English and Hindi, that names the practice as the Data Fiduciary, lists what is collected and why, says how long records are kept, explains the client's rights and names the grievance officer;
  - the data-processing consent (`data_processing-v2`) carries the same notice points, can be shown in English or Hindi, and each consent records the language it was shown in;
  - the booking form links to the notice; the booking consent covers contact details only, and no reminder or marketing consent is bundled with clinical consent.
- **Data-principal rights (Privacy & data requests):**
  - staff log access, correction, erasure and grievance requests with a reference (`DR-0001`), how they arrived and a reply-by date 30 days on; overdue requests are flagged;
  - **access:** a client's data downloads as JSON. Front office gets the administrative record; the client's own clinician also gets the clinical record they can read (signed notes, plans, assessments). Each export needs a reason and is logged;
  - **correction:** staff correct the record and close the request with what was changed (the audit log keeps which fields changed);
  - **erasure:** an owner or clinic admin applies the request once care has ended. Contact details are removed straight away, and the record becomes read-only and can't be booked. Clinical records are kept for the practice's retention period (default 3 years after last contact, set in Privacy settings), then an admin completes the erasure, which removes the remaining identity;
  - clinical records are otherwise soft-deleted with a reason, never hard-deleted.
- **Not yet covered:** the content of signed clinical notes is kept (pseudonymised) after erasure is completed, because signed notes are immutable. Destroying it needs a decision on medico-legal retention. The `/form/<scale>` self-check page isn't tied to a practice, so it has no grievance contact yet.
- **Security:**
  - optional MFA: once a user turns it on, the database refuses their requests until the session has passed MFA;
  - document links are planned as short-lived signed URLs from a private storage bucket;
  - Supabase encrypts data at rest. Column-level encryption of note text is deliberately left for a later decision.

## Intentionally out of scope for now

- **Not in Phase 1:**
  - AI note generation;
  - clinical decision support or medical advice;
  - real payment or WhatsApp providers (mock adapters only);
  - the client and guardian portal;
  - Hindi and other interface languages (client-facing text will go through a translation layer).
- **Later steps of Phase 1:**
  - episode transfer and closure screens;
  - consent revocation screens;
  - the audit viewer;
  - document storage policies.
