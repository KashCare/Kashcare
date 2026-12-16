import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-11 w-full rounded-sm border border-border-strong bg-surface px-3.5 text-[15px] text-foreground placeholder:text-muted",
        "aria-invalid:border-danger aria-invalid:ring-1 aria-invalid:ring-danger",
        className
      )}
      {...props}
    />
  );
}
