import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { ApiRequestError } from "@/lib/api";
import { financialYear } from "@/lib/billing";
import {
  CLINIC,
  COLLECTIONS,
  fakeApi,
  fakeAuth,
  GST_SUMMARY,
  INVOICE_ID,
  ISSUED,
  meWith,
  ONLINE_PAYMENT_ID,
  OUTSTANDING,
  PAID_ONLINE,
  PAY_INVOICE,
  PAY_LINK_ID,
  PAY_TOKEN,
  paths,
  PAYMENT_ID,
  SESSION,
} from "./fakes";
import { renderApp } from "./render";

const practice = `/p/${CLINIC.practiceId}`;
const DESK = { ...CLINIC, roles: ["front_desk" as const] };
const asDesk = (answers: Parameters<typeof fakeApi>[0] = {}) => fakeApi({ "v1/me": [meWith(DESK)], ...answers });
const invoicePath = `${paths.invoices}/${INVOICE_ID}`;
const reports = `v1/practices/${CLINIC.practiceId}/billing-reports`;
const OPEN = "PUBLIC v1/public/payment-links/open";
const CHECKOUT = "PUBLIC v1/public/payment-links/checkout";
const GATEWAY = "PUBLIC v1/public/mock-gateway/pay";
const ORDER = { orderId: `order_${"a".repeat(24)}`, amountPaise: 150000, gateway: "mock" as const };

function openPayLink(hash: string, api = fakeApi()) {
  window.history.replaceState(null, "", `/pay${hash}`);
  return renderApp({ path: "/pay", auth: fakeAuth(null), api });
}
afterEach(() => window.history.replaceState(null, "", "/"));

describe("payment links on an invoice", () => {
  it("makes a link, shows it once to copy, and says no real money moves yet", async () => {
    const created = { id: PAY_LINK_ID, token: PAY_TOKEN, expiresAt: "2026-12-24T05:30:00Z" };
    const api = asDesk({ [`POST ${invoicePath}/payment-link`]: [created] });
    renderApp({ path: `${practice}/billing/invoices/${INVOICE_ID}`, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Payment link" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/pays the ₹1,500.00 owed by UPI or card/)).toBeInTheDocument();
    expect(within(dialog).getByText(/No real money moves/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Make a link" }));
    const address = await within(dialog).findByLabelText("Link");
    expect(address).toHaveValue(`${window.location.origin}/pay#${PAY_TOKEN}`);
    expect(within(dialog).getByText(/You won't see this link again/)).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith(`${invoicePath}/payment-link`, {}, expect.anything());
  });

  it("offers to cancel the link that works now, or replace it", async () => {
    const withLink = { ...ISSUED, paymentLink: { id: PAY_LINK_ID, createdAt: "2026-12-17T05:30:00Z", expiresAt: "2026-12-24T05:30:00Z" } };
    const api = asDesk({ [invoicePath]: [withLink], [`POST ${invoicePath}/payment-link/${PAY_LINK_ID}/cancel`]: [undefined] });
    renderApp({ path: `${practice}/billing/invoices/${INVOICE_ID}`, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Payment link" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/can't be shown again/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Make a new link" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel the link" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`${invoicePath}/payment-link/${PAY_LINK_ID}/cancel`, {}));
  });

  it("isn't offered to clinicians", async () => {
    renderApp({ path: `${practice}/billing/invoices/${INVOICE_ID}`, auth: fakeAuth(SESSION) });
    expect(await screen.findByText("Fictional Meera (KC-0001)")).toBeInTheDocument();
    for (const name of ["Payment link", "Refund"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  });
});

describe("refunds", () => {
  it("of a hand-recorded payment ask how the money went back, check the amount, and need a reason", async () => {
    const api = asDesk({ [`POST ${invoicePath}/payments/${PAYMENT_ID}/refunds`]: [{ id: PAYMENT_ID, status: "succeeded" }] });
    renderApp({ path: `${practice}/billing/invoices/${INVOICE_ID}`, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Refund" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Up to ₹500.00 can be refunded/)).toBeInTheDocument();
    const amount = within(dialog).getByLabelText("Amount (₹)");
    expect(amount).toHaveValue("500");
    await user.clear(amount);
    await user.type(amount, "600");
    await user.click(within(dialog).getByRole("button", { name: "Refund" }));
    expect(await within(dialog).findByText("At most ₹500.00 can be refunded from this payment.")).toBeInTheDocument();
    await user.clear(amount);
    await user.type(amount, "200");
    await user.click(within(dialog).getByRole("button", { name: "Refund" }));
    expect(await within(dialog).findByText("Give a short reason.")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    await user.selectOptions(within(dialog).getByLabelText("Given back by"), "cash");
    await user.type(within(dialog).getByLabelText("Reason"), "Fee reduced");
    await user.click(within(dialog).getByRole("button", { name: "Refund" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        `${invoicePath}/payments/${PAYMENT_ID}/refunds`,
        { amountPaise: 20000, reason: "Fee reduced", method: "cash" },
        expect.anything()
      )
    );
  });

  it("of an online payment go back through the gateway, and are listed under the payment", async () => {
    const refusal = new ApiRequestError(422, "refund_exceeds_payment", "That's more than is left to refund on this payment.");
    const api = asDesk({ [invoicePath]: [PAID_ONLINE], [`POST ${invoicePath}/payments/${ONLINE_PAYMENT_ID}/refunds`]: [refusal] });
    renderApp({ path: `${practice}/billing/invoices/${INVOICE_ID}`, auth: fakeAuth(SESSION), api });
    expect(await screen.findByText(/₹2,000.00 · Card · paid online · pay_fictional0001/)).toBeInTheDocument();
    const refunds = screen.getByRole("list", { name: "Refunds of the ₹2,000.00 payment" });
    expect(within(refunds).getByText(/Fictional goodwill refund/)).toBeInTheDocument();
    // Online payments are refunded, never reversed.
    expect(screen.queryByRole("button", { name: "Reverse" })).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Refund" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/goes back to the client's Card through the gateway/)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Given back by")).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Reason"), "Cancelled session");
    await user.click(within(dialog).getByRole("button", { name: "Refund" }));
    expect(await within(dialog).findByText("That's more than is left to refund on this payment.")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith(
      `${invoicePath}/payments/${ONLINE_PAYMENT_ID}/refunds`,
      { amountPaise: 150000, reason: "Cancelled session", method: null },
      expect.anything()
    );
  });

  it("show when an invoice has been overpaid", async () => {
    const overpaid = { ...PAID_ONLINE, status: "paid" as const, paidPaise: 250000 };
    renderApp({ path: `${practice}/billing/invoices/${INVOICE_ID}`, auth: fakeAuth(SESSION), api: asDesk({ [invoicePath]: [overpaid] }) });
    expect(await screen.findByText(/₹500.00 more than the total has been paid/)).toBeInTheDocument();
    expect(screen.getByText("Overpaid")).toBeInTheDocument();
  });
});

describe("paying from a link", () => {
  it("removes the secret from the address bar and shows the invoice without the client's name", async () => {
    const api = fakeApi({ [OPEN]: [PAY_INVOICE] });
    openPayLink(`#${PAY_TOKEN}`, api);
    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(await screen.findByRole("heading", { name: "Pay Fictional Valley Clinic" })).toBeInTheDocument();
    expect(api.postPublic).toHaveBeenCalledWith("v1/public/payment-links/open", { token: PAY_TOKEN }, expect.anything());
    expect(screen.getByText("INV/26-27/00001")).toBeInTheDocument();
    expect(screen.getByText("Already paid")).toBeInTheDocument();
    expect(screen.queryByText(/Fictional Meera/)).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });

  it("pays through the clearly labelled test gateway, then shows it paid", async () => {
    const api = fakeApi({
      [OPEN]: [PAY_INVOICE, { ...PAY_INVOICE, paidPaise: 200000, balancePaise: 0 }],
      [CHECKOUT]: [ORDER],
      [GATEWAY]: [{ status: "captured" }],
    });
    openPayLink(`#${PAY_TOKEN}`, api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("radio", { name: /Debit or credit card/ }));
    await user.click(screen.getByRole("button", { name: "Continue to pay ₹1,500.00" }));
    expect(api.postPublic).toHaveBeenCalledWith("v1/public/payment-links/checkout", { token: PAY_TOKEN, method: "card" }, expect.anything());
    const gateway = await screen.findByRole("region", { name: "Test payment gateway" });
    expect(within(gateway).getByText(/no money moves, and nothing is charged/)).toBeInTheDocument();
    await user.click(within(gateway).getByRole("button", { name: "Pay ₹1,500.00 (test)" }));
    expect(api.postPublic).toHaveBeenCalledWith("v1/public/mock-gateway/pay", { orderId: ORDER.orderId, outcome: "success" }, expect.anything());
    expect(await screen.findByRole("heading", { name: "Paid. Thank you" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Continue to pay/ })).not.toBeInTheDocument();
  });

  it("says when a payment fails and lets the client try again", async () => {
    const api = fakeApi({ [OPEN]: [PAY_INVOICE], [CHECKOUT]: [ORDER], [GATEWAY]: [{ status: "failed" }] });
    openPayLink(`#${PAY_TOKEN}`, api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Continue to pay ₹1,500.00" }));
    await user.click(await screen.findByRole("button", { name: "Make it fail (test)" }));
    expect(await screen.findByText(/didn't go through, and no money was taken/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue to pay ₹1,500.00" })).toBeInTheDocument();
  });

  it("gives one answer for a link that can't be used, and asks for the link again without one", async () => {
    openPayLink(`#${PAY_TOKEN}`, fakeApi({ [OPEN]: [new ApiRequestError(404, "link_unavailable", "x")] }));
    expect(await screen.findByRole("heading", { name: "This link can't be used" })).toBeInTheDocument();
    expect(screen.getByText(/Ask the practice for a new one/)).toBeInTheDocument();
  });

  it("asks for the link again when it has no secret", async () => {
    const api = fakeApi();
    openPayLink("", api);
    expect(await screen.findByRole("heading", { name: "Open the link again" })).toBeInTheDocument();
    expect(api.postPublic).not.toHaveBeenCalled();
  });

  it("says so when online payment is off", async () => {
    openPayLink(`#${PAY_TOKEN}`, fakeApi({ [OPEN]: [{ ...PAY_INVOICE, onlinePayments: false }] }));
    expect(await screen.findByText(/Online payment isn't available right now/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Continue to pay/ })).not.toBeInTheDocument();
  });
});

describe("billing reports", () => {
  it("collections: totals, by method and by day", async () => {
    const api = asDesk({ [`${reports}/collections`]: [COLLECTIONS] });
    renderApp({ path: `${practice}/billing/reports`, auth: fakeAuth(SESSION), api });
    expect(await screen.findByRole("heading", { name: "Billing reports" })).toBeInTheDocument();
    const byMethod = await screen.findByRole("table", { name: "By method" });
    const card = within(byMethod).getByRole("row", { name: /Card/ });
    expect(within(card).getAllByRole("cell").map((c) => c.textContent)).toEqual(["1", "₹2,000.00", "₹500.00", "₹1,500.00"]);
    expect(screen.getByText("Net", { selector: "p" }).nextSibling).toHaveTextContent("₹2,000.00");
    const byDay = screen.getByRole("table", { name: "By day" });
    expect(within(byDay).getByRole("row", { name: /^Total/ })).toHaveTextContent("₹2,500.00₹500.00₹2,000.00");
    expect(api.get).toHaveBeenCalledWith(`${reports}/collections`, expect.anything(), expect.objectContaining({ query: expect.objectContaining({ from: expect.stringMatching(/-01$/) }) }));
  });

  it("outstanding: owed by age, most overdue first", async () => {
    const api = asDesk({ [`${reports}/outstanding`]: [OUTSTANDING] });
    renderApp({ path: `${practice}/billing/reports?report=outstanding`, auth: fakeAuth(SESSION), api });
    const ages = await screen.findByRole("table", { name: "By age" });
    expect(within(ages).getByRole("row", { name: /Not yet due/ })).toHaveTextContent("1₹1,500.00");
    expect(within(ages).getByRole("row", { name: /61 to 90 days late/ })).toHaveTextContent("1₹1,200.00");
    const list = screen.getByRole("table", { name: /Invoices with something owing/ });
    const links = within(list).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["INV/26-27/00002", "INV/26-27/00001"]);
  });

  it("GST summary: by month in the financial year, with totals", async () => {
    const api = asDesk({ [`${reports}/gst-summary`]: [GST_SUMMARY] });
    renderApp({ path: `${practice}/billing/reports?report=gst`, auth: fakeAuth(SESSION), api });
    const table = await screen.findByRole("table", { name: /Financial year/ });
    expect(within(table).getByRole("row", { name: /November 2026/ })).toHaveTextContent("3₹4,500.00₹405.00₹405.00₹0.00₹5,310.00");
    expect(within(table).getByRole("row", { name: /^Total/ })).toHaveTextContent("5₹7,500.00₹405.00₹405.00₹540.00₹8,850.00");
    expect(screen.getByText(/not a GST return/)).toBeInTheDocument();
  });

  it("are for billing roles only", async () => {
    renderApp({ path: `${practice}/billing/reports`, auth: fakeAuth(SESSION) });
    expect(await screen.findByText("Billing reports are for owners, clinic admins and front desk.")).toBeInTheDocument();
  });

  it("work out the Indian financial year", () => {
    expect(financialYear("2026-12-17")).toEqual({ from: "2026-04-01", to: "2027-03-31", label: "2026-27" });
    expect(financialYear("2027-03-31")).toEqual({ from: "2026-04-01", to: "2027-03-31", label: "2026-27" });
    expect(financialYear("2099-04-01").label).toBe("2099-00");
  });
});
