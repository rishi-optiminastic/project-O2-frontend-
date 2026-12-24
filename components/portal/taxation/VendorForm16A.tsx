"use client";

import { useState } from "react";
import { FileDown, Mail, Trash2, Upload } from "lucide-react";
import { Panel, Table, Row, Cell, Badge, Field, inputClass } from "@/components/portal/ui";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { Select } from "@/components/portal/Select";
import { Button } from "@/components/ui/Button";
import { QUARTERS, financialYears } from "@/components/portal/taxation/ClientForm16A";
import { useApi } from "@/lib/useApi";
import { formatDate, formatINR } from "@/lib/utils";
import { FIELD_RULES, NUMBER_RULES, pastDateRule } from "@/lib/validation";
import { api, ApiError, type Vendor, type VendorForm16aSent, type VendorTdsCertificate } from "@/lib/api";

const PATH = "/taxation/vendor-tds-certificates";
/** PDF or an image, as the API accepts. */
const FILE_ACCEPT = "application/pdf,image/png,image/jpeg,image/webp";

const STATUS: Record<VendorTdsCertificate["status"], { label: string; tone: "success" | "danger" | "warning" }> = {
  matched: { label: "Matches bills", tone: "success" },
  short: { label: "Short of bills", tone: "danger" },
  excess: { label: "More than bills", tone: "warning" },
};

function checkText(c: VendorTdsCertificate): string {
  if (c.status === "short") return `${formatINR(-c.difference)} deducted but not on the certificate`;
  if (c.status === "excess") return `${formatINR(c.difference)} more than the bills record`;
  return `${c.bills} bill${c.bills === 1 ? "" : "s"}`;
}

function sentText(r: VendorForm16aSent): { text: string; error: boolean } {
  if (r.emailed) return { text: `Form 16A emailed to ${r.to_email}.`, error: false };
  return r.failed
    ? { text: `Sending to ${r.to_email} failed. Try again, or download it and send it yourself.`, error: true }
    : { text: `Email isn't set up, so nothing was sent. Download it and send it to ${r.to_email} yourself.`, error: true };
}

/**
 * The Form 16A we issue each vendor per quarter (from TRACES), each checked against the TDS on the
 * vendor's bills in it, and emailed to the vendor so they can claim the credit.
 */
export function VendorForm16A() {
  const { data, loading, refetch } = useApi<VendorTdsCertificate[]>(PATH);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  async function run(c: VendorTdsCertificate, action: () => Promise<string | { text: string; error: boolean }>) {
    setBusy(c.id);
    setMessage(null);
    try {
      const result = await action();
      setMessage(typeof result === "string" ? { text: result, error: false } : result);
    } catch (e) {
      setMessage({ text: e instanceof ApiError ? e.message : "Something went wrong", error: true });
    } finally {
      setBusy(null);
    }
  }

  function remove(c: VendorTdsCertificate) {
    if (!confirm(`Remove Form 16A ${c.certificate_number} for ${c.vendor_name}, Q${c.quarter} ${c.financial_year}?`)) return;
    run(c, async () => {
      await api.del(`${PATH}/${c.id}`);
      refetch();
      return "Form 16A removed.";
    });
  }

  function download(c: VendorTdsCertificate) {
    run(c, async () => {
      await api.download(`${PATH}/${c.id}/file`, c.file_name);
      return "";
    });
  }

  function send(c: VendorTdsCertificate) {
    run(c, async () => {
      const r = await api.post<VendorForm16aSent>(`${PATH}/${c.id}/send`);
      refetch();
      return sentText(r);
    });
  }

  return (
    <Panel>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-sm font-medium tracking-eyebrow text-secondary">FORM 16A ISSUED TO VENDORS</h2>
          <p className="mt-1 text-sm font-light text-secondary">
            Upload the Form 16A from TRACES for each vendor and quarter. Its TDS is checked against the TDS on their
            bills in that quarter; then email it to the vendor.
          </p>
        </div>
        <Button size="sm" magnetic={false} onClick={() => setUploading(true)} className="self-start">
          <Upload className="h-4 w-4" /> Upload Form 16A
        </Button>
      </div>
      {message?.text && (
        <p role={message.error ? "alert" : "status"} className={`mb-4 text-sm ${message.error ? "text-danger" : "text-secondary"}`}>
          {message.text}
        </p>
      )}
      {!data?.length ? (
        <p className="text-sm font-light text-ink-40">{loading ? "Loading…" : "No vendor Form 16A uploaded yet."}</p>
      ) : (
        <Table head={["Vendor", "Quarter", "Certificate", "TDS on certificate", "TDS on bills", "Check", "Emailed", ""]}>
          {data.map((c) => (
            <Row key={c.id}>
              <Cell className="font-medium">{c.vendor_name}</Cell>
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
              <Cell className="text-xs text-secondary">{c.emailed_at ? formatDate(c.emailed_at) : "Not yet"}</Cell>
              <Cell>
                <span className="flex items-center gap-1">
                  <Button size="sm" variant="ghost" magnetic={false} disabled={busy === c.id} onClick={() => send(c)}
                    aria-label={`Email Form 16A ${c.certificate_number} to ${c.vendor_name}`} title={`Email to ${c.vendor_email}`}>
                    <Mail className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" magnetic={false} disabled={busy === c.id} onClick={() => download(c)}
                    aria-label={`Download Form 16A ${c.certificate_number}`}>
                    <FileDown className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" magnetic={false} disabled={busy === c.id} onClick={() => remove(c)}
                    aria-label={`Remove Form 16A ${c.certificate_number}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </span>
              </Cell>
            </Row>
          ))}
        </Table>
      )}
      {uploading && <UploadModal onClose={() => setUploading(false)} onSaved={refetch} />}
    </Panel>
  );
}

function UploadModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { data: vendors } = useApi<Vendor[]>("/vendors");
  const years = financialYears();
  const [vendorId, setVendorId] = useState("");
  const [year, setYear] = useState(years[0]);
  const [quarter, setQuarter] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!vendorId || !quarter || !file) {
      setError("Choose the vendor, the quarter and the Form 16A file.");
      return;
    }
    const fd = new FormData(e.currentTarget);
    setSaving(true);
    setError(null);
    try {
      await api.upload<VendorTdsCertificate>(PATH, file, {
        vendor_id: vendorId,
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
      title="Upload vendor Form 16A"
      description="The TDS certificate we issued a vendor for one quarter. Enter the TDS it shows; it is checked against their bills."
    >
      <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Vendor">
            <Select
              value={vendorId}
              onValueChange={setVendorId}
              placeholder="Choose a vendor"
              options={(vendors ?? []).map((v) => ({ value: String(v.id), label: v.business_name }))}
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
