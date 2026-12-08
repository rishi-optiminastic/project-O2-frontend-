"use client";

import { useState } from "react";
import { ReasonDialog } from "@/components/portal/ReasonDialog";
import { Cell, Empty, Field, Panel, Row, Table, inputClass } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { formatDate, formatINR } from "@/lib/utils";
import {
  ApiError,
  confirmAgentRateBatch,
  previewAgentRateBatch,
  type AgentRateBatchRow,
  type Invoice,
} from "@/lib/api";

/** The most invoices one batch may hold (the API refuses more). */
const MAX_BATCH = 200;

/**
 * Issued invoices of this agent whose commission rate was never captured, confirmed in one
 * batch: preview with one rate, then confirm all or nothing with one reason.
 */
export function AgentRateBatchPanel({ agentId }: { agentId: number }) {
  const { data, refetch } = useApi<Invoice[]>(`/invoices?agent_id=${agentId}`);
  const [selected, setSelected] = useState<number[]>([]);
  const [dialog, setDialog] = useState(false);
  const [rate, setRate] = useState("");
  const [rows, setRows] = useState<AgentRateBatchRow[] | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const pending = (data ?? []).filter((i) => i.is_issued && !i.agent_rate_captured);
  const selectable = pending.slice(0, MAX_BATCH);
  const allSelected = selectable.length > 0 && selectable.every((i) => selected.includes(i.id));
  const rateValid = rate !== "" && Number(rate) >= 0 && Number(rate) <= 100;
  const allOk = rows !== null && rows.length > 0 && rows.every((r) => r.ok);
  const totalCommission = (rows ?? []).reduce((sum, r) => sum + r.commission, 0);

  function toggle(id: number) {
    setSelected((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      return cur.length >= MAX_BATCH ? cur : [...cur, id];
    });
  }

  function open() {
    setRate("");
    setRows(null);
    setPreviewError(null);
    setDialog(true);
  }

  async function preview() {
    setPreviewing(true);
    setPreviewError(null);
    try {
      setRows(await previewAgentRateBatch(selected, Number(rate)));
    } catch (err) {
      setRows(null);
      setPreviewError(err instanceof ApiError ? err.message : "Could not preview the batch");
    } finally {
      setPreviewing(false);
    }
  }

  if (data && pending.length === 0) return null;

  return (
    <Panel>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium tracking-eyebrow text-secondary">Invoices without a captured rate</h2>
        <Button size="sm" magnetic={false} disabled={selected.length === 0} onClick={open}>
          Preview{selected.length > 0 && ` (${selected.length})`}
        </Button>
      </div>
      {result && <p role="status" className="mb-4 text-sm text-success">{result}</p>}
      {!data ? (
        <Empty message="Loading invoices..." />
      ) : (
        <>
          <Table head={["", "Invoice", "Date", "Taxable value", "Status"]}>
            <Row>
              <Cell>
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? [] : selectable.map((i) => i.id))}
                  className="h-4 w-4 accent-foreground"
                />
              </Cell>
              <Cell className="text-secondary" >
                Select all{pending.length > MAX_BATCH && ` (first ${MAX_BATCH} of ${pending.length})`}
              </Cell>
              <Cell>{""}</Cell>
              <Cell>{""}</Cell>
              <Cell>{""}</Cell>
            </Row>
            {pending.map((inv) => (
              <Row key={inv.id}>
                <Cell>
                  <input
                    type="checkbox"
                    aria-label={`Select ${inv.display_number}`}
                    checked={selected.includes(inv.id)}
                    onChange={() => toggle(inv.id)}
                    className="h-4 w-4 accent-foreground"
                  />
                </Cell>
                <Cell className="font-medium">{inv.display_number}</Cell>
                <Cell className="text-ink-40">{inv.invoice_date ? formatDate(inv.invoice_date) : "-"}</Cell>
                <Cell className="tabular-nums">{formatINR(inv.taxable_value)}</Cell>
                <Cell className="text-secondary">{inv.status}</Cell>
              </Row>
            ))}
          </Table>
          {selected.length >= MAX_BATCH && <p className="mt-2 text-xs text-secondary">A batch holds at most {MAX_BATCH} invoices.</p>}
        </>
      )}

      {dialog && (
        <ReasonDialog
          title="Confirm historical agent rate"
          description="One rate for every selected invoice. Preview first; the batch is confirmed all or nothing."
          submitLabel="Confirm batch"
          canSubmit={allOk}
          onClose={() => setDialog(false)}
          onSubmit={async (reason) => {
            const batch = await confirmAgentRateBatch(selected, Number(rate), reason);
            setResult(`Confirmed ${batch.invoice_ids.length} invoice${batch.invoice_ids.length === 1 ? "" : "s"}. Batch ${batch.batch_id}.`);
            setSelected([]);
            setDialog(false);
            refetch();
          }}
        >
          <div className="flex items-end gap-3">
            <Field label="Rate (%)">
              <input
                type="number"
                min={0}
                max={100}
                step="0.0001"
                value={rate}
                onChange={(e) => {
                  setRate(e.target.value);
                  setRows(null);
                }}
                className={inputClass}
              />
            </Field>
            <Button type="button" variant="secondary" magnetic={false} disabled={!rateValid || previewing} onClick={preview}>
              {previewing ? "Previewing..." : "Preview"}
            </Button>
          </div>
          {previewError && <p role="alert" className="text-sm text-danger">{"⚠"} {previewError}</p>}
          {rows && (
            <>
              <Table head={["Invoice", "Taxable value", "Commission", "Problem"]}>
                {rows.map((r) => (
                  <Row key={r.invoice_id}>
                    <Cell className="font-medium">{r.number ?? `#${r.invoice_id}`}</Cell>
                    <Cell className="tabular-nums">{formatINR(r.taxable)}</Cell>
                    <Cell className="tabular-nums">{formatINR(r.commission)}</Cell>
                    <Cell className={r.ok ? "text-ink-40" : "whitespace-normal text-danger"}>{r.ok ? "OK" : (r.problem ?? "Not allowed")}</Cell>
                  </Row>
                ))}
              </Table>
              <p className="text-sm font-medium">Total commission: {formatINR(totalCommission)}</p>
              {!allOk && <p className="text-xs text-danger">Every row must be OK before the batch can be confirmed.</p>}
            </>
          )}
        </ReasonDialog>
      )}
    </Panel>
  );
}
