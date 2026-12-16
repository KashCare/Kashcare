# KashCare

A clinical-first practice management app for mental health professionals in India: solo practitioners, clinics and campus counselling centres.

> KashCare helps Indian mental health professionals document better, track outcomes, and stay compliant without slowing down care.

## Status

Phase 1 is being built in steps. **Step 1 (foundations)** is done:

- the database schema and its access rules;
- roles and team invitations;
- the audit trail;
- the onboarding wizard;
- the test setup.

The rest of the app (schedule, sessions and notes, clients, payments, insights) still runs on the browser-only demo data until later steps connect it to the database.

## Running locally

```bash
npm install
npm run dev            # http://localhost:3000
```

There are two ways to run the app:

| Mode | How | What you get |
|---|---|---|
| **Demo (default)** | Use the demo sign-in on `/login`. | Sample data kept in your browser only. Nothing touches a database. |
| **Practice database** | Copy `.env.example` to `.env.local`, fill in a **development** Supabase project and set `NEXT_PUBLIC_KASHCARE_TENANCY=v1`. | Real sign-up, onboarding, team invitations and the audit trail. |

### Setting up a development database

Never point this at production.

1. Create a separate Supabase project for development.
2. Under *Settings → Data API → Exposed schemas*, add `kashcare` and `kashcare_booking` (the public booking and privacy-notice functions). Do **not** expose `kashcare_private`.
3. Apply the migrations in `supabase/migrations/` in filename order, using the Supabase CLI (`supabase db push`) or the SQL editor. They only add new objects and are safe to re-run.
4. Optionally, seed the fictional demo practice:
   ```bash
   KASHCARE_SEED_TARGET=development KASHCARE_DEMO_PASSWORD='at-least-12-chars' npm run db:seed:demo
   ```

## Tests

```bash
npm test               # unit + database tests (Vitest)
npm run test:unit
npm run test:db        # migrations, tenant isolation, roles, audit
npm run test:e2e       # Playwright smoke tests (desktop + phone), uses your installed Chrome
```

**How the database tests work**

- They run the real migrations in **PGlite**, an in-memory Postgres, with a small stand-in for Supabase's `auth` schema. They need no network and no live database.
- The checks run as Supabase's own roles: `authenticated`, `anon` and `service_role`.
- They cover tenant isolation across every table, the permission table, append-only audit, signed-note locking, guardian consent for minors, MFA, and invitation tokens.

## Architecture

- **Stack:** Next.js (App Router), Supabase Auth and Postgres, Zod, Vitest and Playwright.
- **Schemas:**
  - `kashcare` holds the tables and the API functions;
  - `kashcare_private` holds helpers that are never exposed through the API.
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
  - server actions check `app/lib/permissions.ts` before calling the database;
  - the database checks again through row-level security and its functions;
  - tests keep the two in step.
- **Secrets:**
  - the app always calls the database as the signed-in user;
  - the service-role key is read only by `scripts/seed-demo.mjs`, and a test enforces that.
- **Time and money:** timestamps are stored in UTC and shown in Asia/Kolkata. Money is stored in paise as integers.

The full schema and access table are in [docs/database/step-1-schema.md](docs/database/step-1-schema.md).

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
