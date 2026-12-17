/**
 * A fictional world for the database tests:
 *   Practice A: a clinic. Owner who does not see clients, a clinic admin,
 *               two clinicians and a front desk user.
 *   Practice B: a solo practitioner (owner + clinician).
 *   Practice C: a campus counselling centre with a campus coordinator.
 * Every name and email is made up.
 */
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { asUser, createDb, createUser, type TestUser } from "./harness.js";

export type World = Awaited<ReturnType<typeof buildWorld>>;

async function invite(db: PGlite, admin: TestUser, tenant: string, invitee: TestUser, roles: string[]) {
  const token = await asUser(db, admin, async (tx) => {
    const { rows } = await tx.query<{ token: string }>(
      "select kashcare.create_invitation($1, $2, $3::kashcare.member_role[]) as token",
      [tenant, invitee.email, `{${roles.join(",")}}`]
    );
    return rows[0].token;
  });
  await asUser(db, invitee, (tx) =>
    tx.query("select kashcare.accept_invitation($1, $2)", [token, `Test ${roles.join(" ")}`])
  );
}

async function createTenant(db: PGlite, owner: TestUser, name: string, type: string, seesClients: boolean) {
  return asUser(db, owner, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `select kashcare.create_tenant(p_name => $1, p_type => $2::kashcare.tenant_type, p_city => 'Srinagar',
         p_full_name => $3, p_sees_clients => $4) as id`,
      [name, type, `Owner of ${name}`, seesClients]
    );
    return rows[0].id;
  });
}

export async function buildWorld() {
  const db = await createDb();

  const ownerA = await createUser(db, "owner-a");
  const adminA = await createUser(db, "admin-a");
  const clin1 = await createUser(db, "clinician-a1");
  const clin2 = await createUser(db, "clinician-a2");
  const desk = await createUser(db, "desk-a");
  const ownerB = await createUser(db, "owner-b");
  const ownerC = await createUser(db, "owner-c");
  const coord = await createUser(db, "coordinator-c");

  const tenantA = await createTenant(db, ownerA, "Fictional Clinic A", "clinic", false);
  const tenantB = await createTenant(db, ownerB, "Fictional Solo B", "solo", true);
  const tenantC = await createTenant(db, ownerC, "Fictional Campus C", "campus", false);

  await invite(db, ownerA, tenantA, adminA, ["clinic_admin"]);
  await invite(db, adminA, tenantA, clin1, ["clinician"]);
  await invite(db, adminA, tenantA, clin2, ["clinician"]);
  await invite(db, adminA, tenantA, desk, ["front_desk"]);
  await invite(db, ownerC, tenantC, coord, ["campus_coordinator"]);

  // Practice A: front desk registers a client for clinician 1, who opens an
  // episode and writes a draft note for a session.
  const clientA = randomUUID();
  const episodeA = randomUUID();
  const sessionA = randomUUID();
  const noteA = randomUUID();
  let invoiceA = "";

  await asUser(db, desk, async (tx) => {
    await tx.query(
      `insert into kashcare.clients (id, tenant_id, first_name, last_name, primary_clinician_id, phone)
       values ($1, $2, 'Asha', 'Testperson', $3, '+910000000001')`,
      [clientA, tenantA, clin1.id]
    );
    await tx.query(
      `insert into kashcare.sessions (id, tenant_id, clinician_id, starts_at, ends_at)
       values ($1, $2, $3, date_trunc('day', now()) + interval '400 days 5 hours', date_trunc('day', now()) + interval '400 days 5 hours 50 minutes')`,
      [sessionA, tenantA, clin1.id]
    );
    await tx.query(
      `insert into kashcare.session_participants (tenant_id, session_id, client_id) values ($1, $2, $3)`,
      [tenantA, sessionA, clientA]
    );
    // Invoices are written only through the billing functions.
    const invoice = await tx.query<{ id: string }>(
      `select kashcare.create_invoice($1, $2, '[{"description": "Fictional consultation", "amountPaise": 150000}]'::jsonb) as id`,
      [tenantA, clientA]
    );
    invoiceA = invoice.rows[0].id;
  });

  await asUser(db, clin1, async (tx) => {
    await tx.query(
      `insert into kashcare.episodes (id, tenant_id, client_id, primary_clinician_id, presenting_concern)
       values ($1, $2, $3, $4, 'FICTIONAL-CONCERN-A')`,
      [episodeA, tenantA, clientA, clin1.id]
    );
    await tx.query(
      `insert into kashcare.notes (id, tenant_id, client_id, episode_id, session_id, author_id, content)
       values ($1, $2, $3, $4, $5, $6, '{"subjective": "FICTIONAL-NOTE-TEXT-A"}')`,
      [noteA, tenantA, clientA, episodeA, sessionA, clin1.id]
    );
  });

  // Practice B: the solo practitioner's own client, episode and note.
  const clientB = randomUUID();
  const episodeB = randomUUID();
  const noteB = randomUUID();
  await asUser(db, ownerB, async (tx) => {
    await tx.query(
      `insert into kashcare.clients (id, tenant_id, first_name, primary_clinician_id)
       values ($1, $2, 'Bilal', $3)`,
      [clientB, tenantB, ownerB.id]
    );
    await tx.query(
      `insert into kashcare.episodes (id, tenant_id, client_id, primary_clinician_id)
       values ($1, $2, $3, $4)`,
      [episodeB, tenantB, clientB, ownerB.id]
    );
    await tx.query(
      `insert into kashcare.notes (id, tenant_id, client_id, episode_id, author_id, content)
       values ($1, $2, $3, $4, $5, '{"subjective": "FICTIONAL-NOTE-TEXT-B"}')`,
      [noteB, tenantB, clientB, episodeB, ownerB.id]
    );
  });

  return {
    db,
    users: { ownerA, adminA, clin1, clin2, desk, ownerB, ownerC, coord },
    tenants: { A: tenantA, B: tenantB, C: tenantC },
    ids: { clientA, episodeA, sessionA, noteA, invoiceA, clientB, episodeB, noteB },
  };
}
