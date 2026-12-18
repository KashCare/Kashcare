import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProduces,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  MAX_RESOURCE_FILE_BYTES,
  apiErrorSchema,
  clientResourceSharesResponseSchema,
  createdIdSchema,
  createFileResourceFieldsSchema,
  createLinkResourceRequestSchema,
  openLinkRequestSchema,
  reasonRequestSchema,
  resourceLibraryResponseSchema,
  resourceShareCreatedSchema,
  shareResourceRequestSchema,
  sharedResourceSchema,
  updateResourceRequestSchema,
  type ClientResourceSharesResponse,
  type CreatedId,
  type CreateFileResourceFields,
  type CreateLinkResourceRequest,
  type LibraryResource,
  type OpenLinkRequest,
  type ReasonRequest,
  type ResourceLibraryResponse,
  type ResourceShare,
  type ResourceShareCreated,
  type SharedResource,
  type UpdateResourceRequest,
} from "@kashcare/shared";
import type { Response } from "express";

import { CurrentUser, Public } from "../auth/auth.guard.js";
import { badRequest, notFound } from "../common/api-error.js";
import { openApiSchema } from "../common/openapi.js";
import { UuidPipe, ZodPipe } from "../common/validation.js";
import type { Database, Identity, SqlClient } from "../db/database.js";
import { requirePermission } from "../practices/practice-access.js";
import { DATABASE } from "../tokens.js";

const iso = (value: Date | string) => new Date(value).toISOString();
const isoOrNull = (value: Date | string | null) => (value === null ? null : iso(value));

const errors = {
  forbidden: ApiForbiddenResponse({ schema: openApiSchema(apiErrorSchema) }),
  notFound: ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) }),
  rule: ApiUnprocessableEntityResponse({ schema: openApiSchema(apiErrorSchema) }),
};

type ResourceRow = {
  id: string;
  kind: LibraryResource["kind"];
  title: string;
  description: string | null;
  url: string | null;
  file_name: string | null;
  mime_type: LibraryResource["mimeType"];
  size_bytes: number | null;
  rights: LibraryResource["rights"];
  source: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  created_by_name: string | null;
  archived_at: Date | string | null;
  file_removed_at: Date | string | null;
  can_edit: boolean;
  active_shares: number;
};

const toResource = (row: ResourceRow): LibraryResource => ({
  id: row.id,
  kind: row.kind,
  title: row.title,
  description: row.description,
  url: row.url,
  fileName: row.file_name,
  mimeType: row.mime_type,
  sizeBytes: row.size_bytes,
  rights: row.rights,
  source: row.source,
  createdAt: iso(row.created_at),
  updatedAt: iso(row.updated_at),
  createdByName: row.created_by_name,
  archivedAt: isoOrNull(row.archived_at),
  fileRemovedAt: isoOrNull(row.file_removed_at),
  canEdit: row.can_edit,
  activeShares: Number(row.active_shares),
});

type FileRow = { file_name: string; mime_type: string; content: Uint8Array };

/**
 * Sends a stored file as a download. It is never shown inline, and the
 * browser is told not to guess its type or run anything in it.
 */
function download(res: Response, row: FileRow): StreamableFile {
  const ascii = row.file_name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  return new StreamableFile(Buffer.from(row.content), {
    type: row.mime_type,
    disposition: `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(row.file_name)}`,
  });
}

async function readResource(sql: SqlClient, practiceId: string, resourceId: string): Promise<LibraryResource> {
  const { rows } = await sql.query<ResourceRow>("select * from kashcare.list_resources($1) where id = $2", [practiceId, resourceId]);
  if (!rows[0]) throw notFound("resource_not_found", "That resource wasn't found.");
  return toResource(rows[0]);
}

/** The part multer hands over (its memory storage). */
type UploadedPart = { originalname: string; size: number; buffer: Buffer };

/** Multer reads a part's file name as Latin-1; browsers send UTF-8. */
const utf8Name = (name: string) => Buffer.from(name, "latin1").toString("utf8");

/** One uploaded file, held in memory: at most one part, capped at the library's file limit. */
const uploadOne = FileInterceptor("file", { limits: { fileSize: MAX_RESOURCE_FILE_BYTES, files: 1, fields: 10, parts: 12 } });

/**
 * The practice's resource library: files (PDF, PNG, JPEG) and https links.
 * Every staff role reads it; owners, clinic admins and clinicians add to it.
 * The database checks each file's bytes and the practice's allowance again.
 */
@ApiTags("resource library")
@ApiBearerAuth()
@Controller("v1/practices/:practiceId/resources")
export class ResourcesController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get()
  @ApiOkResponse({ schema: openApiSchema(resourceLibraryResponseSchema) })
  @errors.forbidden
  @errors.notFound
  async list(@CurrentUser() identity: Identity, @Param("practiceId", new UuidPipe()) practiceId: string): Promise<ResourceLibraryResponse> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "library_resource", "read", "all");
      const { rows } = await sql.query<ResourceRow>("select * from kashcare.list_resources($1)", [practiceId]);
      const storage = await sql.query<{ used_bytes: string; limit_bytes: string }>("select * from kashcare.resource_storage($1)", [practiceId]);
      return {
        resources: rows.map(toResource),
        allowance: { usedBytes: Number(storage.rows[0].used_bytes), limitBytes: Number(storage.rows[0].limit_bytes) },
      };
    });
  }

  /** Adds a link. */
  @Post()
  @ApiCreatedResponse({ schema: openApiSchema(createdIdSchema) })
  @errors.forbidden
  @errors.rule
  async createLink(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Body(new ZodPipe(createLinkResourceRequestSchema)) body: CreateLinkResourceRequest
  ): Promise<CreatedId> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "library_resource", "create", "all");
      const { rows } = await sql.query<{ id: string }>(
        "select kashcare.create_resource($1, 'link', $2, $3, $4, $5, $6) as id",
        [practiceId, body.title, body.description ?? null, body.rights, body.source ?? null, body.url]
      );
      return { id: rows[0].id };
    });
  }

  /** Adds a file, sent as multipart form data: the fields of a link without `url`, and one `file` part. */
  @Post("files")
  @UseInterceptors(uploadOne)
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["kind", "title", "rights", "file"],
      properties: {
        kind: { type: "string", enum: ["file"] },
        title: { type: "string" },
        description: { type: "string" },
        rights: { type: "string", enum: ["own_work", "licensed", "open_licence", "practitioner_only"] },
        source: { type: "string" },
        file: { type: "string", format: "binary", description: "PDF, PNG or JPEG, at most 10 MB" },
      },
    },
  })
  @ApiCreatedResponse({ schema: openApiSchema(createdIdSchema) })
  @errors.forbidden
  @errors.rule
  async createFile(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Body(new ZodPipe(createFileResourceFieldsSchema)) body: CreateFileResourceFields,
    @UploadedFile() file: UploadedPart | undefined
  ): Promise<CreatedId> {
    if (!file || file.size === 0) throw badRequest("resource_file_missing", "Choose a file to upload.");
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "library_resource", "create", "all");
      const { rows } = await sql.query<{ id: string }>(
        "select kashcare.create_resource($1, 'file', $2, $3, $4, $5, null, $6, $7) as id",
        [practiceId, body.title, body.description ?? null, body.rights, body.source ?? null, utf8Name(file.originalname), file.buffer]
      );
      return { id: rows[0].id };
    });
  }

  @Put(":resourceId")
  @ApiOkResponse({ schema: openApiSchema(resourceLibraryResponseSchema.shape.resources.element) })
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async update(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("resourceId", new UuidPipe()) resourceId: string,
    @Body(new ZodPipe(updateResourceRequestSchema)) body: UpdateResourceRequest
  ): Promise<LibraryResource> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "library_resource", "update", "own");
      await readResource(sql, practiceId, resourceId);
      await sql.query("select kashcare.update_resource($1, $2, $3, $4, $5, $6)", [
        resourceId,
        body.title,
        body.description ?? null,
        body.rights,
        body.source ?? null,
        body.url ?? null,
      ]);
      return readResource(sql, practiceId, resourceId);
    });
  }

  @Post(":resourceId/archive")
  @HttpCode(204)
  @ApiNoContentResponse()
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async archive(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("resourceId", new UuidPipe()) resourceId: string
  ): Promise<void> {
    await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "library_resource", "delete", "own");
      await readResource(sql, practiceId, resourceId);
      await sql.query("select kashcare.archive_resource($1)", [resourceId]);
    });
  }

  @Post(":resourceId/restore")
  @HttpCode(204)
  @ApiNoContentResponse()
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async restore(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("resourceId", new UuidPipe()) resourceId: string
  ): Promise<void> {
    await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "library_resource", "delete", "own");
      await readResource(sql, practiceId, resourceId);
      await sql.query("select kashcare.restore_resource($1)", [resourceId]);
    });
  }

  /** Deletes a file's bytes for good. Owners and clinic admins, with a reason. */
  @Post(":resourceId/remove-file")
  @HttpCode(204)
  @ApiNoContentResponse()
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async removeFile(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("resourceId", new UuidPipe()) resourceId: string,
    @Body(new ZodPipe(reasonRequestSchema)) body: ReasonRequest
  ): Promise<void> {
    await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "library_resource", "delete", "all");
      await readResource(sql, practiceId, resourceId);
      await sql.query("select kashcare.remove_resource_file($1, $2)", [resourceId, body.reason]);
    });
  }

  @Get(":resourceId/file")
  @ApiProduces("application/pdf", "image/png", "image/jpeg")
  @ApiOkResponse({ description: "The file, as a download." })
  @errors.forbidden
  @errors.notFound
  async file(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("resourceId", new UuidPipe()) resourceId: string,
    @Res({ passthrough: true }) res: Response
  ): Promise<StreamableFile> {
    const row = await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "library_resource", "read", "all");
      await readResource(sql, practiceId, resourceId);
      const { rows } = await sql.query<FileRow>("select * from kashcare.resource_file($1)", [resourceId]);
      if (!rows[0]) throw notFound("resource_file_removed", "This file has been removed.");
      return rows[0];
    });
    return download(res, row);
  }
}

type ShareRow = {
  id: string;
  resource_id: string;
  title: string;
  kind: ResourceShare["kind"];
  status: ResourceShare["status"];
  created_at: Date | string;
  expires_at: Date | string;
  created_by_name: string | null;
  open_count: number;
  last_opened_at: Date | string | null;
};

/**
 * Resources a clinician shares with one client. The link's secret is
 * returned once, when it's made; the database keeps only its hash.
 */
@ApiTags("resource library")
@ApiBearerAuth()
@Controller("v1/practices/:practiceId/clients/:clientId/resource-shares")
export class ClientResourceSharesController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get()
  @ApiOkResponse({ schema: openApiSchema(clientResourceSharesResponseSchema) })
  @errors.forbidden
  @errors.notFound
  async list(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string
  ): Promise<ClientResourceSharesResponse> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "resource_share", "read", "team");
      const { rows } = await sql.query<ShareRow>("select * from kashcare.list_client_resource_shares($1, $2)", [practiceId, clientId]);
      return {
        shares: rows.map((row) => ({
          id: row.id,
          resourceId: row.resource_id,
          title: row.title,
          kind: row.kind,
          status: row.status,
          createdAt: iso(row.created_at),
          expiresAt: iso(row.expires_at),
          createdByName: row.created_by_name,
          openCount: Number(row.open_count),
          lastOpenedAt: isoOrNull(row.last_opened_at),
        })),
      };
    });
  }

  @Post()
  @ApiCreatedResponse({ schema: openApiSchema(resourceShareCreatedSchema) })
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async create(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string,
    @Body(new ZodPipe(shareResourceRequestSchema)) body: { resourceId: string; validDays: number }
  ): Promise<ResourceShareCreated> {
    return this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "resource_share", "create", "team");
      // The resource and the client must both be in this practice.
      await readResource(sql, practiceId, body.resourceId);
      const inPractice = await sql.query("select 1 from kashcare.clients where id = $1 and tenant_id = $2", [clientId, practiceId]);
      if (inPractice.rows.length === 0) throw notFound("client_not_found", "That client wasn't found.");
      const { rows } = await sql.query<{ id: string; token: string; expires_at: Date | string }>(
        "select * from kashcare.share_resource($1, $2, $3)",
        [body.resourceId, clientId, body.validDays]
      );
      return { id: rows[0].id, token: rows[0].token, expiresAt: iso(rows[0].expires_at) };
    });
  }

  @Post(":shareId/cancel")
  @HttpCode(204)
  @ApiNoContentResponse()
  @errors.forbidden
  @errors.notFound
  @errors.rule
  async cancel(
    @CurrentUser() identity: Identity,
    @Param("practiceId", new UuidPipe()) practiceId: string,
    @Param("clientId", new UuidPipe()) clientId: string,
    @Param("shareId", new UuidPipe()) shareId: string
  ): Promise<void> {
    await this.db.asUser(identity, async (sql) => {
      await requirePermission(sql, identity, practiceId, "resource_share", "delete", "team");
      // The share must belong to this client in this practice.
      const { rows } = await sql.query("select 1 from kashcare.list_client_resource_shares($1, $2) where id = $3", [practiceId, clientId, shareId]);
      if (rows.length === 0) throw notFound("link_not_found", "That link wasn't found.");
      await sql.query("select kashcare.revoke_resource_share($1)", [shareId]);
    });
  }
}

/**
 * What a client calls from a shared link, without an account. Runs as
 * `anon`, which can reach only the kashcare_resources functions. The secret
 * travels in the request body, never the URL. Every unusable link gets the
 * same answer.
 */
@ApiTags("resource library")
@Controller("v1/public/resource-links")
@Public()
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class PublicResourceLinksController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Post("open")
  @HttpCode(200)
  @ApiOkResponse({ schema: openApiSchema(sharedResourceSchema) })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiTooManyRequestsResponse({ schema: openApiSchema(apiErrorSchema) })
  async open(@Body(new ZodPipe(openLinkRequestSchema)) body: OpenLinkRequest): Promise<SharedResource> {
    return this.db.asAnon(async (sql) => {
      const { rows } = await sql.query<{
        practice_name: string;
        title: string;
        description: string | null;
        kind: SharedResource["kind"];
        url: string | null;
        file_name: string | null;
        mime_type: SharedResource["mimeType"];
        size_bytes: number | null;
        source: string | null;
        expires_at: Date | string;
      }>("select * from kashcare_resources.open($1)", [body.token]);
      const row = rows[0];
      return {
        practiceName: row.practice_name,
        title: row.title,
        description: row.description,
        kind: row.kind,
        url: row.url,
        fileName: row.file_name,
        mimeType: row.mime_type,
        sizeBytes: row.size_bytes,
        source: row.source,
        expiresAt: iso(row.expires_at),
      };
    });
  }

  @Post("file")
  @HttpCode(200)
  @ApiProduces("application/pdf", "image/png", "image/jpeg")
  @ApiOkResponse({ description: "The file, as a download." })
  @ApiNotFoundResponse({ schema: openApiSchema(apiErrorSchema) })
  @ApiTooManyRequestsResponse({ schema: openApiSchema(apiErrorSchema) })
  async file(@Body(new ZodPipe(openLinkRequestSchema)) body: OpenLinkRequest, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const row = await this.db.asAnon(async (sql) => {
      const { rows } = await sql.query<FileRow>("select * from kashcare_resources.file($1)", [body.token]);
      return rows[0];
    });
    return download(res, row);
  }
}
