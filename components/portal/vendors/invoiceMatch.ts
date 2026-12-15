import type { BillReading } from "@/lib/api";
import { formatINR } from "@/lib/utils";

/** Amounts within a rupee count as matching: printed invoices round. */
const AMOUNT_TOLERANCE = 1;

/** Words that differ between how a business is written, not who it is. */
const NAME_NOISE = /\b(m\/s|the|private|pvt|limited|ltd|llp|company|co|and|&)\b/g;

/** A business name reduced to the letters and digits that identify it. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(NAME_NOISE, " ").replace(/[^a-z0-9]/g, "");
}

/** Same business: equal once the noise is gone, or one name contains the other. */
export function sameBusiness(a: string, b: string): boolean {
  const x = nameKey(a);
  const y = nameKey(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
}

const compact = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, "").toUpperCase();

/** What the form says about the invoice, at save time. */
export type InvoiceForm = {
  invoiceNumber: string;
  invoiceDate: string;
  gstin: string;
  businessName: string;
  /** Amount before GST per ticked UPS code (assignment id). */
  amounts: Map<number, number>;
};

/** The vendor the invoice is being recorded for. */
export type InvoiceVendor = { business_name: string; gst_number?: string | null };

/**
 * Where the form, or the vendor, does not match the uploaded invoice file. Empty when they
 * all agree. Only what was read from the file is checked; a field the model could not read
 * is left to the person.
 */
export function invoiceMismatches(reading: BillReading, vendor: InvoiceVendor, form: InvoiceForm): string[] {
  const problems: string[] = [];

  // The file must be this vendor's invoice.
  if (reading.supplier_gstin && vendor.gst_number && compact(reading.supplier_gstin) !== compact(vendor.gst_number)) {
    problems.push(`The invoice is from GSTIN ${reading.supplier_gstin}, not ${vendor.business_name}'s ${vendor.gst_number}.`);
  } else if (reading.supplier_name && !sameBusiness(reading.supplier_name, vendor.business_name)) {
    problems.push(`The invoice is from "${reading.supplier_name}", not ${vendor.business_name}.`);
  }

  if (reading.supplier_name && form.businessName && !sameBusiness(reading.supplier_name, form.businessName)) {
    problems.push(`Business name: the form says "${form.businessName}", the invoice says "${reading.supplier_name}".`);
  }
  if (reading.supplier_gstin && form.gstin && compact(reading.supplier_gstin) !== compact(form.gstin)) {
    problems.push(`GSTIN: the form says ${form.gstin}, the invoice says ${reading.supplier_gstin}.`);
  }
  if (reading.invoice_number && compact(reading.invoice_number) !== compact(form.invoiceNumber)) {
    problems.push(`Invoice number: the form says ${form.invoiceNumber || "nothing"}, the invoice says ${reading.invoice_number}.`);
  }
  if (reading.invoice_date && reading.invoice_date !== form.invoiceDate) {
    problems.push(`Invoice date: the form says ${form.invoiceDate || "nothing"}, the invoice says ${reading.invoice_date}.`);
  }
  problems.push(...upsMismatches(reading, form.amounts));
  return problems;
}

/** The UPS codes (and their amounts) on the invoice must be the ones ticked on the form. */
function upsMismatches(reading: BillReading, amounts: Map<number, number>): string[] {
  const problems: string[] = [];
  const unknown = reading.lines.filter((l) => l.assignment_id === null && l.code);
  if (unknown.length) {
    problems.push(`The invoice charges ${unknown.map((l) => l.code).join(", ")}, which ${unknown.length === 1 ? "is not one of this vendor's UPS codes" : "are not this vendor's UPS codes"}.`);
  }
  const read = new Map<number, { code: string; amount: number }>();
  for (const l of reading.lines) {
    if (l.assignment_id !== null) read.set(l.assignment_id, { code: l.code ?? "a UPS code", amount: l.amount });
  }
  if (read.size === 0) return problems;

  const missing = [...read].filter(([id]) => !amounts.has(id)).map(([, l]) => l.code);
  if (missing.length) problems.push(`The invoice charges ${missing.join(", ")}, which ${missing.length === 1 ? "is" : "are"} not ticked.`);
  const extra = [...amounts.keys()].filter((id) => !read.has(id)).length;
  if (extra) problems.push(`${extra} ticked UPS code${extra === 1 ? " is" : "s are"} not on the invoice.`);
  for (const [id, line] of read) {
    const typed = amounts.get(id);
    if (typed !== undefined && Math.abs(typed - line.amount) > AMOUNT_TOLERANCE) {
      problems.push(`${line.code}: the form says ${formatINR(typed)}, the invoice says ${formatINR(line.amount)}.`);
    }
  }
  return problems;
}
