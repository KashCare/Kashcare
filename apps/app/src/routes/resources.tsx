import {
  MAX_RESOURCE_FILE_BYTES,
  RESOURCE_RIGHTS,
  allows,
  createdIdSchema,
  libraryResourceSchema,
  resourceRightsSchema,
  type LibraryResource,
  type ResourceRights,
} from "@kashcare/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, Download, ExternalLink, FileText, Link2, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useForm, useWatch, type FieldErrors, type UseFormRegisterReturn } from "react-hook-form";
import { useSearchParams } from "react-router";
import { z } from "zod";

import { LoadError } from "@/components/load-error";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ApiRequestError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { clientWord, usePractice } from "@/lib/me";
import { FILE_TYPE_LABEL, formatBytes, resourceKeys, saveFile, useResources } from "@/lib/resources";
import { useApi } from "@/lib/services";
import { cn } from "@/lib/utils";

const RIGHTS = resourceRightsSchema.options;
const ACCEPT = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";
const ACCEPTED_NAME = /\.(pdf|png|jpe?g)$/i;
const TEXTAREA =
  "w-full rounded-sm border border-border-strong bg-surface px-3.5 py-2.5 text-[15px] text-foreground aria-invalid:border-danger aria-invalid:ring-1 aria-invalid:ring-danger";
const TALL_DIALOG = "max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto";

const errorText = (error: unknown, fallback: string) => (error instanceof ApiRequestError ? error.message : fallback);
const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

type View = "active" | "archived";

/** The practice's worksheets, handouts and links. */
export function ResourcesPage() {
  const practice = usePractice();
  const [params, setParams] = useSearchParams();
  const view: View = params.get("show") === "archived" ? "archived" : "active";
  const [search, setSearch] = useState("");
  const allowed = allows(practice.roles, "library_resource", "read", "all");
  const canAdd = allows(practice.roles, "library_resource", "create", "all");
  const canShare = allows(practice.roles, "resource_share", "create", "team");
  const library = useResources(practice.practiceId, allowed);
  const clientsWord = clientWord(practice).toLowerCase();

  if (!allowed) {
    return (
      <Card>
        <h1 className="text-[26px] font-semibold text-foreground">Resources</h1>
        <p className="mt-1.5 text-[15px] text-foreground-2">The resource library is for the practice&apos;s staff.</p>
      </Card>
    );
  }

  const all = library.data?.resources ?? [];
  const needle = search.trim().toLowerCase();
  const list = all
    .filter((r) => (view === "archived" ? r.archivedAt !== null : r.archivedAt === null))
    .filter((r) => !needle || [r.title, r.description, r.source, r.fileName].some((text) => text?.toLowerCase().includes(needle)));
  const archivedCount = all.filter((r) => r.archivedAt !== null).length;

  return (
    <div className="grid gap-5">
      <title>{`Resources · ${practice.practiceName} | KashCare`}</title>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold text-foreground">Resources</h1>
          <p className="mt-1 text-[15px] text-foreground-2">
            Worksheets, handouts and links for sessions.{" "}
            {canShare ? `Share one with a client from their page.` : `Clinicians share them with ${clientsWord}.`}
          </p>
        </div>
        {canAdd && <AddResource />}
      </div>

      {library.data && <StorageMeter used={library.data.allowance.usedBytes} limit={library.data.allowance.limitBytes} />}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 basis-full sm:max-w-sm sm:flex-1 sm:basis-auto">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input type="search" aria-label="Search resources" placeholder="Search resources" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <nav aria-label="Show resources">
          <ul className="flex gap-1">
            {(
              [
                { value: "active", label: "In the library" },
                { value: "archived", label: `Archived${archivedCount ? ` (${archivedCount})` : ""}` },
              ] as const
            ).map((option) => (
              <li key={option.value}>
                <button
                  type="button"
                  aria-pressed={view === option.value}
                  onClick={() => setParams(option.value === "active" ? {} : { show: "archived" }, { replace: true })}
                  className={cn(
                    "h-9 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold transition-colors",
                    view === option.value ? "bg-primary text-on-primary" : "text-foreground-2 hover:bg-surface-3"
                  )}
                >
                  {option.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      {library.isPending ? (
        <div className="h-48 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading resources" />
      ) : library.isError ? (
        <LoadError error={library.error} what="the resource library" onRetry={() => void library.refetch()} />
      ) : list.length === 0 ? (
        <Card>
          {needle ? (
            <p className="text-[15px] text-foreground-2">Nothing matches &ldquo;{search.trim()}&rdquo;.</p>
          ) : view === "archived" ? (
            <p className="text-[15px] text-foreground-2">Nothing archived.</p>
          ) : (
            <div className="grid gap-1.5">
              <h2 className="text-lg font-semibold text-foreground">No resources yet</h2>
              <p className="text-[15px] text-foreground-2">
                {canAdd
                  ? "Add a worksheet or handout the practice wrote or is licensed to share (PDF, PNG or JPEG), or a link to a video or article. Each one records what rights the practice holds, so only shareable ones can go to clients."
                  : "Owners, clinic admins and clinicians add worksheets, handouts and links here."}
              </p>
            </div>
          )}
        </Card>
      ) : (
        <ul className="grid gap-3">
          {list.map((resource) => (
            <li key={resource.id}>
              <ResourceCard resource={resource} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StorageMeter({ used, limit }: { used: number; limit: number }) {
  const percent = Math.min(100, Math.round((used / limit) * 100));
  return (
    <div className="grid max-w-sm gap-1.5">
      <p className="text-sm text-foreground-2">
        Files use {formatBytes(used)} of {formatBytes(limit)}
      </p>
      <div
        role="meter"
        aria-label="File storage used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}% used`}
        className="h-1.5 overflow-hidden rounded-full bg-surface-3"
      >
        <div className={cn("h-full rounded-full", percent >= 90 ? "bg-danger" : "bg-primary")} style={{ width: `${Math.max(percent, used > 0 ? 2 : 0)}%` }} />
      </div>
    </div>
  );
}

function ResourceCard({ resource }: { resource: LibraryResource }) {
  const practice = usePractice();
  const isAdmin = allows(practice.roles, "library_resource", "delete", "all");
  const archived = resource.archivedAt !== null;
  const Icon = resource.kind === "file" ? FileText : Link2;
  const facts = [
    resource.kind === "file" && resource.mimeType && resource.sizeBytes !== null
      ? `${FILE_TYPE_LABEL[resource.mimeType]} · ${formatBytes(resource.sizeBytes)}`
      : resource.url
        ? `Link to ${hostOf(resource.url)}`
        : null,
    `added ${formatDate(resource.createdAt)}${resource.createdByName ? ` by ${resource.createdByName}` : ""}`,
  ].filter(Boolean);

  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-sm bg-primary-soft text-primary">
            <Icon aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground">{resource.title}</h2>
            <p className="text-sm text-foreground-2">{facts.join(", ")}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={resource.rights === "practitioner_only" ? "warning" : "neutral"}>{RESOURCE_RIGHTS[resource.rights].label}</Badge>
          {resource.activeShares > 0 && (
            <Badge tone="primary">
              {resource.activeShares} active {resource.activeShares === 1 ? "link" : "links"}
            </Badge>
          )}
        </div>
      </div>
      {resource.description && <p className="whitespace-pre-line text-[15px] text-foreground">{resource.description}</p>}
      {resource.source && <p className="text-sm text-foreground-2">Source: {resource.source}</p>}
      {resource.fileRemovedAt && (
        <Alert tone="warning">The file was removed on {formatDate(resource.fileRemovedAt)}. Only this record of it remains.</Alert>
      )}
      <div className="flex flex-wrap gap-2">
        {resource.kind === "file" && !resource.fileRemovedAt && <DownloadButton resource={resource} />}
        {resource.kind === "link" && resource.url && (
          <Button asChild variant="secondary" size="sm">
            <a href={resource.url} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden="true" /> Open link
            </a>
          </Button>
        )}
        {resource.canEdit && !archived && <EditResource resource={resource} />}
        {resource.canEdit && !archived && <ArchiveResource resource={resource} />}
        {resource.canEdit && archived && !resource.fileRemovedAt && <RestoreResource resource={resource} />}
        {isAdmin && resource.kind === "file" && !resource.fileRemovedAt && <RemoveFile resource={resource} />}
      </div>
    </Card>
  );
}

function DownloadButton({ resource }: { resource: LibraryResource }) {
  const practice = usePractice();
  const api = useApi();
  const download = useMutation({
    mutationFn: () => api.download(`v1/practices/${practice.practiceId}/resources/${resource.id}/file`),
    onSuccess: (blob) => saveFile(blob, resource.fileName ?? "resource"),
  });
  return (
    <>
      <Button type="button" variant="secondary" size="sm" disabled={download.isPending} onClick={() => download.mutate()}>
        <Download aria-hidden="true" /> {download.isPending ? "Downloading…" : "Download"}
      </Button>
      {download.isError && (
        <Alert tone="danger" className="basis-full">
          {errorText(download.error, "We couldn't download the file. Try again.")}
        </Alert>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Adding and editing
// ---------------------------------------------------------------------------

const detailsSchema = z.object({
  title: z.string().trim().min(2, "Give it a title (at least 2 characters).").max(200, "Keep the title under 200 characters."),
  description: z.string().trim().max(2000, "Keep the description under 2,000 characters."),
  rights: z.enum(RIGHTS, { message: "Choose what rights the practice has over it." }),
  source: z.string().trim().max(300, "Keep the source under 300 characters."),
});
const urlField = z
  .string()
  .trim()
  .max(2000, "Keep the address under 2,000 characters.")
  .regex(/^https:\/\/\S{4,}$/, "Use a full address starting with https://.");
const addFileSchema = detailsSchema.extend({ kind: z.enum(["file", "link"]), url: z.string() });
const addLinkSchema = addFileSchema.extend({ url: urlField });
type AddValues = z.infer<typeof addFileSchema>;
type DetailsValues = z.infer<typeof detailsSchema>;

/** Checks a chosen file before it's sent. The server checks the bytes again. */
function fileProblem(file: File | null): string | null {
  if (!file) return "Choose a file.";
  if (!ACCEPTED_NAME.test(file.name)) return "Choose a PDF, PNG or JPEG file.";
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_RESOURCE_FILE_BYTES) return `That file is ${formatBytes(file.size)}. Files can be up to 10 MB.`;
  return null;
}

function AddResource() {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const autoTitle = useRef("");
  const form = useForm<AddValues>({
    // A link's address is checked only when adding a link.
    resolver: (values, context, options) => zodResolver(values.kind === "link" ? addLinkSchema : addFileSchema)(values, context, options),
    defaultValues: { kind: "file", title: "", description: "", rights: "" as ResourceRights, source: "", url: "" },
  });
  const kind = useWatch({ control: form.control, name: "kind" });
  const add = useMutation({
    mutationFn: async (values: AddValues) => {
      const base = `v1/practices/${practice.practiceId}/resources`;
      const details = {
        title: values.title,
        rights: values.rights,
        ...(values.description ? { description: values.description } : {}),
        ...(values.source ? { source: values.source } : {}),
      };
      if (values.kind === "link") return api.post(base, { kind: "link", url: values.url.trim(), ...details }, createdIdSchema);
      const body = new FormData();
      body.set("kind", "file");
      for (const [key, value] of Object.entries(details)) body.set(key, value);
      body.set("file", file as File);
      return api.upload(`${base}/files`, body, createdIdSchema);
    },
    onSuccess: async () => {
      // Closing from code doesn't run onOpenChange, so clear the form here for the next one.
      setOpen(false);
      reset();
      await queryClient.invalidateQueries({ queryKey: resourceKeys.library(practice.practiceId) });
    },
  });

  function reset() {
    form.reset();
    autoTitle.current = "";
    setFile(null);
    setFileError(null);
    add.reset();
  }
  const submit = form.handleSubmit(
    (values) => {
      if (values.kind === "file") {
        const problem = fileProblem(file);
        setFileError(problem);
        if (problem) return;
      }
      add.mutate(values);
    },
    () => {
      if (form.getValues("kind") === "file") setFileError(fileProblem(file));
    }
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" /> Add a resource
      </Button>
      <DialogContent
        title="Add a resource"
        className={TALL_DIALOG}
        description="Everyone on the practice's staff can see the library. Never put client information here."
      >
        <form noValidate className="mt-4 grid gap-4" onSubmit={submit}>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-semibold text-foreground">What are you adding?</legend>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-[15px] text-foreground">
                <input type="radio" value="file" className="size-4 accent-primary" {...form.register("kind")} /> A file (PDF, PNG or JPEG)
              </label>
              <label className="flex items-center gap-2 text-[15px] text-foreground">
                <input type="radio" value="link" className="size-4 accent-primary" {...form.register("kind")} /> A link
              </label>
            </div>
          </fieldset>

          {kind === "file" ? (
            <div className="grid gap-1.5">
              <Label htmlFor="resource-file">File</Label>
              <input
                id="resource-file"
                type="file"
                accept={ACCEPT}
                aria-invalid={fileError ? true : undefined}
                aria-describedby={fileError ? "resource-file-error resource-file-hint" : "resource-file-hint"}
                className="text-[15px] text-foreground file:mr-3 file:h-9 file:rounded-sm file:border file:border-border-strong file:bg-surface file:px-3 file:font-semibold file:text-foreground"
                onChange={(event) => {
                  const chosen = event.target.files?.[0] ?? null;
                  const problem = chosen ? fileProblem(chosen) : null;
                  setFile(chosen);
                  setFileError(problem);
                  // Start the title from the file's name, unless the user has typed their own.
                  const title = form.getValues("title");
                  if (chosen && !problem && (!title || title === autoTitle.current)) {
                    autoTitle.current = chosen.name.replace(/\.[^.]+$/, "").slice(0, 200);
                    form.setValue("title", autoTitle.current, { shouldValidate: form.formState.isSubmitted });
                  }
                }}
              />
              <p id="resource-file-hint" className="text-sm text-muted">
                Up to 10 MB.
              </p>
              {fileError && (
                <p id="resource-file-error" className="text-sm text-danger">
                  {fileError}
                </p>
              )}
            </div>
          ) : (
            <TextField id="resource-url" label="Address" placeholder="https://" register={fieldsOf(form.register)} name="url" errors={form.formState.errors} />
          )}

          <DetailsFields register={fieldsOf(form.register)} errors={form.formState.errors} />

          <Alert tone="info">
            Add only material the practice wrote or is allowed to use. Published worksheets and questionnaires usually need the publisher&apos;s licence to
            share.
          </Alert>
          {add.isError && <Alert tone="danger">{errorText(add.error, "We couldn't add the resource. Try again.")}</Alert>}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? (kind === "file" ? "Uploading…" : "Adding…") : "Add resource"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type FieldName = "title" | "description" | "rights" | "source" | "url";
/** The shared fields work in both forms; each form registers them by name. */
type Register = (name: FieldName) => UseFormRegisterReturn;
const fieldsOf = (register: unknown) => register as Register;

function TextField({
  id,
  label,
  name,
  register,
  errors,
  placeholder,
  optional,
}: {
  id: string;
  label: string;
  name: "title" | "url" | "source";
  register: Register;
  errors: FieldErrors;
  placeholder?: string;
  optional?: boolean;
}) {
  const error = (errors as Record<string, { message?: string } | undefined>)[name]?.message;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>
        {label}
        {optional && <span className="font-normal text-muted"> (optional)</span>}
      </Label>
      <Input
        id={id}
        autoComplete="off"
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...register(name)}
      />
      {error && (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Title, description, rights and source: the fields adding and editing share. */
function DetailsFields({ register, errors }: { register: Register; errors: FieldErrors }) {
  const id = useId();
  const reg = register;
  const all = errors as Record<string, { message?: string } | undefined>;
  return (
    <>
      <TextField id={`${id}-title`} label="Title" name="title" register={reg} errors={errors} />
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-description`}>
          Description <span className="font-normal text-muted">(optional)</span>
        </Label>
        <textarea
          id={`${id}-description`}
          rows={3}
          className={TEXTAREA}
          aria-invalid={all.description ? true : undefined}
          aria-describedby={all.description ? `${id}-description-error` : undefined}
          {...reg("description")}
        />
        {all.description?.message && (
          <p id={`${id}-description-error`} className="text-sm text-danger">
            {all.description.message}
          </p>
        )}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-rights`}>Rights</Label>
        <Select
          id={`${id}-rights`}
          aria-invalid={all.rights ? true : undefined}
          aria-describedby={all.rights ? `${id}-rights-error ${id}-rights-hint` : `${id}-rights-hint`}
          {...reg("rights")}
        >
          <option value="">Choose what the practice may do with it</option>
          {RIGHTS.map((rights) => (
            <option key={rights} value={rights}>
              {RESOURCE_RIGHTS[rights].label}
            </option>
          ))}
        </Select>
        <p id={`${id}-rights-hint`} className="text-sm text-muted">
          Resources for practitioners only can&apos;t be shared with clients.
        </p>
        {all.rights?.message && (
          <p id={`${id}-rights-error`} className="text-sm text-danger">
            {all.rights.message}
          </p>
        )}
      </div>
      <TextField id={`${id}-source`} label="Source or credit" name="source" register={reg} errors={errors} optional placeholder="For example the author, publisher or licence" />
    </>
  );
}

function EditResource({ resource }: { resource: LibraryResource }) {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const schema = resource.kind === "link" ? detailsSchema.extend({ url: urlField }) : detailsSchema.extend({ url: z.string() });
  const defaults = {
    title: resource.title,
    description: resource.description ?? "",
    rights: resource.rights,
    source: resource.source ?? "",
    url: resource.url ?? "",
  };
  const form = useForm<DetailsValues & { url: string }>({ resolver: zodResolver(schema), defaultValues: defaults });
  const save = useMutation({
    mutationFn: (values: DetailsValues & { url: string }) =>
      api.put(
        `v1/practices/${practice.practiceId}/resources/${resource.id}`,
        {
          title: values.title,
          rights: values.rights,
          ...(values.description ? { description: values.description } : {}),
          ...(values.source ? { source: values.source } : {}),
          ...(resource.kind === "link" ? { url: values.url.trim() } : {}),
        },
        libraryResourceSchema
      ),
    onSuccess: async (saved) => {
      setOpen(false);
      save.reset();
      if (saved) form.reset({ title: saved.title, description: saved.description ?? "", rights: saved.rights, source: saved.source ?? "", url: saved.url ?? "" });
      await queryClient.invalidateQueries({ queryKey: resourceKeys.library(practice.practiceId) });
    },
  });
  const rights = useWatch({ control: form.control, name: "rights" });
  const stopsLinks = rights === "practitioner_only" && resource.rights !== "practitioner_only" && resource.activeShares > 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          form.reset(defaults);
          save.reset();
        }
      }}
    >
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Pencil aria-hidden="true" /> Edit
      </Button>
      <DialogContent
        title="Edit resource"
        className={TALL_DIALOG}
        description={resource.kind === "file" ? "To change the file itself, add a new resource and archive this one." : undefined}
      >
        <form noValidate className="mt-4 grid gap-4" onSubmit={form.handleSubmit((values) => save.mutate(values))}>
          {resource.kind === "link" && (
            <TextField
              id="edit-url"
              label="Address"
              name="url"
              register={fieldsOf(form.register)}
              errors={form.formState.errors}
            />
          )}
          <DetailsFields register={fieldsOf(form.register)} errors={form.formState.errors} />
          {stopsLinks && (
            <Alert tone="warning">
              {resource.activeShares === 1 ? "The 1 link" : `The ${resource.activeShares} links`} shared with clients will stop working.
            </Alert>
          )}
          {save.isError && <Alert tone="danger">{errorText(save.error, "We couldn't save the changes. Try again.")}</Alert>}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Archiving, restoring and removing
// ---------------------------------------------------------------------------

function useResourceAction(resource: LibraryResource, action: "archive" | "restore") {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post(`v1/practices/${practice.practiceId}/resources/${resource.id}/${action}`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: resourceKeys.library(practice.practiceId) }),
  });
}

function ArchiveResource({ resource }: { resource: LibraryResource }) {
  const [open, setOpen] = useState(false);
  const archive = useResourceAction(resource, "archive");
  const links = resource.activeShares;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) archive.reset();
      }}
    >
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Archive aria-hidden="true" /> Archive
      </Button>
      <DialogContent
        title="Archive this resource?"
        description={`“${resource.title}” leaves the library. ${
          links > 0 ? `${links === 1 ? "The 1 link" : `The ${links} links`} shared with clients will stop working, and stay cancelled if you restore it.` : "You can restore it later."
        }`}
      >
        {archive.isError && (
          <Alert tone="danger" className="mt-4">
            {errorText(archive.error, "We couldn't archive it. Try again.")}
          </Alert>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <DialogClose asChild>
            <Button type="button" variant="secondary">
              Keep it
            </Button>
          </DialogClose>
          <Button type="button" disabled={archive.isPending} onClick={() => archive.mutate(undefined, { onSuccess: () => setOpen(false) })}>
            {archive.isPending ? "Archiving…" : "Archive"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RestoreResource({ resource }: { resource: LibraryResource }) {
  const restore = useResourceAction(resource, "restore");
  return (
    <>
      <Button type="button" variant="secondary" size="sm" disabled={restore.isPending} onClick={() => restore.mutate()}>
        <RotateCcw aria-hidden="true" /> {restore.isPending ? "Restoring…" : "Restore"}
      </Button>
      {restore.isError && (
        <Alert tone="danger" className="basis-full">
          {errorText(restore.error, "We couldn't restore it. Try again.")}
        </Alert>
      )}
    </>
  );
}

const removeSchema = z.object({
  reason: z.string().trim().min(3, "Give a short reason (at least 3 characters).").max(500, "Keep it under 500 characters."),
});

/** Deletes the file's contents for good. For owners and clinic admins. */
function RemoveFile({ resource }: { resource: LibraryResource }) {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const form = useForm<z.infer<typeof removeSchema>>({ resolver: zodResolver(removeSchema), defaultValues: { reason: "" } });
  const remove = useMutation({
    mutationFn: (reason: string) => api.post(`v1/practices/${practice.practiceId}/resources/${resource.id}/remove-file`, { reason }),
    onSuccess: async () => {
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: resourceKeys.library(practice.practiceId) });
    },
  });
  const error = form.formState.errors.reason?.message;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          form.reset();
          remove.reset();
        }
      }}
    >
      <Button type="button" variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => setOpen(true)}>
        <Trash2 aria-hidden="true" /> Remove file
      </Button>
      <DialogContent
        title="Remove this file for good?"
        description={`The contents of “${resource.fileName ?? resource.title}” are deleted and can't be recovered. Use this for a file uploaded by mistake. A record that it existed, and your reason, stay in the audit log. Any links shared with clients stop working.`}
      >
        <form noValidate className="mt-4 grid gap-4" onSubmit={form.handleSubmit((values) => remove.mutate(values.reason))}>
          <div className="grid gap-1.5">
            <Label htmlFor="remove-file-reason">Reason</Label>
            <Input
              id="remove-file-reason"
              autoComplete="off"
              maxLength={500}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "remove-file-reason-error" : undefined}
              {...form.register("reason")}
            />
            {error && (
              <p id="remove-file-reason-error" className="text-sm text-danger">
                {error}
              </p>
            )}
          </div>
          {remove.isError && <Alert tone="danger">{errorText(remove.error, "We couldn't remove the file. Try again.")}</Alert>}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={remove.isPending} className="bg-danger hover:bg-danger/90">
              {remove.isPending ? "Removing…" : "Remove file"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
