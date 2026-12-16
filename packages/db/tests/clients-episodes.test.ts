/**
 * Step 2: client list, client lifecycle (archive / discharge / reactivate),
 * episode summaries, closing and transferring episodes.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { asUser, errorOf, rowsAs, type TestUser } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

const call = (user: TestUser, sql: string, params: unknown[] = []) => asUser(w.db, user, (tx) => tx.query(sql, params));

/** A fresh client of clinician 1 with an open episode, so tests don't interfere. */
async function newClientWithEpisode(firstName: string) {
  const client = randomUUID();
  const episode = randomUUID();
  await call(w.users.desk, "insert into kashcare.clients (id, tenant_id, first_name, primary_clinician_id) values ($1, $2, $3, $4)", [
    client, w.tenants.A, firstName, w.users.clin1.id,
  ]);
  await call(w.users.clin1, "insert into kashcare.episodes (id, tenant_id, client_id, primary_clinician_id, presenting_concern) values ($1, $2, $3, $4, 'FICTIONAL-CONCERN')", [
    episode, w.tenants.A, client, w.users.clin1.id,
  ]);
  return { client, episode };
}

async function auditFor(entityId: string) {
  return (await w.db.query<{ action: string; reason: string | null; changed_fields: string[] | null }>(
    "select action, reason, changed_fields from kashcare.audit_events where entity_id = $1 order by id", [entityId])).rows;
}

describe("client list", () => {
  it("front desk sees every client with clinician, next session and consent", async () => {
    const rows = await rowsAs<{ id: string; display_name: string; primary_clinician_name: string; next_session_at: string | null; therapy_consent: string | null }>(
      w.db, w.users.desk, "select * from kashcare.list_clients($1)", [w.tenants.A]);
    const asha = rows.find((r) => r.id === w.ids.clientA)!;
    expect(asha.display_name).toBe("Asha Testperson");
    expect(asha.primary_clinician_name).toBe("Test clinician");
    expect(asha.next_session_at).not.toBeNull();
    expect(asha.therapy_consent).toBeNull();
  });

  it("clinicians only see their care team's clients", async () => {
    expect(await rowsAs(w.db, w.users.clin2, "select * from kashcare.list_clients($1)", [w.tenants.A])).toEqual([]);
    const mine = await rowsAs<{ id: string }>(w.db, w.users.clin1, "select * from kashcare.list_clients($1)", [w.tenants.A]);
    expect(mine.map((r) => r.id)).toContain(w.ids.clientA);
  });

  it("searches by name or client code, treating % and _ literally", async () => {
    const byName = await rowsAs<{ id: string }>(w.db, w.users.desk, "select * from kashcare.list_clients($1, 'asha')", [w.tenants.A]);
    expect(byName.map((r) => r.id)).toEqual([w.ids.clientA]);
    const code = (await rowsAs<{ client_code: string }>(w.db, w.users.desk, "select client_code from kashcare.clients where id = $1", [w.ids.clientA]))[0].client_code;
    expect(await rowsAs(w.db, w.users.desk, "select * from kashcare.list_clients($1, $2)", [w.tenants.A, code])).toHaveLength(1);
    expect(await rowsAs(w.db, w.users.desk, "select * from kashcare.list_clients($1, '%')", [w.tenants.A])).toEqual([]);
  });

  it("returns nothing for another practice", async () => {
    expect(await rowsAs(w.db, w.users.ownerB, "select * from kashcare.list_clients($1)", [w.tenants.A])).toEqual([]);
  });
});

describe("episode summaries on the client profile", () => {
  it("show status and clinician to front desk, but never clinical text", async () => {
    const { rows, fields } = await asUser(w.db, w.users.desk, (tx) =>
      tx.query<{ id: string; status: string; primary_clinician_name: string; can_open: boolean }>(
        "select * from kashcare.client_episode_summaries($1)", [w.ids.clientA]));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: w.ids.episodeA, status: "open", primary_clinician_name: "Test clinician", can_open: false });
    expect(fields.map((f) => f.name)).not.toContain("presenting_concern");
    expect(JSON.stringify(rows)).not.toContain("FICTIONAL-CONCERN");
  });

  it("tell the care team they can open the episode", async () => {
    const rows = await rowsAs<{ can_open: boolean }>(w.db, w.users.clin1, "select * from kashcare.client_episode_summaries($1)", [w.ids.clientA]);
    expect(rows[0].can_open).toBe(true);
  });

  it("are refused to clinicians outside the care team", async () => {
    expect(await errorOf(call(w.users.clin2, "select * from kashcare.client_episode_summaries($1)", [w.ids.clientA]))).toBe("not_found");
  });
});

describe("client lifecycle", () => {
  it("status can only change through the lifecycle functions", async () => {
    expect(await errorOf(call(w.users.desk, "update kashcare.clients set status = 'archived' where id = $1", [w.ids.clientA]))).toMatch(/permission denied/);
    expect(await errorOf(call(w.users.desk,
      "insert into kashcare.clients (tenant_id, first_name, status) values ($1, 'X', 'discharged')", [w.tenants.A]))).toMatch(/permission denied/);
  });

  it("archive needs a reason and closed episodes, and is audited with the reason", async () => {
    const { client, episode } = await newClientWithEpisode("Archie");
    expect(await errorOf(call(w.users.desk, "select kashcare.archive_client($1, '')", [client]))).toBe("reason_required");
    expect(await errorOf(call(w.users.desk, "select kashcare.archive_client($1, 'Moved away')", [client]))).toBe("close_episodes_first");

    expect(await errorOf(call(w.users.clin1, "select kashcare.close_episode($1, 'short')", [episode]))).toBe("discharge_summary_required");
    expect(await errorOf(call(w.users.desk, "select kashcare.close_episode($1, 'Front desk cannot close this')", [episode]))).toBe("not_found_or_forbidden");
    await call(w.users.clin1, "select kashcare.close_episode($1, 'Goals met; FICTIONAL closing summary.')", [episode]);

    await call(w.users.desk, "select kashcare.archive_client($1, 'Moved away')", [client]);
    const events = await auditFor(client);
    expect(events.at(-1)).toMatchObject({ action: "update", reason: "Moved away" });
    expect(events.at(-1)!.changed_fields).toEqual(["archived_at", "status"]);

    // archived clients can't get new episodes until reactivated
    expect(await errorOf(call(w.users.clin1,
      "insert into kashcare.episodes (tenant_id, client_id, primary_clinician_id) values ($1, $2, $3)",
      [w.tenants.A, client, w.users.clin1.id]))).toMatch(/client_not_active/);

    await call(w.users.desk, "select kashcare.reactivate_client($1, 'Returned for follow-up')", [client]);
    const status = await rowsAs<{ status: string; archived_at: string | null }>(w.db, w.users.desk, "select status, archived_at from kashcare.clients where id = $1", [client]);
    expect(status[0]).toEqual({ status: "active", archived_at: null });
  });

  it("discharge is a clinical decision for the care team", async () => {
    const { client, episode } = await newClientWithEpisode("Disha");
    await call(w.users.clin1, "select kashcare.close_episode($1, 'Treatment completed; FICTIONAL summary.')", [episode]);
    expect(await errorOf(call(w.users.desk, "select kashcare.discharge_client($1, 'Completed')", [client]))).toBe("not_found_or_forbidden");
    expect(await errorOf(call(w.users.adminA, "select kashcare.discharge_client($1, 'Completed')", [client]))).toBe("not_found_or_forbidden");
    await call(w.users.clin1, "select kashcare.discharge_client($1, 'Treatment completed')", [client]);
    const rows = await rowsAs<{ status: string }>(w.db, w.users.desk, "select status from kashcare.clients where id = $1", [client]);
    expect(rows[0].status).toBe("discharged");
  });

  it("the closing summary stays on the episode, readable only by the care team", async () => {
    const { client, episode } = await newClientWithEpisode("Summer");
    await call(w.users.clin1, "select kashcare.close_episode($1, 'FICTIONAL-DISCHARGE-SUMMARY text')", [episode]);
    const read = await asUser(w.db, w.users.clin1, (tx) => tx.query<{ discharge_summary: string; status: string; end_date: string }>(
      "select discharge_summary, status, end_date from kashcare.read_episode($1)", [episode]));
    expect(read.rows[0]).toMatchObject({ discharge_summary: "FICTIONAL-DISCHARGE-SUMMARY text", status: "closed" });
    const deskView = await rowsAs(w.db, w.users.desk, "select * from kashcare.client_episode_summaries($1)", [client]);
    expect(JSON.stringify(deskView)).not.toContain("FICTIONAL-DISCHARGE-SUMMARY");
  });

  it("episodes can be put on hold and resumed with a reason", async () => {
    const { episode } = await newClientWithEpisode("Holden");
    await call(w.users.clin1, "select kashcare.set_episode_on_hold($1, true, 'Client travelling')", [episode]);
    const held = await asUser(w.db, w.users.clin1, (tx) => tx.query<{ status: string }>("select status from kashcare.read_episode($1)", [episode]));
    expect(held.rows[0].status).toBe("on_hold");
    await call(w.users.clin1, "select kashcare.set_episode_on_hold($1, false, 'Back in town')", [episode]);
    expect((await auditFor(episode)).filter((e) => e.reason === "Back in town")).toHaveLength(1);
  });
});

describe("episode transfer", () => {
  it("moves the episode, keeps history, and limits the previous clinician to their own notes", async () => {
    const { client, episode } = await newClientWithEpisode("Tara");
    const note = randomUUID();
    await call(w.users.clin1,
      `insert into kashcare.notes (id, tenant_id, client_id, episode_id, author_id, content) values ($1, $2, $3, $4, $5, '{"s": "FICTIONAL"}')`,
      [note, w.tenants.A, client, episode, w.users.clin1.id]);

    expect(await errorOf(call(w.users.desk, "select kashcare.transfer_episode($1, $2, 'Rebalancing caseload')", [episode, w.users.clin2.id]))).toBe("not_found_or_forbidden");
    expect(await errorOf(call(w.users.clin1, "select kashcare.transfer_episode($1, $2, 'Not a clinician')", [episode, w.users.desk.id]))).toBe("transfer_target_invalid");
    expect(await errorOf(call(w.users.clin1, "select kashcare.transfer_episode($1, $2, '')", [episode, w.users.clin2.id]))).toBe("reason_required");

    await call(w.users.clin1, "select kashcare.transfer_episode($1, $2, 'Clinician going on leave')", [episode, w.users.clin2.id]);

    // the new clinician has the episode and its history
    expect(await errorOf(call(w.users.clin2, "select * from kashcare.read_episode($1)", [episode]))).toBeNull();
    const notes = await rowsAs<{ id: string }>(w.db, w.users.clin2, "select id from kashcare.list_episode_notes($1)", [episode]);
    expect(notes.map((n) => n.id)).toEqual([note]);
    const clients = await rowsAs<{ id: string }>(w.db, w.users.clin2, "select id from kashcare.list_clients($1)", [w.tenants.A]);
    expect(clients.map((c) => c.id)).toContain(client);

    // the previous clinician keeps only their own note
    expect(await errorOf(call(w.users.clin1, "select * from kashcare.read_episode($1)", [episode]))).toBe("not_found");
    expect(await errorOf(call(w.users.clin1, "select * from kashcare.read_note($1)", [note]))).toBeNull();

    const history = await rowsAs<{ clinician_id: string; assigned_to: string | null }>(
      w.db, w.users.clin2, "select clinician_id, assigned_to from kashcare.list_episode_assignments($1)", [episode]);
    expect(history.map((h) => h.clinician_id)).toEqual([w.users.clin1.id, w.users.clin2.id]);
    expect(history[0].assigned_to).not.toBeNull();
    expect(history[1].assigned_to).toBeNull();

    expect((await auditFor(episode)).some((e) => e.action === "transfer" && e.reason === "Clinician going on leave")).toBe(true);
  });

  it("a clinic admin can transfer without ever seeing the episode's content", async () => {
    const { episode } = await newClientWithEpisode("Ira");
    await call(w.users.adminA, "select kashcare.transfer_episode($1, $2, 'Caseload rebalancing')", [episode, w.users.clin2.id]);
    expect(await errorOf(call(w.users.adminA, "select * from kashcare.read_episode($1)", [episode]))).toBe("not_found");
  });
});

describe("guardians", () => {
  it("are created and linked in one step by front desk", async () => {
    const id = await asUser(w.db, w.users.desk, async (tx) =>
      (await tx.query<{ id: string }>("select kashcare.add_client_guardian($1, 'Guardian Testperson', 'Mother', '+910000000002', null, true) as id", [w.ids.clientA])).rows[0].id);
    const links = await rowsAs<{ guardian_id: string; has_legal_authority: boolean }>(w.db, w.users.desk,
      "select guardian_id, has_legal_authority from kashcare.client_guardians where client_id = $1", [w.ids.clientA]);
    expect(links).toContainEqual({ guardian_id: id, has_legal_authority: true });
  });

  it("can't be added to another practice's client", async () => {
    expect(await errorOf(call(w.users.ownerB, "select kashcare.add_client_guardian($1, 'X Person', 'Father')", [w.ids.clientA]))).toBe("not_found");
  });
});
