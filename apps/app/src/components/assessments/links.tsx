import {
  assessmentLinkCreatedSchema,
  clientAssessmentLinksResponseSchema,
  type AssessmentLink,
  type AssessmentLinkCreated,
  type ClientEpisode,
} from "@kashcare/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Link2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ApiRequestError } from "@/lib/api";
import { useLibrary } from "@/lib/assessments";
import { formatDate, formatDateTime } from "@/lib/format";
import { usePractice } from "@/lib/me";
import { SendByMessage } from "@/components/messages/send-by-message";
import { useApi } from "@/lib/services";

export const linksKey = (practiceId: string, clientId: string) => ["assessment-links", practiceId, clientId] as const;

/** The address a client opens. The secret is in the #fragment, which browsers never send to a server. */
export const linkAddress = (token: string) => `${window.location.origin}/complete#${token}`;

export function useClientLinks(practiceId: string, clientId: string) {
  const api = useApi();
  return useQuery({
    queryKey: linksKey(practiceId, clientId),
    queryFn: ({ signal }) =>
      api.get(`v1/practices/${practiceId}/clients/${clientId}/assessment-links`, clientAssessmentLinksResponseSchema, { signal }),
  });
}

const sendSchema = z.object({
  assessmentId: z.string().min(1, "Choose a scale."),
  episodeId: z.string().min(1, "Choose the episode this belongs to."),
});

/**
 * Makes a link for the client to complete one scale. The clinician shares it
 * themselves; KashCare shows it once and keeps only a hash.
 */
export function SendLinkButton({ clientId, clientName, episodes }: { clientId: string; clientName: string; episodes: ClientEpisode[] }) {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const library = useLibrary(practice.practiceId);
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<AssessmentLinkCreated | null>(null);
  const [copied, setCopied] = useState(false);
  const form = useForm<z.infer<typeof sendSchema>>({
    resolver: zodResolver(sendSchema),
    defaultValues: { assessmentId: "", episodeId: episodes.length === 1 ? episodes[0].id : "" },
  });
  const create = useMutation({
    mutationFn: (values: z.infer<typeof sendSchema>) =>
      api.post(`v1/practices/${practice.practiceId}/clients/${clientId}/assessment-links`, values, assessmentLinkCreatedSchema),
    onSuccess: async (link) => {
      if (link) setCreated(link);
      await queryClient.invalidateQueries({ queryKey: linksKey(practice.practiceId, clientId) });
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

  const errors = form.formState.errors;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Link2 aria-hidden="true" /> Send a link
      </Button>
      {created ? (
        <DialogContent
          title="Link ready to share"
          description={`Send it to ${clientName} yourself, by message or email. Anyone with the link can answer, so send it only to them.`}
        >
          <div className="mt-4 grid gap-3">
            <Label htmlFor="link-address">Link</Label>
            <div className="flex gap-2">
              <Input id="link-address" readOnly value={linkAddress(created.token)} onFocus={(event) => event.currentTarget.select()} className="font-mono text-xs" />
              <Button type="button" variant="secondary" onClick={() => void copy(linkAddress(created.token))} aria-live="polite">
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <p className="text-sm text-foreground-2">
              It works once, until {formatDateTime(created.expiresAt)}. You won&apos;t see this link again; if it&apos;s lost, cancel it and send a new one.
            </p>
            <SendByMessage clientId={clientId} kind="assessment_link" token={created.token} />
            <div className="flex justify-end">
              <DialogClose asChild>
                <Button type="button">Done</Button>
              </DialogClose>
            </div>
          </div>
        </DialogContent>
      ) : (
        <DialogContent title="Send a link" description="The client answers on their own phone or computer, without an account. The result appears here when they finish.">
          <form noValidate className="mt-4 grid gap-4" onSubmit={form.handleSubmit((values) => create.mutate(values))}>
            <div className="grid gap-2">
              <Label htmlFor="link-scale">Scale</Label>
              <Select id="link-scale" aria-invalid={errors.assessmentId ? true : undefined} aria-describedby={errors.assessmentId ? "link-scale-error" : undefined} {...form.register("assessmentId")}>
                <option value="">Choose a scale</option>
                {(library.data?.assessments ?? []).map((scale) => (
                  <option key={scale.id} value={scale.id}>
                    {scale.shortName} · {scale.name}
                  </option>
                ))}
              </Select>
              {errors.assessmentId && (
                <p id="link-scale-error" className="text-sm text-danger">
                  {errors.assessmentId.message}
                </p>
              )}
            </div>
            {episodes.length > 1 && (
              <div className="grid gap-2">
                <Label htmlFor="link-episode">Episode</Label>
                <Select id="link-episode" aria-invalid={errors.episodeId ? true : undefined} aria-describedby={errors.episodeId ? "link-episode-error" : undefined} {...form.register("episodeId")}>
                  <option value="">Choose an episode</option>
                  {episodes.map((episode) => (
                    <option key={episode.id} value={episode.id}>
                      Episode from {formatDate(episode.startDate)}
                    </option>
                  ))}
                </Select>
                {errors.episodeId && (
                  <p id="link-episode-error" className="text-sm text-danger">
                    {errors.episodeId.message}
                  </p>
                )}
              </div>
            )}
            <p className="text-sm text-foreground-2">The link works once and expires after 7 days. The client sees your practice&apos;s name and the questions, never their own details.</p>
            {create.isError && (
              <Alert tone="danger">{create.error instanceof ApiRequestError ? create.error.message : "We couldn't make the link. Try again."}</Alert>
            )}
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
        </DialogContent>
      )}
    </Dialog>
  );
}

const STATUS: Record<AssessmentLink["status"], { label: string; tone: "primary" | "success" | "neutral" | "warning" }> = {
  waiting: { label: "Waiting", tone: "primary" },
  completed: { label: "Completed", tone: "success" },
  expired: { label: "Expired", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/** Links sent to this client, newest first. A waiting link can be cancelled. */
export function LinksCard({ clientId, links }: { clientId: string; links: AssessmentLink[] }) {
  if (links.length === 0) return null;
  return (
    <Card className="grid gap-3">
      <h3 className="text-base font-semibold text-foreground">Links sent</h3>
      <ul className="divide-y divide-border">
        {links.map((link) => (
          <li key={link.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
            <div>
              <p className="text-[15px] font-semibold text-foreground">{link.shortName}</p>
              <p className="text-sm text-foreground-2">
                Sent {formatDateTime(link.createdAt)}
                {link.createdByName ? ` by ${link.createdByName}` : ""} ·{" "}
                {link.status === "completed" && link.completedAt
                  ? `completed ${formatDateTime(link.completedAt)}`
                  : link.status === "waiting"
                    ? `works until ${formatDateTime(link.expiresAt)}`
                    : link.status === "expired"
                      ? `expired ${formatDateTime(link.expiresAt)}`
                      : "cancelled"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone={STATUS[link.status].tone}>{STATUS[link.status].label}</Badge>
              {link.status === "waiting" && <CancelLink clientId={clientId} link={link} />}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function CancelLink({ clientId, link }: { clientId: string; link: AssessmentLink }) {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const cancel = useMutation({
    mutationFn: () => api.post(`v1/practices/${practice.practiceId}/clients/${clientId}/assessment-links/${link.id}/cancel`, {}),
    onSuccess: async () => {
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: linksKey(practice.practiceId, clientId) });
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
      <DialogContent title="Cancel this link?" description={`The ${link.shortName} link sent ${formatDateTime(link.createdAt)} will stop working straight away.`}>
        {cancel.isError && (
          <Alert tone="danger" className="mt-4">
            {cancel.error instanceof ApiRequestError ? cancel.error.message : "We couldn't cancel the link. Try again."}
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
