"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { Select } from "@/components/portal/Select";
import { Field, inputClass } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { formatDate, formatINR } from "@/lib/utils";
import { AssignVendorsPanel } from "@/components/portal/projects/AssignVendorForm";
import { api, ApiError, type Client, type ProjectDetail, type ProjectService, type Service } from "@/lib/api";
import { indiaToday, NUMBER_RULES } from "@/lib/validation";

/** Reports are due on this day of the month after the project starts. */
const REPORT_DUE_DAY = 25;

type FormState = {
  title: string;
  client_id: string;
  service_ids: number[];
  contract_value: string;
  /** What the company plans to spend on vendors; 0 or blank = not set. */
  budget: string;
  /** YYYY-MM */
  start_month: string;
};

function initialState(project?: ProjectDetail): FormState {
  return {
    title: project?.title ?? "",
    client_id: project?.client_id ? String(project.client_id) : "",
    service_ids: project?.services.map((s) => s.id) ?? [],
    contract_value: project ? String(project.contract_value) : "",
    budget: project && project.budget ? String(project.budget) : "",
    start_month: (project?.start_date ?? indiaToday()).slice(0, 7),
  };
}

/** The 25th of the month after ``month`` (YYYY-MM), as YYYY-MM-DD. */
function reportDueDate(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  return `${next.y}-${String(next.m).padStart(2, "0")}-${REPORT_DUE_DAY}`;
}

const num = (v: string) => (v.trim() === "" ? 0 : Number(v));

/** New projects plan to spend this share of the contract value on vendors, unless changed. */
const DEFAULT_VENDOR_BUDGET_PERCENT = 90;
const PERCENT = 100;

/** The default vendor budget for a contract value, or "" when there is no usable value. */
function defaultBudget(contractValue: string): string {
  const value = num(contractValue);
  if (!Number.isFinite(value) || value <= 0) return "";
  return ((value * DEFAULT_VENDOR_BUDGET_PERCENT) / PERCENT).toFixed(2);
}

const PAISE_PER_RUPEE = 100;
const toPaise = (rupees: number) => Math.round(rupees * PAISE_PER_RUPEE);

/**
 * Whether the form changes the budget or the contract value from the project as saved.
 * A new project always counts as changed. The server checks the budget only on a change,
 * so a project already over budget can still have its name or dates edited.
 */
function moneyChanged(form: FormState, project?: ProjectDetail): boolean {
  if (!project) return true;
  return (
    toPaise(num(form.budget)) !== toPaise(project.budget) ||
    toPaise(num(form.contract_value)) !== toPaise(project.contract_value)
  );
}

/** The message when the vendor budget is more than a set contract value, else null. */
function budgetOverContract(contractValue: string, budget: string): string | null {
  const contract = num(contractValue);
  const planned = num(budget);
  if (!(contract > 0) || !(planned > contract)) return null;
  return `The vendor budget cannot be more than the contract value (${formatINR(contract)}).`;
}

/**
 * Create or edit a project: who it is for, the services it bills, the agreed fee and
 * the start month.
 *
 * Creating is two steps in one dialog: (1) the project details, then, once it is created,
 * (2) assign vendors: every service listed with a vendor dropdown and the agreed cost, which
 * generates the UPS codes. ``onSaved`` runs when the user leaves step 2. Opened from inside
 * another dialog (``stacked``), creating stops after step 1.
 */
export function ProjectForm({
  open,
  onOpenChange,
  project,
  onSaved,
  stacked = false,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  project?: ProjectDetail;
  onSaved: (saved: ProjectDetail) => void;
  /** Opened from inside another dialog, such as the invoice form. */
  stacked?: boolean;
}) {
  const { data: clients } = useApi<Client[]>(open ? "/clients" : null);
  const { data: services } = useApi<Service[]>(open ? "/services" : null);
  const [form, setForm] = useState<FormState>(() => initialState(project));
  // Step 2 of creating: the project just created, being given its vendors.
  const [created, setCreated] = useState<ProjectDetail | null>(null);
  // What happened to the MOU emailed to the client on create, kept while vendors are assigned.
  const [mouStatus, setMouStatus] = useState<{ sent: boolean; note: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  // The vendor budget follows the contract value at its default share until the user types their own.
  function setContractValue(value: string) {
    setForm((f) => {
      const followsDefault = f.budget.trim() === "" || f.budget === defaultBudget(f.contract_value);
      return { ...f, contract_value: value, budget: followsDefault ? defaultBudget(value) : f.budget };
    });
  }

  function toggleService(id: number) {
    setForm((f) => ({
      ...f,
      service_ids: f.service_ids.includes(id) ? f.service_ids.filter((s) => s !== id) : [...f.service_ids, id],
    }));
  }

  /** Leave step 2: close and hand over the project as it now stands. */
  function finish(saved: ProjectDetail) {
    onOpenChange(false);
    onSaved(saved);
  }

  const choices = serviceChoices(services, project);
  const chosen = choices.filter((s) => form.service_ids.includes(s.id));
  const budgetError = moneyChanged(form, project) ? budgetOverContract(form.contract_value, form.budget) : null;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!form.client_id) {
      setError("Choose the client this project is for.");
      return;
    }
    if (form.service_ids.length === 0) {
      setError("Choose at least one service this project bills.");
      return;
    }
    if (budgetError) {
      setError(budgetError);
      return;
    }
    setSaving(true);
    setError(null);
    const body = {
      title: form.title,
      client_id: Number(form.client_id),
      service_ids: form.service_ids,
      contract_value: num(form.contract_value),
      budget: num(form.budget),
      start_date: form.start_month ? `${form.start_month}-01` : null,
    };
    try {
      const saved = project
        ? await api.patch<ProjectDetail>(`/projects/${project.id}`, body)
        : await api.post<ProjectDetail>("/projects", body);
      if (project || stacked) finish(saved);
      else {
        setMouStatus({ sent: !!saved.mou_sent_at, note: saved.mou_note ?? null });
        setCreated(saved); // on to step 2: assign vendors
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save the project");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      // Closing during step 2 still opens the project just created, as Skip does.
      onOpenChange={(next) => (!next && created ? finish(created) : onOpenChange(next))}
      size="wide"
      stacked={stacked}
      title={project ? "Edit project" : created ? `Assign vendors (2 of 2) · ${created.code}` : stacked ? "New project" : "New project (1 of 2)"}
      description={
        created
          ? "The project is created. Pick the vendor for each service and their cost before GST. Each mapping gets its UPS code when you save."
          : project
            ? "Who the work is for, the services it bills and the fee agreed."
            : "Who the work is for, the services it bills and the fee agreed."
      }
    >
      {!project && !stacked && <Steps step={created ? 2 : 1} />}
      {created && mouStatus && (
        <p
          role="status"
          className={"mb-4 rounded-xl border px-3.5 py-2.5 text-sm " + (mouStatus.note ? "border-warning-line bg-warning-soft text-warning" : "border-line bg-mist/50 text-secondary")}
        >
          {mouStatus.note ?? (mouStatus.sent ? "The MOU was emailed to the client." : null)}
        </p>
      )}
      {created ? (
        <AssignVendorsPanel project={created} onSaved={setCreated} onClose={() => finish(created)} cancelLabel="Skip for now" submitLabel="Save vendors" />
      ) : (
      <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Project name">
          <input value={form.title} onChange={(e) => set("title", e.target.value)} required maxLength={200} className={inputClass} />
        </Field>
        <Field label="Client">
          <Select
            value={form.client_id}
            onValueChange={(v) => set("client_id", v)}
            required
            placeholder="Choose a client"
            options={(clients ?? []).map((c) => ({ value: String(c.id), label: c.business_name }))}
          />
        </Field>

        <fieldset className="col-span-full flex flex-col gap-2">
          <legend className="mb-2 text-xs tracking-eyebrow text-secondary">Services (choose one or more)</legend>
          {services === null ? (
            <p className="text-sm text-ink-40">Loading services…</p>
          ) : choices.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-3.5 py-3 text-sm text-secondary">
              No services yet. Add them on the Services page first.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {choices.map((s) => {
                const on = form.service_ids.includes(s.id);
                return (
                  <label
                    key={s.id}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-sm transition-colors focus-within:ring-2 focus-within:ring-foreground/20 ${
                      on ? "border-foreground bg-foreground text-white" : "border-line bg-background hover:border-foreground/40"
                    }`}
                  >
                    <input type="checkbox" checked={on} onChange={() => toggleService(s.id)} className="sr-only" />
                    {on && <Check className="h-3.5 w-3.5" aria-hidden />}
                    {s.title}
                    {!s.is_active && <span className="text-xs opacity-70">(deactivated)</span>}
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>

        <Field label="SAC code (from the services)">
          <p className="flex min-h-11 items-center rounded-xl border border-line bg-mist/50 px-3.5 font-mono text-sm text-secondary">
            {chosen.length ? chosen.map((s) => s.sac_code ?? "-").join(", ") : "Choose a service"}
          </p>
        </Field>
        <Field label="Contract value (₹, before GST)">
          <input
            {...NUMBER_RULES.money}
            value={form.contract_value}
            onChange={(e) => setContractValue(e.target.value)}
            placeholder="Fee agreed with the client"
            className={inputClass}
          />
        </Field>
        <Field label="Vendor budget (₹, before GST)">
          <input
            {...NUMBER_RULES.money}
            value={form.budget}
            onChange={(e) => set("budget", e.target.value)}
            placeholder="Planned spend on vendors"
            aria-invalid={budgetError ? true : undefined}
            className={inputClass}
          />
          {budgetError && <span className="text-xs text-danger">{budgetError}</span>}
        </Field>
        <Field label="Start month">
          <input type="month" required value={form.start_month} onChange={(e) => set("start_month", e.target.value)} className={inputClass} />
        </Field>
        <Field label="Report due (25th of next month)">
          <p className="flex min-h-11 items-center rounded-xl border border-line bg-mist/50 px-3.5 text-sm text-secondary">
            {form.start_month ? formatDate(reportDueDate(form.start_month)) : "-"}
          </p>
        </Field>

        {error && (
          <p role="alert" className="col-span-full text-sm text-danger">
            ⚠ {error}
          </p>
        )}
        <ModalFooter>
          <Button type="button" variant="secondary" magnetic={false} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" magnetic={false} disabled={saving}>
            {saving ? "Saving…" : project ? "Save changes" : stacked ? "Create project" : "Next: assign vendors"}
          </Button>
        </ModalFooter>
      </form>
      )}
    </Modal>
  );
}

/** Active services, plus any the project already bills that have since been deactivated. */
function serviceChoices(services: Service[] | null, project?: ProjectDetail): ProjectService[] {
  const active: ProjectService[] = (services ?? []).map((s) => ({
    id: s.id,
    title: s.title,
    sac_code: s.sac_code,
    gst_rate: s.gst_rate,
    is_active: s.is_active,
  }));
  const kept = (project?.services ?? []).filter((s) => !active.some((a) => a.id === s.id));
  return [...active, ...kept];
}

/** Where the user is in creating a project: details, then vendors. */
function Steps({ step }: { step: 1 | 2 }) {
  const items = ["Project details", "Assign vendors"];
  return (
    <ol className="mb-5 flex items-center gap-3 text-xs">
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
