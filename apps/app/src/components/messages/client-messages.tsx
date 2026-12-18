import {
  HOW_AGREED,
  HOW_AGREED_LABELS,
  MESSAGE_CHANNEL_LABELS,
  MESSAGE_KIND_LABELS,
  allows,
  contactPreferencesSchema,
  type ClientMessage,
  type ContactPreferences,
} from "@kashcare/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { TestModeNote } from "@/components/messages/send-by-message";
import { LoadError } from "@/components/load-error";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ApiRequestError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { usePractice } from "@/lib/me";
import { messageKeys, useClientMessages, useContactPreferences, useReminderSettings } from "@/lib/messages";
import { useApi } from "@/lib/services";

const STATUS: Record<ClientMessage["status"], { label: string; tone: "success" | "warning" | "neutral" }> = {
  sent: { label: "Sent", tone: "success" },
  queued: { label: "Waiting", tone: "neutral" },
  failed: { label: "Not sent", tone: "warning" },
};

const SHOWN = 5;

/** Whether the client agreed to messages, and the messages sent to them. */
export function MessagesSection({ clientId, clientName }: { clientId: string; clientName: string }) {
  const practice = usePractice();
  const preferences = useContactPreferences(practice.practiceId, clientId);
  const messages = useClientMessages(practice.practiceId, clientId);
  const sender = useReminderSettings(practice.practiceId);
  const canChange = allows(practice.roles, "contact_preferences", "update", "team");
  const [showAll, setShowAll] = useState(false);
  const list = messages.data?.messages ?? [];
  const shown = showAll ? list : list.slice(0, SHOWN);

  return (
    <section aria-labelledby="messages-heading" className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="messages-heading" className="text-lg font-semibold text-foreground">
          Messages
        </h2>
        {canChange && preferences.data && <ChangePreferences clientId={clientId} clientName={clientName} current={preferences.data} />}
      </div>

      <Card className="grid gap-3">
        {preferences.isPending ? (
          <div className="h-16 animate-pulse rounded-md bg-surface-3" aria-busy="true" aria-label="Loading message preferences" />
        ) : preferences.isError ? (
          <LoadError error={preferences.error} what="message preferences" onRetry={() => void preferences.refetch()} />
        ) : (
          <Agreement clientName={clientName} preferences={preferences.data} />
        )}
        {sender.data?.messaging === "mock" && <TestModeNote />}
        {sender.data?.messaging === "off" && <p className="text-sm text-muted">Sending messages isn&apos;t set up for this practice yet.</p>}
      </Card>

      {messages.isPending ? (
        <div className="h-20 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading messages" />
      ) : messages.isError ? (
        <LoadError error={messages.error} what="messages" onRetry={() => void messages.refetch()} />
      ) : list.length === 0 ? (
        <p className="text-[15px] text-foreground-2">No messages sent yet.</p>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-border">
            {shown.map((message) => (
              <li key={message.id} className="grid gap-1 px-5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[15px] font-semibold text-foreground">
                    {MESSAGE_KIND_LABELS[message.kind]} · {MESSAGE_CHANNEL_LABELS[message.channel]} to {message.toHint}
                  </p>
                  <Badge tone={STATUS[message.status].tone}>
                    {message.status === "sent" && sender.data?.messaging === "mock" ? "Sent (test)" : STATUS[message.status].label}
                  </Badge>
                </div>
                <p className="text-sm text-foreground-2">{message.body}</p>
                <p className="text-sm text-muted">
                  {formatDateTime(message.sentAt ?? message.createdAt)}
                  {message.createdByName ? ` · sent by ${message.createdByName}` : message.kind === "appointment_reminder" ? " · automatic" : ""}
                </p>
              </li>
            ))}
          </ul>
          {list.length > SHOWN && (
            <div className="border-t border-border px-5 py-2.5">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll((value) => !value)}>
                {showAll ? "Show fewer" : `Show all ${list.length}`}
              </Button>
            </div>
          )}
        </Card>
      )}
    </section>
  );
}

function Agreement({ clientName, preferences }: { clientName: string; preferences: ContactPreferences }) {
  const line = (channel: "whatsapp" | "email") => {
    const hint = channel === "whatsapp" ? preferences.phoneHint : preferences.emailHint;
    return preferences[channel] ? `Yes, to ${hint ?? "the address on file"}` : "No";
  };
  return (
    <div className="grid gap-1.5">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]">
        <dt className="text-foreground-2">WhatsApp</dt>
        <dd className="font-semibold text-foreground">{line("whatsapp")}</dd>
        <dt className="text-foreground-2">Email</dt>
        <dd className="font-semibold text-foreground">{line("email")}</dd>
      </dl>
      <p className="text-sm text-muted">
        {preferences.recordedAt
          ? `Recorded ${formatDateTime(preferences.recordedAt)}${preferences.recordedByName ? ` by ${preferences.recordedByName}` : ""}${
              preferences.howAgreed ? ` · agreed ${HOW_AGREED_LABELS[preferences.howAgreed].toLowerCase()}` : ""
            }.`
          : `Nothing recorded. ${clientName} gets no messages until their agreement is recorded.`}
      </p>
    </div>
  );
}

const formSchema = z
  .object({ whatsapp: z.boolean(), email: z.boolean(), howAgreed: z.string() })
  .refine((values) => !(values.whatsapp || values.email) || values.howAgreed !== "", {
    message: "Choose how they agreed.",
    path: ["howAgreed"],
  });
type FormValues = z.infer<typeof formSchema>;

const toForm = (preferences: ContactPreferences): FormValues => ({
  whatsapp: preferences.whatsapp,
  email: preferences.email,
  howAgreed: preferences.howAgreed ?? "",
});

function ChangePreferences({ clientId, clientName, current }: { clientId: string; clientName: string; current: ContactPreferences }) {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const form = useForm<FormValues>({ resolver: zodResolver(formSchema), values: toForm(current) });
  const [whatsapp, email] = useWatch({ control: form.control, name: ["whatsapp", "email"] });
  const save = useMutation({
    mutationFn: (values: FormValues) =>
      api.put(
        `v1/practices/${practice.practiceId}/clients/${clientId}/contact-preferences`,
        { whatsapp: values.whatsapp, email: values.email, howAgreed: values.whatsapp || values.email ? values.howAgreed : null },
        contactPreferencesSchema
      ),
    onSuccess: async (saved) => {
      if (saved) queryClient.setQueryData(messageKeys.preferences(practice.practiceId, clientId), saved);
      setOpen(false);
    },
  });
  const howError = form.formState.errors.howAgreed?.message;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          form.reset(toForm(current));
          save.reset();
        }
      }}
    >
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Change
      </Button>
      <DialogContent
        title="Messages to this client"
        description={`Tick a box only if ${clientName} has agreed to messages that way. Messages carry your practice's name, appointment times and links, never anything clinical.`}
      >
        <form noValidate className="mt-4 grid gap-4" onSubmit={form.handleSubmit((values) => save.mutate(values))}>
          <fieldset className="grid gap-2.5">
            <legend className="mb-1 text-sm font-semibold text-foreground">Agreed to</legend>
            <label className="flex items-start gap-2.5 text-[15px] text-foreground">
              <input type="checkbox" className="mt-0.5 size-5 accent-[var(--kc-primary)]" disabled={!current.phoneHint && !current.whatsapp} {...form.register("whatsapp")} />
              <span>
                WhatsApp{current.phoneHint ? ` to ${current.phoneHint}` : ""}
                {!current.phoneHint && <span className="block text-sm text-muted">Add a phone number to the client&apos;s details first.</span>}
              </span>
            </label>
            <label className="flex items-start gap-2.5 text-[15px] text-foreground">
              <input type="checkbox" className="mt-0.5 size-5 accent-[var(--kc-primary)]" disabled={!current.emailHint && !current.email} {...form.register("email")} />
              <span>
                Email{current.emailHint ? ` to ${current.emailHint}` : ""}
                {!current.emailHint && <span className="block text-sm text-muted">Add an email address to the client&apos;s details first.</span>}
              </span>
            </label>
          </fieldset>
          {(whatsapp || email) && (
            <div className="grid gap-2">
              <Label htmlFor="how-agreed">How they agreed</Label>
              <Select id="how-agreed" aria-invalid={howError ? true : undefined} aria-describedby={howError ? "how-agreed-error" : undefined} {...form.register("howAgreed")}>
                <option value="">Choose</option>
                {HOW_AGREED.map((how) => (
                  <option key={how} value={how}>
                    {HOW_AGREED_LABELS[how]}
                  </option>
                ))}
              </Select>
              {howError && (
                <p id="how-agreed-error" className="text-sm text-danger">
                  {howError}
                </p>
              )}
            </div>
          )}
          <p className="text-sm text-muted">They can change their mind at any time; untick the box when they do. Each change is recorded with your name.</p>
          {save.isError && <Alert tone="danger">{save.error instanceof ApiRequestError ? save.error.message : "We couldn't save that. Try again."}</Alert>}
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
