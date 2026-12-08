"use client";

import { ReasonDialog } from "@/components/portal/ReasonDialog";
import { formatDate, formatINR } from "@/lib/utils";
import { voidCashEntry, type CashEntry } from "@/lib/api";

/**
 * Void a cash entry with a reason. The original stays on record, unchanged.
 * With `replace`, the page then opens the record form filled from this entry.
 */
export function VoidEntryDialog({
  entry,
  replace,
  onDone,
  onClose,
}: {
  entry: CashEntry;
  replace: boolean;
  onDone: (voided: CashEntry) => void;
  onClose: () => void;
}) {
  return (
    <ReasonDialog
      title={replace ? "Void and replace entry" : "Void entry"}
      description={`${formatINR(entry.amount)} on ${formatDate(entry.entry_date)}. The entry stays on record, marked void, and no longer counts.${replace ? " You then record its replacement." : ""}`}
      submitLabel={replace ? "Void and replace" : "Void entry"}
      onClose={onClose}
      onSubmit={async (reason) => {
        onDone(await voidCashEntry(entry.id, reason));
      }}
    />
  );
}
