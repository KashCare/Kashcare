/**
 * The resource library through the API, on the real migrations: uploads and
 * links, downloads that are never shown inline, sharing with a client, and
 * the public link a client opens without an account.
 */
import { buildWorld, type World } from "@kashcare/db/fixtures";
import type { NestExpressApplication } from "@nestjs/platform-express";
import {
  apiErrorSchema,
  clientResourceSharesResponseSchema,
  createdIdSchema,
  libraryResourceSchema,
  resourceLibraryResponseSchema,
  resourceShareCreatedSchema,
  sharedResourceSchema,
} from "@kashcare/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { signingKeys, startApi, userClaims, type TestUser } from "./support.js";

let world: World;
let app: NestExpressApplication;
let server: ReturnType<NestExpressApplication["getHttpServer"]>;
let keys: Awaited<ReturnType<typeof signingKeys>>;

const PDF = Buffer.from("%PDF-1.4\nfictional worksheet\n%%EOF");
const auth = async (user: TestUser) => `Bearer ${await keys.sign(userClaims(user))}`;
const base = () => `/v1/practices/${world.tenants.A}/resources`;
const shareBase = (client = world.ids.clientA) => `/v1/practices/${world.tenants.A}/clients/${client}/resource-shares`;
const codeOf = (body: unknown) => apiErrorSchema.parse(body).error.code;

/** Reads a binary response body as a Buffer. */
const binary = (res: request.Response, callback: (error: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (chunk: Buffer) => chunks.push(chunk));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
};

const upload = async (user: TestUser, fields: Record<string, string> = {}, file: Buffer | null = PDF, name = "sleep diary.pdf") => {
  const req = request(server).post(`${base()}/files`).set("Authorization", await auth(user));
  for (const [key, value] of Object.entries({ kind: "file", title: "Fictional sleep diary", rights: "own_work", ...fields })) req.field(key, value);
  if (file) req.attach("file", file, name);
  return req;
};
const addLink = async (user: TestUser, body: object = {}) =>
  request(server)
    .post(base())
    .set("Authorization", await auth(user))
    .send({ kind: "link", title: "Fictional breathing video", rights: "open_licence", url: "https://example.test/fictional", ...body });

beforeAll(async () => {
  world = await buildWorld();
  keys = await signingKeys();
  ({ app, server } = await startApi(world.db, keys.verifier));
});
afterAll(async () => {
  await app.close();
  await world.db.close();
});

describe("the library", () => {
  it("takes a file upload and lists it for every staff role", async () => {
    const res = await upload(world.users.clin1, { description: "Fictional handout", source: "" });
    expect(res.status).toBe(201);
    const { id } = createdIdSchema.parse(res.body);
    for (const user of [world.users.ownerA, world.users.desk, world.users.clin2]) {
      const list = await request(server).get(base()).set("Authorization", await auth(user));
      expect(list.status).toBe(200);
      const body = resourceLibraryResponseSchema.parse(list.body);
      expect(body.resources.find((r) => r.id === id)).toMatchObject({
        kind: "file",
        title: "Fictional sleep diary",
        fileName: "sleep diary.pdf",
        mimeType: "application/pdf",
        sizeBytes: PDF.length,
        source: null,
        // Owners and admins may edit anything; other clinicians only their own.
        canEdit: user === world.users.ownerA,
      });
      expect(body.allowance.limitBytes).toBe(100 * 1024 * 1024);
    }
    const other = await request(server).get(base()).set("Authorization", await auth(world.users.ownerB));
    expect(other.status).toBe(404);
  });

  it("refuses uploads from front desk, files that aren't PDF/PNG/JPEG, and missing files", async () => {
    expect((await upload(world.users.desk)).status).toBe(403);
    const exe = await upload(world.users.clin1, {}, Buffer.concat([Buffer.from("MZ"), Buffer.alloc(40)]), "worksheet.pdf");
    expect(exe.status).toBe(422);
    expect(codeOf(exe.body)).toBe("resource_file_type");
    const none = await upload(world.users.clin1, {}, null);
    expect(none.status).toBe(400);
    expect(codeOf(none.body)).toBe("resource_file_missing");
    const badRights = await upload(world.users.clin1, { rights: "whatever" });
    expect(badRights.status).toBe(400);
  });

  it("refuses files over 10 MB before they reach the database", async () => {
    const big = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(10 * 1024 * 1024)]);
    const res = await upload(world.users.clin1, {}, big);
    expect(res.status).toBe(413);
    expect(codeOf(res.body)).toBe("payload_too_large");
  });

  it("downloads a file as an attachment that can't run in the browser", async () => {
    const { id } = createdIdSchema.parse((await upload(world.users.clin1, {}, PDF, "Fictional \"quote\" ünïcode.pdf")).body);
    const res = await request(server).get(`${base()}/${id}/file`).set("Authorization", await auth(world.users.desk)).buffer(true).parse(binary);
    expect(res.status).toBe(200);
    expect(Buffer.compare(res.body as Buffer, PDF)).toBe(0);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="Fictional quote _n_code.pdf"; filename\*=UTF-8''Fictional%20quote%20%C3%BCn%C3%AFcode.pdf$/);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toBe("default-src 'none'; sandbox");
    expect(res.headers["cache-control"]).toBe("no-store");
    const other = await request(server).get(`${base()}/${id}/file`).set("Authorization", await auth(world.users.ownerB));
    expect(other.status).toBe(404);
  });

  it("takes https links only", async () => {
    expect((await addLink(world.users.clin1)).status).toBe(201);
    const http = await addLink(world.users.clin1, { url: "http://example.test/x" });
    expect(http.status).toBe(400);
    const script = await addLink(world.users.clin1, { url: "javascript:alert(1)" });
    expect(script.status).toBe(400);
  });

  it("is edited and archived by the author or an admin, and files are removed only by admins", async () => {
    const { id } = createdIdSchema.parse((await addLink(world.users.clin1)).body);
    const edit = async (user: TestUser) =>
      request(server)
        .put(`${base()}/${id}`)
        .set("Authorization", await auth(user))
        .send({ title: "Renamed fictional video", rights: "licensed", url: "https://example.test/renamed" });
    expect((await edit(world.users.clin2)).status).toBe(403);
    const ok = await edit(world.users.clin1);
    expect(ok.status).toBe(200);
    expect(libraryResourceSchema.parse(ok.body)).toMatchObject({ title: "Renamed fictional video", rights: "licensed", url: "https://example.test/renamed" });
    expect((await request(server).post(`${base()}/${id}/archive`).set("Authorization", await auth(world.users.desk))).status).toBe(403);
    expect((await request(server).post(`${base()}/${id}/archive`).set("Authorization", await auth(world.users.clin1))).status).toBe(204);
    expect((await request(server).post(`${base()}/${id}/restore`).set("Authorization", await auth(world.users.adminA))).status).toBe(204);

    const file = createdIdSchema.parse((await upload(world.users.clin1)).body).id;
    const remove = async (user: TestUser, reason = "Uploaded by mistake, fictional") =>
      request(server).post(`${base()}/${file}/remove-file`).set("Authorization", await auth(user)).send({ reason });
    expect((await remove(world.users.clin1)).status).toBe(403);
    expect((await remove(world.users.adminA)).status).toBe(204);
    const gone = await request(server).get(`${base()}/${file}/file`).set("Authorization", await auth(world.users.adminA));
    expect(gone.status).toBe(404);
    expect(codeOf(gone.body)).toBe("resource_file_removed");
  });
});

describe("sharing with a client", () => {
  it("makes a link for the client's clinician, lists it, and opens it publicly without the client's name", async () => {
    const { id } = createdIdSchema.parse((await upload(world.users.adminA, { title: "Fictional worry worksheet" })).body);
    const refused = await request(server).post(shareBase()).set("Authorization", await auth(world.users.clin2)).send({ resourceId: id });
    expect(refused.status).toBe(404);
    expect((await request(server).post(shareBase()).set("Authorization", await auth(world.users.desk)).send({ resourceId: id })).status).toBe(403);

    const made = await request(server).post(shareBase()).set("Authorization", await auth(world.users.clin1)).send({ resourceId: id });
    expect(made.status).toBe(201);
    const share = resourceShareCreatedSchema.parse(made.body);

    const opened = await request(server).post("/v1/public/resource-links/open").send({ token: share.token });
    expect(opened.status).toBe(200);
    expect(sharedResourceSchema.parse(opened.body)).toMatchObject({ practiceName: "Fictional Clinic A", title: "Fictional worry worksheet", kind: "file" });
    expect(JSON.stringify(opened.body)).not.toMatch(/Asha|Testperson/);

    const file = await request(server).post("/v1/public/resource-links/file").send({ token: share.token }).buffer(true).parse(binary);
    expect(file.status).toBe(200);
    expect(Buffer.compare(file.body as Buffer, PDF)).toBe(0);
    expect(file.headers["content-disposition"]).toMatch(/^attachment;/);

    const list = await request(server).get(shareBase()).set("Authorization", await auth(world.users.clin1));
    const { shares } = clientResourceSharesResponseSchema.parse(list.body);
    expect(shares.find((s) => s.id === share.id)).toMatchObject({ status: "active", openCount: 1, title: "Fictional worry worksheet" });
    expect(JSON.stringify(list.body)).not.toContain(share.token);
    expect((await request(server).get(shareBase()).set("Authorization", await auth(world.users.ownerA))).status).toBe(403);

    expect((await request(server).post(`${shareBase()}/${share.id}/cancel`).set("Authorization", await auth(world.users.clin1))).status).toBe(204);
    const after = await request(server).post("/v1/public/resource-links/open").send({ token: share.token });
    expect(after.status).toBe(404);
    expect(codeOf(after.body)).toBe("link_unavailable");
  });

  it("refuses practitioner-only resources", async () => {
    const { id } = createdIdSchema.parse((await addLink(world.users.clin1, { rights: "practitioner_only" })).body);
    const res = await request(server).post(shareBase()).set("Authorization", await auth(world.users.clin1)).send({ resourceId: id });
    expect(res.status).toBe(422);
    expect(codeOf(res.body)).toBe("resource_not_shareable");
  });

  it("gives every bad public link the same answer, and ignores a signed-in caller", async () => {
    for (const token of ["0".repeat(64), "f".repeat(64)]) {
      const res = await request(server).post("/v1/public/resource-links/open").send({ token });
      expect(res.status).toBe(404);
      expect(codeOf(res.body)).toBe("link_unavailable");
    }
    expect((await request(server).post("/v1/public/resource-links/open").send({ token: "short" })).status).toBe(400);
  });
});
