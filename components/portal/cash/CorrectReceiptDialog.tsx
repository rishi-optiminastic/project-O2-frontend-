"use client";

import { useState } from "react";
import { ReasonDialog } from "@/components/portal/ReasonDialog";
import { Field, inputClass } from "@/components/portal/ui";
import { correctCashReceipt, formatDecimal, type CashEntry } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { fromMicro, toMicro } from "@/lib/decimal";
import { NUMBER_RULES } from "@/lib/validation";

/** Exact rupees to six decimals, so a one-millionth difference is visible. */
const rupees = (micro: bigint) => `₹${fromMicro(micro)}`;

// Rupees and paise, like every amount typed in O2.
const DECIMAL_INPUT = NUMBER_RULES.money;

/**
 * Correct an older receipt that has no gross amount: what the vendor handed over, and the cash
 * agent fee. Gross must equal received + fee exactly (compared in millionths, never as floats).
 */
export function CorrectReceiptDialog({
  entry,
  onDone,
  onClose,
}: {
  entry: CashEntry;
  onDone: (corrected: CashEntry) => void;
  onClose: () => void;
}) {
  const [gross, setGross] = useState("");
  const [fee, setFee] = useState("");

  const received = toMicro(String(entry.amount));
  const grossMicro = toMicro(gross);
  const feeMicro = toMicro(fee);
  const complete = received !== null && grossMicro !== null && feeMicro !== null;
  const balanced = complete && grossMicro === received + feeMicro;

  return (
    <ReasonDialog
      title="Correct older receipt"
      description={`Receipt of ${formatDecimal(received === null ? null : fromMicro(received))} on ${formatDate(entry.entry_date)} from ${entry.vendor_name ?? "the vendor"}. The received amount does not change.`}
      submitLabel="Save correction"
      canSubmit={balanced}
      onClose={onClose}
      onSubmit={async (reason) => {
        onDone(await correctCashReceipt(entry.id, gross.trim(), fee.trim(), reason));
      }}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Gross handed over by the vendor (₹)">
          <input {...DECIMAL_INPUT} required value={gross} onChange={(e) => setGross(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Agent fee (₹)">
          <input {...DECIMAL_INPUT} required value={fee} onChange={(e) => setFee(e.target.value)} className={inputClass} />
        </Field>
      </div>
      {complete && (
        <p role="status" className={`text-sm ${balanced ? "text-secondary" : "text-danger"}`}>
          Received {rupees(received)} + fee {rupees(feeMicro)} = {rupees(received + feeMicro)}
          {balanced ? "" : `, but gross is ${rupees(grossMicro)}. Gross must equal received + fee.`}
        </p>
      )}
    </ReasonDialog>
  );
}
