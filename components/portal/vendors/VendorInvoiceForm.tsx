"use client";

import { Fragment, useMemo, useState } from "react";
import { Field, inputClass } from "@/components/portal/ui";
import { Modal } from "@/components/portal/Modal";
import { Select } from "@/components/portal/Select";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { formatINR } from "@/lib/utils";
import { api, ApiError, type BillReading, type Vendor, type VendorAssignment, TDS_SECTIONS, vendorTdsRate } from "@/lib/api";
import { FIELD_RULES, GST_RATE_OPTIONS, NAME_MAX, NUMBER_RULES, TEXT_MAX, indiaToday, pastDateRule } from "@/lib/validation";
import { GstField } from "@/components/portal/GstField";
import { interstateFromGstin } from "@/components/portal/invoices/InvoiceLines";
import { BillFilePicker } from "@/components/portal/vendors/BillFilePicker";
import { invoiceMismatches } from "@/components/portal/vendors/invoiceMatch";

/**
 * Record a vendor's bill against the vendor's UPS codes (unique project service codes).
 * A bill covers one project; it charges one or more of the vendor's codes there, and its
 * amount is the sum of those lines. GST comes from the rate, TDS from the section, and
 * Optiminastic's commission is kept back from what the vendor is paid. The vendor's own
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
      description="GST is worked out from the rate; TDS from the section. Net payable = amount + GST - TDS, less Optiminastic's commission."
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
  // Ticked UPS codes and the amount typed on each.
  const [picked, setPicked] = useState<number[]>([]);
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  // What was read from the bill. The supplier and invoice fields remount with it as their defaults.
  const [reading, setReading] = useState<BillReading | null>(null);
  const [readCount, setReadCount] = useState(0);
  const [gstin, setGstin] = useState<string>(vendor.gst_number ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [gstRate, setGstRate] = useState("18");
  const [chosenInterstate, setChosenInterstate] = useState(false);
  const [section, setSection] = useState<string>(vendor.default_tds_section ?? TDS_SECTIONS[0].key);
  const [commissionRate, setCommissionRate] = useState(String(vendor.commission_rate ?? 0));
  const [file, setFile] = useState<File | null>(null);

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
    .map((a) => ({ assignment: a, amount: Number(amounts[a.id] || 0) }))
    .filter((l) => l.amount > 0);
  // The server sets IGST from the supplier's GSTIN when its state is known; the box only decides otherwise.
  const gstinInterstate = interstateFromGstin(gstin);
  const interstate = gstinInterstate ?? chosenInterstate;

  /** A ticked code starts at what is still left to bill on it. */
  function toggle(a: VendorAssignment, on: boolean) {
    setPicked((all) => (on ? [...all, a.id] : all.filter((id) => id !== a.id)));
    if (on && !amounts[a.id] && a.remaining > 0) setAmounts((all) => ({ ...all, [a.id]: String(a.remaining) }));
  }

  function toggleAll(on: boolean) {
    for (const a of codes) if (on !== picked.includes(a.id)) toggle(a, on);
  }

  /** Fill the form from the bill. Fields it could not read keep what they had. */
  function applyReading(r: BillReading) {
    setReading(r);
    setReadCount((n) => n + 1);
    if (r.supplier_gstin) setGstin(r.supplier_gstin);
    if (r.gst_rate !== null) setGstRate(String(r.gst_rate));
    // The project and services are chosen before the file: the reading only fills what is still empty,
    // and a file that disagrees with the choice is caught by the check on save.
    if (r.project_id !== null && !activeProject) setProjectId(String(r.project_id));
    const matched = r.lines.filter((l) => l.assignment_id !== null);
    if (matched.length && picked.length === 0) setPicked(matched.map((l) => l.assignment_id as number));
    if (matched.length) {
      setAmounts((all) => ({
        ...Object.fromEntries(matched.map((l) => [l.assignment_id as number, String(l.amount)])),
        ...Object.fromEntries(Object.entries(all).filter(([, v]) => v.trim() !== "")),
      }));
    }
  }
  const amount = +lines.reduce((s, l) => s + l.amount, 0).toFixed(2);
  // Codes this bill takes past their agreed cost: shown per row and summed above Save.
  const overruns = lines
    .filter((l) => l.amount > Math.max(l.assignment.remaining, 0))
    .map((l) => ({ code: l.assignment.code, over: +(l.amount - Math.max(l.assignment.remaining, 0)).toFixed(2) }));
  const overTotal = +overruns.reduce((s, o) => s + o.over, 0).toFixed(2);

  // Same arithmetic as the server, so the preview matches what gets saved.
  // An inoperative or invalid PAN raises TDS to 20%, as on the server.
  const sectionRate = TDS_SECTIONS.find((t) => t.key === section)?.rate ?? 0;
  const tdsRate = vendorTdsRate(sectionRate, vendor.pan_status);
  const gst = +((amount * Number(gstRate)) / 100).toFixed(2);
  const tds = +((amount * tdsRate) / 100).toFixed(2);
  const net = +(amount + gst - tds).toFixed(2);
  const commission = +((amount * Number(commissionRate || 0)) / 100).toFixed(2);
  const afterCommission = +(net - commission).toFixed(2);

  /** A new (or no) file: what was read from the old one no longer applies. */
  function pickFile(next: File | null) {
    setFile(next);
    setReading(null);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lines.length === 0) {
      setError("Tick at least one service and enter its amount.");
      return;
    }
    if (!file) {
      setError("Upload the vendor's invoice file. Every vendor invoice needs its file.");
      return;
    }
    const fd = new FormData(e.currentTarget);
    // An uploaded invoice must match the form: the business, UPS codes, number and date.
    const mismatches = reading
      ? invoiceMismatches(reading, vendor, {
          invoiceNumber: String(fd.get("invoice_number") ?? "").trim(),
          invoiceDate: String(fd.get("invoice_date") ?? ""),
          gstin: String(fd.get("gst_number") ?? "").trim(),
          businessName: String(fd.get("business_name") ?? "").trim(),
          amounts: new Map(lines.map((l) => [l.assignment.id, l.amount])),
        })
      : [];
    if (mismatches.length) {
      setError(`This invoice is incorrect: it does not match the uploaded file. ${mismatches.join(" ")} Fix the form, or upload the right file.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await api.post<{ id: number }>("/vendors/invoices", {
        vendor_id: vendor.id,
        invoice_number: fd.get("invoice_number"),
        invoice_date: fd.get("invoice_date"),
        lines: lines.map((l) => ({ assignment_id: l.assignment.id, amount: l.amount })),
        gst_rate: Number(gstRate),
        is_interstate: interstate,
        tds_section: section,
        commission_rate: Number(commissionRate || 0),
        // The supplier as printed on the bill; blank ones fall back to the vendor's details.
        supplier_gstin: String(fd.get("gst_number") ?? "").trim() || null,
        supplier_name: String(fd.get("business_name") ?? "").trim() || null,
        supplier_address: String(fd.get("address") ?? "").trim() || null,
        supplier_coi: String(fd.get("coi") ?? "").trim() || null,
      });
      try {
        await api.upload(`/vendors/invoices/${created.id}/document`, file);
      } catch (err) {
        // The bill is saved; only the file failed. Say so rather than lose the bill.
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
    <form
      onSubmit={onSubmit}
      // The GSTIN field is uncontrolled; follow it so IGST can be set from its state code.
      onInput={(e) => {
        const target = e.target as HTMLInputElement;
        if (target.name === "gst_number") setGstin(target.value.trim().toUpperCase());
      }}
      className="grid grid-cols-1 gap-4 sm:grid-cols-2"
    >
      <div className="sm:col-span-2">
      <Field label="Project">
        <Select
          value={activeProject}
          onValueChange={(v) => {
            setProjectId(v);
            setPicked([]);
            setAmounts({});
          }}
          placeholder="Choose the project"
          options={projects}
        />
      </Field>
      </div>

      {codes.length > 0 && (
        <fieldset className="flex flex-col gap-3 sm:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <legend className="text-xs tracking-eyebrow text-secondary">Services (UPS codes) on this invoice</legend>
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
              amount={amounts[a.id] ?? ""}
              onPick={(on) => toggle(a, on)}
              onAmount={(v) => setAmounts((all) => ({ ...all, [a.id]: v }))}
            />
          ))}
        </fieldset>
      )}

      {/* Upload the invoice once the project and services are chosen; it is read and checked against them. */}
      <BillFilePicker vendorId={vendor.id} file={file} onFile={pickFile} onRead={applyReading} />

      {/* Supplier on the bill: the GSTIN is checked with the GST registry and refreshes the name and address.
          Remounted after a bill is read, so the values read become the defaults. */}
      <Fragment key={readCount}>
      <GstField label="GSTIN number" defaultValue={reading?.supplier_gstin ?? vendor.gst_number} required overwrite />
      <Field label="COI">
        <input name="coi" {...FIELD_RULES.cin} defaultValue={vendor.coi ?? ""} placeholder="CIN or LLPIN" className={`${inputClass} font-mono`} />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Business name">
          <input name="business_name" required maxLength={NAME_MAX} defaultValue={reading?.supplier_name ?? vendor.business_name} className={inputClass} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label="Address">
          <textarea
            name="address"
            required
            rows={2}
            maxLength={TEXT_MAX}
            defaultValue={reading?.supplier_address ?? vendor.address ?? ""}
            placeholder="Filled from the GSTIN when verified"
            className={`${inputClass} h-auto py-2.5`}
          />
        </Field>
      </div>

      <Field label="Invoice number">
        <input name="invoice_number" required {...FIELD_RULES.invoiceNumber} defaultValue={reading?.invoice_number ?? ""} className={inputClass} />
      </Field>
      <Field label="Invoice date">
        <input name="invoice_date" {...pastDateRule()} required defaultValue={reading?.invoice_date ?? indiaToday()} className={inputClass} />
      </Field>
      </Fragment>

      <Field label="GST rate">
        <Select value={gstRate} onValueChange={setGstRate} options={GST_RATE_OPTIONS} />
      </Field>
      <Field label="TDS section">
        <Select value={section} onValueChange={setSection} options={TDS_SECTIONS.map((t) => ({ value: t.key, label: `${t.label} (${t.rate}%)` }))} />
      </Field>
      <Field label="Commission (%)">
        <input
          type="number"
          min={0}
          max={100}
          step="0.01"
          required
          value={commissionRate}
          onChange={(e) => setCommissionRate(e.target.value)}
          className={inputClass}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm font-light text-secondary sm:col-span-2">
        <input
          type="checkbox"
          checked={interstate}
          disabled={gstinInterstate !== null}
          onChange={(e) => setChosenInterstate(e.target.checked)}
          className="accent-foreground"
        />
        Vendor is in another state (IGST instead of CGST + SGST)
        {gstinInterstate !== null && <span className="text-xs text-ink-40">· set from the GSTIN (state {gstin.slice(0, 2)})</span>}
      </label>
      {!vendor.gst_number && gst > 0 && (
        <p className="text-xs text-warning sm:col-span-2">
          ⚠ This vendor has no GSTIN on record, so the GST on this bill cannot be claimed as input credit. Add their GSTIN on the vendor first if they have one.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 rounded-2xl border border-line bg-mist/50 p-4 text-center text-sm sm:col-span-2 sm:grid-cols-3">
        <div>
          <p className="text-xs text-ink-40">Amount</p>
          <p className="mt-1 font-medium tabular-nums">{formatINR(amount)}</p>
        </div>
        <div>
          <p className="text-xs text-ink-40">{interstate ? "IGST" : "CGST + SGST"}</p>
          <p className="mt-1 font-medium tabular-nums">{formatINR(gst)}</p>
        </div>
        <div>
          <p className="text-xs text-ink-40">TDS{tdsRate !== sectionRate && ` at ${tdsRate}% (PAN ${vendor.pan_status})`}</p>
          <p className="mt-1 font-medium tabular-nums">{formatINR(tds)}</p>
        </div>
        <div>
          <p className="text-xs text-ink-40">Net payable</p>
          <p className="mt-1 font-medium tabular-nums">{formatINR(net)}</p>
        </div>
        <div>
          <p className="text-xs text-ink-40">Commission</p>
          <p className="mt-1 font-medium tabular-nums">- {formatINR(commission)}</p>
        </div>
        <div>
          <p className="text-xs text-ink-40">Paid to vendor</p>
          <p className={"mt-1 font-semibold tabular-nums " + (afterCommission < 0 ? "text-danger" : "")}>{formatINR(afterCommission)}</p>
        </div>
      </div>

      {overruns.length > 0 && (
        <div role="status" className="rounded-2xl border border-warning-line bg-warning-soft p-4 text-sm sm:col-span-2">
          <p className="font-medium text-warning">
            This invoice is {formatINR(overTotal)} over the agreed cost on {overruns.length} UPS code{overruns.length === 1 ? "" : "s"}
            {" "}({overruns.map((o) => o.code).join(", ")}).
          </p>
          <p className="mt-1 text-secondary">
            You can still save it. {overruns.length === 1 ? "That code" : "Those codes"} will show as <span className="font-medium">Over-invoiced</span> on the
            project and in the vendor&apos;s jobs. If the price with the vendor was raised, update the agreed cost first (Project → Assign vendors).
            Otherwise, check the amount with the vendor.
          </p>
        </div>
      )}
      {error && <p className="sm:col-span-2 text-sm text-danger">⚠ {error}</p>}
      <div className="sm:col-span-2 flex justify-end gap-3 pt-1">
        <Button type="button" variant="secondary" magnetic={false} onClick={onCancel}>Cancel</Button>
        <Button type="submit" magnetic={false} disabled={saving || lines.length === 0}>
          {saving ? "Saving…" : overruns.length ? "Save anyway" : "Save invoice"}
        </Button>
      </div>
    </form>
  );
}

/** One UPS code: ticked to bill it, with its amount and what is left on its agreed cost. */
function CodeRow({
  assignment: a,
  picked,
  amount,
  onPick,
  onAmount,
}: {
  assignment: VendorAssignment;
  picked: boolean;
  amount: string;
  onPick: (on: boolean) => void;
  onAmount: (value: string) => void;
}) {
  const now = Number(amount || 0);
  const left = Math.max(a.remaining, 0);
  const over = picked && now > 0 && now > a.remaining;
  return (
    <div
      className={
        "grid grid-cols-1 gap-3 rounded-2xl border p-4 transition-colors sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] sm:items-end " +
        (picked ? "border-foreground/25" : "border-line")
      }
    >
      <label className="flex min-w-0 cursor-pointer items-start gap-3">
        <input type="checkbox" checked={picked} onChange={(e) => onPick(e.target.checked)} className="mt-1 accent-foreground" />
        <span className="min-w-0">
          <span className="block font-mono text-xs text-ink-40">{a.code}</span>
          <span className="mt-1 block text-sm font-medium leading-snug">{a.service_title}</span>
          <span className={"mt-1 block text-xs tabular-nums " + (a.remaining <= 0 ? "text-danger" : "text-secondary")}>
            Agreed {formatINR(a.agreed_cost)} ·{" "}
            {a.remaining < 0
              ? `already ${formatINR(-a.remaining)} over`
              : `${formatINR(left)} left${a.invoiced > 0 ? ` (${formatINR(a.invoiced)} billed)` : ""}`}
          </span>
        </span>
      </label>
      {picked && (
        <Field label="Amount before GST (₹)">
          <input
            {...NUMBER_RULES.money}
            value={amount}
            onChange={(e) => onAmount(e.target.value)}
            aria-label={`Amount billed against ${a.code}`}
            className={inputClass + (over ? " border-warning" : "")}
          />
        </Field>
      )}
      {over && (
        <p className="text-xs leading-snug text-warning sm:col-span-2">
          {formatINR(now - left)} over the agreed cost. Only {formatINR(left)} is left to bill on this code.
        </p>
      )}
    </div>
  );
}
