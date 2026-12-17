import { allows, billingSettingsSchema, type BillingSettings } from "@kashcare/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { Link } from "react-router";
import { z } from "zod";

import { LoadError } from "@/components/load-error";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ApiRequestError } from "@/lib/api";
import { GST_STATES, billingKeys, formatMoney, paiseToInput, parseRupees, stateName, useBillingSettings } from "@/lib/billing";
import { usePractice } from "@/lib/me";
import { useApi } from "@/lib/services";

const formSchema = z
  .object({
    legalName: z.string().trim().max(120, "Keep it to 120 characters."),
    billingAddress: z.string().trim().max(300, "Keep it to 300 characters."),
    stateCode: z.string(),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^([0-9]{2}[A-Z0-9]{13})?$/, "A GSTIN has 15 characters and starts with the state's two digits."),
    sacCode: z.string().trim().regex(/^([0-9]{4,8})?$/, "Enter a 4 to 8 digit SAC code."),
    gstEnabled: z.boolean(),
    invoiceDueDays: z.coerce.number<string>().int("Whole days only.").min(0, "0 to 90 days.").max(90, "0 to 90 days."),
    defaultFee: z.string().refine((value) => value.trim() === "" || (parseRupees(value) ?? Infinity) <= 10_000_000, "Enter an amount up to ₹1,00,000."),
  })
  .superRefine((values, ctx) => {
    if (values.legalName && values.legalName.length < 2) ctx.addIssue({ code: "custom", path: ["legalName"], message: "At least 2 characters." });
    if (values.gstin && values.stateCode && values.gstin.slice(0, 2) !== values.stateCode) {
      ctx.addIssue({ code: "custom", path: ["gstin"], message: "The first two digits must match the state." });
    }
    if (values.gstEnabled) {
      for (const field of ["legalName", "billingAddress", "stateCode", "gstin", "sacCode"] as const) {
        if (!values[field]) ctx.addIssue({ code: "custom", path: [field], message: "Needed to charge GST." });
      }
    }
  });
type FormInput = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;

const toForm = (settings: BillingSettings): FormInput => ({
  legalName: settings.legalName ?? "",
  billingAddress: settings.billingAddress ?? "",
  stateCode: settings.stateCode ?? "",
  gstin: settings.gstin ?? "",
  sacCode: settings.sacCode ?? "",
  gstEnabled: settings.gstEnabled,
  invoiceDueDays: String(settings.invoiceDueDays),
  defaultFee: settings.defaultFeePaise === 0 ? "" : paiseToInput(settings.defaultFeePaise),
});

/** The details printed on invoices, GST, and billing defaults. Owners and clinic admins change them. */
export function BillingSettingsPage() {
  const practice = usePractice();
  const readable = allows(practice.roles, "billing", "read", "all");
  const editable = allows(practice.roles, "practice", "update", "all");
  const settings = useBillingSettings(practice.practiceId, readable);
  const back = (
    <Link to={`/p/${practice.practiceId}/billing`} className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline">
      <ArrowLeft aria-hidden="true" className="size-4" /> Billing
    </Link>
  );

  if (!readable) {
    return (
      <Card>
        <h1 className="text-[26px] font-semibold text-foreground">Billing settings</h1>
        <p className="mt-1.5 text-[15px] text-foreground-2">Billing settings are for owners, clinic admins and front desk.</p>
      </Card>
    );
  }
  return (
    <div className="grid gap-5">
      <title>{`Billing settings · ${practice.practiceName} | KashCare`}</title>
      {back}
      <div>
        <h1 className="text-[26px] font-semibold text-foreground">{editable ? "Billing settings" : "Billing details"}</h1>
        <p className="mt-1 max-w-2xl text-[15px] text-foreground-2">What invoices show about the practice, whether GST is charged, and the defaults for new invoices.</p>
      </div>
      {settings.isPending ? (
        <div className="h-96 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading billing settings" />
      ) : settings.isError ? (
        <LoadError error={settings.error} what="billing settings" onRetry={() => void settings.refetch()} />
      ) : editable ? (
        <SettingsForm settings={settings.data} />
      ) : (
        <SettingsSummary settings={settings.data} />
      )}
    </div>
  );
}

function SettingsSummary({ settings }: { settings: BillingSettings }) {
  const rows: [string, string][] = [
    ["Legal name", settings.legalName ?? settings.practiceName],
    ["Address", settings.billingAddress ?? "Not set"],
    ["State", settings.stateCode ? stateName(settings.stateCode) : "Not set"],
    ["GST", settings.gstEnabled ? `Charged at 18% · GSTIN ${settings.gstin} · SAC ${settings.sacCode}` : "Not charged"],
    ["Invoices due", `${settings.invoiceDueDays} days after issue`],
    ["Default session fee", settings.defaultFeePaise ? formatMoney(settings.defaultFeePaise) : "Not set"],
  ];
  return (
    <Card>
      <dl className="grid gap-x-6 gap-y-2 text-[15px] sm:grid-cols-[12rem_1fr]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="whitespace-pre-line text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-sm text-muted">Owners and clinic admins can change these.</p>
    </Card>
  );
}

function SettingsForm({ settings }: { settings: BillingSettings }) {
  const practice = usePractice();
  const api = useApi();
  const queryClient = useQueryClient();
  const form = useForm<FormInput, unknown, FormOutput>({ resolver: zodResolver(formSchema), defaultValues: toForm(settings) });
  const save = useMutation({
    mutationFn: (values: FormOutput) =>
      api.put(
        `v1/practices/${practice.practiceId}/billing-settings`,
        {
          legalName: values.legalName || null,
          billingAddress: values.billingAddress || null,
          gstin: values.gstin || null,
          stateCode: values.stateCode || null,
          sacCode: values.sacCode || null,
          gstEnabled: values.gstEnabled,
          invoiceDueDays: values.invoiceDueDays,
          defaultFeePaise: values.defaultFee.trim() ? (parseRupees(values.defaultFee) ?? 0) : 0,
        },
        billingSettingsSchema
      ),
    onSuccess: async (saved) => {
      if (saved) {
        queryClient.setQueryData(billingKeys.settings(practice.practiceId), saved);
        form.reset(toForm(saved));
      }
      // Drafts follow the GST setting, so their totals may have changed.
      await queryClient.invalidateQueries({ queryKey: billingKeys.all(practice.practiceId) });
    },
  });
  const errors = form.formState.errors;
  const gstEnabled = useWatch({ control: form.control, name: "gstEnabled" });
  const field = (name: keyof FormInput) => ({
    id: `billing-${name}`,
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `billing-${name}-error` : undefined,
  });
  const fieldError = (name: keyof FormInput) =>
    errors[name] ? (
      <p id={`billing-${name}-error`} className="text-sm text-danger">
        {errors[name]?.message}
      </p>
    ) : null;

  return (
    <form noValidate className="grid gap-5" onSubmit={form.handleSubmit((values) => save.mutate(values))}>
      <Card className="grid gap-4">
        <h2 className="text-lg font-semibold text-foreground">On every invoice</h2>
        <div className="grid gap-1.5">
          <Label htmlFor="billing-legalName">Legal name</Label>
          <Input {...field("legalName")} placeholder={settings.practiceName} {...form.register("legalName")} />
          <p className="text-sm text-muted">Left empty, invoices show &ldquo;{settings.practiceName}&rdquo;.</p>
          {fieldError("legalName")}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="billing-billingAddress">Address</Label>
          <textarea
            {...field("billingAddress")}
            rows={3}
            className="w-full rounded-sm border border-border-strong bg-surface px-3.5 py-2.5 text-[15px] text-foreground aria-invalid:border-danger"
            {...form.register("billingAddress")}
          />
          {fieldError("billingAddress")}
        </div>
        <div className="grid gap-1.5 sm:max-w-sm">
          <Label htmlFor="billing-stateCode">State</Label>
          <Select {...field("stateCode")} {...form.register("stateCode")}>
            <option value="">Choose a state</option>
            {GST_STATES.map((state) => (
              <option key={state.code} value={state.code}>
                {state.code} · {state.name}
              </option>
            ))}
          </Select>
          {fieldError("stateCode")}
        </div>
      </Card>

      <Card className="grid gap-4">
        <h2 className="text-lg font-semibold text-foreground">GST</h2>
        <Alert tone="info">
          Whether your services need GST depends on who provides them and how. Check with your accountant before turning this on. KashCare calculates what
          you choose; it doesn&apos;t decide whether GST applies.
        </Alert>
        <label className="flex w-fit items-center gap-2.5 text-[15px] font-semibold text-foreground">
          <input type="checkbox" className="size-5 accent-[var(--kc-primary)]" {...form.register("gstEnabled")} />
          Charge GST at 18% on new invoices
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="billing-gstin">GSTIN{gstEnabled ? "" : " (optional)"}</Label>
            <Input {...field("gstin")} className="uppercase" maxLength={15} {...form.register("gstin")} />
            {fieldError("gstin")}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="billing-sacCode">SAC code{gstEnabled ? "" : " (optional)"}</Label>
            <Input {...field("sacCode")} inputMode="numeric" maxLength={8} {...form.register("sacCode")} />
            {fieldError("sacCode")}
          </div>
        </div>
        <p className="text-sm text-muted">Issued invoices keep the GST they were issued with. Drafts follow this setting.</p>
      </Card>

      <Card className="grid gap-4 sm:grid-cols-2 sm:items-start">
        <h2 className="text-lg font-semibold text-foreground sm:col-span-2">Defaults</h2>
        <div className="grid gap-1.5">
          <Label htmlFor="billing-invoiceDueDays">Invoices due after (days)</Label>
          <Input {...field("invoiceDueDays")} inputMode="numeric" {...form.register("invoiceDueDays")} />
          {fieldError("invoiceDueDays")}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="billing-defaultFee">Default session fee (₹)</Label>
          <Input {...field("defaultFee")} inputMode="decimal" placeholder="Not set" {...form.register("defaultFee")} />
          <p className="text-sm text-muted">Used for sessions booked without their own fee.</p>
          {fieldError("defaultFee")}
        </div>
      </Card>

      {save.isError && <Alert tone="danger">{save.error instanceof ApiRequestError ? save.error.message : "We couldn't save the settings. Try again."}</Alert>}
      {save.isSuccess && !form.formState.isDirty && (
        <p className="flex items-center justify-end gap-1.5 text-sm text-success" role="status">
          <CheckCircle2 aria-hidden="true" className="size-4" /> Saved
        </p>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save settings"}
        </Button>
      </div>
    </form>
  );
}
