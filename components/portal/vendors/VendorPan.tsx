"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Badge } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { formatDate } from "@/lib/utils";
import { api, ApiError, NO_PAN_TDS_RATE, type PanStatus, type Vendor } from "@/lib/api";

const STATUS: Record<PanStatus, { label: string; tone: "success" | "danger" }> = {
  operative: { label: "Operative", tone: "success" },
  inoperative: { label: "Inoperative", tone: "danger" },
  invalid: { label: "Invalid", tone: "danger" },
};

/**
 * The vendor's PAN with the result of the PAN check. An inoperative PAN (not linked to
 * Aadhaar) or an invalid one means TDS at 20% on the vendor's invoices.
 */
export function VendorPan({ vendor, canCheck, onChecked }: { vendor: Vendor; canCheck: boolean; onChecked: (v: Vendor) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = vendor.pan_status ? STATUS[vendor.pan_status] : null;
  const pan = vendor.pan ?? vendor.gst_number?.slice(2, 12) ?? null;

  async function check() {
    setBusy(true);
    setError(null);
    try {
      onChecked(await api.post<Vendor>(`/vendors/${vendor.id}/pan-check`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not check the PAN");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="flex flex-col gap-1.5">
      <span className="font-mono">{pan ?? "—"}</span>
      {status ? (
        <span className="flex flex-wrap items-center gap-2 font-sans text-xs">
          <Badge tone={status.tone}>{status.label}</Badge>
          {vendor.pan_checked_at && <span className="text-ink-40">checked {formatDate(vendor.pan_checked_at)}</span>}
        </span>
      ) : (
        pan && <span className="font-sans text-xs text-ink-40">Not checked yet</span>
      )}
      {status && status.tone === "danger" && (
        <span className="font-sans text-xs text-danger">TDS at {NO_PAN_TDS_RATE}% on this vendor&apos;s invoices.</span>
      )}
      {canCheck && pan && (
        <Button size="sm" variant="ghost" magnetic={false} disabled={busy} onClick={check} className="self-start font-sans">
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} /> {busy ? "Checking…" : "Check PAN"}
        </Button>
      )}
      {error && (
        <span role="alert" className="font-sans text-xs text-danger">
          ⚠ {error}
        </span>
      )}
    </span>
  );
}
