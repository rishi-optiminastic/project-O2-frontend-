"use client";

import { useState } from "react";
import { CaGateCard } from "@/components/portal/projects/CaGateCard";
import { HandoversPanel } from "@/components/portal/projects/HandoversPanel";
import { ReconcileDialog } from "@/components/portal/projects/ReconcileDialog";
import { SettlementSteps } from "@/components/portal/projects/SettlementSteps";
import { SnapshotVersions } from "@/components/portal/projects/SnapshotVersions";
import { ReasonDialog } from "@/components/portal/ReasonDialog";
import { Badge, Cell, Empty, Panel, Row, StatusPill, Table } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/lib/auth";
import { FINALIZE_ROLES, RECONCILE_ROLES, REOPEN_ROLES } from "@/lib/rbac";
import { useApi } from "@/lib/useApi";
import {
  ApiError,
  finalizeSettlement,
  formatDecimal,
  reopenSettlement,
  unreconcileSettlement,
  type BillAllocationSource,
  type Handover,
  type SettlementVersions,
  type SettlementView,
} from "@/lib/api";

const NOT_CLEARED = "Not cleared for live use. Pending CA review.";

const SOURCE_LABEL: Record<BillAllocationSource, string> = {
  bill_line_allocation: "Split by bill lines",
  single_project_bill: "Whole bill, single project",
  needs_reconciliation: "Needs reconciliation",
};

/** Labels for the reconciliation lines, by the key the API sends. Unknown keys fall back to a readable form of the key. */
const RECONCILIATION_LABEL: Record<string, string> = {
  bank_receipts: "Bank receipts",
  paid_to_participating_vendors: "Paid to participating vendors",
  paid_to_other_vendors: "Paid to other vendors (normal project expenses)",
  bank_retained: "Bank retained",
  cash_received: "Cash received",
  handed_to_agents: "Handed to agents",
  cash_in_hand: "Cash in hand",
  vendor_tds_to_deposit: "Vendor TDS to deposit",
  net_gst: "Net GST",
  optiminastic_commission_on_payouts: "Optiminastic commission on payouts",
};

const reconciliationLabel = (key: string) => RECONCILIATION_LABEL[key] ?? key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

type Dialog = "reconcile" | "unreconcile" | "reopen" | null;

/** The project's Settlement tab: clearance, status actions, steps, bills, reconciliation, handovers and versions. */
export function SettlementTab({ projectId }: { projectId: number }) {
  const { hasRole } = useAuth();
  const { data: view, error: loadError, refetch } = useApi<SettlementView>(`/projects/${projectId}/settlement`);
  const { data: versions, refetch: refetchVersions } = useApi<SettlementVersions>(`/projects/${projectId}/settlement/versions`);
  const { data: handovers, refetch: refetchHandovers } = useApi<Handover[]>(`/projects/${projectId}/handovers`);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function reloadAll() {
    refetch();
    refetchVersions();
    refetchHandovers();
  }

  if (!view) return <Empty message={loadError ?? "Loading the settlement..."} />;

  const { settlement } = view;
  const finalized = view.status === "Finalized";
  const canFinalize = hasRole(...FINALIZE_ROLES) && view.status === "Reconciled";

  async function finalize() {
    setBusy(true);
    setError(null);
    try {
      await finalizeSettlement(projectId);
      reloadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not finalize");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      {!view.cleared && (
        <>
          <p role="status" className="rounded-xl border border-warning-line bg-warning-soft px-4 py-3 text-sm font-medium text-warning">
            {NOT_CLEARED}
          </p>
          <CaGateCard onChanged={reloadAll} />
        </>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <StatusPill status={view.status} />
        {view.current_version !== null && <span className="text-xs text-ink-40">Version {view.current_version}</span>}
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          {hasRole(...RECONCILE_ROLES) && view.status === "Draft" && (
            <Button size="sm" magnetic={false} onClick={() => setDialog("reconcile")}>
              Reconcile
            </Button>
          )}
          {hasRole(...RECONCILE_ROLES) && view.status === "Reconciled" && (
            <Button size="sm" variant="secondary" magnetic={false} onClick={() => setDialog("unreconcile")}>
              Un-reconcile
            </Button>
          )}
          {canFinalize && (
            <Button size="sm" magnetic={false} disabled={busy || !view.cleared} title={view.cleared ? undefined : NOT_CLEARED} onClick={finalize}>
              {busy ? "Finalizing..." : "Finalize"}
            </Button>
          )}
          {hasRole(...REOPEN_ROLES) && finalized && (
            <Button size="sm" variant="secondary" magnetic={false} onClick={() => setDialog("reopen")}>
              Reopen
            </Button>
          )}
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{"⚠"} {error}</p>}

      {settlement.blockers.length > 0 && (
        <Panel>
          <h2 className="mb-3 text-sm font-medium tracking-eyebrow text-danger">Blockers</h2>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            {settlement.blockers.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </Panel>
      )}

      {view.changed_since_finalized.length > 0 && (
        <Panel>
          <h2 className="mb-3 text-sm font-medium tracking-eyebrow text-warning">Records changed since finalized</h2>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            {view.changed_since_finalized.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </Panel>
      )}

      <SettlementSteps steps={settlement.steps} />

      {settlement.information.length > 0 && (
        <section aria-label="For information" className="flex flex-col gap-2">
          <h2 className="text-sm font-medium tracking-eyebrow text-secondary">For information</h2>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink-40">
            {settlement.information.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </section>
      )}

      {settlement.bill_allocations.length > 0 && (
        <section aria-label="Vendor bills" className="flex flex-col gap-4">
          <h2 className="text-sm font-medium tracking-eyebrow text-secondary">Vendor bills</h2>
          <Table head={["Bill", "Source", "Taxable", "GST", "TDS", "Problem"]}>
            {settlement.bill_allocations.map((b) => (
              <Row key={b.bill_id}>
                <Cell className="font-medium">{b.number ?? `#${b.bill_id}`}</Cell>
                <Cell>
                  <Badge tone={b.source === null || b.source === "needs_reconciliation" ? "warning" : "neutral"}>{b.source ? SOURCE_LABEL[b.source] : "Needs reconciliation"}</Badge>
                </Cell>
                <Cell className="tabular-nums">{formatDecimal(b.taxable)}</Cell>
                <Cell className="tabular-nums">{formatDecimal(b.gst)}</Cell>
                <Cell className="tabular-nums">{formatDecimal(b.tds)}</Cell>
                <Cell className="max-w-[320px] whitespace-normal text-secondary">{b.problem ?? "-"}</Cell>
              </Row>
            ))}
          </Table>
        </section>
      )}

      <section aria-label="Bank and cash reconciliation" className="flex flex-col gap-4">
        <h2 className="text-sm font-medium tracking-eyebrow text-secondary">Bank and cash reconciliation</h2>
        <Table head={["Line", "Amount"]}>
          {Object.entries(settlement.reconciliation).map(([key, amount]) => (
            <Row key={key}>
              <Cell>{reconciliationLabel(key)}</Cell>
              <Cell className="tabular-nums font-medium">{formatDecimal(amount)}</Cell>
            </Row>
          ))}
        </Table>
      </section>

      <HandoversPanel projectId={projectId} handovers={handovers ?? []} finalized={finalized} onChanged={reloadAll} />

      {versions && <SnapshotVersions projectId={projectId} versions={versions} />}

      {dialog === "reconcile" && (
        <ReconcileDialog
          projectId={projectId}
          steps={settlement.steps}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            reloadAll();
          }}
        />
      )}
      {dialog === "unreconcile" && (
        <ReasonDialog
          title="Un-reconcile settlement"
          description="Goes back to Draft."
          submitLabel="Un-reconcile"
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await unreconcileSettlement(projectId, reason);
            setDialog(null);
            reloadAll();
          }}
        />
      )}
      {dialog === "reopen" && (
        <ReasonDialog
          title="Reopen settlement"
          description="Goes back to Draft. The finalized version stays on record."
          submitLabel="Reopen"
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => {
            await reopenSettlement(projectId, reason);
            setDialog(null);
            reloadAll();
          }}
        />
      )}
    </div>
  );
}
