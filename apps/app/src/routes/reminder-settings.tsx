import { REMINDER_TIMINGS, REMINDER_TIMING_LABELS, allows, type ReminderTiming } from "@kashcare/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { TestModeNote } from "@/components/messages/send-by-message";
import { LoadError } from "@/components/load-error";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiRequestError } from "@/lib/api";
import { clientWord, usePractice } from "@/lib/me";
import { messageKeys, useReminderSettings } from "@/lib/messages";
import { useApi } from "@/lib/services";

const HELP: Record<ReminderTiming, string> = {
  off: "No reminders are sent.",
  "24h": "One reminder a day before each session.",
  "24h_2h": "One a day before, and another two hours before.",
};

/** When appointment reminders go. Owners and clinic admins choose; other staff can see the setting. */
export function ReminderSettingsPage() {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const editable = allows(practice.roles, "practice", "update", "all");
  const settings = useReminderSettings(practice.practiceId);
  const [choice, setChoice] = useState<ReminderTiming | null>(null);
  const save = useMutation({
    mutationFn: (reminders: ReminderTiming) => api.put(`v1/practices/${practice.practiceId}/reminder-settings`, { reminders }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: messageKeys.reminders(practice.practiceId) });
      setChoice(null);
    },
  });
  const wordOne = clientWord(practice, false).toLowerCase();

  const back = (
    <Link to={`/p/${practice.practiceId}/clients`} className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline">
      <ArrowLeft aria-hidden="true" className="size-4" /> {clientWord(practice)}
    </Link>
  );

  if (settings.isPending) return <div className="h-64 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading reminder settings" />;
  if (settings.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <LoadError error={settings.error} what="reminder settings" onRetry={() => void settings.refetch()} />
      </div>
    );
  }

  const saved = settings.data.reminders;
  const selected = choice ?? saved;

  return (
    <div className="grid max-w-2xl gap-5">
      <title>{`Appointment reminders · ${practice.practiceName} | KashCare`}</title>
      {back}
      <div>
        <h1 className="text-[26px] font-semibold text-foreground">Appointment reminders</h1>
        <p className="mt-1 text-[15px] text-foreground-2">
          Reminders go by WhatsApp or email, only to a {wordOne} who agreed to messages that way. They give your practice&apos;s name and the appointment time,
          nothing else.
        </p>
      </div>

      {settings.data.messaging === "mock" && (
        <Card>
          <TestModeNote />
        </Card>
      )}
      {settings.data.messaging === "off" && <Alert tone="warning">Sending messages isn&apos;t set up yet, so no reminders go out whatever you choose here.</Alert>}

      <Card>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(selected);
          }}
        >
          <fieldset className="grid gap-3" disabled={!editable}>
            <legend className="mb-1 text-sm font-semibold text-foreground">Send reminders</legend>
            {REMINDER_TIMINGS.map((timing) => (
              <label key={timing} className="flex items-start gap-2.5 text-[15px] text-foreground">
                <input
                  type="radio"
                  name="reminders"
                  value={timing}
                  checked={selected === timing}
                  onChange={() => {
                    setChoice(timing);
                    save.reset();
                  }}
                  className="mt-1 size-4 accent-[var(--kc-primary)]"
                />
                <span>
                  <span className="font-semibold">{REMINDER_TIMING_LABELS[timing]}</span>
                  <span className="block text-sm text-foreground-2">{HELP[timing]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {editable ? (
            <>
              <p className="text-sm text-muted">A session booked less than 3 hours ahead gets no day-before reminder. Cancelled sessions get none.</p>
              {save.isError && <Alert tone="danger">{save.error instanceof ApiRequestError ? save.error.message : "We couldn't save that. Try again."}</Alert>}
              {save.isSuccess && (
                <p className="flex items-center gap-1.5 text-sm text-success" role="status">
                  <CheckCircle2 aria-hidden="true" className="size-4" /> Saved.
                </p>
              )}
              <div className="flex justify-end">
                <Button type="submit" disabled={save.isPending || selected === saved}>
                  {save.isPending ? "Saving…" : "Save"}
                </Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted">Owners and clinic admins change this.</p>
          )}
        </form>
      </Card>
    </div>
  );
}
