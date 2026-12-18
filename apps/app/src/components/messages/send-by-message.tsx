import { MESSAGE_CHANNEL_LABELS, clientMessageSchema, type ClientMessage, type MessageChannel, type SendLinkMessageRequest } from "@kashcare/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Mail, MessageCircle } from "lucide-react";
import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ApiRequestError } from "@/lib/api";
import { usePractice } from "@/lib/me";
import { messageKeys, useContactPreferences, useReminderSettings } from "@/lib/messages";
import { useApi } from "@/lib/services";

const ICON = { whatsapp: MessageCircle, email: Mail } as const;

/**
 * In a "link ready" dialog: send the new link to the client by WhatsApp or
 * email, on the channels they agreed to. The link itself goes only to the
 * sender; KashCare keeps the message without it.
 */
export function SendByMessage({ clientId, kind, token }: { clientId: string; kind: SendLinkMessageRequest["kind"]; token: string }) {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const preferences = useContactPreferences(practice.practiceId, clientId);
  const sender = useReminderSettings(practice.practiceId);
  const [sent, setSent] = useState<Partial<Record<MessageChannel, ClientMessage>>>({});
  const send = useMutation({
    mutationFn: (channel: MessageChannel) =>
      api.post(`v1/practices/${practice.practiceId}/clients/${clientId}/messages`, { kind, token, channel }, clientMessageSchema),
    onSuccess: async (message) => {
      if (message) setSent((current) => ({ ...current, [message.channel]: message }));
      await queryClient.invalidateQueries({ queryKey: messageKeys.messages(practice.practiceId, clientId) });
    },
  });

  if (sender.data?.messaging === "off") return null;
  if (preferences.isPending) return <div className="h-10 animate-pulse rounded-md bg-surface-3" aria-busy="true" aria-label="Loading message options" />;
  if (preferences.isError) return null;

  const channels = (["whatsapp", "email"] as const).filter((channel) => preferences.data[channel]);
  if (channels.length === 0) {
    return (
      <p className="text-sm text-muted">
        The client hasn&apos;t agreed to messages by WhatsApp or email, so copy the link instead. Their agreement is recorded on their page.
      </p>
    );
  }

  const hint = (channel: MessageChannel) => (channel === "whatsapp" ? preferences.data.phoneHint : preferences.data.emailHint);
  const results = Object.values(sent);
  return (
    <div className="grid gap-2 border-t border-border pt-3">
      <p className="text-sm font-semibold text-foreground">Or send it for you</p>
      {sender.data?.messaging === "mock" && <TestModeNote />}
      <div className="flex flex-wrap gap-2">
        {channels.map((channel) => {
          const Icon = ICON[channel];
          const done = sent[channel]?.status === "sent";
          return (
            <Button key={channel} type="button" variant="secondary" size="sm" disabled={send.isPending || done} onClick={() => send.mutate(channel)}>
              <Icon aria-hidden="true" /> {done ? `Sent by ${MESSAGE_CHANNEL_LABELS[channel]}` : `Send by ${MESSAGE_CHANNEL_LABELS[channel]}`}
            </Button>
          );
        })}
      </div>
      <div aria-live="polite" className="grid gap-2">
        {results.map((message) =>
          message.status === "failed" ? (
            <Alert key={message.id} tone="warning">
              It couldn&apos;t be sent by {MESSAGE_CHANNEL_LABELS[message.channel]}. Copy the link and send it yourself.
            </Alert>
          ) : (
            <p key={message.id} className="text-sm text-foreground-2">
              {sender.data?.messaging === "mock" ? "Recorded as sent" : "Sent"} by {MESSAGE_CHANNEL_LABELS[message.channel]} to{" "}
              {hint(message.channel) ?? message.toHint}
              {sender.data?.messaging === "mock" ? " (test mode, not delivered)." : "."}
            </p>
          )
        )}
        {send.isError && (
          <Alert tone="danger">{send.error instanceof ApiRequestError ? send.error.message : "We couldn't send it. Copy the link instead."}</Alert>
        )}
      </div>
    </div>
  );
}

/** Shown wherever messages appear while only the mock sender is set up. */
export function TestModeNote() {
  return (
    <p className="text-sm text-warning">
      Test mode: messages are recorded here but not delivered to anyone. WhatsApp and email delivery will be connected later.
    </p>
  );
}
