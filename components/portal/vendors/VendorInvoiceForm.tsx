"use client";

import { useMemo, useState } from "react";
import { Field, inputClass } from "@/components/portal/ui";
import { Modal } from "@/components/portal/Modal";
import { Select } from "@/components/portal/Select";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { formatDate, formatINR } from "@/lib/utils";
import { api, ApiError, type BillReading, type Vendor, type VendorAssignment, TDS_SECTIONS, vendorTdsRate } from "@/lib/api";
import { FIELD_RULES, NUMBER_RULES, indiaToday, pastDateRule } from "@/lib/validation";
import { interstateFromGstin } from "@/components/portal/invoices/InvoiceLines";
import { BillFilePicker } from "@/components/portal/vendors/BillFilePicker";
import { invoiceMismatches } from "@/components/portal/vendors/invoiceMatch";

/** Half a paisa: amounts closer than this to the limit count as within it. */
const PAISA = 0.005;

/**
 * Record a vendor's bill against the vendor's UPS codes (unique project service codes).
 * A bill covers one project; it charges one or more of the vendor's codes there, and its
 * amount is the sum of those lines. GST comes from the rate, TDS from the section, and
 * Optiminastic's commission is recorded but not kept back: the vendor is paid the net payable. The vendor's own
 * invoice file can be picked first: it is read by the AI model and fills the form, and it is
 * attached to the bill on save. Services are ticked; a ticked one starts at what is left to bill
 * on it. IGST follows the supplier's GSTIN. The preview uses the same arithmetic as the server.
 *
 * On a vendor's own page pass `vendor`; on the Invoices page pass `vendors` and
 * the form asks which vendor the bill is from.
 */
export function VendorInvoiceForm({
  open,
  onOpenChange,
  vendor,
  vendors,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** The vendor the bill is from, when it is already known. */
  vendor?: Vendor | null;
  /** Vendors to choose from, when `vendor` is not given. */
  vendors?: Vendor[];
  onSaved: () => void;
}) {
  const [pickedId, setPickedId] = useState<string>("");
  const chosen = vendor ?? vendors?.find((v) => String(v.id) === pickedId) ?? null;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Upload vendor invoice"
      description="Choose the project and services, upload the vendor's invoice, and it is read and checked against them."
    >
      {!vendor && (
        <div className="mb-4">
          <Field label="Vendor">
            <Select
              value={pickedId}
              onValueChange={setPickedId}
              placeholder="Choose the vendor"
              options={(vendors ?? []).map((v) => ({ value: String(v.id), label: v.business_name }))}
            />
          </Field>
          {vendors && vendors.length === 0 && <p className="mt-1.5 text-xs text-ink-40">No vendors yet. Onboard one on the Vendors page first.</p>}
        </div>
      )}
      {chosen && open ? (
        // Remounted per vendor so its usual TDS section and its codes load fresh.
        <InvoiceFields
          key={chosen.id}
          vendor={chosen}
          onCancel={() => onOpenChange(false)}
          onSaved={() => {
            onOpenChange(false);
            setPickedId("");
            onSaved();
          }}
        />
      ) : (
        <div className="flex justify-end pt-1">
          <Button type="button" variant="secondary" magnetic={false} onClick={() => onOpenChange(false)}>Cancel</Button>
        </div>
      )}
    </Modal>
  );
}

function InvoiceFields({ vendor, onCancel, onSaved }: { vendor: Vendor; onCancel: () => void; onSaved: () => void }) {
  const { data: assignments, loading } = useApi<VendorAssignment[]>(`/vendors/${vendor.id}/assignments`);
  const [projectId, setProjectId] = useState<string>("");
  // Ticked UPS codes and the amount on each: filled from what is left on the code, then from the
  // file, and typed over by the person. A typed amount is never replaced.
  const [picked, setPicked] = useState<number[]>([]);
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [typedCodes, setTypedCodes] = useState<number[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState<BillReading | null>(null);
  // Only when the file could not give it: the date the person types instead.
  const [typedNumber, setTypedNumber] = useState("");
  const [typedDate, setTypedDate] = useState(indiaToday());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // One option per project the vendor has codes on.
  const projects = useMemo(() => {
    const seen = new Map<number, string>();
    for (const a of assignments ?? []) if (!seen.has(a.project_id)) seen.set(a.project_id, `${a.project_code} ${a.project_title}`);
    return [...seen].map(([id, label]) => ({ value: String(id), label }));
  }, [assignments]);
  // With one project there is nothing to choose.
  const activeProject = projectId || (projects.length === 1 ? projects[0].value : "");
  const codes = (assignments ?? []).filter((a) => String(a.project_id) === activeProject);

  const lines = codes
    .filter((a) => picked.includes(a.id))
    .map((a) => ({ assignment: a, amount: Number(amounts[a.id] || 0) }));
  // Typed by the person, or filled from the file when left empty; checked against the file on save.
  const invoiceNumber = typedNumber.trim();
  const invoiceDate = reading?.invoice_date || typedDate;
  const gstin = reading?.supplier_gstin ?? vendor.gst_number ?? "";
  const gstRate = reading?.gst_rate ?? (vendor.gst_number ? DEFAULT_GST_RATE : 0);
  const interstate = interstateFromGstin(gstin) ?? false;
  const section = vendor.default_tds_section ?? TDS_SECTIONS[0].key;
  const commissionRate = vendor.commission_rate ?? 0;
  // The file was read but could not give these: ask for them, and only them.
  const fileRead = reading !== null;
  const needDate = fileRead && !reading.invoice_date;

  /** What the file charges on each UPS code, once read. */
  function amountsRead(r: BillReading | null): Map<number, number> {
    const read = new Map<number, number>();
    for (const l of r?.lines ?? []) {
      if (l.assignment_id !== null) read.set(l.assignment_id, +((read.get(l.assignment_id) ?? 0) + l.amount).toFixed(2));
    }
    return read;
  }

  /** A ticked code starts at what the file charges on it, else at what is left to bill on it. */
  function toggle(a: VendorAssignment, on: boolean) {
    setPicked((all) => (on ? [...all, a.id] : all.filter((id) => id !== a.id)));
    if (!on || amounts[a.id]) return;
    const start = amountsRead(reading).get(a.id) ?? (a.remaining > 0 ? a.remaining : 0);
    if (start > 0) setAmounts((all) => ({ ...all, [a.id]: String(start) }));
  }

  function typeAmount(id: number, value: string) {
    setAmounts((all) => ({ ...all, [id]: value }));
    setTypedCodes((all) => (all.includes(id) ? all : [...all, id]));
  }

  function toggleAll(on: boolean) {
    for (const a of codes) if (on !== picked.includes(a.id)) toggle(a, on);
  }

  function applyReading(r: BillReading) {
    setReading(r);
    if (!typedNumber.trim() && r.invoice_number) setTypedNumber(r.invoice_number);
    // The file's amount replaces a starting amount on a ticked code, never one the person typed.
    const read = amountsRead(r);
    setAmounts((all) => {
      const next = { ...all };
      for (const id of picked) {
        const fromFile = read.get(id);
        if (fromFile !== undefined && !typedCodes.includes(id)) next[id] = String(fromFile);
      }
      return next;
    });
  }

  /** A new (or no) file: what was read from the old one no longer applies. */
  function pickFile(next: File | null) {
    setFile(next);
    setReading(null);
    setError(null);
  }

  const amount = +lines.reduce((s, l) => s + l.amount, 0).toFixed(2);
  // A code with an agreed cost may not be billed past what is left of it (the server refuses too).
  const overruns = lines
    .filter((l) => l.assignment.agreed_cost > 0 && l.amount > Math.max(l.assignment.remaining, 0) + PAISA)
    .map((l) => ({ code: l.assignment.code, over: +(l.amount - Math.max(l.assignment.remaining, 0)).toFixed(2) }));
  const overTotal = +overruns.reduce((s, o) => s + o.over, 0).toFixed(2);

  // Same arithmetic as the server, so the preview matches what gets saved.
  const sectionRate = TDS_SECTIONS.find((t) => t.key === section)?.rate ?? 0;
  const tdsRate = vendorTdsRate(sectionRate, vendor.pan_status);
  const gst = +((amount * gstRate) / 100).toFixed(2);
  const tds = +((amount * tdsRate) / 100).toFixed(2);
  const net = +(amount + gst - tds).toFixed(2);
  const commission = +((amount * commissionRate) / 100).toFixed(2);

  /** What stops the invoice from being saved, in the order the person works. */
  function problem(): string | null {
    if (!activeProject) return "Choose the project.";
    if (picked.length === 0) return "Tick the services this invoice is for.";
    if (!file) return "Upload the vendor's invoice file.";
    if (!fileRead) return "Wait for the invoice to be read, or upload it again.";
    if (!invoiceNumber) return "Enter the invoice number.";
    if (!invoiceDate) return "Enter the invoice date: it could not be read from the file.";
    const zero = lines.find((l) => !(l.amount > 0));
    if (zero) return `Enter the amount for ${zero.assignment.code}.`;
    const mismatches = invoiceMismatches(reading, vendor, {
      invoiceNumber,
      invoiceDate,
      gstin,
      businessName: reading.supplier_name ?? vendor.business_name,
      amounts: new Map(lines.map((l) => [l.assignment.id, l.amount])),
    });
    if (mismatches.length) {
      return `This invoice does not match what you chose. ${mismatches.join(" ")} Change the project or services, or upload the right file.`;
    }
    return null;
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const found = problem();
    if (found) {
      setError(found);
      return;
    }
    if (!file || !reading) return;
    setSaving(true);
    setError(null);
    try {
      const created = await api.post<{ id: number }>("/vendors/invoices", {
        vendor_id: vendor.id,
        invoice_number: invoiceNumber,
        invoice_date: invoiceDate,
        lines: lines.map((l) => ({ assignment_id: l.assignment.id, amount: l.amount })),
        gst_rate: gstRate,
        is_interstate: interstate,
        tds_section: section,
        commission_rate: commissionRate,
        // The supplier as printed on the invoice; blank ones fall back to the vendor's details.
        supplier_gstin: reading.supplier_gstin || null,
        supplier_name: reading.supplier_name || null,
        supplier_address: reading.supplier_address || null,
        supplier_coi: vendor.coi || null,
      });
      try {
        await api.upload(`/vendors/invoices/${created.id}/document`, file);
      } catch (err) {
        // The invoice is saved; only the file failed. Say so rather than lose the invoice.
        setError(
          `Invoice saved, but the file was not uploaded: ${err instanceof ApiError ? err.message : "upload failed"}. ` +
            "Attach it from the invoice's page.",
        );
        setSaving(false);
        return;
      }
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save invoice");
    } finally {
      setSaving(false);
    }
  }

  if (loading && !assignments) return <p className="text-sm text-ink-40">Loading {vendor.business_name}&apos;s UPS codes…</p>;
  if (assignments && assignments.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <p className="rounded-2xl border border-line bg-mist/50 p-4 text-sm text-secondary">
          {vendor.business_name} is not assigned to any project service yet, so there is no UPS code to bill against. Assign the
          vendor from a project with <span className="font-medium text-foreground">Assign vendor</span> first.
        </p>
        <div className="flex justify-end">
          <Button type="button" variant="secondary" magnetic={false} onClick={onCancel}>Close</Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Field label="1. Project">
          <Select
            value={activeProject}
            onValueChange={(v) => {
              setProjectId(v);
              setPicked([]);
              setAmounts({});
              setTypedCodes([]);
              setError(null);
            }}
            placeholder="Choose the project"
            options={projects}
          />
        </Field>
      </div>

      {codes.length > 0 && (
        <fieldset className="flex flex-col gap-2 sm:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <legend className="text-xs tracking-eyebrow text-secondary">2. Services (UPS codes) on this invoice</legend>
            <label className="flex items-center gap-2 text-xs text-secondary">
              <input
                type="checkbox"
                checked={codes.every((a) => picked.includes(a.id))}
                onChange={(e) => toggleAll(e.target.checked)}
                className="accent-foreground"
              />
              Select all
            </label>
          </div>
          {codes.map((a) => (
            <CodeRow
              key={a.id}
              assignment={a}
              picked={picked.includes(a.id)}
              onPick={(on) => toggle(a, on)}
              amount={amounts[a.id] ?? ""}
              onAmount={(v) => typeAmount(a.id, v)}
            />
          ))}
        </fieldset>
      )}

      <div className="sm:col-span-2">
        <Field label="3. Invoice number">
          <input
            value={typedNumber}
            onChange={(e) => setTypedNumber(e.target.value)}
            required
            {...FIELD_RULES.invoiceNumber}
            placeholder="As printed on the vendor's invoice"
            className={inputClass}
          />
        </Field>
      </div>

      <div className="sm:col-span-2">
        <p className="mb-2 text-xs tracking-eyebrow text-secondary">4. Invoice file</p>
        <BillFilePicker vendorId={vendor.id} file={file} onFile={pickFile} onRead={applyReading} onReadFailed={() => setReading(UNREAD)} />
      </div>

      {/* Only what the file could not give. */}
      {needDate && (
        <Field label="Invoice date (not readable in the file)">
          <input value={typedDate} onChange={(e) => setTypedDate(e.target.value)} {...pastDateRule()} required className={inputClass} />
        </Field>
      )}

      {fileRead && lines.length > 0 && (
        <div className="grid grid-cols-2 gap-3 rounded-2xl border border-line bg-mist/50 p-4 text-center text-sm sm:col-span-2 sm:grid-cols-3">
          <Summary label={`Invoice ${invoiceNumber || "-"}`} value={invoiceDate ? formatDate(invoiceDate) : "-"} />
          <Summary label="Amount" value={formatINR(amount)} />
          <Summary label={`${interstate ? "IGST" : "CGST + SGST"} at ${gstRate}%`} value={formatINR(gst)} />
          <Summary label={`TDS at ${tdsRate}%`} value={formatINR(tds)} />
          <Summary label={`Commission at ${commissionRate}% (recorded)`} value={formatINR(commission)} />
          <Summary label="Paid to vendor (net payable)" value={formatINR(net)} strong />
        </div>
      )}

      {overruns.length > 0 && (
        <p role="alert" className="rounded-2xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger sm:col-span-2">
          This invoice is {formatINR(overTotal)} over the agreed cost on {overruns.map((o) => o.code).join(", ")}. The invoiced
          amount can&apos;t be more than the agreed amount: lower it to save.
        </p>
      )}
      {error && <p role="alert" className="sm:col-span-2 text-sm text-danger">⚠ {error}</p>}
      <div className="sm:col-span-2 flex justify-end gap-3 pt-1">
        <Button type="button" variant="secondary" magnetic={false} onClick={onCancel}>Cancel</Button>
        <Button type="submit" magnetic={false} disabled={saving || !file || picked.length === 0 || overruns.length > 0}>
          {saving ? "Saving…" : "5. Validate and save"}
        </Button>
      </div>
    </form>
  );
}

const DEFAULT_GST_RATE = 18;
/** A file that could not be read: nothing came from it, so the form asks for each detail. */
const UNREAD: BillReading = {
  invoice_number: null,
  invoice_date: null,
  supplier_gstin: null,
  supplier_name: null,
  supplier_address: null,
  gst_rate: null,
  project_id: null,
  lines: [],
  notes: [],
};

function Summary({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <p className="text-xs text-ink-40">{label}</p>
      <p className={`mt-1 tabular-nums ${strong ? "font-semibold" : "font-medium"}`}>{value}</p>
    </div>
  );
}

/** One UPS code: ticked if the invoice charges it, with the amount billed on it. */
function CodeRow({
  assignment: a,
  picked,
  onPick,
  amount,
  onAmount,
}: {
  assignment: VendorAssignment;
  picked: boolean;
  onPick: (on: boolean) => void;
  amount: string;
  onAmount: (value: string) => void;
}) {
  const now = Number(amount || 0);
  const left = Math.max(a.remaining, 0);
  const over = picked && now > left;
  return (
    <div
      className={
        "grid grid-cols-1 gap-3 rounded-2xl border p-3.5 transition-colors sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] sm:items-end " +
        (picked ? "border-foreground/25" : "border-line")
      }
    >
      <label className="flex min-w-0 cursor-pointer items-start gap-3">
        <input type="checkbox" checked={picked} onChange={(e) => onPick(e.target.checked)} className="mt-1 accent-foreground" />
        <span className="min-w-0">
          <span className="block font-mono text-xs text-ink-40">{a.code}</span>
          <span className="mt-0.5 block text-sm font-medium leading-snug">{a.service_title}</span>
          <span className={"mt-0.5 block text-xs tabular-nums " + (a.remaining <= 0 ? "text-danger" : "text-secondary")}>
            Agreed {formatINR(a.agreed_cost)} · {a.remaining < 0 ? `already ${formatINR(-a.remaining)} over` : `${formatINR(left)} left`}
          </span>
        </span>
      </label>
      {picked && (
        <Field label="Amount before GST (₹)">
          <input
            {...NUMBER_RULES.positiveMoney}
            value={amount}
            onChange={(e) => onAmount(e.target.value)}
            required
            aria-label={`Amount billed against ${a.code}`}
            className={inputClass + (over ? " border-warning" : "")}
          />
        </Field>
      )}
    </div>
  );
}
