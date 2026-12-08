"use client";

import { Badge, Cell, Row, Table } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { formatDate, formatINR } from "@/lib/utils";
import type { CashEntry, UpsCode } from "@/lib/api";

/** Older receipts (no gross) on a code that needs reconciliation: the ones Finance must correct. */
export function receiptsToCorrect(entries: CashEntry[], codes: UpsCode[]): CashEntry[] {
  const flagged = new Set(codes.filter((c) => c.needs_reconciliation).map((c) => c.code));
  return entries.filter(
    (e) => e.direction === "IN" && e.voided_at === null && e.gross_amount === null && e.lines.some((l) => flagged.has(l.code)),
  );
}

/**
 * UPS codes marked "Needs reconciliation", and each older receipt on them with a Correct action.
 * New cash is refused on a flagged code until every such receipt is corrected.
 */
export function OlderReceiptsPanel({
  codes,
  receipts,
  canCorrect,
  onCorrect,
}: {
  codes: UpsCode[];
  receipts: CashEntry[];
  canCorrect: boolean;
  onCorrect: (entry: CashEntry) => void;
}) {
  const flagged = codes.filter((c) => c.needs_reconciliation);
  if (flagged.length === 0) return null;

  return (
    <section className="flex flex-col gap-4" aria-label="UPS codes needing reconciliation">
      <h2 className="text-sm font-medium tracking-eyebrow text-secondary">Needs reconciliation</h2>
      <p className="text-sm font-light text-secondary">
        These UPS codes carry older receipts from a vendor in the cash settlement flow with no gross amount. New cash is refused on them until each receipt is corrected.
      </p>
      <Table head={["UPS code", "Project", "Vendor", "Status"]}>
        {flagged.map((c) => (
          <Row key={c.id}>
            <Cell className="font-mono text-xs">{c.code}</Cell>
            <Cell>{c.project_title}</Cell>
            <Cell className="text-secondary">{c.vendor_name}</Cell>
            <Cell>
              <Badge tone="warning">Needs reconciliation</Badge>
            </Cell>
          </Row>
        ))}
      </Table>
      {receipts.length > 0 && (
        <Table head={["Date", "Vendor", "UPS codes", "Received", ...(canCorrect ? [""] : [])]}>
          {receipts.map((e) => (
            <Row key={e.id}>
              <Cell className="text-ink-40">{formatDate(e.entry_date)}</Cell>
              <Cell>{e.vendor_name ?? "-"}</Cell>
              <Cell className="font-mono text-xs">{e.lines.map((l) => l.code).join(", ")}</Cell>
              <Cell className="tabular-nums">{formatINR(e.amount)}</Cell>
              {canCorrect && (
                <Cell>
                  <Button size="sm" variant="secondary" magnetic={false} onClick={() => onCorrect(e)}>
                    Correct
                  </Button>
                </Cell>
              )}
            </Row>
          ))}
        </Table>
      )}
    </section>
  );
}
