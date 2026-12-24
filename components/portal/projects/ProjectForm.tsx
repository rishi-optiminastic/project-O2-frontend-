"use client";

import { useState } from "react";
import { Download, Send } from "lucide-react";
import { Check } from "lucide-react";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { Select } from "@/components/portal/Select";
import { Field, inputClass } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { formatDate, formatINR } from "@/lib/utils";
import { AssignVendorsPanel } from "@/components/portal/projects/AssignVendorForm";
import { api, ApiError, type Client, type MouSent, type ProjectDetail, type ProjectService, type Service } from "@/lib/api";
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

/** A new project's vendor budget: this share of the contract value, fixed in the New project dialog. */
const DEFAULT_VENDOR_BUDGET_PERCENT = 90.91;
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
 * Creating is three steps in one dialog: (1) the project details, then, once it is created,
 * (2) assign vendors: every service listed with a vendor dropdown and the agreed cost, which
 * generates the UPS codes, and (3) send the MOU to the client, now that it lists the work.
 * ``onSaved`` runs when the user leaves step 3. Opened from inside another dialog
 * (``stacked``), creating stops after step 1.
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
  // Step 3 of creating: send the MOU, once vendors are assigned or skipped.
  const [sendingMou, setSendingMou] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  // A new project's vendor budget is always its fixed share of the contract value. When editing a
  // project, it follows the contract value at that share until the user types their own.
  function setContractValue(value: string) {
    setForm((f) => {
      const followsDefault = !project || f.budget.trim() === "" || f.budget === defaultBudget(f.contract_value);
      return { ...f, contract_value: value, budget: followsDefault ? defaultBudget(value) : f.budget };
    });
  }

  function toggleService(id: number) {
    setForm((f) => ({
      ...f,
      service_ids: f.service_ids.includes(id) ? f.service_ids.filter((s) => s !== id) : [...f.service_ids, id],
    }));
  }

  /** Choose every active service, or clear them all when every one is already chosen. */
  function toggleAllServices(activeIds: number[], allChosen: boolean) {
    setForm((f) => ({
      ...f,
      service_ids: allChosen
        ? f.service_ids.filter((id) => !activeIds.includes(id))
        : [...new Set([...f.service_ids, ...activeIds])],
    }));
  }

  /** Leave step 2: close and hand over the project as it now stands. */
  function finish(saved: ProjectDetail) {
    onOpenChange(false);
    onSaved(saved);
  }

  const choices = serviceChoices(services, project);
  const chosen = choices.filter((s) => form.service_ids.includes(s.id));
  const activeServiceIds = choices.filter((s) => s.is_active).map((s) => s.id);
  const allServicesChosen =
    activeServiceIds.length > 0 && activeServiceIds.every((id) => form.service_ids.includes(id));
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
      else setCreated(saved); // on to step 2: assign vendors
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
      title={
        project
          ? "Edit project"
          : created
            ? sendingMou
              ? `Send MOU (3 of 3) · ${created.code}`
              : `Assign vendors (2 of 3) · ${created.code}`
            : stacked
              ? "New project"
              : "New project (1 of 3)"
      }
      description={
        created && sendingMou
          ? "Send the client the MOU for this project to sign. You can also download it to check it first."
          : created
          ? "The project is created. Pick the vendor for each service and their cost before GST. Each mapping gets its UPS code when you save."
          : project
            ? "Who the work is for, the services it bills and the fee agreed."
            : "Who the work is for, the services it bills and the fee agreed."
      }
    >
      {!project && !stacked && <Steps step={created ? (sendingMou ? 3 : 2) : 1} />}
      {created && sendingMou ? (
        <SendMouStep project={created} onFinish={() => finish(created)} />
      ) : created ? (
        <AssignVendorsPanel
          project={created}
          onSaved={setCreated}
          onClose={() => setSendingMou(true)}
          cancelLabel="Skip for now"
          submitLabel="Save vendors"
          doneLabel="Next: send MOU"
        />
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
          {activeServiceIds.length > 1 && (
            <label className="inline-flex w-fit cursor-pointer items-center gap-2 text-sm text-secondary">
              <input
                type="checkbox"
                checked={allServicesChosen}
                onChange={() => toggleAllServices(activeServiceIds, allServicesChosen)}
                className="h-4 w-4 accent-foreground"
              />
              Select all services
            </label>
          )}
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
        <Field label={project ? "Vendor budget (₹, before GST)" : `Vendor budget (${DEFAULT_VENDOR_BUDGET_PERCENT}% of contract value)`}>
          {project ? (
            <input
              {...NUMBER_RULES.money}
              value={form.budget}
              onChange={(e) => set("budget", e.target.value)}
              placeholder="Planned spend on vendors"
              aria-invalid={budgetError ? true : undefined}
              className={inputClass}
            />
          ) : (
            <p className="flex min-h-11 items-center rounded-xl border border-line bg-mist/50 px-3.5 text-sm tabular-nums text-secondary">
              {form.budget ? formatINR(num(form.budget)) : "Enter the contract value"}
            </p>
          )}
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
function Steps({ step }: { step: 1 | 2 | 3 }) {
  const items = ["Project details", "Assign vendors", "Send MOU"];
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

/** Step 3 of creating: email the client the project's MOU, or download it to send yourself. */
function SendMouStep({ project, onFinish }: { project: ProjectDetail; onFinish: () => void }) {
  const [busy, setBusy] = useState<"send" | "download" | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const sent = result?.ok === true;

  async function run(kind: "send" | "download", act: () => Promise<{ ok: boolean; text: string }>) {
    setBusy(kind);
    try {
      setResult(await act());
    } catch (err) {
      setResult({ ok: false, text: err instanceof ApiError ? err.message : "Something went wrong. Try again." });
    } finally {
      setBusy(null);
    }
  }

  const send = () =>
    run("send", async () => {
      const r = await api.post<MouSent>(`/projects/${project.id}/mou/send`);
      const copied = r.cc.length ? ` (copied to ${r.cc.join(", ")})` : "";
      if (r.emailed) return { ok: true, text: `MOU emailed to ${r.to_email}${copied}.` };
      return {
        ok: false,
        text: r.failed
          ? `Sending the MOU to ${r.to_email} failed. Try again, or download it and send it yourself.`
          : `Email isn't set up, so nothing was sent. Download the MOU and send it to ${r.to_email} yourself.`,
      };
    });

  const download = () =>
    run("download", async () => {
      await api.download(`/projects/${project.id}/mou.pdf`, `MOU-${project.code}.pdf`);
      return { ok: false, text: "MOU downloaded." };
    });

  return (
    <div className="flex flex-col gap-4">
      {result && (
        <p
          role="status"
          className={
            "rounded-xl border px-3.5 py-2.5 text-sm " +
            (result.ok || result.text === "MOU downloaded."
              ? "border-line bg-mist/50 text-secondary"
              : "border-warning-line bg-warning-soft text-warning")
          }
        >
          {result.text}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" magnetic={false} onClick={send} disabled={busy !== null || sent}>
          <Send className="h-4 w-4" /> {busy === "send" ? "Sending…" : sent ? "MOU sent" : "Send MOU to client"}
        </Button>
        <Button type="button" variant="secondary" magnetic={false} onClick={download} disabled={busy !== null}>
          <Download className="h-4 w-4" /> {busy === "download" ? "Downloading…" : "Download MOU"}
        </Button>
      </div>
      <ModalFooter>
        <Button type="button" variant={sent ? "primary" : "secondary"} magnetic={false} onClick={onFinish}>
          {sent ? "Finish" : "Skip, send later"}
        </Button>
      </ModalFooter>
    </div>
  );
}
