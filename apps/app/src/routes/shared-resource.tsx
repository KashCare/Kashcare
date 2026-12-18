import { sharedResourceSchema, type SharedResource } from "@kashcare/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Download, ExternalLink, FileText, Link2 } from "lucide-react";
import { useState } from "react";

import { Helplines } from "@/components/assessments/helplines";
import { BrandMark, Credit } from "@/components/brand";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiRequestError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { FILE_TYPE_LABEL, formatBytes, saveFile } from "@/lib/resources";
import { useApi } from "@/lib/services";

const TOKEN = /^[0-9a-f]{64}$/;

/**
 * Reads the link's secret from the #fragment once, then removes it from the
 * address bar and history. Fragments never reach a server, so the secret
 * stays out of every access log; it is sent to the API only in request
 * bodies. Reloading the page needs the original link again.
 */
function useLinkToken() {
  const [token] = useState(() => {
    const value = window.location.hash.slice(1);
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
    return TOKEN.test(value) ? value : null;
  });
  return token;
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-background px-4 py-8 sm:py-12">
      <div className="mx-auto grid w-full max-w-2xl gap-5">
        <BrandMark />
        {children}
        <div className="text-center">
          <Credit />
        </div>
      </div>
    </main>
  );
}

const UNAVAILABLE = "This link can't be used. It may have expired or been cancelled. Ask your clinician for a new one.";

/** Where a client opens a worksheet, handout or link their clinician shared. No account needed. */
export function SharedResourcePage() {
  const api = useApi();
  const token = useLinkToken();
  const shared = useQuery({
    queryKey: ["shared-resource"],
    queryFn: () => api.postPublic("v1/public/resource-links/open", { token }, sharedResourceSchema),
    enabled: token !== null,
    gcTime: 0,
    staleTime: Infinity,
    retry: (failures, error) => failures < 2 && !(error instanceof ApiRequestError && error.status >= 400 && error.status < 500),
  });

  if (token === null) {
    return (
      <Page>
        <title>Resource | KashCare</title>
        <Card>
          <h1 className="text-[26px] font-semibold text-foreground">Open the link again</h1>
          <p className="mt-1.5 text-[15px] text-foreground-2">
            For your privacy this page doesn&apos;t keep your link. Open it again from the message your clinician sent you.
          </p>
        </Card>
      </Page>
    );
  }
  if (shared.isPending) {
    return (
      <Page>
        <div className="h-48 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading" />
      </Page>
    );
  }
  if (shared.isError || !shared.data) {
    const unavailable = shared.error instanceof ApiRequestError && (shared.error.code === "link_unavailable" || shared.error.status === 400);
    return (
      <Page>
        <title>Resource | KashCare</title>
        <Card className="grid gap-3">
          <h1 className="text-[26px] font-semibold text-foreground">{unavailable ? "This link can't be used" : "Something went wrong"}</h1>
          <p className="text-[15px] text-foreground-2">
            {unavailable ? UNAVAILABLE : shared.error instanceof ApiRequestError ? shared.error.message : "We couldn't open the resource."}
          </p>
          {!unavailable && (
            <Button variant="secondary" className="w-fit" onClick={() => void shared.refetch()}>
              Try again
            </Button>
          )}
        </Card>
      </Page>
    );
  }
  return <Resource token={token} resource={shared.data} />;
}

function Resource({ token, resource }: { token: string; resource: SharedResource }) {
  const api = useApi();
  const download = useMutation({
    mutationFn: () => api.downloadPublic("v1/public/resource-links/file", { token }),
    onSuccess: (blob) => saveFile(blob, resource.fileName ?? "resource"),
  });
  const Icon = resource.kind === "file" ? FileText : Link2;
  const failed = download.error instanceof ApiRequestError ? download.error : null;

  return (
    <Page>
      <title>{`${resource.title} | KashCare`}</title>
      <Card className="grid gap-4">
        <div className="flex gap-3">
          <span className="mt-1 grid size-10 shrink-0 place-items-center rounded-sm bg-primary-soft text-primary">
            <Icon aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-[26px] font-semibold text-foreground">{resource.title}</h1>
            <p className="mt-1 text-[15px] text-foreground-2">Shared with you by {resource.practiceName}.</p>
          </div>
        </div>
        {resource.description && <p className="whitespace-pre-line text-[15px] text-foreground">{resource.description}</p>}
        {resource.source && <p className="text-sm text-foreground-2">Source: {resource.source}</p>}

        {resource.kind === "file" ? (
          <div className="grid gap-2">
            <Button type="button" className="w-full sm:w-fit" disabled={download.isPending} onClick={() => download.mutate()}>
              <Download aria-hidden="true" /> {download.isPending ? "Downloading…" : "Download"}
            </Button>
            {resource.mimeType && resource.sizeBytes !== null && (
              <p className="text-sm text-muted">
                {resource.fileName} · {FILE_TYPE_LABEL[resource.mimeType]}, {formatBytes(resource.sizeBytes)}
              </p>
            )}
            {download.isError && (
              <Alert tone="danger">
                {failed?.code === "link_unavailable" ? UNAVAILABLE : failed ? failed.message : "We couldn't download the file. Check your connection and try again."}
              </Alert>
            )}
          </div>
        ) : (
          resource.url && (
            <div className="grid gap-2">
              <Button asChild className="w-full sm:w-fit">
                <a href={resource.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden="true" /> Open the link
                </a>
              </Button>
              <p className="break-all text-sm text-muted">It opens {resource.url}, a site outside KashCare.</p>
            </div>
          )
        )}
        <p className="text-sm text-foreground-2">This link works until {formatDate(resource.expiresAt)}. If you have questions about it, ask your clinician.</p>
      </Card>
      <Helplines />
    </Page>
  );
}
