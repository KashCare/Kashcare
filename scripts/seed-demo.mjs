#!/usr/bin/env node
/**
 * Seeds ONE demo practice (is_demo = true) with fictional people and records
 * into a DEVELOPMENT Supabase project.
 *
 * Safety:
 *   - refuses to run unless KASHCARE_SEED_TARGET=development is set
 *   - refuses to run when NODE_ENV=production
 *   - refuses to run against KASHCARE_PRODUCTION_SUPABASE_URL, if you set it
 *   - only ever creates rows in its own demo practice; re-running is a no-op
 *   - every person is made up and uses an @example.test address
 *
 * Usage:
 *   KASHCARE_SEED_TARGET=development KASHCARE_DEMO_PASSWORD='choose-one' \
 *     node --env-file=.env.local scripts/seed-demo.mjs
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const password = process.env.KASHCARE_DEMO_PASSWORD;

function fail(message) {
  console.error(`seed-demo: ${message}`);
  process.exit(1);
}

if (process.env.KASHCARE_SEED_TARGET !== "development") fail("set KASHCARE_SEED_TARGET=development to confirm this is a dev project.");
if (process.env.NODE_ENV === "production") fail("refusing to seed with NODE_ENV=production.");
if (!url || !serviceKey) fail("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
if (process.env.KASHCARE_PRODUCTION_SUPABASE_URL && url.replace(/\/$/, "") === process.env.KASHCARE_PRODUCTION_SUPABASE_URL.replace(/\/$/, "")) {
  fail("this is the production project. Refusing.");
}
if (!password || password.length < 12) fail("set KASHCARE_DEMO_PASSWORD (at least 12 characters) for the demo accounts.");

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const kc = admin.schema("kashcare");
const DEMO_SLUG = "kashcare-demo-practice";

async function must(promise, step) {
  const { data, error } = await promise;
  if (error) fail(`${step} failed (${error.code ?? "error"}).`);
  return data;
}

async function demoUser(email, fullName) {
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const existing = list?.users?.find((u) => u.email === email);
  const user = existing ?? (await must(admin.auth.admin.createUser({ email, password, email_confirm: true }), `create ${email}`)).user;
  await must(kc.from("profiles").upsert({ id: user.id, full_name: fullName }), `profile ${email}`);
  return user.id;
}

const existing = await must(kc.from("tenants").select("id").eq("slug", DEMO_SLUG).maybeSingle(), "look up demo practice");
if (existing) {
  console.log("seed-demo: demo practice already exists; nothing to do.");
  process.exit(0);
}

const owner = await demoUser("demo.owner@example.test", "Dr. Demo Owner (demo)");
const clinician = await demoUser("demo.clinician@example.test", "Demo Clinician (demo)");
const desk = await demoUser("demo.frontdesk@example.test", "Demo Front Desk (demo)");

const tenant = await must(
  kc.from("tenants").insert({
    name: "KashCare Demo Practice",
    type: "clinic",
    slug: DEMO_SLUG,
    city: "Demo City",
    languages: ["en", "hi"],
    default_session_minutes: 50,
    default_fee_paise: 150000,
    is_demo: true,
    created_by: owner,
  }).select("id").single(),
  "create demo practice"
);

await must(
  kc.from("tenant_memberships").insert([
    { tenant_id: tenant.id, user_id: owner, roles: ["owner", "clinician"] },
    { tenant_id: tenant.id, user_id: clinician, roles: ["clinician"] },
    { tenant_id: tenant.id, user_id: desk, roles: ["front_desk"] },
  ]),
  "create memberships"
);

const clients = await must(
  kc.from("clients").insert([
    { tenant_id: tenant.id, first_name: "Aarav", last_name: "Sample", preferred_language: "en", primary_clinician_id: owner, referral_source: "Demo referral" },
    { tenant_id: tenant.id, first_name: "Meera", last_name: "Example", preferred_language: "hi", primary_clinician_id: clinician },
  ]).select("id, primary_clinician_id"),
  "create demo clients"
);

for (const client of clients) {
  const episode = await must(
    kc.from("episodes").insert({
      tenant_id: tenant.id,
      client_id: client.id,
      primary_clinician_id: client.primary_clinician_id,
      presenting_concern: "Demo presenting concern (fictional)",
    }).select("id").single(),
    "create demo episode"
  );
  const start = new Date(Date.now() + 2 * 24 * 3600 * 1000);
  start.setUTCHours(5, 0, 0, 0);
  const session = await must(
    kc.from("sessions").insert({
      tenant_id: tenant.id,
      clinician_id: client.primary_clinician_id,
      starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + 50 * 60 * 1000).toISOString(),
    }).select("id").single(),
    "create demo session"
  );
  await must(
    kc.from("session_participants").insert({ tenant_id: tenant.id, session_id: session.id, client_id: client.id, episode_id: episode.id }),
    "add session participant"
  );
}

await must(
  kc.from("consents").insert(clients.map((client) => ({
    tenant_id: tenant.id, client_id: client.id, type: "therapy", status: "granted", method: "electronic", template_version: "demo-v1",
  }))),
  "record demo consents"
);

console.log("seed-demo: created the demo practice with 3 demo accounts and 2 fictional clients.");
console.log("seed-demo: sign in as demo.owner@example.test, demo.clinician@example.test or demo.frontdesk@example.test.");
