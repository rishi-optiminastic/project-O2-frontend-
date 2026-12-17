"use client";

import { Cell, Row, Table } from "@/components/portal/ui";
import { formatDate, formatRupees } from "@/lib/utils";
import type { CashEntry } from "@/lib/api";

/** Voided entries, with who voided them, when and why. */
export function VoidedEntries({ rows }: { rows: CashEntry[] }) {
  if (rows.length === 0) return null;

  return (
    <section className="flex flex-col gap-4" aria-label="Voided entries">
      <h2 className="text-sm font-medium tracking-eyebrow text-secondary">Voided</h2>
      <Table head={["Entry", "Date", "Agent", "Amount", "Voided by", "Reason", "Replacement"]}>
        {rows.map((e) => (
          <Row key={e.id}>
            <Cell className="font-mono text-xs">#{e.id}</Cell>
            <Cell className="text-ink-40">{formatDate(e.entry_date)}</Cell>
            <Cell>{e.agent_name ?? "-"}</Cell>
            <Cell className="tabular-nums line-through">{formatRupees(e.amount)}</Cell>
            <Cell className="text-secondary">
              {e.voided_by_name ?? "-"}
              {e.voided_at && <span className="block text-xs text-ink-40">{formatDate(e.voided_at)}</span>}
            </Cell>
            <Cell className="max-w-[260px] whitespace-normal text-secondary">{e.void_reason ?? "-"}</Cell>
            <Cell className="text-secondary">{e.replaced_by_entry_id ? `Replaced by #${e.replaced_by_entry_id}` : "-"}</Cell>
          </Row>
        ))}
      </Table>
    </section>
  );
}
