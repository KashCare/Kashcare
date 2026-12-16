export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg aria-hidden="true" viewBox="0 0 32 32" className="size-8">
        <rect width="32" height="32" rx="9" fill="var(--kc-primary)" />
        <path
          d="M10 8v16M10 16l9-8M13.5 13l6 11"
          stroke="#fff"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
      <span className="font-heading text-xl font-semibold text-foreground">KashCare</span>
    </span>
  );
}

export function Credit() {
  return <p className="text-xs text-muted">A Kashsam Data Solutions product</p>;
}
