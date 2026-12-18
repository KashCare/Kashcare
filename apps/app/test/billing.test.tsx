import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ApiRequestError } from "@/lib/api";
import { formatMoney, paiseToInput, parseRupees } from "@/lib/billing";
import {
  BILLING_SETTINGS,
  CLIENT_ID,
  CLINIC,
  DRAFT,
  fakeApi,
  fakeAuth,
  INVOICE_ID,
  ISSUED,
  meWith,
  paths,
  PAYMENT_ID,
  SESSION,
  SESSION_ID,
} from "./fakes";
import { renderApp } from "./render";

const practice = `/p/${CLINIC.practiceId}`;
const DESK = { ...CLINIC, roles: ["front_desk" as const] };
const OWNER = { ...CLINIC, roles: ["owner" as const, "clinician" as const] };
const asDesk = (answers: Parameters<typeof fakeApi>[0] = {}) => fakeApi({ "v1/me": [meWith(DESK)], ...answers });
const invoicePath = `${paths.invoices}/${INVOICE_ID}`;

describe("money", () => {
  it("reads rupee amounts as paise and shows them the Indian way", () => {
    expect(parseRupees("1500")).toBe(150000);
    expect(parseRupees("₹1,500.5")).toBe(150050);
    expect(parseRupees("1500.505")).toBeNull();
    expect(parseRupees("-5")).toBeNull();
    expect(parseRupees("")).toBeNull();
    expect(paiseToInput(150050)).toBe("1500.50");
    expect(formatMoney(12345600)).toBe("₹1,23,456.00");
  });
});

describe("billing navigation and list", () => {
  it("shows Billing to front desk but not to clinicians", async () => {
    renderApp({ path: `${practice}/clients`, auth: fakeAuth(SESSION), api: asDesk() });
    expect(await screen.findAllByRole("link", { name: "Billing" })).not.toHaveLength(0);
  });

  it("hides Billing from clinicians and explains on the page", async () => {
    renderApp({ path: `${practice}/billing`, auth: fakeAuth(SESSION) });
    expect(await screen.findByText(/Billing is for owners, clinic admins and front desk/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Billing" })).not.toBeInTheDocument();
  });

  it("lists unpaid invoices with what is still owed, and filters", async () => {
    const api = asDesk();
    renderApp({ path: `${practice}/billing`, auth: fakeAuth(SESSION), api });
    const row = await screen.findByRole("link", { name: /Fictional Meera/ });
    expect(row).toHaveAttribute("href", `${practice}/billing/invoices/${INVOICE_ID}`);
    expect(within(row).getByText("₹2,000.00")).toBeInTheDocument();
    expect(within(row).getByText("₹1,500.00 to pay")).toBeInTheDocument();
    expect(within(row).getByText("Part paid")).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith(paths.invoices, expect.anything(), expect.objectContaining({ query: { status: "open", clientId: undefined } }));
    await userEvent.setup().click(screen.getByRole("button", { name: "Overdue" }));
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith(paths.invoices, expect.anything(), expect.objectContaining({ query: { status: "overdue", clientId: undefined } }))
    );
  });
});

describe("making an invoice", () => {
  it("starts from the client's unbilled sessions, checks lines, and saves a draft", async () => {
    const api = asDesk({ [`POST ${paths.invoices}`]: [{ id: INVOICE_ID }], [invoicePath]: [DRAFT] });
    renderApp({ path: `${practice}/billing/new?clientId=${CLIENT_ID}`, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    const first = await screen.findByLabelText("Line 1 (session)");
    expect(first).toHaveValue("Individual session, 10 Dec 2026");
    expect(screen.getAllByLabelText("Amount (₹)")[0]).toHaveValue("2000");

    await user.click(screen.getByRole("button", { name: "Add a line" }));
    await user.type(screen.getByLabelText("Line 2"), "Fictional worksheet pack");
    await user.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("Enter an amount in rupees, like 1500.")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    await user.type(screen.getAllByLabelText("Amount (₹)")[1], "500");
    await user.click(screen.getAllByLabelText(/Waive this line/)[0]);
    await user.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        paths.invoices,
        {
          clientId: CLIENT_ID,
          dueOn: null,
          notes: null,
          lines: [
            { sessionId: SESSION_ID, description: "Individual session, 10 Dec 2026", amountPaise: 200000, waived: true },
            { sessionId: null, description: "Fictional worksheet pack", amountPaise: 50000, waived: false },
          ],
        },
        expect.anything()
      )
    );
    expect(await screen.findByText(/This is a draft/)).toBeInTheDocument();
  });

  it("isn't offered to clinicians", async () => {
    renderApp({ path: `${practice}/billing/new`, auth: fakeAuth(SESSION) });
    expect(await screen.findByText(/Invoices are made by owners, clinic admins and front desk/)).toBeInTheDocument();
  });
});

describe("an invoice", () => {
  it("issues a draft with the chosen date", async () => {
    const api = asDesk({ [invoicePath]: [DRAFT, ISSUED], [`POST ${invoicePath}/issue`]: [{ number: "INV/26-27/00001" }] });
    renderApp({ path: `${practice}/billing/invoices/${INVOICE_ID}`, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Issue" }));
    const dialog = await screen.findByRole("dialog", { name: "Issue this invoice?" });
    expect(within(dialog).getByText(/can't be changed afterwards/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Issue invoice" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.post).toHaveBeenCalledWith(`${invoicePath}/issue`, { issuedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }, expect.anything());
    expect(await screen.findByRole("heading", { name: "Invoice" })).toBeInTheDocument();
    expect(screen.getByText("INV/26-27/00001")).toBeInTheDocument();
  });

  it("shows totals, payments and the balance, ready to print", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    renderApp({ path: `${practice}/billing/invoices/${INVOICE_ID}`, auth: fakeAuth(SESSION), api: asDesk() });
    expect(await screen.findByText("Fictional Meera (KC-0001)")).toBeInTheDocument();
    expect(screen.getByText("To pay").nextElementSibling).toHaveTextContent("₹1,500.00");
    expect(screen.getByText(/₹500.00 · UPI · FICTIONAL-UTR/)).toBeInTheDocument();
    expect(screen.getByText(/No GST charged/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Print or save as PDF" }));
    expect(print).toHaveBeenCalledOnce();
  });

  it("records a payment, refusing more than is owed", async () => {
    const api = asDesk({ [`POST ${invoicePath}/payments`]: [{ id: PAYMENT_ID }] });
    renderApp({ path: `${practice}/billing/invoices/${INVOICE_ID}`, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Record a payment" }));
    const dialog = await screen.findByRole("dialog");
    const amount = within(dialog).getByLabelText("Amount (₹)");
    expect(amount).toHaveValue("1500");
    await user.clear(amount);
    await user.type(amount, "1600");
    await user.click(within(dialog).getByRole("button", { name: "Record payment" }));
    expect(await within(dialog).findByText("That's more than the ₹1,500.00 still owed.")).toBeInTheDocument();
    await user.clear(amount);
    await user.type(amount, "1000");
    await user.click(within(dialog).getByRole("button", { name: "Record payment" }));
    expect(await within(dialog).findByText("Choose how it was paid.")).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText("Paid by"), "cash");
    await user.click(within(dialog).getByRole("button", { name: "Record payment" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.post).toHaveBeenCalledWith(
      `${invoicePath}/payments`,
      { amountPaise: 100000, method: "cash", receivedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), reference: null },
      expect.anything()
    );
  });

  it("voids only with a reason, and passes on the database's refusal", async () => {
    const refusal = new ApiRequestError(422, "invoice_has_payments", "Reverse the payments on this invoice before voiding it.");
    const api = asDesk({ [`POST ${invoicePath}/void`]: [refusal] });
    renderApp({ path: `${practice}/billing/invoices/${INVOICE_ID}`, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Void" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Refund it \(or reverse a payment recorded in error\) first/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Void invoice" }));
    expect(await within(dialog).findByText("Give a short reason.")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText("Reason"), "Wrong fee");
    await user.click(within(dialog).getByRole("button", { name: "Void invoice" }));
    expect(await within(dialog).findByText("Reverse the payments on this invoice before voiding it.")).toBeInTheDocument();
  });

  it("is read-only for clinicians", async () => {
    renderApp({ path: `${practice}/billing/invoices/${INVOICE_ID}`, auth: fakeAuth(SESSION) });
    expect(await screen.findByText("Fictional Meera (KC-0001)")).toBeInTheDocument();
    for (const name of ["Record a payment", "Void", "Reverse"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  });
});

describe("billing settings", () => {
  it("are read-only for front desk", async () => {
    renderApp({ path: `${practice}/billing/settings`, auth: fakeAuth(SESSION), api: asDesk() });
    expect(await screen.findByRole("heading", { name: "Billing details" })).toBeInTheDocument();
    expect(await screen.findByText("Not charged")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save settings" })).not.toBeInTheDocument();
  });

  it("need the full details before GST can be turned on, then save", async () => {
    const saved = { ...BILLING_SETTINGS, gstEnabled: true, gstin: "29ABCDE1234F1Z5", sacCode: "999312" };
    const api = fakeApi({ "v1/me": [meWith(OWNER)], [`PUT ${paths.billingSettings}`]: [saved] });
    renderApp({ path: `${practice}/billing/settings`, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByLabelText(/Charge GST at 18%/));
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findAllByText("Needed to charge GST.")).toHaveLength(2);
    expect(api.put).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("GSTIN"), "27abcde1234f1z5");
    await user.type(screen.getByLabelText("SAC code"), "999312");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("The first two digits must match the state.")).toBeInTheDocument();

    await user.clear(screen.getByLabelText("GSTIN"));
    await user.type(screen.getByLabelText("GSTIN"), "29abcde1234f1z5");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(
        paths.billingSettings,
        expect.objectContaining({ gstEnabled: true, gstin: "29ABCDE1234F1Z5", sacCode: "999312", stateCode: "29", defaultFeePaise: 150000, invoiceDueDays: 7 }),
        expect.anything()
      )
    );
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });
});

describe("client page", () => {
  it("shows the client's invoices; only billing roles can start one", async () => {
    renderApp({ path: `${practice}/clients/${CLIENT_ID}`, auth: fakeAuth(SESSION) });
    expect(await screen.findByRole("link", { name: /INV\/26-27\/00001/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "New invoice" })).not.toBeInTheDocument();
  });

  it("offers front desk a new invoice for this client", async () => {
    renderApp({ path: `${practice}/clients/${CLIENT_ID}`, auth: fakeAuth(SESSION), api: asDesk() });
    expect(await screen.findByRole("link", { name: "New invoice" })).toHaveAttribute("href", `${practice}/billing/new?clientId=${CLIENT_ID}`);
  });
});
