"use client";

import { useState } from "react";
import { FileDown, Trash2, Upload } from "lucide-react";
import { Panel, Table, Row, Cell, Badge, Field, inputClass, type Tone } from "@/components/portal/ui";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { Select } from "@/components/portal/Select";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { formatINR } from "@/lib/utils";
import { api, ApiError, type Form26asClientRow, type Form26asReconciliation, type Form26asStatement, type Form26asStatus } from "@/lib/api";
import { QUARTERS, financialYears } from "@/components/portal/taxation/ClientForm16A";

const PATH = "/taxation/form-26as";

const STATUS: Record<Form26asStatus, { label: string; tone: Tone }> = {
  matched: { label: "Matches receipts", tone: "success" },
  short: { label: "Short of receipts", tone: "danger" },
  excess: { label: "More than receipts", tone: "warning" },
  not_in_26as: { label: "Not in 26AS", tone: "danger" },
};

function checkText(r: Form26asClientRow): string {
  if (r.status === "short" || r.status === "not_in_26as") return `${formatINR(-r.difference)} not deposited under ${r.tan}`;
  if (r.status === "excess") return `${formatINR(r.difference)} more than our receipts record`;
  return "Deposited in full";
}

/**
 * Optiminastic's Form 26AS by quarter, read with Sandbox. Each client's TDS on our receipts
 * (1 April to the quarter's end) is matched with the TDS deposited under the client's TAN.
 */
export function ClientForm26AS() {
  const { data, loading, refetch } = useApi<Form26asStatement[]>(PATH);
  const [selected, setSelected] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = data?.find((s) => s.id === selected) ?? data?.[0] ?? null;

  async function remove(s: Form26asStatement) {
    if (!confirm(`Remove the Form 26AS for Q${s.quarter} ${s.financial_year}?`)) return;
    setError(null);
    try {
      await api.del(`${PATH}/${s.id}`);
      setSelected(null);
      refetch();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not remove the Form 26AS");
    }
  }

  async function download(s: Form26asStatement) {
    setError(null);
    try {
      await api.download(`${PATH}/${s.id}/file`, s.file_name);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not download the Form 26AS");
    }
  }

  return (
    <Panel>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-sm font-medium tracking-eyebrow text-secondary">FORM 26AS BY QUARTER</h2>
          <p className="mt-1 text-sm font-light text-secondary">
            Upload our 26AS from TRACES. Each client&apos;s TDS on receipts, 1 April to the quarter&apos;s end, is matched with the TDS
            deposited under its TAN.
          </p>
        </div>
        <Button size="sm" magnetic={false} onClick={() => setUploading(true)} className="self-start">
          <Upload className="h-4 w-4" /> Upload Form 26AS
        </Button>
      </div>
      {error && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {error}
        </p>
      )}
      {!data?.length || !current ? (
        <p className="text-sm font-light text-ink-40">{loading ? "Loading…" : "No Form 26AS uploaded yet."}</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={String(current.id)}
              onValueChange={(v) => setSelected(Number(v))}
              className="min-w-[180px] sm:w-56"
              options={data.map((s) => ({ value: String(s.id), label: `Q${s.quarter} ${s.financial_year}` }))}
            />
            <span className="text-xs text-ink-40">
              {current.file_name} · {current.deductors} deductor{current.deductors === 1 ? "" : "s"}
            </span>
            <Button size="sm" variant="ghost" magnetic={false} onClick={() => download(current)} aria-label="Download this Form 26AS">
              <FileDown className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="ghost" magnetic={false} onClick={() => remove(current)} aria-label="Remove this Form 26AS">
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
          <ReconciliationView key={current.id} statementId={current.id} />
        </div>
      )}
      {uploading && (
        <UploadModal
          onClose={() => setUploading(false)}
          onSaved={(s) => {
            setSelected(s.id);
            refetch();
          }}
        />
      )}
    </Panel>
  );
}

function ReconciliationView({ statementId }: { statementId: number }) {
  const { data, loading } = useApi<Form26asReconciliation>(`${PATH}/${statementId}/reconciliation`);
  if (!data) return <p className="text-sm font-light text-ink-40">{loading ? "Matching…" : "Could not load the match."}</p>;

  return (
    <div className="flex flex-col gap-5">
      {data.clients.length ? (
        <Table head={["Client", "TAN", "TDS on receipts", "Deposited per 26AS", "This quarter", "Check"]}>
          {data.clients.map((r) => (
            <Row key={r.client_id}>
              <Cell className="font-medium">{r.client_name}</Cell>
              <Cell className="font-mono text-xs">{r.tan}</Cell>
              <Cell className="tabular-nums">{formatINR(r.receipts_tds)}</Cell>
              <Cell className="tabular-nums font-medium">{r.deposited_tds == null ? "-" : formatINR(r.deposited_tds)}</Cell>
              <Cell className="text-xs tabular-nums text-ink-40">
                <span className="block">Receipts {formatINR(r.quarter_receipts_tds)}</span>
                <span className="block">26AS {r.quarter_deposited_tds == null ? "needs last quarter's 26AS" : formatINR(r.quarter_deposited_tds)}</span>
              </Cell>
              <Cell className="text-xs">
                <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                <span className={`mt-1 block ${r.status === "matched" ? "text-ink-40" : "text-danger"}`}>{checkText(r)}</span>
              </Cell>
            </Row>
          ))}
        </Table>
      ) : (
        <p className="text-sm font-light text-ink-40">No client with a TAN has TDS on receipts or in this 26AS.</p>
      )}

      {data.clients_without_tan.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-medium tracking-eyebrow text-secondary">CLIENTS WITH TDS BUT NO TAN</h3>
          <p className="mb-2 text-xs text-ink-40">Add the TAN on the client to match them with the 26AS.</p>
          <Table head={["Client", "TDS on receipts"]}>
            {data.clients_without_tan.map((c) => (
              <Row key={c.client_id}>
                <Cell className="font-medium">{c.client_name}</Cell>
                <Cell className="tabular-nums">{formatINR(c.receipts_tds)}</Cell>
              </Row>
            ))}
          </Table>
        </div>
      )}

      {data.unmatched.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-medium tracking-eyebrow text-secondary">TANS IN 26AS WITH NO CLIENT</h3>
          <Table head={["Deductor", "TAN", "Amount paid", "TDS deducted", "TDS deposited"]}>
            {data.unmatched.map((u, i) => (
              <Row key={`${u.tan}-${i}`}>
                <Cell className="font-medium">{u.name}</Cell>
                <Cell className="font-mono text-xs">{u.tan}</Cell>
                <Cell className="tabular-nums text-ink-40">{formatINR(u.amount_paid)}</Cell>
                <Cell className="tabular-nums">{formatINR(u.tds_deducted)}</Cell>
                <Cell className="tabular-nums">{formatINR(u.tds_deposited)}</Cell>
              </Row>
            ))}
          </Table>
        </div>
      )}
    </div>
  );
}

function UploadModal({ onClose, onSaved }: { onClose: () => void; onSaved: (s: Form26asStatement) => void }) {
  const years = financialYears();
  const [year, setYear] = useState(years[0]);
  const [quarter, setQuarter] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!quarter || !file) {
      setError("Choose the quarter and the Form 26AS PDF.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      onSaved(await api.upload<Form26asStatement>(PATH, file, { financial_year: year, quarter }));
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not upload the Form 26AS");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(v) => !v && onClose()}
      title="Upload Form 26AS"
      description="Our 26AS PDF from TRACES, downloaded after the quarter. Sandbox reads each deductor's TDS from it."
    >
      <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Financial year">
          <Select value={year} onValueChange={setYear} options={years.map((y) => ({ value: y, label: y }))} />
        </Field>
        <Field label="Quarter">
          <Select value={quarter} onValueChange={setQuarter} placeholder="Choose a quarter" options={QUARTERS} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Form 26AS PDF">
            <input
              type="file"
              accept="application/pdf"
              required
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className={`${inputClass} file:mr-3 file:border-0 file:bg-transparent file:text-sm`}
            />
          </Field>
        </div>
        {error && (
          <p role="alert" className="col-span-full text-sm text-danger">
            {error}
          </p>
        )}
        <ModalFooter>
          <Button type="button" variant="secondary" magnetic={false} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" magnetic={false} disabled={saving}>
            {saving ? "Reading…" : "Upload"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
