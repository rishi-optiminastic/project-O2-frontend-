"use client";

import { useMemo, useState } from "react";
import { Field, inputClass } from "@/components/portal/ui";
import { Modal } from "@/components/portal/Modal";
import { Select } from "@/components/portal/Select";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { api, ApiError, type Vendor, type VendorPayable } from "@/lib/api";
import { formatDate, formatINR } from "@/lib/utils";
import { NUMBER_RULES, TEXT_MAX } from "@/lib/validation";
import { emitPortalEvent, PORTAL_EVENTS } from "@/lib/events";

/**
 * Record an outward payment to a vendor, for CEO sign-off.
 *
 * Pick a verified vendor, then tick the invoices being paid (the same flow as recording a
 * receipt). Only verified vendors can be paid, and only against their invoices. The amount
 * cannot be more than those invoices still owe (after Optiminastic's commission). It is
 * divided equally across every UPS code on them, or paid oldest invoice first, as the hint shows.
 */
export function OutwardPaymentForm({
  open,
  onOpenChange,
  vendorId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Start with this vendor chosen (on a vendor's page). */
  vendorId?: number;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Outward payment"
      description="Payment to a verified vendor against its invoices. It goes to the CEO for approval and is released once the bank reference (UTR) is entered. A vendor is never paid more than their invoices still owe."
    >
      {open && <PaymentFields initialVendorId={vendorId} onDone={() => onOpenChange(false)} />}
    </Modal>
  );
}

/** The same equal split the server makes: in paise, smallest debts settled first. */
function splitEqually(amount: number, dues: { key: string; due: number }[]): Map<string, number> {
  let remaining = Math.round(amount * 100);
  const open = dues.map((d) => ({ key: d.key, owed: Math.round(d.due * 100) })).filter((d) => d.owed > 0).sort((a, b) => a.owed - b.owed);
  const given = new Map<string, number>();
  open.forEach((d, i) => {
    const take = Math.min(d.owed, Math.floor(remaining / (open.length - i)));
    given.set(d.key, take);
    remaining -= take;
  });
  for (const d of open) {
    if (remaining <= 0) break;
    if ((given.get(d.key) ?? 0) < d.owed) {
      given.set(d.key, (given.get(d.key) ?? 0) + 1);
      remaining -= 1;
    }
  }
  return new Map([...given].map(([k, p]) => [k, p / 100]));
}

/** The server's "oldest" split: the oldest invoice first (by date, then id), each line in turn. */
function splitOldestFirst(amount: number, bills: VendorPayable[]): Map<string, number> {
  let remaining = Math.round(amount * 100);
  const given = new Map<string, number>();
  const ordered = [...bills].sort((a, b) => a.invoice_date.localeCompare(b.invoice_date) || a.invoice_id - b.invoice_id);
  for (const bill of ordered) {
    for (const line of bill.lines) {
      if (remaining <= 0) return given;
      const take = Math.min(remaining, Math.max(Math.round(line.due * 100), 0));
      if (take > 0) {
        given.set(`${bill.invoice_id}:${line.line_id}`, take / 100);
        remaining -= take;
      }
    }
  }
  return given;
}

type SplitMode = "services" | "oldest";
const SPLIT_MODES: { key: SplitMode; label: string }[] = [
  { key: "services", label: "Divide equally across all services" },
  { key: "oldest", label: "Oldest invoice first" },
];

function PaymentFields({ initialVendorId, onDone }: { initialVendorId?: number; onDone: () => void }) {
  const { data: vendors } = useApi<Vendor[]>("/vendors");
  const [payee, setPayee] = useState<string | undefined>(initialVendorId ? String(initialVendorId) : undefined);
  const chosen = payee !== undefined ? vendors?.find((v) => String(v.id) === payee) : undefined;
  // Only a verified vendor (tax and bank details checked) can be paid; the server refuses others too.
  const isVendor = payee !== undefined && (chosen === undefined || chosen.is_verified);
  const verifiedVendors = (vendors ?? []).filter((v) => v.is_verified);
  const unverifiedCount = (vendors ?? []).length - verifiedVendors.length;
  const { data: payables, loading } = useApi<VendorPayable[]>(isVendor ? `/vendors/${payee}/payables` : null);
  // The vendor invoices being paid.
  const [ticked, setTicked] = useState<number[]>([]);
  const [bank, setBank] = useState<string | undefined>(undefined);
  const [amountInput, setAmountInput] = useState("");
  const [mode, setMode] = useState<SplitMode>("services");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const vendor = isVendor ? vendors?.find((v) => String(v.id) === payee) : undefined;
  const due = (payables ?? []).filter((p) => p.due > 0);
  // With a single invoice due, it is ticked without asking.
  const selected = due.length === 1 ? due : due.filter((p) => ticked.includes(p.invoice_id));
  const totalDue = +selected.reduce((s, p) => s + p.due, 0).toFixed(2);
  // Until an amount is typed, pay everything still due on the chosen bills.
  const amount = amountInput.trim() === "" ? totalDue : Number(amountInput);
  const over = isVendor && amount > totalDue + 0.001;
  const split = useMemo(
    () =>
      !isVendor || over || amount <= 0
        ? new Map<string, number>()
        : mode === "oldest"
          ? splitOldestFirst(amount, selected)
          : splitEqually(amount, selected.flatMap((p) => p.lines.map((l) => ({ key: `${p.invoice_id}:${l.line_id}`, due: l.due })))),
    [amount, isVendor, over, selected, mode],
  );
  const codeOf = new Map(selected.flatMap((p) => p.lines.map((l) => [`${p.invoice_id}:${l.line_id}`, l.code ?? p.invoice_number])));
  const accounts = (vendor?.bank_accounts ?? []).map((a) => ({
    value: `${a.bank_name} · A/C ${a.account_number} · ${a.ifsc_code}`,
    label: `${a.bank_name} ··${a.account_number.slice(-4)}`,
  }));
  const vendorReady = isVendor && selected.length > 0 && !over && amount > 0;

  function toggle(id: number) {
    setTicked((all) => (all.includes(id) ? all.filter((t) => t !== id) : [...all, id]));
    setAmountInput("");
  }

  function toggleAll(on: boolean) {
    setTicked(on ? due.map((p) => p.invoice_id) : []);
    setAmountInput("");
  }

  function choosePayee(value: string) {
    setPayee(value);
    setTicked([]);
    setBank(undefined);
    setAmountInput("");
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!vendorReady) return;
    setSaving(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    try {
      await api.post("/approvals/vendor-payout", {
        vendor_id: Number(payee),
        vendor_invoice_ids: selected.map((p) => p.invoice_id),
        amount,
        split: mode,
        purpose: fd.get("purpose") || null,
        bank_details: bank ?? null,
      });
      emitPortalEvent(PORTAL_EVENTS.paymentRequested);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Field label="Paid to">
        <Select
          required
          value={payee}
          onValueChange={choosePayee}
          placeholder={vendors ? (verifiedVendors.length ? "Which vendor?" : "No verified vendor yet") : "Loading vendors…"}
          options={[
            ...verifiedVendors.map((v) => ({ value: String(v.id), label: v.business_name })),
            // Opened from an unverified vendor's page: keep it shown so the message below makes sense.
            ...(chosen && !chosen.is_verified ? [{ value: String(chosen.id), label: `${chosen.business_name} (not verified)` }] : []),
          ]}
        />
        {unverifiedCount > 0 && (
          <span className="mt-1 block text-xs text-ink-40">
            Only verified vendors can be paid; {unverifiedCount} {unverifiedCount === 1 ? "is" : "are"} not verified yet.
          </span>
        )}
      </Field>
      <div className="hidden sm:block" aria-hidden />

      {chosen && !chosen.is_verified && (
        <p role="alert" className="rounded-2xl border border-warning-line bg-warning-soft p-4 text-sm text-warning sm:col-span-2">
          {chosen.business_name} is not verified yet, so it cannot be paid. Verify the vendor (tax and bank details) on its page first.
        </p>
      )}

      {isVendor && (loading && !payables ? (
        <p className="text-sm text-ink-40 sm:col-span-2">Loading the vendor&apos;s invoices…</p>
      ) : due.length === 0 ? (
        <p className="text-xs text-warning sm:col-span-2">
          ⚠ Nothing is due to {vendor?.business_name ?? "this vendor"}: every invoice is paid or already in a payout.
        </p>
      ) : (
        <>
          <PendingInvoices due={due} selected={selected} onToggle={toggle} onToggleAll={toggleAll} />
          {selected.length > 0 && (
            <>
              <DueByCode bills={selected} />
              <SplitChoice mode={mode} onChange={setMode} />
              <PaymentLimit totalDue={totalDue} split={split} codeOf={codeOf} mode={mode} />
            </>
          )}
        </>
      ))}

      {isVendor && selected.length > 0 && (
        <>
          <Field label="Amount (₹)">
            <input
              {...NUMBER_RULES.positiveMoney}
              name="amount"
              value={amountInput}
              placeholder={String(totalDue)}
              onChange={(e) => setAmountInput(e.target.value)}
              className={inputClass + (over ? " border-danger" : "")}
            />
            {over && <span className="mt-1 block text-xs text-danger">Cannot be more than the {formatINR(totalDue)} still due.</span>}
          </Field>
          <Field label="Purpose (optional)">
            <input
              name="purpose"
              maxLength={TEXT_MAX}
              placeholder={selected.length ? `Vendor payout · ${selected.map((p) => p.invoice_number).join(", ")}` : undefined}
              className={inputClass}
            />
          </Field>
          <Field label="Pay into">
            <Select
              value={bank}
              onValueChange={setBank}
              placeholder={accounts.length ? "Their bank account" : "No bank account on file"}
              options={accounts}
            />
          </Field>
        </>
      )}

      {error && <p className="text-sm text-danger sm:col-span-2">⚠ {error}</p>}
      <div className="flex justify-end gap-3 pt-1 sm:col-span-2">
        <Button type="button" variant="secondary" magnetic={false} onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" magnetic={false} disabled={saving || !vendorReady}>
          {saving ? "Saving…" : `Request ${formatINR(vendorReady ? amount : 0)}`}
        </Button>
      </div>
    </form>
  );
}

/** The vendor's invoices still due, each ticked to pay it (the same as recording a receipt). */
function PendingInvoices({
  due,
  selected,
  onToggle,
  onToggleAll,
}: {
  due: VendorPayable[];
  selected: VendorPayable[];
  onToggle: (id: number) => void;
  onToggleAll: (on: boolean) => void;
}) {
  const single = due.length === 1;
  const picked = new Set(selected.map((p) => p.invoice_id));
  return (
    <fieldset className="flex flex-col gap-2 sm:col-span-2">
      <div className="mb-2 flex items-center justify-between gap-3">
        <legend className="text-xs tracking-eyebrow text-secondary">Invoices this payment pays (tick one or more)</legend>
        {!single && (
          <label className="flex items-center gap-2 text-xs text-secondary">
            <input
              type="checkbox"
              checked={picked.size === due.length}
              onChange={(e) => onToggleAll(e.target.checked)}
              className="h-4 w-4 accent-foreground"
            />
            Select all
          </label>
        )}
      </div>
      <div className="flex flex-col divide-y divide-line/60 rounded-2xl border border-line">
        {due.map((p) => (
          <label key={p.invoice_id} className="flex cursor-pointer items-center gap-3 px-4 py-3 text-sm hover:bg-mist/50">
            <input
              type="checkbox"
              checked={picked.has(p.invoice_id)}
              disabled={single}
              onChange={() => onToggle(p.invoice_id)}
              className="h-4 w-4 accent-foreground"
            />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">Invoice {p.invoice_number}</span>
              <span className="block truncate font-mono text-xs text-ink-40">{upsCodes(p)}</span>
            </span>
            <span className="hidden text-xs text-ink-40 sm:inline">{formatDate(p.invoice_date)}</span>
            <span className="tabular-nums text-secondary">{formatINR(p.due)} due</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The UPS codes an invoice charges, for its label. */
function upsCodes(bill: VendorPayable): string {
  const codes = [...new Set(bill.lines.map((l) => l.code).filter(Boolean))];
  return codes.length ? codes.join(", ") : "No UPS code";
}

/** What is still due on each UPS code of the chosen invoices. */
function DueByCode({ bills }: { bills: VendorPayable[] }) {
  const rows = bills.flatMap((b) => b.lines.filter((l) => l.due > 0).map((l) => ({ key: `${b.invoice_id}:${l.line_id}`, code: l.code, bill: b.invoice_number, due: l.due })));
  if (rows.length === 0) return null;
  return (
    <div className="overflow-hidden rounded-lg border border-line sm:col-span-2">
      <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 border-b border-line bg-ink-06 px-4 py-2 text-xs tracking-eyebrow text-secondary">
        <span>UPS code</span>
        <span>Invoice</span>
        <span className="text-right">Due</span>
      </div>
      <div className="max-h-48 overflow-y-auto" data-lenis-prevent>
        {rows.map((r) => (
          <div key={r.key} className="grid grid-cols-[1fr_auto_auto] gap-x-4 border-b border-line px-4 py-2 text-sm last:border-b-0">
            <span className="font-mono text-xs">{r.code ?? "No UPS code"}</span>
            <span className="text-secondary">{r.bill}</span>
            <span className="text-right tabular-nums">{formatINR(r.due)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Divide the payment equally across the UPS codes, or settle the oldest invoice first. */
function SplitChoice({ mode, onChange }: { mode: SplitMode; onChange: (mode: SplitMode) => void }) {
  return (
    <div role="radiogroup" aria-label="How to split this payment" className="flex flex-wrap gap-2 sm:col-span-2">
      {SPLIT_MODES.map((m) => (
        <button
          key={m.key}
          type="button"
          role="radio"
          aria-checked={mode === m.key}
          onClick={() => onChange(m.key)}
          className={
            "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors " +
            (mode === m.key ? "border-foreground bg-foreground text-background" : "border-line text-secondary hover:text-foreground")
          }
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

/** How much can still be paid on the chosen invoices, and how the amount splits across their UPS codes. */
function PaymentLimit({
  totalDue,
  split,
  codeOf,
  mode,
}: {
  totalDue: number;
  split: Map<string, number>;
  codeOf: Map<string, string>;
  mode: SplitMode;
}) {
  return (
    <div className="rounded-xl bg-mist/60 px-3 py-2 text-xs text-secondary sm:col-span-2">
      <p>At most {formatINR(totalDue)} left to pay on these invoices (after commission).</p>
      {split.size > 0 && (
        <p className="mt-1">
          {mode === "services" ? "Divided equally across" : "Paid oldest invoice first over"} {split.size} UPS code{split.size === 1 ? "" : "s"}:{" "}
          {[...split].map(([key, value], i) => (
            <span key={key}>
              {i > 0 && ", "}
              <span className="font-mono">{codeOf.get(key)}</span> {formatINR(value)}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
