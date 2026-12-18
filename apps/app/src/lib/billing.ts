import {
  billingSettingsSchema,
  collectionsReportSchema,
  gstSummaryReportSchema,
  outstandingReportSchema,
  invoiceDetailSchema,
  invoiceListResponseSchema,
  unbilledSessionsResponseSchema,
  type InvoiceListQuery,
  type InvoiceStatus,
  type PaymentMethod,
} from "@kashcare/shared";
import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/lib/services";

/** ₹1,500.00 — Indian digit grouping, always two decimals. */
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });
export const formatMoney = (paise: number) => rupees.format(paise / 100);

/** "1500", "1,500.5" or "₹1,500.50" to paise; null if it isn't an amount. */
export function parseRupees(value: string): number | null {
  const cleaned = value.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ""] = cleaned.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** Paise as an editable rupee amount: 150000 → "1500", 150050 → "1500.50". */
export const paiseToInput = (paise: number) => (paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));

/** GST state codes in use (the legacy codes 25 and 28 are left out). */
export const GST_STATES: { code: string; name: string }[] = [
  ["01", "Jammu and Kashmir"],
  ["02", "Himachal Pradesh"],
  ["03", "Punjab"],
  ["04", "Chandigarh"],
  ["05", "Uttarakhand"],
  ["06", "Haryana"],
  ["07", "Delhi"],
  ["08", "Rajasthan"],
  ["09", "Uttar Pradesh"],
  ["10", "Bihar"],
  ["11", "Sikkim"],
  ["12", "Arunachal Pradesh"],
  ["13", "Nagaland"],
  ["14", "Manipur"],
  ["15", "Mizoram"],
  ["16", "Tripura"],
  ["17", "Meghalaya"],
  ["18", "Assam"],
  ["19", "West Bengal"],
  ["20", "Jharkhand"],
  ["21", "Odisha"],
  ["22", "Chhattisgarh"],
  ["23", "Madhya Pradesh"],
  ["24", "Gujarat"],
  ["26", "Dadra and Nagar Haveli and Daman and Diu"],
  ["27", "Maharashtra"],
  ["29", "Karnataka"],
  ["30", "Goa"],
  ["31", "Lakshadweep"],
  ["32", "Kerala"],
  ["33", "Tamil Nadu"],
  ["34", "Puducherry"],
  ["35", "Andaman and Nicobar Islands"],
  ["36", "Telangana"],
  ["37", "Andhra Pradesh"],
  ["38", "Ladakh"],
].map(([code, name]) => ({ code, name }));

export const stateName = (code: string | null) => GST_STATES.find((state) => state.code === code)?.name ?? code ?? "—";

export const INVOICE_STATUS: Record<InvoiceStatus, { label: string; tone: "neutral" | "primary" | "warning" | "success" | "danger" }> = {
  draft: { label: "Draft", tone: "neutral" },
  issued: { label: "Unpaid", tone: "primary" },
  partially_paid: { label: "Part paid", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  waived: { label: "Waived", tone: "neutral" },
  void: { label: "Void", tone: "neutral" },
};

export const PAYMENT_METHODS: Record<PaymentMethod, string> = {
  upi: "UPI",
  cash: "Cash",
  card: "Card",
  bank_transfer: "Bank transfer",
};

export const billingKeys = {
  all: (practiceId: string) => ["billing", practiceId] as const,
  settings: (practiceId: string) => ["billing", practiceId, "settings"] as const,
  list: (practiceId: string, query: InvoiceListQuery) => ["billing", practiceId, "invoices", query] as const,
  invoice: (practiceId: string, invoiceId: string) => ["billing", practiceId, "invoice", invoiceId] as const,
  unbilled: (practiceId: string, clientId: string) => ["billing", practiceId, "unbilled", clientId] as const,
  report: (practiceId: string, name: string, from?: string, to?: string) => ["billing", practiceId, "report", name, from, to] as const,
};

/** The address a client pays from. The secret is in the #fragment, which browsers never send to a server. */
export const payLinkAddress = (token: string) => `${window.location.origin}/pay#${token}`;

export function useCollections(practiceId: string, from: string, to: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: billingKeys.report(practiceId, "collections", from, to),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/billing-reports/collections`, collectionsReportSchema, { signal, query: { from, to } }),
    enabled: enabled && from !== "" && to !== "" && from <= to,
  });
}

export function useOutstanding(practiceId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: billingKeys.report(practiceId, "outstanding"),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/billing-reports/outstanding`, outstandingReportSchema, { signal }),
    enabled,
  });
}

export function useGstSummary(practiceId: string, from: string, to: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: billingKeys.report(practiceId, "gst", from, to),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/billing-reports/gst-summary`, gstSummaryReportSchema, { signal, query: { from, to } }),
    enabled: enabled && from !== "" && to !== "" && from <= to,
  });
}

/** The Indian financial year (April to March) a date falls in, as its first and last days. */
export function financialYear(day: string): { from: string; to: string; label: string } {
  const [y, m] = day.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return { from: `${start}-04-01`, to: `${start + 1}-03-31`, label: `${start}-${String((start + 1) % 100).padStart(2, "0")}` };
}

export function useBillingSettings(practiceId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: billingKeys.settings(practiceId),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/billing-settings`, billingSettingsSchema, { signal }),
    enabled,
  });
}

export function useInvoices(practiceId: string, query: InvoiceListQuery, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: billingKeys.list(practiceId, query),
    queryFn: ({ signal }) =>
      api.get(`v1/practices/${practiceId}/invoices`, invoiceListResponseSchema, { signal, query: { status: query.status, clientId: query.clientId } }),
    enabled,
  });
}

export function useInvoice(practiceId: string, invoiceId: string) {
  const api = useApi();
  return useQuery({
    queryKey: billingKeys.invoice(practiceId, invoiceId),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/invoices/${invoiceId}`, invoiceDetailSchema, { signal }),
  });
}

export function useUnbilledSessions(practiceId: string, clientId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: billingKeys.unbilled(practiceId, clientId),
    queryFn: ({ signal }) => api.get(`v1/practices/${practiceId}/clients/${clientId}/unbilled-sessions`, unbilledSessionsResponseSchema, { signal }),
    enabled: enabled && clientId !== "",
  });
}

/** Today in India time, as YYYY-MM-DD. */
export const todayInIndia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
