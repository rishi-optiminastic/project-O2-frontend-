"use client";

import { useState } from "react";
import { FileDown, Trash2, Upload } from "lucide-react";
import { Panel, Table, Row, Cell, Badge, Field, inputClass } from "@/components/portal/ui";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { Select } from "@/components/portal/Select";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { formatDate, formatINR } from "@/lib/utils";
import { FIELD_RULES, NUMBER_RULES, indiaToday, pastDateRule } from "@/lib/validation";
import { api, ApiError, type Client, type ClientTdsCertificate } from "@/lib/api";

const PATH = "/taxation/client-tds-certificates";
/** PDF or an image, as the API accepts. */
const FILE_ACCEPT = "application/pdf,image/png,image/jpeg,image/webp";
/** The financial year starts in April. */
const FY_START_MONTH = 4;
/** How many financial years back a certificate can be recorded for. */
const PAST_YEARS = 2;
export const QUARTERS = [
  { value: "1", label: "Q1 (April to June)" },
  { value: "2", label: "Q2 (July to September)" },
  { value: "3", label: "Q3 (October to December)" },
  { value: "4", label: "Q4 (January to March)" },
];

const STATUS: Record<ClientTdsCertificate["status"], { label: string; tone: "success" | "danger" | "warning" }> = {
  matched: { label: "Matches receipts", tone: "success" },
  short: { label: "Short of receipts", tone: "danger" },
  excess: { label: "More than receipts", tone: "warning" },
};

/** "2026-27" for a financial year starting in April 2026. */
function financialYear(startYear: number): string {
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

/** This financial year and the PAST_YEARS before it, newest first. */
export function financialYears(): string[] {
  const [year, month] = indiaToday().split("-").map(Number);
  const current = month >= FY_START_MONTH ? year : year - 1;
  return Array.from({ length: PAST_YEARS + 1 }, (_, i) => financialYear(current - i));
}

function checkText(c: ClientTdsCertificate): string {
  if (c.status === "short") return `${formatINR(-c.difference)} not deposited by the client`;
  if (c.status === "excess") return `${formatINR(c.difference)} more than the receipts record`;
  return `${c.receipts} receipt${c.receipts === 1 ? "" : "s"}`;
}

/**
 * Clients' Form 16A by quarter, each compared with the TDS on their receipts in it. A short
 * certificate is TDS the client kept back but has not deposited, so we cannot claim it.
 */
export function ClientForm16A({ onChanged }: { onChanged: () => void }) {
  const { data, loading, refetch } = useApi<ClientTdsCertificate[]>(PATH);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function changed() {
    refetch();
    onChanged();
  }

  async function remove(c: ClientTdsCertificate) {
    if (!confirm(`Remove Form 16A ${c.certificate_number} for ${c.client_name}, Q${c.quarter} ${c.financial_year}?`)) return;
    setError(null);
    try {
      await api.del(`${PATH}/${c.id}`);
      changed();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not remove the Form 16A");
    }
  }

  async function download(c: ClientTdsCertificate) {
    setError(null);
    try {
      await api.download(`${PATH}/${c.id}/file`, c.file_name);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not download the Form 16A");
    }
  }

  return (
    <Panel>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-sm font-medium tracking-eyebrow text-secondary">FORM 16A BY QUARTER</h2>
          <p className="mt-1 text-sm font-light text-secondary">
            Upload each client&apos;s Form 16A. Its TDS is checked against the TDS on their receipts in that quarter.
          </p>
        </div>
        <Button size="sm" magnetic={false} onClick={() => setUploading(true)} className="self-start">
          <Upload className="h-4 w-4" /> Upload Form 16A
        </Button>
      </div>
      {error && (
        <p role="alert" className="mb-4 text-sm text-danger">
          ⚠ {error}
        </p>
      )}
      {!data?.length ? (
        <p className="text-sm font-light text-ink-40">{loading ? "Loading…" : "No Form 16A uploaded yet."}</p>
      ) : (
        <Table head={["Client", "Quarter", "Certificate", "TDS on certificate", "TDS on receipts", "Check", ""]}>
          {data.map((c) => (
            <Row key={c.id}>
              <Cell className="font-medium">{c.client_name}</Cell>
              <Cell className="text-secondary">
                Q{c.quarter} {c.financial_year}
              </Cell>
              <Cell className="text-xs">
                <span className="block font-mono">{c.certificate_number}</span>
                <span className="block text-ink-40">{formatDate(c.certificate_date)}</span>
              </Cell>
              <Cell className="tabular-nums font-medium">{formatINR(c.tds_amount)}</Cell>
              <Cell className="tabular-nums">{formatINR(c.recorded_tds)}</Cell>
              <Cell className="text-xs">
                <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
                <span className={`mt-1 block ${c.status === "short" ? "text-danger" : "text-ink-40"}`}>{checkText(c)}</span>
              </Cell>
              <Cell>
                <span className="flex items-center gap-1">
                  <Button size="sm" variant="ghost" magnetic={false} onClick={() => download(c)} aria-label={`Download Form 16A ${c.certificate_number}`}>
                    <FileDown className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" magnetic={false} onClick={() => remove(c)} aria-label={`Remove Form 16A ${c.certificate_number}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </span>
              </Cell>
            </Row>
          ))}
        </Table>
      )}
      {uploading && <UploadModal onClose={() => setUploading(false)} onSaved={changed} />}
    </Panel>
  );
}

function UploadModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { data: clients } = useApi<Client[]>("/clients");
  const years = financialYears();
  const [clientId, setClientId] = useState("");
  const [year, setYear] = useState(years[0]);
  const [quarter, setQuarter] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!clientId || !quarter || !file) {
      setError("Choose the client, the quarter and the Form 16A file.");
      return;
    }
    const fd = new FormData(e.currentTarget);
    setSaving(true);
    setError(null);
    try {
      await api.upload<ClientTdsCertificate>(PATH, file, {
        client_id: clientId,
        financial_year: year,
        quarter,
        certificate_number: String(fd.get("certificate_number")).trim().toUpperCase(),
        certificate_date: String(fd.get("certificate_date")),
        tds_amount: String(fd.get("tds_amount")),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not upload the Form 16A");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(v) => !v && onClose()}
      title="Upload Form 16A"
      description="The TDS certificate a client issued for one quarter. Enter the TDS it shows; it is checked against their receipts."
    >
      <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Client">
            <Select
              value={clientId}
              onValueChange={setClientId}
              placeholder="Choose a client"
              options={(clients ?? []).map((c) => ({ value: String(c.id), label: c.business_name }))}
            />
          </Field>
        </div>
        <Field label="Financial year">
          <Select value={year} onValueChange={setYear} options={years.map((y) => ({ value: y, label: y }))} />
        </Field>
        <Field label="Quarter">
          <Select value={quarter} onValueChange={setQuarter} placeholder="Choose a quarter" options={QUARTERS} />
        </Field>
        <Field label="Certificate number">
          <input name="certificate_number" required {...FIELD_RULES.taxDocument} className={`${inputClass} font-mono`} />
        </Field>
        <Field label="Certificate date">
          <input name="certificate_date" required {...pastDateRule()} className={inputClass} />
        </Field>
        <Field label="TDS on the certificate (₹)">
          <input name="tds_amount" required {...NUMBER_RULES.positiveMoney} className={inputClass} />
        </Field>
        <Field label="Form 16A file">
          <input
            type="file"
            accept={FILE_ACCEPT}
            required
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className={`${inputClass} file:mr-3 file:border-0 file:bg-transparent file:text-sm`}
          />
        </Field>
        {error && (
          <p role="alert" className="col-span-full text-sm text-danger">
            ⚠ {error}
          </p>
        )}
        <ModalFooter>
          <Button type="button" variant="secondary" magnetic={false} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" magnetic={false} disabled={saving}>
            {saving ? "Uploading…" : "Upload"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
