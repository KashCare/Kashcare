import { resourceShareCreatedSchema, type ResourceShare, type ResourceShareCreated } from "@kashcare/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, FileText, Link2, Share2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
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
import { formatDateTime } from "@/lib/format";
import { usePractice } from "@/lib/me";
import { isShareable, resourceKeys, resourceLinkAddress, useClientShares, useResources } from "@/lib/resources";
import { SendByMessage } from "@/components/messages/send-by-message";
import { useApi } from "@/lib/services";

const STATUS: Record<ResourceShare["status"], { label: string; tone: "primary" | "neutral" | "warning" }> = {
  active: { label: "Active", tone: "primary" },
  expired: { label: "Expired", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  unavailable: { label: "Stopped", tone: "warning" },
};

const VALIDITY = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];

const errorText = (error: unknown, fallback: string) => (error instanceof ApiRequestError ? error.message : fallback);

/** Resources shared with this client, for their clinicians. */
export function SharedResourcesSection({ clientId, clientName }: { clientId: string; clientName: string }) {
  const practice = usePractice();
  const shares = useClientShares(practice.practiceId, clientId);
  const list = shares.data?.shares ?? [];
  return (
    <section aria-labelledby="shared-resources-heading" className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="shared-resources-heading" className="text-lg font-semibold text-foreground">
          Resources shared
        </h2>
        <ShareResourceButton clientId={clientId} clientName={clientName} />
      </div>
      {shares.isPending ? (
        <div className="h-24 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading shared resources" />
      ) : shares.isError ? (
        <LoadError error={shares.error} what="shared resources" onRetry={() => void shares.refetch()} />
      ) : list.length === 0 ? (
        <Card>
          <p className="text-[15px] text-foreground-2">
            Nothing shared yet. Share a worksheet, handout or link from the{" "}
            <Link to={`/p/${practice.practiceId}/resources`} className="font-semibold text-primary underline-offset-4 hover:underline">
              resource library
            </Link>
            ; {clientName} opens it from a link, without an account.
          </p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-border">
            {list.map((share) => (
              <li key={share.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <div className="flex min-w-0 gap-3">
                  {share.kind === "file" ? (
                    <FileText aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted" />
                  ) : (
                    <Link2 aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted" />
                  )}
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-foreground">{share.title}</p>
                    <p className="text-sm text-foreground-2">
                      Shared {formatDateTime(share.createdAt)}
                      {share.createdByName ? ` by ${share.createdByName}` : ""} ·{" "}
                      {share.openCount === 0
                        ? "not opened yet"
                        : `opened ${share.openCount === 1 ? "once" : `${share.openCount} times`}${share.lastOpenedAt ? `, last ${formatDateTime(share.lastOpenedAt)}` : ""}`}
                      {share.status === "active" ? ` · works until ${formatDateTime(share.expiresAt)}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={STATUS[share.status].tone}>{STATUS[share.status].label}</Badge>
                  {share.status === "active" && <CancelShare clientId={clientId} share={share} />}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {list.some((share) => share.status === "unavailable") && (
        <p className="text-sm text-muted">
          A link stops when its resource is archived or marked for practitioners only, or when the clinician who shared it leaves the practice.
        </p>
      )}
    </section>
  );
}

const shareSchema = z.object({
  resourceId: z.string().min(1, "Choose a resource."),
  validDays: z.string(),
});

function ShareResourceButton({ clientId, clientName }: { clientId: string; clientName: string }) {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<ResourceShareCreated | null>(null);
  const [copied, setCopied] = useState(false);
  const library = useResources(practice.practiceId, open);
  const shareable = (library.data?.resources ?? []).filter(isShareable);
  const form = useForm<z.infer<typeof shareSchema>>({ resolver: zodResolver(shareSchema), defaultValues: { resourceId: "", validDays: "30" } });
  const create = useMutation({
    mutationFn: (values: z.infer<typeof shareSchema>) =>
      api.post(
        `v1/practices/${practice.practiceId}/clients/${clientId}/resource-shares`,
        { resourceId: values.resourceId, validDays: Number(values.validDays) },
        resourceShareCreatedSchema
      ),
    onSuccess: async (share) => {
      if (share) setCreated(share);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: resourceKeys.shares(practice.practiceId, clientId) }),
        queryClient.invalidateQueries({ queryKey: resourceKeys.library(practice.practiceId) }),
      ]);
    },
  });

  const reset = () => {
    setCreated(null);
    setCopied(false);
    form.reset();
    create.reset();
  };
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const error = form.formState.errors.resourceId?.message;
  const hiddenCount = (library.data?.resources ?? []).filter((r) => r.archivedAt === null && r.rights === "practitioner_only").length;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Share2 aria-hidden="true" /> Share a resource
      </Button>
      {created ? (
        <DialogContent
          title="Link ready to share"
          description={`Send it to ${clientName} yourself, by message or email. Anyone with the link can open the resource, so send it only to them.`}
        >
          <div className="mt-4 grid gap-3">
            <Label htmlFor="share-address">Link</Label>
            <div className="flex gap-2">
              <Input
                id="share-address"
                readOnly
                value={resourceLinkAddress(created.token)}
                onFocus={(event) => event.currentTarget.select()}
                className="font-mono text-xs"
              />
              <Button type="button" variant="secondary" onClick={() => void copy(resourceLinkAddress(created.token))} aria-live="polite">
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <p className="text-sm text-foreground-2">
              It works until {formatDateTime(created.expiresAt)} and can be opened more than once. You won&apos;t see this link again; if it&apos;s lost, cancel
              it and share a new one.
            </p>
            <SendByMessage clientId={clientId} kind="resource_link" token={created.token} />
            <div className="flex justify-end">
              <DialogClose asChild>
                <Button type="button">Done</Button>
              </DialogClose>
            </div>
          </div>
        </DialogContent>
      ) : (
        <DialogContent
          title="Share a resource"
          description={`${clientName} opens it from a link without an account. They see your practice's name and the resource, never their own details.`}
        >
          {library.isPending ? (
            <div className="mt-4 h-24 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading resources" />
          ) : library.isError ? (
            <div className="mt-4">
              <LoadError error={library.error} what="the resource library" onRetry={() => void library.refetch()} />
            </div>
          ) : shareable.length === 0 ? (
            <div className="mt-4 grid gap-3">
              <p className="text-[15px] text-foreground-2">
                There&apos;s nothing in the library that can go to clients yet.
                {hiddenCount > 0 ? " Resources for practitioners only can't be shared." : ""}
              </p>
              <Button asChild variant="secondary" className="w-fit">
                <Link to={`/p/${practice.practiceId}/resources`}>Go to the resource library</Link>
              </Button>
            </div>
          ) : (
            <form noValidate className="mt-4 grid gap-4" onSubmit={form.handleSubmit((values) => create.mutate(values))}>
              <div className="grid gap-2">
                <Label htmlFor="share-resource">Resource</Label>
                <Select
                  id="share-resource"
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? "share-resource-error" : undefined}
                  {...form.register("resourceId")}
                >
                  <option value="">Choose a resource</option>
                  {shareable.map((resource) => (
                    <option key={resource.id} value={resource.id}>
                      {resource.title} · {resource.kind === "file" ? "file" : "link"}
                    </option>
                  ))}
                </Select>
                {error && (
                  <p id="share-resource-error" className="text-sm text-danger">
                    {error}
                  </p>
                )}
                {hiddenCount > 0 && <p className="text-sm text-muted">Resources for practitioners only aren&apos;t listed.</p>}
              </div>
              <div className="grid gap-2">
                <Label htmlFor="share-validity">Link works for</Label>
                <Select id="share-validity" {...form.register("validDays")}>
                  {VALIDITY.map((option) => (
                    <option key={option.days} value={String(option.days)}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </div>
              {create.isError && <Alert tone="danger">{errorText(create.error, "We couldn't make the link. Try again.")}</Alert>}
              <div className="flex justify-end gap-2">
                <DialogClose asChild>
                  <Button type="button" variant="secondary">
                    Cancel
                  </Button>
                </DialogClose>
                <Button type="submit" disabled={create.isPending}>
                  {create.isPending ? "Making the link…" : "Make link"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

function CancelShare({ clientId, share }: { clientId: string; share: ResourceShare }) {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const cancel = useMutation({
    mutationFn: () => api.post(`v1/practices/${practice.practiceId}/clients/${clientId}/resource-shares/${share.id}/cancel`, {}),
    onSuccess: async () => {
      setOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: resourceKeys.shares(practice.practiceId, clientId) }),
        queryClient.invalidateQueries({ queryKey: resourceKeys.library(practice.practiceId) }),
      ]);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) cancel.reset();
      }}
    >
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
        Cancel link
      </Button>
      <DialogContent title="Cancel this link?" description={`The link to “${share.title}” shared ${formatDateTime(share.createdAt)} will stop working straight away.`}>
        {cancel.isError && (
          <Alert tone="danger" className="mt-4">
            {errorText(cancel.error, "We couldn't cancel the link. Try again.")}
          </Alert>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <DialogClose asChild>
            <Button type="button" variant="secondary">
              Keep it
            </Button>
          </DialogClose>
          <Button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            {cancel.isPending ? "Cancelling…" : "Cancel link"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
