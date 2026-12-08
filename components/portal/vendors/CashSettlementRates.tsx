"use client";

import { useState } from "react";
import { DataField, Field, Panel, inputClass } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { ApiError, getVendorCashImpact, type Vendor } from "@/lib/api";

/** The flowchart's rates, filled in when a vendor joins the flow. */
const DEFAULT_SHARE = 99;
const DEFAULT_FEE = 1.4;
const RATE_STEP = "0.0001";

type Rates = { bill_share_rate: number | null; cash_return_fee_rate: number | null };

interface Props {
  vendor: Vendor;
  canEdit: boolean;
  onSave: (rates: Rates) => Promise<void>;
}

/** The vendor's place in the cash settlement flow: on or off, with the two rates the flow uses. */
export function CashSettlementRates({ vendor, canEdit, onSave }: Props) {
  const [inFlow, setInFlow] = useState(vendor.in_cash_settlement);
  const [share, setShare] = useState(String(vendor.bill_share_rate ?? DEFAULT_SHARE));
  const [fee, setFee] = useState(String(vendor.cash_return_fee_rate ?? DEFAULT_FEE));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      // Turning the flow on makes this vendor's older receipts need a gross amount: say how many first.
      if (inFlow && !vendor.in_cash_settlement) {
        const { older_receipts_to_correct: count } = await getVendorCashImpact(vendor.id);
        const message =
          count > 0
            ? `${count} older cash receipt${count === 1 ? "" : "s"} from this vendor will need correcting (gross amount and fee) before their UPS codes accept new cash. Turn the flow on?`
            : "No older cash receipts need correcting. Turn the flow on for this vendor?";
        if (!window.confirm(message)) return;
      }
      await onSave(inFlow ? { bill_share_rate: Number(share), cash_return_fee_rate: Number(fee) } : { bill_share_rate: null, cash_return_fee_rate: null });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  const ratesValid = share !== "" && fee !== "" && Number(share) >= 0 && Number(share) <= 100 && Number(fee) >= 0 && Number(fee) <= 100;

  return (
    <Panel>
      <h2 className="mb-5 text-sm font-medium tracking-eyebrow text-secondary">Cash settlement flow</h2>
      <div className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
        <DataField label="Optiminastic keeps on payout %" value={`${vendor.commission_rate}%`} />
        {canEdit ? (
          <>
            <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-2">
              <input type="checkbox" checked={inFlow} onChange={(e) => setInFlow(e.target.checked)} className="h-4 w-4 accent-foreground" />
              In the cash settlement flow
            </label>
            {inFlow && (
              <>
                <Field label="Bill share % (of client receipt)">
                  <input type="number" step={RATE_STEP} min={0} max={100} required value={share} onChange={(e) => setShare(e.target.value)} className={inputClass} />
                </Field>
                <Field label="Vendor keeps on cash return %">
                  <input type="number" step={RATE_STEP} min={0} max={100} required value={fee} onChange={(e) => setFee(e.target.value)} className={inputClass} />
                </Field>
              </>
            )}
          </>
        ) : (
          <>
            <DataField label="Bill share %" value={vendor.in_cash_settlement ? `${vendor.bill_share_rate}%` : "Not in the flow"} />
            <DataField label="Vendor keeps on cash return %" value={vendor.in_cash_settlement ? `${vendor.cash_return_fee_rate}%` : "-"} />
          </>
        )}
      </div>
      {canEdit && (
        <div className="mt-5 flex items-center gap-3">
          <Button size="sm" magnetic={false} onClick={save} disabled={saving || (inFlow && !ratesValid)}>
            {saving ? "Saving..." : "Save"}
          </Button>
          {error && <p role="alert" className="text-sm text-danger">{"⚠"} {error}</p>}
        </div>
      )}
    </Panel>
  );
}
