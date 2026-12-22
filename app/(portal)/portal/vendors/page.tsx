"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus, BadgeCheck, Building2, Check, FileUp, FolderPlus, X } from "lucide-react";
import { PortalShell } from "@/components/portal/PortalShell";
import { PageHeading, Table, Row, Cell, Empty, StatusPill, inputClass } from "@/components/portal/ui";
import { Select } from "@/components/portal/Select";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { GROUP_COMPANY_ROLES, VendorFields, vendorPayload } from "@/components/portal/vendors/VendorFields";
import { Tabs } from "@/components/portal/Tabs";
import { VendorInvoiceForm } from "@/components/portal/vendors/VendorInvoiceForm";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { useAuth } from "@/lib/auth";
import { api, ApiError, type Project, type ProjectDetail, type Service, type Vendor } from "@/lib/api";
import { formatINR } from "@/lib/utils";
import { NUMBER_RULES } from "@/lib/validation";

type VendorView = "all" | "group";

export default function VendorsPage() {
  const { data, loading, refetch } = useApi<Vendor[]>("/vendors");
  const { hasRole } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const canManage = hasRole("ADMIN_CEO", "CFO", "FINANCE_MANAGER");
  // Group companies are only visible to the roles that manage them, so only they get the Group Co list.
  const canSeeGroup = hasRole(...GROUP_COMPANY_ROLES);
  const [view, setView] = useState<VendorView>("all");
  const groupCount = (data ?? []).filter((v) => v.is_group_company).length;
  const rows = (data ?? []).filter((v) => view === "all" || v.is_group_company);

  async function verify(id: number) {
    setBusy(id);
    setErr(null);
    try {
      await api.post(`/vendors/${id}/verify`);
      refetch();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Could not verify");
    } finally {
      setBusy(null);
    }
  }

  return (
    <PortalShell>
      <div className="flex flex-col gap-8">
        <PageHeading
          title="Vendors"
          description="Onboarding is complete only when tax and bank details are verified."
          action={
            <Button size="sm" magnetic={false} onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" /> New vendor
            </Button>
          }
        />

        {err && <p className="text-sm text-danger">⚠ {err}</p>}

        {canSeeGroup && groupCount > 0 && (
          <Tabs
            tabs={[
              { key: "all", label: "All vendors" },
              { key: "group", label: "Group Co", badge: groupCount },
            ]}
            active={view}
            onChange={setView}
            layoutId="vendor-view"
            label="Vendor list"
          />
        )}

        {rows.length > 0 ? (
          <Table head={["Vendor", "GST / PAN", "Bank", "Status", ""]}>
            {rows.map((v) => (
              <Row key={v.id} onClick={() => router.push(`/portal/vendors/${v.id}`)}>
                <Cell className="font-medium">
                  {v.business_name}
                  {v.is_group_company && (
                    <span className="ml-2 rounded-full bg-mist px-2 py-0.5 text-[11px] font-normal text-secondary">Group Co</span>
                  )}
                  <span className="block text-xs text-ink-40">{v.email}</span>
                </Cell>
                <Cell className="text-ink-40">
                  {v.gst_number ?? "—"}
                  <span className="block">{v.pan ?? ""}</span>
                </Cell>
                <Cell className="text-ink-40">
                  {v.bank_accounts[0]?.bank_name ?? "-"}
                  {v.bank_accounts.length > 1 && <span className="block text-xs">+{v.bank_accounts.length - 1} more</span>}
                </Cell>
                <Cell>
                  <StatusPill status={v.is_verified ? "Verified" : v.approval_status} />
                </Cell>
                <Cell>
                  {!v.is_verified && canManage && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        verify(v.id);
                      }}
                      disabled={busy === v.id}
                      className="inline-flex items-center gap-1.5 text-xs text-secondary transition-colors hover:text-foreground"
                    >
                      <BadgeCheck className="h-4 w-4" /> Verify
                    </button>
                  )}
                </Cell>
              </Row>
            ))}
          </Table>
        ) : (
          <Empty
            message={loading ? "Loading vendors…" : "No vendors onboarded yet. Add your first to start tracking payouts."}
            icon={<Building2 className="h-5 w-5" strokeWidth={1.6} />}
            action={
              loading ? undefined : (
                <Button size="sm" magnetic={false} onClick={() => setOpen(true)}>
                  <Plus className="h-4 w-4" /> New vendor
                </Button>
              )
            }
          />
        )}
      </div>

      <VendorForm open={open} onOpenChange={setOpen} onSaved={refetch} />
    </PortalShell>
  );
}

/** A project assignment made in step 2 of onboarding: one service on one project, at an agreed cost. */
type AssignRow = { key: number; projectId: string; serviceId: string; cost: string };

type Done = {
  vendor: Vendor;
  codes: { code: string; service: string; project: string; cost: number }[];
  failed: string[];
};

let rowKey = 0;

/**
 * Onboard a vendor in two steps, in one dialog.
 *
 * 1. Vendor details: the onboarding fields, the services it provides and its bank accounts.
 *    Saving creates the vendor.
 * 2. Jobs: assign the vendor to project services (each gets a UPS code). It can be skipped.
 *    Invoices are uploaded later from the vendor's page, where they are matched to these codes.
 */
function VendorForm({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; onSaved: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { hasRole } = useAuth();
  const canAssign = hasRole("ADMIN_CEO", "CFO", "FINANCE_MANAGER");
  const { data: catalogue } = useApi<Service[]>(open ? "/services" : null);
  const [serviceIds, setServiceIds] = useState<number[]>([]);
  // Step 2: the vendor just created.
  const [created, setCreated] = useState<Vendor | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  // The vendor whose invoice is being uploaded after onboarding, against the UPS codes just made.
  const [invoiceFor, setInvoiceFor] = useState<Vendor | null>(null);

  function reset() {
    setServiceIds([]);
    setCreated(null);
    setDone(null);
    setError(null);
  }
  function close(next: boolean) {
    if (!next) reset();
    onOpenChange(next);
  }
  function toggleService(id: number) {
    setServiceIds((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]));
  }

  async function saveVendor(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const vendor = await api.post<Vendor>("/vendors", { ...vendorPayload(e.currentTarget), service_ids: serviceIds });
      onSaved();
      // Only those who can assign vendors to projects go on to step 2.
      if (canAssign) setCreated(vendor);
      else close(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  const step = done ? 3 : created ? 2 : 1;
  const title = done ? `${done.vendor.business_name} onboarded` : created ? `${created.business_name} · project assignments` : "Onboard a vendor";
  const description = done
    ? "The vendor is saved. Each assignment has its UPS code, printed on the work order and quoted on the vendor's invoices."
    : created
      ? "Step 2 of 2: assign the vendor to project services. Each job gets a UPS code; then upload the vendor's invoice against those codes."
      : `${canAssign ? "Step 1 of 2: " : ""}Enter the GSTIN to fill the name and address. Everything is required except the COI and MSME number.`;

  return (
    <>
    <Modal open={open} onOpenChange={close} size={done ? "wide" : undefined} title={title} description={description}>
      {canAssign && !done && <OnboardSteps step={step === 1 ? 1 : 2} />}
      {done ? (
        <DoneSummary
          done={done}
          onClose={() => close(false)}
          onUploadInvoice={() => {
            const vendor = done.vendor;
            close(false);
            setInvoiceFor(vendor);
          }}
        />
      ) : created ? (
        <AssignmentsStep vendor={created} onDone={setDone} onSkip={() => close(false)} />
      ) : (
        <form onSubmit={saveVendor} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VendorFields
            beforeBankAccounts={
              // The services the vendor provides: projects can assign it only for these.
              <fieldset className="flex flex-col gap-2 sm:col-span-2">
                {/* The legend stays the fieldset's first child; the visible heading shares a line with Select all. */}
                <legend className="sr-only">Services provided</legend>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <span aria-hidden className="text-xs tracking-eyebrow text-secondary">Services provided</span>
                  {catalogue && catalogue.length > 0 && (
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-secondary">
                      <input
                        type="checkbox"
                        checked={serviceIds.length === catalogue.length}
                        // Part-ticked when some, but not all, services are chosen.
                        ref={(el) => {
                          if (el) el.indeterminate = serviceIds.length > 0 && serviceIds.length < catalogue.length;
                        }}
                        onChange={(e) => setServiceIds(e.target.checked ? catalogue.map((s) => s.id) : [])}
                        className="h-4 w-4 accent-foreground"
                      />
                      Select all services
                      <span className="text-xs text-ink-40">
                        ({serviceIds.length} of {catalogue.length})
                      </span>
                    </label>
                  )}
                </div>
                {catalogue && catalogue.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {catalogue.map((s) => {
                      const on = serviceIds.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggleService(s.id)}
                          className={
                            "rounded-full border px-3 py-1.5 text-xs transition-colors " +
                            (on ? "border-foreground bg-foreground text-background" : "border-line text-secondary hover:text-foreground")
                          }
                        >
                          {s.title}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                {catalogue && catalogue.length > 0 ? null : (
                  <p className="text-xs text-ink-40">{catalogue ? "No services in the catalogue yet." : "Loading services…"}</p>
                )}
              </fieldset>
            }
          />

          {error && <p className="sm:col-span-2 text-sm text-danger">⚠ {error}</p>}
          <ModalFooter>
            <Button type="button" variant="secondary" magnetic={false} onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" magnetic={false} disabled={saving}>
              {saving ? "Saving…" : canAssign ? "Next" : "Save vendor"}
            </Button>
          </ModalFooter>
        </form>
      )}
    </Modal>
    {invoiceFor && (
      <VendorInvoiceForm
        open
        onOpenChange={(next) => {
          if (!next) setInvoiceFor(null);
        }}
        vendor={invoiceFor}
        onSaved={() => {
          setInvoiceFor(null);
          onSaved();
        }}
      />
    )}
    </>
  );
}

/** Step 2: project assignments (jobs), each given a UPS code. The invoice is uploaded next, against those codes. */
function AssignmentsStep({ vendor, onDone, onSkip }: { vendor: Vendor; onDone: (done: Done) => void; onSkip: () => void }) {
  const { data: projects } = useApi<Project[]>("/projects");
  const { data: catalogue } = useApi<Service[]>("/services");
  const [rows, setRows] = useState<AssignRow[]>(() => [{ key: ++rowKey, projectId: "", serviceId: "", cost: "" }]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const project = (id: string) => projects?.find((p) => String(p.id) === id);
  const serviceName = (id: string) => catalogue?.find((s) => String(s.id) === id)?.title ?? "Service";
  const provides = (id: string) => vendor.services.some((s) => String(s.id) === id);
  const filled = rows.filter((r) => r.projectId && r.serviceId);
  const repeated = filled.find((r, i) => filled.findIndex((x) => x.projectId === r.projectId && x.serviceId === r.serviceId) !== i);
  const projectIds = [...new Set(filled.map((r) => r.projectId))];

  function updateRow(key: number, change: Partial<AssignRow>) {
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));
  }

  function problem(): string | null {
    if (filled.length === 0) return "Assign the vendor to at least one project service, or skip this step.";
    if (repeated) return "The same service on the same project is listed twice. Keep one.";
    return null;
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const found = problem();
    if (found) {
      setError(found);
      return;
    }
    setSaving(true);
    setError(null);
    const result: Done = { vendor, codes: [], failed: [] };

    // A service the vendor is assigned is one it provides.
    const missing = [...new Set(filled.map((r) => r.serviceId).filter((id) => !provides(id)))];
    if (missing.length) {
      try {
        await api.put(`/vendors/${vendor.id}/services`, { service_ids: [...vendor.services.map((s) => s.id), ...missing.map(Number)] });
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not add the services to the vendor");
        setSaving(false);
        return;
      }
    }

    // One call per project, with every service the vendor delivers there.
    for (const projectId of projectIds) {
      const mine = filled.filter((r) => r.projectId === projectId);
      try {
        const saved = await api.put<ProjectDetail>(`/projects/${projectId}/vendors/${vendor.id}`, {
          services: mine.map((r) => ({ service_id: Number(r.serviceId), agreed_cost: Number(r.cost || 0) })),
        });
        const pv = saved.vendors.find((v) => v.vendor_id === vendor.id);
        for (const s of pv?.services ?? []) {
          result.codes.push({ code: s.code, service: s.service_title, project: `${saved.code} ${saved.title}`, cost: s.agreed_cost });
        }
      } catch (err) {
        result.failed.push(`${project(projectId)?.code ?? "Project"}: ${err instanceof ApiError ? err.message : "not assigned"}`);
      }
    }
    setSaving(false);
    onDone(result);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      {/* Project assignments: each becomes a UPS code. */}
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-xs tracking-eyebrow text-secondary">Project assignments</legend>
        {rows.map((r) => {
          const p = project(r.projectId);
          return (
            <div key={r.key} className="grid grid-cols-1 items-start gap-2 rounded-2xl border border-line p-3 sm:grid-cols-2">
              <Select
                value={r.projectId}
                onValueChange={(v) => updateRow(r.key, { projectId: v, serviceId: "" })}
                placeholder={projects ? (projects.length ? "Project" : "No projects yet") : "Loading projects…"}
                options={(projects ?? []).map((x) => ({ value: String(x.id), label: `${x.code} ${x.title}` }))}
              />
              <Select
                key={`${r.key}-${r.projectId}`}
                value={r.serviceId}
                onValueChange={(v) => updateRow(r.key, { serviceId: v })}
                placeholder={p ? "Service" : "Choose a project first"}
                options={(p?.services ?? []).map((s) => ({ value: String(s.id), label: s.title }))}
              />
              <div className="flex gap-2 sm:col-span-2">
                <input
                  {...NUMBER_RULES.money}
                  required={!!(r.projectId && r.serviceId)}
                  value={r.cost}
                  onChange={(e) => updateRow(r.key, { cost: e.target.value })}
                  placeholder="Agreed cost ₹"
                  aria-label="Agreed cost in rupees"
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}
                  aria-label="Remove this assignment"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink-40 transition-colors hover:bg-mist hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {r.serviceId && !provides(r.serviceId) && (
                <p className="text-xs text-ink-40 sm:col-span-2">{serviceName(r.serviceId)} is added to the vendor&apos;s services.</p>
              )}
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            magnetic={false}
            onClick={() => setRows((all) => [...all, { key: ++rowKey, projectId: "", serviceId: "", cost: "" }])}
          >
            <FolderPlus className="h-4 w-4" /> Assign to project
          </Button>
        </div>
      </fieldset>


      {error && <p className="text-sm text-danger">⚠ {error}</p>}
      <ModalFooter>
        <Button type="button" variant="secondary" magnetic={false} onClick={onSkip}>
          Skip for now
        </Button>
        <Button type="submit" magnetic={false} disabled={saving || !!repeated}>
          {saving ? "Saving…" : "Save assignments"}
        </Button>
      </ModalFooter>
    </form>
  );
}

/** After step 2: the UPS codes generated, and the vendor's invoice to upload against them. */
function DoneSummary({ done, onClose, onUploadInvoice }: { done: Done; onClose: () => void; onUploadInvoice: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      {done.codes.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs tracking-eyebrow text-ink-40">
                <th className="px-4 py-3 font-medium">UPS code</th>
                <th className="px-4 py-3 font-medium">Project</th>
                <th className="px-4 py-3 font-medium">Service</th>
                <th className="px-4 py-3 text-right font-medium">Agreed cost</th>
              </tr>
            </thead>
            <tbody>
              {done.codes.map((c) => (
                <tr key={c.code} className="border-b border-line/60 last:border-0">
                  <td className="px-4 py-2.5 font-mono text-xs font-medium">{c.code}</td>
                  <td className="px-4 py-2.5">{c.project}</td>
                  <td className="px-4 py-2.5 text-secondary">{c.service}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(c.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {done.failed.length > 0 && (
        <div role="alert" className="rounded-2xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger">
          <p className="font-medium">The vendor is saved, but not everything went through:</p>
          <ul className="mt-1 list-disc pl-5">
            {done.failed.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <p className="mt-1">Finish it from the vendor&apos;s page (Jobs).</p>
        </div>
      )}
      <ModalFooter>
        <Button type="button" variant="secondary" magnetic={false} onClick={onClose}>
          Close
        </Button>
        <Link href={`/portal/vendors/${done.vendor.id}`} className="inline-flex">
          <Button type="button" variant="secondary" magnetic={false}>
            Open vendor
          </Button>
        </Link>
        {done.codes.length > 0 && (
          <Button type="button" magnetic={false} onClick={onUploadInvoice}>
            <FileUp className="h-4 w-4" /> Upload invoice
          </Button>
        )}
      </ModalFooter>
    </div>
  );
}

/** Where the user is in onboarding: vendor details, then jobs. */
function OnboardSteps({ step }: { step: 1 | 2 }) {
  const items = ["Vendor details", "Jobs (UPS codes)"];
  return (
    <ol className="mb-5 flex flex-wrap items-center gap-3 text-xs">
      {items.map((label, i) => {
        const n = i + 1;
        const state = n < step ? "done" : n === step ? "current" : "next";
        return (
          <li key={label} className="flex items-center gap-3">
            {i > 0 && <span className="h-px w-8 bg-line" aria-hidden />}
            <span className={"flex items-center gap-2 " + (state === "next" ? "text-ink-40" : "text-foreground")}>
              <span
                className={
                  "flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-medium " +
                  (state === "done" ? "bg-success text-white" : state === "current" ? "bg-foreground text-background" : "border border-line")
                }
              >
                {state === "done" ? <Check className="h-3.5 w-3.5" /> : n}
              </span>
              <span className={state === "current" ? "font-medium" : ""}>{label}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
