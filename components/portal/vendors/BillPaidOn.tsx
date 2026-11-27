import { formatDate } from "@/lib/utils";

/** "Paid 12 Nov 2026" under a vendor bill's status: when the latest payout on it was released. */
export function BillPaidOn({ paidAt, fullyPaid }: { paidAt?: string | null; fullyPaid: boolean }) {
  if (!paidAt) return null;
  return (
    <span className="mt-1 block text-xs tabular-nums text-ink-40">
      {fullyPaid ? "Paid" : "Last paid"} {formatDate(paidAt)}
    </span>
  );
}
