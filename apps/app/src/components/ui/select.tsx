import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/** A native select, styled to match the inputs (native keeps it accessible and mobile-friendly). */
export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn("h-11 rounded-sm border border-border-strong bg-surface px-3 text-[15px] text-foreground", className)}
      {...props}
    />
  );
}
