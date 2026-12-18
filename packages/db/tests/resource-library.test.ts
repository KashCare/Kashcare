/**
 * Resource library: files and links a practice keeps, and links clinicians
 * share so a client can open one without an account.
 *
 * Staff read the library; owners, admins and clinicians add to it; files are
 * checked by their bytes, capped in size and per practice; the bytes are
 * reached only through functions; practitioner-only resources can't be
 * shared; only a hash of a share's secret is stored; a share shows no client
 * name and every refusal looks the same; shares are listed only to the
 * client's clinicians.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { asAnon, asUser, errorOf, rowsAs, type TestUser } from "./harness";
import { buildWorld, type World } from "./fixtures";

let w: World;

beforeAll(async () => {
  w = await buildWorld();
});

const call = (user: TestUser, sql: string, params: unknown[] = []) => asUser(w.db, user, (tx) => tx.query(sql, params));
const one = async <T = Record<string, unknown>>(user: TestUser, sql: string, params: unknown[] = []) =>
  (await rowsAs<T>(w.db, user, sql, params))[0];
const sha256 = (value: string) => createHash("sha256").update(value).digest();

const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from("fictional worksheet body\n%%EOF")]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const EXE = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(64, 0)]);

type FileOptions = { title?: string; rights?: string; name?: string; content?: Buffer; tenant?: string };
const addFile = (user: TestUser, o: FileOptions = {}) =>
  one<{ id: string }>(user, "select kashcare.create_resource($1, 'file', $2, 'A fictional handout', $3, null, null, $4, $5) as id", [
    o.tenant ?? w.tenants.A, o.title ?? "Fictional worksheet", o.rights ?? "own_work", o.name ?? "worksheet.pdf", o.content ?? PDF,
  ]).then((r) => r.id);
const addLink = (user: TestUser, url = "https://example.test/fictional-video", rights = "open_licence", tenant = w.tenants.A) =>
  one<{ id: string }>(user, "select kashcare.create_resource($1, 'link', 'Fictional video', null, $2, 'Example source', $3) as id", [
    tenant, rights, url,
  ]).then((r) => r.id);

type Share = { id: string; token: string; expires_at: Date };
const share = (resource: string, client = w.ids.clientA, user = w.users.clin1, days = 30) =>
  rowsAs<Share>(w.db, user, "select * from kashcare.share_resource($1, $2, $3)", [resource, client, days]).then((r) => r[0]);
const open = (token: string) =>
  asAnon(w.db, async (tx) => (await tx.query<Record<string, unknown>>("select * from kashcare_resources.open($1)", [token])).rows[0]);
const fileOf = (token: string) =>
  asAnon(w.db, async (tx) => (await tx.query<{ file_name: string; mime_type: string; content: Uint8Array }>("select * from kashcare_resources.file($1)", [token])).rows[0]);
const shares = (user = w.users.clin1, client = w.ids.clientA) =>
  rowsAs<{ id: string; status: string; open_count: number; title: string }>(w.db, user, "select * from kashcare.list_client_resource_shares($1, $2)", [w.tenants.A, client]);

describe("the library", () => {
  it("is read by every staff role of the practice and by no one else", async () => {
    const id = await addFile(w.users.clin1);
    for (const user of [w.users.ownerA, w.users.adminA, w.users.clin1, w.users.clin2, w.users.desk]) {
      const rows = await rowsAs<{ id: string }>(w.db, user, "select id from kashcare.list_resources($1)", [w.tenants.A]);
      expect(rows.map((r) => r.id)).toContain(id);
      const direct = await rowsAs<{ id: string }>(w.db, user, "select id from kashcare.resources where id = $1", [id]);
      expect(direct).toHaveLength(1);
    }
    for (const user of [w.users.ownerB, w.users.coord]) {
      expect(await errorOf(call(user, "select * from kashcare.list_resources($1)", [w.tenants.A]))).toBe("not_found");
      expect(await rowsAs(w.db, user, "select id from kashcare.resources where id = $1", [id])).toEqual([]);
      expect(await errorOf(call(user, "select * from kashcare.resource_file($1)", [id]))).toBe("not_found");
    }
  });

  it("is added to by owners, clinic admins and clinicians, not front desk or coordinators", async () => {
    for (const user of [w.users.ownerA, w.users.adminA, w.users.clin2]) {
      expect(await addFile(user)).toMatch(/^[0-9a-f-]{36}$/);
    }
    expect(await errorOf(addFile(w.users.desk))).toBe("forbidden");
    expect(await errorOf(addFile(w.users.coord, { tenant: w.tenants.C }))).toBe("forbidden");
    expect(await errorOf(addFile(w.users.ownerB))).toBe("not_found");
  });

  it("can't be written directly, and nobody reads file bytes from the table", async () => {
    const id = await addFile(w.users.clin1);
    expect(await errorOf(call(w.users.ownerA, "insert into kashcare.resources (tenant_id, kind, title, url, rights, created_by) values ($1, 'link', 'X fictional', 'https://example.test/x', 'own_work', $2)", [w.tenants.A, w.users.ownerA.id]))).toMatch(/permission denied/);
    expect(await errorOf(call(w.users.clin1, "update kashcare.resources set title = 'Changed' where id = $1", [id]))).toMatch(/permission denied/);
    expect(await errorOf(call(w.users.ownerA, "select content from kashcare.resource_files"))).toMatch(/permission denied/);
    expect(await errorOf(call(w.users.ownerA, "delete from kashcare.resource_files"))).toMatch(/permission denied/);
    // Even the table owner can't change a file's bytes.
    expect(await errorOf(w.db.query("update kashcare.resource_files set content = $1 where resource_id = $2", [PNG, id]))).toBe("resource_immutable");
  });

  it("checks a file by its bytes, not its name, and keeps a clean name", async () => {
    const png = await addFile(w.users.clin1, { name: "../../etc/pic<1>.pdf", content: PNG });
    const row = await one<{ mime_type: string; file_name: string; size_bytes: number }>(w.users.clin1, "select mime_type, file_name, size_bytes from kashcare.resources where id = $1", [png]);
    expect(row).toEqual({ mime_type: "image/png", file_name: "pic1.pdf", size_bytes: PNG.length });
    expect(await errorOf(addFile(w.users.clin1, { name: "worksheet.pdf", content: EXE }))).toBe("resource_file_type");
    expect(await errorOf(addFile(w.users.clin1, { name: "  ", content: PDF }))).toBe("resource_file_name_invalid");
    expect(await errorOf(addFile(w.users.clin1, { content: Buffer.alloc(0) }))).toBe("resource_file_missing");
    const big = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(10 * 1024 * 1024)]);
    expect(await errorOf(addFile(w.users.clin1, { content: big }))).toBe("resource_file_too_large");

    const file = await one<{ file_name: string; mime_type: string; content: Uint8Array }>(w.users.desk, "select * from kashcare.resource_file($1)", [png]);
    expect(Buffer.from(file.content).equals(PNG)).toBe(true);
  });

  it("holds at most 100 MB of files per practice", async () => {
    // Practice B starts empty: nine 10 MB files fit, the eleventh doesn't.
    const ten = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(10 * 1024 * 1024 - 5)]);
    for (let i = 0; i < 10; i++) await addFile(w.users.ownerB, { tenant: w.tenants.B, content: ten });
    const used = await one<{ used_bytes: string; limit_bytes: string }>(w.users.ownerB, "select * from kashcare.resource_storage($1)", [w.tenants.B]);
    expect(Number(used.used_bytes)).toBe(10 * 1024 * 1024 * 10);
    expect(Number(used.limit_bytes)).toBe(100 * 1024 * 1024);
    expect(await errorOf(addFile(w.users.ownerB, { tenant: w.tenants.B, content: PDF }))).toBe("resource_quota_exceeded");
    // Links take no space.
    expect(await addLink(w.users.ownerB, undefined, undefined, w.tenants.B)).toBeTruthy();
  });

  it("accepts only https links and valid fields", async () => {
    expect(await addLink(w.users.clin1)).toBeTruthy();
    for (const url of ["http://example.test/x", "javascript:alert(1)", "https://exa mple.test", "ftp://example.test/x"]) {
      expect(await errorOf(addLink(w.users.clin1, url)), url).toBe("resource_url_invalid");
    }
    expect(await errorOf(addLink(w.users.clin1, undefined, "anything"))).toBe("resource_rights_invalid");
    expect(await errorOf(addFile(w.users.clin1, { title: "X" }))).toBe("resource_title_invalid");
    expect(await errorOf(call(w.users.clin1, "select kashcare.create_resource($1, 'link', 'Fictional', null, 'own_work', null, 'https://example.test/x', 'a.pdf', $2)", [w.tenants.A, PDF]))).toBe("resource_kind_invalid");
  });

  it("is edited or archived by its author or an owner or clinic admin", async () => {
    const id = await addLink(w.users.clin1);
    const edit = (user: TestUser, title = "Renamed fictional video") =>
      call(user, "select kashcare.update_resource($1, $2, 'New description', 'licensed', 'New source', 'https://example.test/new')", [id, title]);
    expect(await errorOf(edit(w.users.clin2))).toBe("forbidden");
    expect(await errorOf(edit(w.users.desk))).toBe("forbidden");
    expect(await errorOf(edit(w.users.ownerB))).toBe("not_found");
    await edit(w.users.clin1);
    await edit(w.users.adminA, "Admin renamed fictional video");
    const row = await one<{ title: string; rights: string; url: string; can_edit: boolean }>(w.users.clin2, "select * from kashcare.list_resources($1) where id = $2", [w.tenants.A, id]);
    expect(row).toMatchObject({ title: "Admin renamed fictional video", rights: "licensed", url: "https://example.test/new", can_edit: false });
    expect((await one<{ can_edit: boolean }>(w.users.clin1, "select can_edit from kashcare.list_resources($1) where id = $2", [w.tenants.A, id])).can_edit).toBe(true);

    expect(await errorOf(call(w.users.clin2, "select kashcare.archive_resource($1)", [id]))).toBe("forbidden");
    await call(w.users.clin1, "select kashcare.archive_resource($1)", [id]);
    expect(await errorOf(edit(w.users.clin1))).toBe("resource_archived");
    await call(w.users.ownerA, "select kashcare.restore_resource($1)", [id]);
    await edit(w.users.clin1);
  });

  it("records changes in the audit log", async () => {
    const id = await addLink(w.users.clin1);
    await call(w.users.clin1, "select kashcare.archive_resource($1)", [id]);
    const events = await rowsAs<{ action: string }>(w.db, w.users.ownerA, "select action::text from kashcare.audit_events where entity_type = 'resources' and entity_id = $1 order by occurred_at", [id]);
    expect(events.map((e) => e.action)).toEqual(["create", "update"]);
  });
});

describe("sharing with a client", () => {
  it("is for the client's clinicians, and stores only a hash of the secret", async () => {
    const id = await addFile(w.users.adminA);
    for (const user of [w.users.clin2, w.users.desk, w.users.ownerA, w.users.adminA]) {
      expect(await errorOf(share(id, w.ids.clientA, user)), "shared by a non-care-team user").toBe("client_not_found");
    }
    expect(await errorOf(share(id, w.ids.clientB, w.users.clin1))).toBe("client_not_found");
    expect(await errorOf(share(id, w.ids.clientB, w.users.ownerB))).toBe("resource_not_found");

    const s = await share(id);
    expect(s.token).toMatch(/^[0-9a-f]{64}$/);
    const days = (new Date(s.expires_at).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.99);
    expect(days).toBeLessThanOrEqual(30);
    const { rows } = await w.db.query<{ row: string; token_hash: Uint8Array }>("select to_jsonb(s)::text as row, token_hash from kashcare.resource_shares s where id = $1", [s.id]);
    expect(rows[0].row).not.toContain(s.token);
    expect(Buffer.from(rows[0].token_hash).equals(sha256(s.token))).toBe(true);
    expect(await errorOf(call(w.users.clin1, "select token_hash from kashcare.resource_shares"))).toMatch(/permission denied/);
    expect(await errorOf(share(id, w.ids.clientA, w.users.clin1, 91))).toBe("link_validity_invalid");
  });

  it("refuses practitioner-only and archived resources", async () => {
    const privateOne = await addFile(w.users.clin1, { rights: "practitioner_only" });
    expect(await errorOf(share(privateOne))).toBe("resource_not_shareable");
    const archived = await addLink(w.users.clin1);
    await call(w.users.clin1, "select kashcare.archive_resource($1)", [archived]);
    expect(await errorOf(share(archived))).toBe("resource_archived");
  });

  it("opens as the resource, never the client's name, and counts opens", async () => {
    const id = await addFile(w.users.clin1, { title: "Fictional sleep diary" });
    const s = await share(id);
    const shown = await open(s.token);
    expect(shown).toMatchObject({
      practice_name: "Fictional Clinic A",
      title: "Fictional sleep diary",
      kind: "file",
      mime_type: "application/pdf",
      file_name: "worksheet.pdf",
      url: null,
    });
    expect(JSON.stringify(shown)).not.toMatch(/Asha|Testperson/);
    const file = await fileOf(s.token);
    expect(Buffer.from(file.content).equals(PDF)).toBe(true);
    await open(s.token);
    const listed = (await shares()).find((x) => x.id === s.id);
    expect(listed).toMatchObject({ status: "active", open_count: 2, title: "Fictional sleep diary" });
  });

  it("opens a link resource with its address", async () => {
    const id = await addLink(w.users.clin1, "https://example.test/fictional-breathing");
    const s = await share(id);
    expect(await open(s.token)).toMatchObject({ kind: "link", url: "https://example.test/fictional-breathing", source: "Example source" });
    expect(await errorOf(fileOf(s.token))).toBe("link_unavailable");
  });

  it("gives one answer for every link that can't be used", async () => {
    const make = async () => share(await addFile(w.users.clin1));

    const cancelled = await make();
    await call(w.users.clin1, "select kashcare.revoke_resource_share($1)", [cancelled.id]);

    const archived = await make();
    const archivedResource = (await w.db.query<{ resource_id: string }>("select resource_id from kashcare.resource_shares where id = $1", [archived.id])).rows[0].resource_id;
    await call(w.users.clin1, "select kashcare.archive_resource($1)", [archivedResource]);

    const madePrivate = await make();
    const privateResource = (await w.db.query<{ resource_id: string }>("select resource_id from kashcare.resource_shares where id = $1", [madePrivate.id])).rows[0].resource_id;
    await call(w.users.clin1, "select kashcare.update_resource($1, 'Now private fictional', null, 'practitioner_only', null)", [privateResource]);

    const expired = await make();
    await w.db.query("alter table kashcare.resource_shares disable trigger guard_resource_share");
    await w.db.query("update kashcare.resource_shares set created_at = now() - interval '40 days', expires_at = now() - interval '1 day' where id = $1", [expired.id]);
    await w.db.query("alter table kashcare.resource_shares enable trigger guard_resource_share");

    for (const token of [cancelled.token, archived.token, madePrivate.token, expired.token, "0".repeat(64), "not-a-token", ""]) {
      expect(await errorOf(open(token)), token).toBe("link_unavailable");
      expect(await errorOf(fileOf(token)), token).toBe("link_unavailable");
    }
    const statuses = Object.fromEntries((await shares()).map((x) => [x.id, x.status]));
    expect(statuses[cancelled.id]).toBe("cancelled");
    expect(statuses[archived.id]).toBe("cancelled");
    expect(statuses[madePrivate.id]).toBe("unavailable");
    expect(statuses[expired.id]).toBe("expired");
  });

  it("can't be opened by signed-in users through the public functions", async () => {
    const s = await share(await addLink(w.users.clin1));
    expect(await errorOf(call(w.users.clin1, "select * from kashcare_resources.open($1)", [s.token]))).toMatch(/permission denied/);
    expect(await errorOf(asAnon(w.db, (tx) => tx.query("select * from kashcare.list_resources($1)", [w.tenants.A])))).toMatch(/permission denied/);
  });

  it("are listed and cancelled only by the client's clinicians", async () => {
    const s = await share(await addLink(w.users.clin1));
    for (const user of [w.users.clin2, w.users.desk, w.users.ownerA, w.users.ownerB]) {
      expect(await errorOf(shares(user)), "listed by a non-care-team user").toBe("not_found");
      expect(await errorOf(call(user, "select kashcare.revoke_resource_share($1)", [s.id]))).toBe("not_found");
    }
    await call(w.users.clin1, "select kashcare.revoke_resource_share($1)", [s.id]);
    expect(await errorOf(call(w.users.clin1, "select kashcare.revoke_resource_share($1)", [s.id]))).toBe("link_not_active");
  });

  it("are immutable apart from opens and one cancellation", async () => {
    const s = await share(await addLink(w.users.clin1));
    expect(await errorOf(w.db.query("update kashcare.resource_shares set client_id = $1 where id = $2", [w.ids.clientB, s.id]))).toBe("resource_share_immutable");
    expect(await errorOf(w.db.query("update kashcare.resource_shares set expires_at = expires_at + interval '1 day' where id = $1", [s.id]))).toBe("resource_share_immutable");
  });
});

describe("removing a file for good", () => {
  it("is for owners and clinic admins, needs a reason, deletes the bytes and stops its shares", async () => {
    const id = await addFile(w.users.clin1);
    const s = await share(id);
    expect(await errorOf(call(w.users.clin1, "select kashcare.remove_resource_file($1, 'Uploaded by mistake')", [id]))).toBe("forbidden");
    expect(await errorOf(call(w.users.adminA, "select kashcare.remove_resource_file($1, '')", [id]))).toBe("reason_required");
    await call(w.users.adminA, "select kashcare.remove_resource_file($1, 'Uploaded by mistake, fictional')", [id]);

    const { rows } = await w.db.query("select 1 from kashcare.resource_files where resource_id = $1", [id]);
    expect(rows).toEqual([]);
    expect(await errorOf(open(s.token))).toBe("link_unavailable");
    expect(await errorOf(call(w.users.clin1, "select * from kashcare.resource_file($1)", [id]))).toBe("resource_file_removed");
    expect(await errorOf(call(w.users.adminA, "select kashcare.restore_resource($1)", [id]))).toBe("resource_file_removed");
    const listed = await one<{ archived_at: Date | null; file_removed_at: Date | null }>(w.users.clin1, "select archived_at, file_removed_at from kashcare.list_resources($1) where id = $2", [w.tenants.A, id]);
    expect(listed.archived_at).not.toBeNull();
    expect(listed.file_removed_at).not.toBeNull();
    const event = await one<{ reason: string }>(w.users.ownerA, "select reason from kashcare.audit_events where entity_type = 'resource_files' and entity_id = $1", [id]);
    expect(event.reason).toBe("Uploaded by mistake, fictional");
  });

  it("isn't for links", async () => {
    const id = await addLink(w.users.adminA);
    expect(await errorOf(call(w.users.adminA, "select kashcare.remove_resource_file($1, 'Fictional reason')", [id]))).toBe("resource_file_removed");
  });
});

describe("a clinician who leaves", () => {
  it("leaves their shares unusable until they're back", async () => {
    const s = await share(await addLink(w.users.clin1));
    const setStatus = (status: string) =>
      w.db.query("update kashcare.tenant_memberships set status = $1::kashcare.membership_status where user_id = $2 and tenant_id = $3", [status, w.users.clin1.id, w.tenants.A]);
    await setStatus("suspended");
    try {
      expect(await errorOf(open(s.token))).toBe("link_unavailable");
    } finally {
      await setStatus("active");
    }
    expect(await open(s.token)).toMatchObject({ kind: "link" });
  });
});
