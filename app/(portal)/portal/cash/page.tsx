"use client";

import { useState } from "react";
import { Plus, Wallet } from "lucide-react";
import { PortalShell } from "@/components/portal/PortalShell";
import { PageHeading, MetricCard, Table, Row, Cell, Empty } from "@/components/portal/ui";
import { Tabs, type TabItem } from "@/components/portal/Tabs";
import { CashAgents } from "@/components/portal/cash/CashAgents";
import { CashForm } from "@/components/portal/cash/CashForm";
import { CorrectReceiptDialog } from "@/components/portal/cash/CorrectReceiptDialog";
import { OlderReceiptsPanel, receiptsToCorrect } from "@/components/portal/cash/OlderReceiptsPanel";
import { VoidedEntries } from "@/components/portal/cash/VoidedEntries";
import { VoidEntryDialog } from "@/components/portal/cash/VoidEntryDialog";
import { MonthFilter } from "@/components/portal/MonthFilter";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { useAuth } from "@/lib/auth";
import { useMonth, withMonth } from "@/lib/month";
import { formatDate, formatINR, formatRupees } from "@/lib/utils";
import { taxSplit } from "@/lib/invoice";
import { cashEntriesPath, type CashEntry, type CashMonth, type UpsCode } from "@/lib/api";
import { CASH_AGENT_ROLES, CASH_RECORD_ROLES, HISTORY_ROLES, VOID_ROLES } from "@/lib/rbac";

type View = "overview" | "IN" | "OUT" | "agents";

const VIEWS: TabItem<View>[] = [
  { key: "overview", label: "Overview" },
  { key: "IN", label: "Cash receipt" },
  { key: "OUT", label: "Cash outward" },
  { key: "agents", label: "Agents" },
];

const DESCRIPTIONS: Record<View, string> = {
  overview: "Month by month: the total invoice value raised, and the cash received and paid out.",
  IN: "Cash received from vendors through agents, against UPS codes. The amount is divided equally over the codes chosen.",
  OUT: "Cash paid out through agents, against UPS codes. The amount is divided equally over the codes chosen.",
  agents: "The people who carry cash, with their phone number and commission. Group Co is built in at 0%.",
};

export default function CashPage() {
  const [view, setView] = useState<View>("overview");
  const { hasRole } = useAuth();
  // Ops records cash without the Agents tab.
  const views = hasRole(...CASH_AGENT_ROLES) ? VIEWS : VIEWS.filter((v) => v.key !== "agents");
  return (
    <PortalShell>
      <div className="flex flex-col gap-8">
        <PageHeading
          title="Cash"
          description={DESCRIPTIONS[view]}
          action={view === "IN" || view === "OUT" ? <MonthFilter /> : undefined}
        />
        <Tabs tabs={views} active={view} onChange={setView} layoutId="cash-view" label="Cash views" />
        {view === "overview" ? <CashOverview /> : view === "agents" ? <CashAgents /> : <CashEntries key={view} direction={view} />}
      </div>
    </PortalShell>
  );
}

const monthLabel = (m: string) =>
  new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

/** Cash left after what went out. cash_paid already includes handovers to agents, so they are never subtracted again. */
const netCash = (m: CashMonth) => m.cash_received - m.cash_paid;

/** Overview: total invoice value (taxable + GST) and cash received / paid, month by month. */
function CashOverview() {
  const { data, loading } = useApi<CashMonth[]>("/cash/overview?months=12");
  const rows = data ?? [];
  const now = rows[rows.length - 1];
  const sum = (key: keyof Omit<CashMonth, "month">) => rows.reduce((s, r) => s + r[key], 0);
  const dash = (v: number) => (loading && !data ? "—" : formatRupees(v));

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Total invoice value"
          tone="info"
          value={dash(now?.invoice_total ?? 0)}
          sub={`${now ? monthLabel(now.month) : "This month"} · ${taxSplit(now?.invoice_taxable ?? 0, now?.invoice_gst ?? 0)}`}
        />
        <MetricCard label="Cash received" tone="success" value={dash(now?.cash_received ?? 0)} sub={`This month · ${formatRupees(sum("cash_received"))} in 12 months`} />
        <MetricCard label="Cash paid out (incl. handovers)" tone="warning" value={dash(now?.cash_paid ?? 0)} sub={`This month · ${formatRupees(sum("cash_paid"))} in 12 months`} />
        <MetricCard label="Of which handed to agents" tone="info" value={dash(now?.handed_to_agents ?? 0)} sub={`This month · ${formatRupees(sum("handed_to_agents"))} in 12 months`} />
      </div>

      {loading && !data ? (
        <Empty message="Loading the overview…" />
      ) : (
        <Table head={["Month", "Invoices", "Total invoice value", "Taxable", "GST", "Cash received", "Cash paid out (incl. handovers)", "Of which handed to agents", "Net cash"]}>
          {[...rows].reverse().map((r) => (
            <Row key={r.month}>
              <Cell className="font-medium">{monthLabel(r.month)}</Cell>
              <Cell className="tabular-nums text-secondary">{r.invoice_count}</Cell>
              <Cell className="tabular-nums font-medium">{formatINR(r.invoice_total)}</Cell>
              <Cell className="tabular-nums text-ink-40">{formatINR(r.invoice_taxable)}</Cell>
              <Cell className="tabular-nums text-ink-40">{formatINR(r.invoice_gst)}</Cell>
              <Cell className="tabular-nums">{formatRupees(r.cash_received)}</Cell>
              <Cell className="tabular-nums">{formatRupees(r.cash_paid)}</Cell>
              <Cell className="tabular-nums">{formatRupees(r.handed_to_agents)}</Cell>
              <Cell className={`tabular-nums font-medium ${netCash(r) < 0 ? "text-danger" : ""}`}>{formatRupees(netCash(r))}</Cell>
            </Row>
          ))}
          <Row>
            <Cell className="font-medium">Last 12 months</Cell>
            <Cell className="tabular-nums text-secondary">{sum("invoice_count")}</Cell>
            <Cell className="tabular-nums font-medium">{formatINR(sum("invoice_total"))}</Cell>
            <Cell className="tabular-nums text-ink-40">{formatINR(sum("invoice_taxable"))}</Cell>
            <Cell className="tabular-nums text-ink-40">{formatINR(sum("invoice_gst"))}</Cell>
            <Cell className="tabular-nums font-medium">{formatRupees(sum("cash_received"))}</Cell>
            <Cell className="tabular-nums font-medium">{formatRupees(sum("cash_paid"))}</Cell>
            <Cell className="tabular-nums font-medium">{formatRupees(sum("handed_to_agents"))}</Cell>
            <Cell className="tabular-nums font-medium">{formatRupees(sum("cash_received") - sum("cash_paid"))}</Cell>
          </Row>
        </Table>
      )}
    </div>
  );
}

/** Cash receipt or Cash outward: the month's entries and a form to record one. */
function CashEntries({ direction }: { direction: "IN" | "OUT" }) {
  const { hasRole } = useAuth();
  const canRecord = hasRole(...CASH_RECORD_ROLES);
  const canCorrect = hasRole(...HISTORY_ROLES);
  const canVoid = hasRole(...VOID_ROLES);
  const showActions = canCorrect || canVoid;
  const [month] = useMonth();
  const { data, loading, refetch } = useApi<CashEntry[]>(withMonth(cashEntriesPath({ direction }), month));
  const { data: voided, refetch: refetchVoided } = useApi<CashEntry[]>(cashEntriesPath({ direction, voided: true }));
  const isIn = direction === "IN";
  // Older receipts to correct are found across all months, not just the one on screen.
  const { data: codes, refetch: refetchCodes } = useApi<UpsCode[]>(isIn ? "/cash/codes" : null);
  const { data: allReceipts, refetch: refetchAll } = useApi<CashEntry[]>(isIn ? cashEntriesPath({ direction }) : null);
  const [open, setOpen] = useState(false);
  const [voiding, setVoiding] = useState<{ entry: CashEntry; replace: boolean }>();
  const [replacing, setReplacing] = useState<CashEntry>();
  const [correcting, setCorrecting] = useState<CashEntry>();
  const rows = data ?? [];
  const total = rows.reduce((s, e) => s + e.amount, 0);
  const toCorrect = receiptsToCorrect(allReceipts ?? [], codes ?? []);
  const correctable = new Set(toCorrect.map((e) => e.id));

  function reload() {
    refetch();
    refetchVoided();
    refetchCodes();
    refetchAll();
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
            value={loading && !data ? "—" : formatRupees(total)}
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
        <Table head={["Date", "Agent", ...(isIn ? ["Vendor"] : []), "UPS codes", "Amount", ...(isIn ? ["Gross"] : []), "Commission", "Note", ...(showActions ? [""] : [])]}>
          {rows.map((e) => (
            <Row key={e.id}>
              <Cell className="text-ink-40">{formatDate(e.entry_date)}</Cell>
              <Cell className="font-medium">{e.agent_name ?? "-"}</Cell>
              {isIn && <Cell className="text-secondary">{e.vendor_name ?? "-"}</Cell>}
              <Cell>
                <div className="flex flex-col gap-0.5">
                  {e.lines.map((l) => (
                    <span key={l.assignment_id} className="text-xs">
                      <span className="font-mono">{l.code}</span> <span className="text-ink-40">{formatRupees(l.amount)}</span>
                    </span>
                  ))}
                  {e.replaces_entry_id && <span className="text-xs text-ink-40">Replaces #{e.replaces_entry_id}</span>}
                </div>
              </Cell>
              <Cell className="tabular-nums font-medium">{formatRupees(e.amount)}</Cell>
              {isIn && <Cell className="tabular-nums text-secondary">{e.gross_amount === null ? "-" : formatRupees(e.gross_amount)}</Cell>}
              <Cell className="tabular-nums text-secondary">
                {e.commission_amount > 0 ? `${formatRupees(e.commission_amount)} (${e.commission_rate}%)` : "-"}
              </Cell>
              <Cell className="max-w-[220px] truncate text-secondary">{e.note || "-"}</Cell>
              {showActions && (
                <Cell>
                  <div className="flex gap-2">
                    {canCorrect && correctable.has(e.id) && (
                      <Button size="sm" variant="secondary" magnetic={false} onClick={() => setCorrecting(e)}>
                        Correct
                      </Button>
                    )}
                    {canVoid && (
                      <>
                        <Button size="sm" variant="secondary" magnetic={false} onClick={() => setVoiding({ entry: e, replace: false })}>
                          Void
                        </Button>
                        <Button size="sm" variant="secondary" magnetic={false} onClick={() => setVoiding({ entry: e, replace: true })}>
                          Void and replace
                        </Button>
                      </>
                    )}
                  </div>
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

      {isIn && <OlderReceiptsPanel codes={codes ?? []} receipts={toCorrect} canCorrect={canCorrect} onCorrect={setCorrecting} />}
      <VoidedEntries rows={voided ?? []} />

      <CashForm key="new" direction={direction} open={open} onOpenChange={setOpen} onSaved={reload} />
      {replacing && (
        <CashForm
          key={replacing.id}
          direction={direction}
          open
          replaces={replacing}
          onOpenChange={(v) => !v && setReplacing(undefined)}
          onSaved={reload}
        />
      )}
      {voiding && (
        <VoidEntryDialog
          entry={voiding.entry}
          replace={voiding.replace}
          onClose={() => setVoiding(undefined)}
          onDone={(voidedEntry) => {
            setVoiding(undefined);
            reload();
            if (voiding.replace) setReplacing(voidedEntry);
          }}
        />
      )}
      {correcting && (
        <CorrectReceiptDialog
          entry={correcting}
          onClose={() => setCorrecting(undefined)}
          onDone={() => {
            setCorrecting(undefined);
            reload();
          }}
        />
      )}
    </div>
  );
}
