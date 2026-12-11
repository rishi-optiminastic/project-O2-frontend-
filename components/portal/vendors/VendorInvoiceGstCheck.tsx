"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Badge, type Tone } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { formatDate } from "@/lib/utils";
import { api, ApiError, type GstCheckStatus, type VendorInvoice } from "@/lib/api";

const STATUS: Record<GstCheckStatus, { label: string; tone: Tone }> = {
  ok: { label: "GST OK", tone: "success" },
  warning: { label: "GST warning", tone: "warning" },
  unavailable: { label: "Check unavailable", tone: "neutral" },
};

/** The badge for the GST check on a vendor invoice; its message is the tooltip. Nothing for a bill without a GSTIN. */
export function GstCheckBadge({ invoice }: { invoice: VendorInvoice }) {
  if (!invoice.vendor_gstin) return null;
  const status = invoice.gst_check_status ? STATUS[invoice.gst_check_status] : null;
  if (!status) return <span className="text-xs text-ink-40">GST not checked</span>;
  return (
    <span title={invoice.gst_check_message ?? undefined}>
      <Badge tone={status.tone}>{status.label}</Badge>
    </span>
  );
}

/**
 * The GST check on a vendor invoice: was the vendor's GSTIN active on the invoice date, and are
 * its GSTR-1 and GSTR-3B filed? A warning only; the bill is always saved.
 */
export function VendorInvoiceGstCheck({
  invoice,
  canCheck,
  onChecked,
}: {
  invoice: VendorInvoice;
  canCheck: boolean;
  onChecked: (inv: VendorInvoice) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!invoice.vendor_gstin) return <span className="text-xs text-ink-40">No GSTIN</span>;
  const warning = invoice.gst_check_status === "warning";

  async function recheck() {
    setBusy(true);
    setError(null);
    try {
      onChecked(await api.post<VendorInvoice>(`/vendors/invoices/${invoice.id}/gst-check`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not run the GST check");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="flex max-w-xs flex-col gap-1.5">
      <span className="flex flex-wrap items-center gap-2 text-xs">
        <GstCheckBadge invoice={invoice} />
        {invoice.gst_checked_at && <span className="text-ink-40">checked {formatDate(invoice.gst_checked_at)}</span>}
      </span>
      {invoice.gst_check_message && (
        <span className={`text-xs ${warning ? "text-warning" : "text-ink-40"}`}>{invoice.gst_check_message}</span>
      )}
      {canCheck && (
        <Button size="sm" variant="ghost" magnetic={false} disabled={busy} onClick={recheck} className="self-start">
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} /> {busy ? "Checking…" : "Re-check GST"}
        </Button>
      )}
      {error && (
        <span role="alert" className="text-xs text-danger">
          {error}
        </span>
      )}
    </span>
  );
}
