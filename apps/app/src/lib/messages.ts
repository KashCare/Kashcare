import { clientMessagesResponseSchema, contactPreferencesSchema, reminderSettingsSchema } from "@kashcare/shared";
import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/lib/services";

export const messageKeys = {
  preferences: (practiceId: string, clientId: string) => ["contact-preferences", practiceId, clientId] as const,
  messages: (practiceId: string, clientId: string) => ["client-messages", practiceId, clientId] as const,
  reminders: (practiceId: string) => ["reminder-settings", practiceId] as const,
};

export function useContactPreferences(practiceId: string, clientId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: messageKeys.preferences(practiceId, clientId),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/clients/${clientId}/contact-preferences`, contactPreferencesSchema, { signal }),
    enabled,
  });
}

export function useClientMessages(practiceId: string, clientId: string) {
  const api = useApi();
  return useQuery({
    queryKey: messageKeys.messages(practiceId, clientId),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/clients/${clientId}/messages`, clientMessagesResponseSchema, { signal }),
  });
}

export function useReminderSettings(practiceId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: messageKeys.reminders(practiceId),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/reminder-settings`, reminderSettingsSchema, { signal }),
    enabled,
  });
}
