import { clientResourceSharesResponseSchema, resourceLibraryResponseSchema, type LibraryResource } from "@kashcare/shared";
import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/lib/services";

export const resourceKeys = {
  library: (practiceId: string) => ["resources", practiceId] as const,
  shares: (practiceId: string, clientId: string) => ["resource-shares", practiceId, clientId] as const,
};

export function useResources(practiceId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: resourceKeys.library(practiceId),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/resources`, resourceLibraryResponseSchema, { signal }),
    enabled,
  });
}

export function useClientShares(practiceId: string, clientId: string) {
  const api = useApi();
  return useQuery({
    queryKey: resourceKeys.shares(practiceId, clientId),
    queryFn: ({ signal }) =>
      api.get(`v1/practices/${practiceId}/clients/${clientId}/resource-shares`, clientResourceSharesResponseSchema, { signal }),
  });
}

/** The address a client opens. The secret is in the #fragment, which browsers never send to a server. */
export const resourceLinkAddress = (token: string) => `${window.location.origin}/resource#${token}`;

/** "240 KB", "3.4 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const FILE_TYPE_LABEL: Record<NonNullable<LibraryResource["mimeType"]>, string> = {
  "application/pdf": "PDF",
  "image/png": "PNG image",
  "image/jpeg": "JPEG image",
};

/** Hands a downloaded file to the browser to save, under its stored name. */
export function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  // Give the browser a moment to start the download before letting go of the data.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Whether a resource is in the library and may go to clients. */
export const isShareable = (resource: LibraryResource) => resource.archivedAt === null && resource.rights !== "practitioner_only";
