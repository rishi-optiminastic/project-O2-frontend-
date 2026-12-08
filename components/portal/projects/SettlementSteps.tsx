"use client";

import { Badge, Cell, Row, Table, type Tone } from "@/components/portal/ui";
import { formatDecimal, type SettlementStep, type StepStatus } from "@/lib/api";

const STATUS: Record<StepStatus, { label: string; tone: Tone }> = {
  matched: { label: "Matched", tone: "success" },
  short: { label: "Short", tone: "danger" },
  over: { label: "Over", tone: "danger" },
  not_yet: { label: "Not yet", tone: "neutral" },
  needs_reconciliation: { label: "Needs reconciliation", tone: "warning" },
};

const PAID_TO_VENDOR_KEY = "paid_to_vendor";

/** The settlement steps: expected, actual and difference, all exact decimals shown to the paisa. */
export function SettlementSteps({ steps }: { steps: SettlementStep[] }) {
  return (
    <Table head={["Step", "Party", "Expected", "Actual", "Difference", "Status"]}>
      {steps.map((step, i) => {
        const status = STATUS[step.status];
        const vendorTds = step.key === PAID_TO_VENDOR_KEY ? step.detail.vendor_tds : undefined;
        return (
          <Row key={`${step.key}-${step.party ?? ""}-${i}`}>
            <Cell className="font-medium">{step.label}</Cell>
            <Cell className="text-secondary">{step.party ?? "-"}</Cell>
            <Cell className="tabular-nums">{formatDecimal(step.expected)}</Cell>
            <Cell className="tabular-nums">
              {formatDecimal(step.actual)}
              {vendorTds !== undefined && <span className="block text-xs text-ink-40">Vendor TDS {formatDecimal(vendorTds)}</span>}
            </Cell>
            <Cell className="tabular-nums text-secondary">{formatDecimal(step.difference)}</Cell>
            <Cell>
              <Badge tone={status.tone}>{status.label}</Badge>
            </Cell>
          </Row>
        );
      })}
    </Table>
  );
}
