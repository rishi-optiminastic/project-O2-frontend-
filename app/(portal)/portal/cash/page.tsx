"use client";

import { useState } from "react";
import { Plus, Trash2, Wallet } from "lucide-react";
import { PortalShell } from "@/components/portal/PortalShell";
import { PageHeading, MetricCard, Table, Row, Cell, Empty } from "@/components/portal/ui";
import { Tabs, type TabItem } from "@/components/portal/Tabs";
import { CashAgents } from "@/components/portal/cash/CashAgents";
import { CashForm } from "@/components/portal/cash/CashForm";
import { MonthFilter } from "@/components/portal/MonthFilter";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { useAuth } from "@/lib/auth";
import { useMonth, withMonth } from "@/lib/month";
import { formatDate, formatINR } from "@/lib/utils";
import { taxSplit } from "@/lib/invoice";
import { api, ApiError, type CashEntry, type CashMonth } from "@/lib/api";

type View = "overview" | "IN" | "OUT" | "agents";

const VIEWS: TabItem<View>[] = [
  { key: "overview", label: "Overview" },
  { key: "IN", label: "Cash receipt" },
  { key: "OUT", label: "Cash outward" },
  { key: "agents", label: "Cash agents" },
];

const DESCRIPTIONS: Record<View, string> = {
  overview: "Month by month: the total invoice value raised, and the cash received and paid out.",
  IN: "Cash received from vendors through cash agents, against UPS codes. The amount is divided equally over the codes chosen.",
  OUT: "Cash paid out through cash agents, against UPS codes. The amount is divided equally over the codes chosen.",
  agents: "The people who carry cash, with their phone number and commission. Group Co is built in at 0%.",
};

export default function CashPage() {
  const [view, setView] = useState<View>("overview");
  return (
    <PortalShell>
      <div className="flex flex-col gap-8">
        <PageHeading
          title="Cash"
          description={DESCRIPTIONS[view]}
          action={view === "IN" || view === "OUT" ? <MonthFilter /> : undefined}
        />
        <Tabs tabs={VIEWS} active={view} onChange={setView} layoutId="cash-view" label="Cash views" />
        {view === "overview" ? <CashOverview /> : view === "agents" ? <CashAgents /> : <CashEntries key={view} direction={view} />}
      </div>
    </PortalShell>
  );
}

const monthLabel = (m: string) =>
  new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

/** Overview: total invoice value (taxable + GST) and cash received / paid, month by month. */
function CashOverview() {
  const { data, loading } = useApi<CashMonth[]>("/cash/overview?months=12");
  const rows = data ?? [];
  const now = rows[rows.length - 1];
  const sum = (key: keyof Omit<CashMonth, "month">) => rows.reduce((s, r) => s + r[key], 0);
  const dash = (v: number) => (loading && !data ? "—" : formatINR(v));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <MetricCard
          label="Total invoice value"
          tone="info"
          value={dash(now?.invoice_total ?? 0)}
          sub={`${now ? monthLabel(now.month) : "This month"} · ${taxSplit(now?.invoice_taxable ?? 0, now?.invoice_gst ?? 0)}`}
        />
        <MetricCard label="Cash received" tone="success" value={dash(now?.cash_received ?? 0)} sub={`This month · ${formatINR(sum("cash_received"))} in 12 months`} />
        <MetricCard label="Cash paid out" tone="warning" value={dash(now?.cash_paid ?? 0)} sub={`This month · ${formatINR(sum("cash_paid"))} in 12 months`} />
      </div>

      {loading && !data ? (
        <Empty message="Loading the overview…" />
      ) : (
        <Table head={["Month", "Invoices", "Total invoice value", "Taxable", "GST", "Cash received", "Cash paid out", "Net cash"]}>
          {[...rows].reverse().map((r) => (
            <Row key={r.month}>
              <Cell className="font-medium">{monthLabel(r.month)}</Cell>
              <Cell className="tabular-nums text-secondary">{r.invoice_count}</Cell>
              <Cell className="tabular-nums font-medium">{formatINR(r.invoice_total)}</Cell>
              <Cell className="tabular-nums text-ink-40">{formatINR(r.invoice_taxable)}</Cell>
              <Cell className="tabular-nums text-ink-40">{formatINR(r.invoice_gst)}</Cell>
              <Cell className="tabular-nums">{formatINR(r.cash_received)}</Cell>
              <Cell className="tabular-nums">{formatINR(r.cash_paid)}</Cell>
              <Cell className={`tabular-nums font-medium ${r.cash_received - r.cash_paid < 0 ? "text-danger" : ""}`}>
                {formatINR(r.cash_received - r.cash_paid)}
              </Cell>
            </Row>
          ))}
          <Row>
            <Cell className="font-medium">Last 12 months</Cell>
            <Cell className="tabular-nums text-secondary">{sum("invoice_count")}</Cell>
            <Cell className="tabular-nums font-medium">{formatINR(sum("invoice_total"))}</Cell>
            <Cell className="tabular-nums text-ink-40">{formatINR(sum("invoice_taxable"))}</Cell>
            <Cell className="tabular-nums text-ink-40">{formatINR(sum("invoice_gst"))}</Cell>
            <Cell className="tabular-nums font-medium">{formatINR(sum("cash_received"))}</Cell>
            <Cell className="tabular-nums font-medium">{formatINR(sum("cash_paid"))}</Cell>
            <Cell className="tabular-nums font-medium">{formatINR(sum("cash_received") - sum("cash_paid"))}</Cell>
          </Row>
        </Table>
      )}
    </div>
  );
}

/** Cash receipt or Cash outward: the month's entries and a form to record one. */
function CashEntries({ direction }: { direction: "IN" | "OUT" }) {
  const { hasRole } = useAuth();
  const canRecord = hasRole("ADMIN_CEO", "CFO", "FINANCE_MANAGER", "FINANCE_EXECUTIVE");
  const canDelete = hasRole("ADMIN_CEO", "CFO", "FINANCE_MANAGER");
  const [month] = useMonth();
  const { data, loading, refetch } = useApi<CashEntry[]>(withMonth(`/cash?direction=${direction}`, month));
  const [open, setOpen] = useState(false);
  const isIn = direction === "IN";
  const rows = data ?? [];
  const total = rows.reduce((s, e) => s + e.amount, 0);

  async function remove(entry: CashEntry) {
    if (!window.confirm(`Delete this cash entry of ${formatINR(entry.amount)}?`)) return;
    try {
      await api.del(`/cash/${entry.id}`);
      refetch();
    } catch (err) {
      window.alert(err instanceof ApiError ? err.message : "Could not delete the entry");
    }
  }

  const recordButton = canRecord && (
    <Button size="sm" magnetic={false} onClick={() => setOpen(true)}>
      <Plus className="h-4 w-4" /> {isIn ? "Record cash receipt" : "Record cash outward"}
    </Button>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-4 sm:max-w-xl sm:grid-cols-2">
          <MetricCard
            label={isIn ? "Cash received" : "Cash paid out"}
            tone={isIn ? "success" : "warning"}
            value={loading && !data ? "—" : formatINR(total)}
            sub={`${rows.length} entr${rows.length === 1 ? "y" : "ies"}`}
          />
          <MetricCard
            label="UPS codes"
            value={loading && !data ? "—" : String(new Set(rows.flatMap((e) => e.lines.map((l) => l.code))).size)}
            sub={isIn ? "Cash received against" : "Cash paid out against"}
          />
        </div>
        {recordButton}
      </div>

      {loading && !data ? (
        <Empty message="Loading cash entries…" />
      ) : rows.length > 0 ? (
        <Table head={["Date", "Cash agent", ...(isIn ? ["Vendor"] : []), "UPS codes", "Amount", "Commission", "Note", ...(canDelete ? [""] : [])]}>
          {rows.map((e) => (
            <Row key={e.id}>
              <Cell className="text-ink-40">{formatDate(e.entry_date)}</Cell>
              <Cell className="font-medium">{e.agent_name ?? "-"}</Cell>
              {isIn && <Cell className="text-secondary">{e.vendor_name ?? "-"}</Cell>}
              <Cell>
                <div className="flex flex-col gap-0.5">
                  {e.lines.map((l) => (
                    <span key={l.assignment_id} className="text-xs">
                      <span className="font-mono">{l.code}</span> <span className="text-ink-40">{formatINR(l.amount)}</span>
                    </span>
                  ))}
                </div>
              </Cell>
              <Cell className="tabular-nums font-medium">{formatINR(e.amount)}</Cell>
              <Cell className="tabular-nums text-secondary">
                {e.commission_amount > 0 ? `${formatINR(e.commission_amount)} (${e.commission_rate}%)` : "-"}
              </Cell>
              <Cell className="max-w-[220px] truncate text-secondary">{e.note || "-"}</Cell>
              {canDelete && (
                <Cell>
                  <button
                    type="button"
                    onClick={() => remove(e)}
                    aria-label="Delete entry"
                    className="rounded-md p-1.5 text-ink-40 transition-colors hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </Cell>
              )}
            </Row>
          ))}
        </Table>
      ) : (
        <Empty
          icon={<Wallet className="h-5 w-5" />}
          message={isIn ? "No cash received this month." : "No cash paid out this month."}
          action={recordButton || undefined}
        />
      )}

      <CashForm direction={direction} open={open} onOpenChange={setOpen} onSaved={refetch} />
    </div>
  );
}
