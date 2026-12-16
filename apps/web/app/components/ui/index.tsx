'use client';

// Shared KashCare UI primitives. Styles live in app/ui.css and use the
// tokens from app/design-system.css, so every screen stays consistent.
import Link from "next/link";
import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Icon, type IconName } from "../home/icons";

const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

/* ---------- Button ---------- */
type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg";

type ButtonBase = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  loading?: boolean;
  block?: boolean;
  children?: ReactNode;
  className?: string;
};

type ButtonAsButton = ButtonBase & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children"> & { href?: undefined };
type ButtonAsLink = ButtonBase & { href: string; target?: string; rel?: string; onClick?: () => void; "aria-label"?: string };

export function Button(props: ButtonAsButton | ButtonAsLink) {
  const { variant = "secondary", size = "md", icon, loading = false, block = false, children, className } = props;
  const classes = cx("ka-btn", `ka-btn--${variant}`, `ka-btn--${size}`, block && "ka-btn--block", loading && "is-loading", className);
  const content = (
    <>
      {loading ? <span className="ka-spinner" aria-hidden="true" /> : icon ? <Icon name={icon} /> : null}
      {children && <span>{children}</span>}
    </>
  );

  if (props.href !== undefined) {
    const { href, target, rel, onClick } = props;
    return (
      <Link href={href} className={classes} target={target} rel={rel} onClick={onClick} aria-label={props["aria-label"]}>
        {content}
      </Link>
    );
  }

  const nativeProps = { ...props } as Partial<ButtonAsButton>;
  for (const key of ["variant", "size", "icon", "loading", "block", "className", "children"] as const) delete nativeProps[key];
  const { type = "button", disabled, ...rest } = nativeProps;
  return (
    <button {...rest} type={type} className={classes} disabled={disabled || loading} aria-busy={loading || undefined}>
      {content}
    </button>
  );
}

/* ---------- Card ---------- */
export function Card({
  title,
  description,
  action,
  children,
  className,
  id,
  padded = false,
  as: Tag = "section",
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
  id?: string;
  padded?: boolean;
  as?: "section" | "article" | "div";
}) {
  const titleId = useId();
  return (
    <Tag className={cx("ka-card", className)} id={id} aria-labelledby={title ? titleId : undefined}>
      {(title || action) && (
        <header className="ka-card__head">
          <div>
            {title && <h2 id={titleId}>{title}</h2>}
            {description && <p className="ka-card__desc">{description}</p>}
          </div>
          {action && <div className="ka-card__action">{action}</div>}
        </header>
      )}
      {padded ? <div className="ka-card__body">{children}</div> : children}
    </Tag>
  );
}

/* ---------- Page header ---------- */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  children,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="ka-page-header">
      <div className="ka-page-header__text">
        {eyebrow && <p className="ka-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="ka-page-header__desc">{description}</p>}
      </div>
      {actions && <div className="ka-page-header__actions">{actions}</div>}
      {children}
    </div>
  );
}

/* ---------- Badge ---------- */
export type BadgeTone = "neutral" | "primary" | "success" | "warning" | "danger" | "info" | "accent";

export function Badge({ tone = "neutral", children, dot = false }: { tone?: BadgeTone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cx("ka-badge", `ka-badge--${tone}`)}>
      {dot && <i aria-hidden="true" />}
      {children}
    </span>
  );
}

/* ---------- Stat card ---------- */
export function StatCard({
  label,
  value,
  icon,
  delta,
  deltaTone = "neutral",
  hint,
  href,
}: {
  label: string;
  value: ReactNode;
  icon?: IconName;
  delta?: string;
  deltaTone?: "positive" | "negative" | "neutral";
  hint?: string;
  href?: string;
}) {
  const body = (
    <>
      <div className="ka-stat__top">
        <span className="ka-stat__label">{label}</span>
        {icon && <span className="ka-stat__icon" aria-hidden="true"><Icon name={icon} /></span>}
      </div>
      <strong className="ka-stat__value">{value}</strong>
      {(delta || hint) && (
        <span className="ka-stat__foot">
          {delta && <span className={`ka-stat__delta is-${deltaTone}`}>{delta}</span>}
          {hint && <span className="ka-stat__hint">{hint}</span>}
        </span>
      )}
    </>
  );
  return href ? <Link href={href} className="ka-stat is-link">{body}</Link> : <div className="ka-stat">{body}</div>;
}

/* ---------- Empty state ---------- */
export function EmptyState({ icon = "spark", title, description, action }: { icon?: IconName; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="ka-empty-state">
      <span className="ka-empty-state__icon" aria-hidden="true"><Icon name={icon} /></span>
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}

/* ---------- Avatar ---------- */
export function Avatar({ initials, tone = "primary", size = "md", label }: { initials: string; tone?: "primary" | "danger" | "neutral" | "accent"; size?: "sm" | "md" | "lg"; label?: string }) {
  return (
    <span className={cx("ka-avatar2", `ka-avatar2--${tone}`, `ka-avatar2--${size}`)} aria-label={label} aria-hidden={label ? undefined : true} role={label ? "img" : undefined}>
      {initials}
    </span>
  );
}

/* ---------- Skeleton ---------- */
export function Skeleton({ lines = 3, label = "Loading" }: { lines?: number; label?: string }) {
  return (
    <div className="ka-skeleton" role="status" aria-label={label}>
      {Array.from({ length: lines }, (_, index) => <span key={index} style={{ width: `${92 - index * 14}%` }} />)}
    </div>
  );
}

/* ---------- Tabs (WAI-ARIA tabs pattern, arrow-key navigation) ---------- */
export type TabItem<T extends string> = { id: T; label: string; count?: number; icon?: IconName };

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  idPrefix,
  variant = "underline",
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  idPrefix: string;
  variant?: "underline" | "pill";
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const keys: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };
    let next: number | null = null;
    if (event.key in keys) next = (index + keys[event.key] + items.length) % items.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = items.length - 1;
    if (next === null) return;
    event.preventDefault();
    onChange(items[next].id);
    refs.current[next]?.focus();
  };

  return (
    <div className={cx("ka-tabs2", `ka-tabs2--${variant}`)} role="tablist" aria-label={label}>
      {items.map((item, index) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            ref={(element) => { refs.current[index] = element; }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${item.id}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {item.icon && <Icon name={item.icon} />}
            {item.label}
            {item.count !== undefined && <span className="ka-tabs2__count">{item.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ idPrefix, active, children }: { idPrefix: string; active: string; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`${idPrefix}-panel`} aria-labelledby={`${idPrefix}-tab-${active}`} tabIndex={0} className="ka-tabpanel">
      {children}
    </div>
  );
}

/* ---------- Segmented control (single choice, e.g. Day/Week/Month) ---------- */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: T[]; value: T; onChange: (value: T) => void; label: string }) {
  return (
    <div className="ka-seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>
          {option}
        </button>
      ))}
    </div>
  );
}

/* ---------- Progress bar ---------- */
export function Progress({ value, max = 100, label, tone = "primary" }: { value: number; max?: number; label: string; tone?: "primary" | "success" | "warning" }) {
  return (
    <span className={`ka-progress ka-progress--${tone}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <span style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
    </span>
  );
}

/* ---------- Dialog (native <dialog>: focus trap, Escape and backdrop for free) ---------- */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={cx("ka-dialog", "ka-modal", size === "lg" && "ka-modal--lg")}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="ka-modal__inner">
        <header className="ka-modal__head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button type="button" className="ka-icon-btn ka-icon-btn--sm" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        {children && <div className="ka-modal__body">{children}</div>}
        {footer && <footer className="ka-modal__foot">{footer}</footer>}
      </div>
    </dialog>
  );
}

/* ---------- Toast (one polite live region shared by the app) ---------- */
let toastState: { id: number; message: string } | null = null;
const toastListeners = new Set<() => void>();
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function toast(message: string) {
  toastState = { id: (toastState?.id ?? 0) + 1, message };
  toastListeners.forEach((listener) => listener());
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastState = null;
    toastListeners.forEach((listener) => listener());
  }, 3200);
}

const subscribeToast = (listener: () => void) => {
  toastListeners.add(listener);
  return () => toastListeners.delete(listener);
};

export function Toaster() {
  const current = useSyncExternalStore(subscribeToast, () => toastState, () => null);
  return (
    <div className="ka-toaster" role="status" aria-live="polite">
      {current && (
        <div className="ka-toast" key={current.id}>
          <Icon name="check" />
          <span>{current.message}</span>
        </div>
      )}
    </div>
  );
}

/* ---------- Field ---------- */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="ka-field">
      <span>{label}</span>
      {children}
      {hint && <small className="ka-field__hint">{hint}</small>}
    </label>
  );
}
