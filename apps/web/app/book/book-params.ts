import { bookingText } from "@/app/lib/i18n/booking";

export type BookSearchParams = Promise<Record<string, string | string[] | undefined>>;
export const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
export const SLUG = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;
/** Language from ?lang= (only English exists so far; the hook is here for Hindi and others). */
export const textFor = (params: Record<string, string | string[] | undefined>) => bookingText(first(params.lang));
