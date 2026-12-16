import type { Membership } from "@kashcare/shared";
import { Check, ChevronsUpDown } from "lucide-react";
import { useLocation, useNavigate } from "react-router";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PRACTICE_TYPE_LABELS } from "@/lib/me";
import { cn } from "@/lib/utils";

/** The same page in another practice, or that practice's first page. */
export function pathInPractice(currentPath: string, practiceId: string): string {
  const match = /^\/p\/[^/]+\/([^/?#]+)/.exec(currentPath);
  return `/p/${practiceId}/${match ? match[1] : "clients"}`;
}

export function PracticeSwitcher({
  memberships,
  current,
  compact = false,
}: {
  memberships: Membership[];
  current: Membership | null;
  compact?: boolean;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  if (memberships.length === 0) return null;

  const label = current?.practiceName ?? "Choose a practice";
  if (memberships.length === 1 && current) {
    return (
      <div className={cn("min-w-0", compact ? "" : "rounded-md border border-border px-3 py-2.5")}>
        <p className="truncate text-sm font-semibold text-foreground">{current.practiceName}</p>
        {compact ? null : <p className="truncate text-xs text-muted">{PRACTICE_TYPE_LABELS[current.practiceType]}</p>}
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Practice: ${label}. Switch practice`}
        className={cn(
          "flex min-w-0 items-center gap-2 rounded-md text-left transition-colors hover:bg-surface-3",
          compact ? "max-w-[60vw] px-2 py-1.5" : "w-full border border-border px-3 py-2.5"
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">{label}</span>
          {compact || !current ? null : (
            <span className="block truncate text-xs text-muted">{PRACTICE_TYPE_LABELS[current.practiceType]}</span>
          )}
        </span>
        <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Your practices</DropdownMenuLabel>
        {memberships.map((membership) => (
          <DropdownMenuItem key={membership.practiceId} onSelect={() => navigate(pathInPractice(pathname, membership.practiceId))}>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{membership.practiceName}</span>
              <span className="block truncate text-xs text-muted">
                {PRACTICE_TYPE_LABELS[membership.practiceType]}
                {membership.isDemo ? " · Demo" : ""}
              </span>
            </span>
            {membership.practiceId === current?.practiceId ? <Check aria-label="Current practice" className="size-4 text-primary" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
