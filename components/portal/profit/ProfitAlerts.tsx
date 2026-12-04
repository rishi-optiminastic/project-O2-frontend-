"use client";

import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Panel, Table, Row, Cell } from "@/components/portal/ui";
import { formatINR } from "@/lib/utils";
import type { ProfitOverview, ProjectProfit } from "@/lib/api";

/** Who sees profit and its alerts (mirrors PROFIT_ROLES in the backend). */
export const PROFIT_ROLES = ["ADMIN_CEO", "CFO"] as const;

/** "5.2%", or a dash when nothing is billed yet. */
export function rateText(rate: number | null): string {
  return rate === null ? "-" : `${rate.toLocaleString("en-IN", { maximumFractionDigits: 2 })}%`;
}

function levelText(p: ProjectProfit, overview: ProfitOverview): string {
  if (p.level === "below_minimum") return p.profit_rate === null ? "Costs, nothing billed" : `Under ${overview.minimum_rate}% minimum`;
  return `Under ${overview.alert_rate}%`;
}

/**
 * The projects whose profit (client invoices less vendor invoices, before GST) is under the
 * CEO alert rate, lowest first. Under the minimum rate is shown in red. Nothing renders when
 * every project is healthy.
 */
export function ProfitAlerts({ overview }: { overview: ProfitOverview }) {
  const rows = overview.low_profit_projects;
  if (rows.length === 0) return null;
  const belowMinimum = rows.filter((r) => r.level === "below_minimum").length;
  return (
    <Panel>
      <div role="alert" className="mb-5 flex items-start gap-3">
        <AlertTriangle className={`mt-0.5 h-5 w-5 shrink-0 ${belowMinimum ? "text-danger" : "text-warning"}`} />
        <div>
          <h2 className="text-sm font-medium tracking-eyebrow text-secondary">PROFIT ALERT</h2>
          <p className="mt-1 text-sm text-secondary">
            {rows.length} project{rows.length === 1 ? " is" : "s are"} under {overview.alert_rate}% profit
            {belowMinimum > 0 && `, ${belowMinimum} under the ${overview.minimum_rate}% minimum`}. Profit is client invoices less vendor
            invoices, before GST.
          </p>
        </div>
      </div>
      <Table head={["Project", "Client", "Client invoices", "Vendor invoices", "Profit", "Rate", ""]}>
        {rows.map((p) => (
          <Row key={p.project_id}>
            <Cell className="font-medium">
              <Link href={`/portal/projects/${p.project_id}`} className="underline-offset-4 hover:underline">
                {p.code}
              </Link>
              <span className="block text-xs font-light text-ink-40">{p.title}</span>
            </Cell>
            <Cell className="text-secondary">{p.client_name ?? "-"}</Cell>
            <Cell className="tabular-nums">{formatINR(p.billed)}</Cell>
            <Cell className="tabular-nums">{formatINR(p.vendor_cost)}</Cell>
            <Cell className={`tabular-nums font-medium ${p.profit < 0 ? "text-danger" : ""}`}>{formatINR(p.profit)}</Cell>
            <Cell className={`tabular-nums ${p.level === "below_minimum" ? "text-danger" : "text-warning"}`}>{rateText(p.profit_rate)}</Cell>
            <Cell className={`text-xs ${p.level === "below_minimum" ? "text-danger" : "text-warning"}`}>{levelText(p, overview)}</Cell>
          </Row>
        ))}
      </Table>
    </Panel>
  );
}
