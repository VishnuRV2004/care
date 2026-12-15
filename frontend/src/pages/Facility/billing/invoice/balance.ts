import type { InvoiceRead } from "@/types/billing/invoice/invoice";
import { decimal, max } from "@/Utils/decimal";

type InvoiceBalance = Pick<
  InvoiceRead,
  "total_gross" | "total_payments" | "total_credit_notes"
>;

/** Positive means the patient owes money; negative means money is owed to them. */
export const getInvoiceOutstanding = (invoice: InvoiceBalance) =>
  decimal(invoice.total_gross)
    .minus(invoice.total_payments)
    .plus(invoice.total_credit_notes);

/** Default only the amount due in the selected direction. Staff can edit it. */
export const getInvoicePaymentDefault = (
  invoice: InvoiceBalance,
  isCreditNote: boolean,
) => {
  const outstanding = getInvoiceOutstanding(invoice);
  return max(0, isCreditNote ? outstanding.negated() : outstanding);
};
