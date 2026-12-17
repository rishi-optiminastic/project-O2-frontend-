"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Field, inputClass } from "@/components/portal/ui";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { Select } from "@/components/portal/Select";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { formatINR, formatRupees } from "@/lib/utils";
import { NUMBER_RULES, TEXT_MAX, indiaToday } from "@/lib/validation";
import { api, ApiError, type CashAgent, type CashEntry, type PayeeAgent, type UpsCode } from "@/lib/api";
import { CashBreakdown, grossFor, inFlow, leftOn, receiptLimit, rupeeGross } from "@/components/portal/cash/CashBreakdown";

type Direction = "IN" | "OUT";

/** Within half a paisa counts as the same amount (as the server checks). */
const PAISA_TOLERANCE = 0.005;

/** The server's equal split, in paise: the first shares take any leftover paise. */
/** Whole-rupee amount in equal whole-rupee shares; the first shares take any leftover rupees. */
function splitRupees(amount: number, count: number): number[] {
  const base = Math.floor(amount / count);
  const extra = amount - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}

function splitEqually(amount: number, count: number): number[] {
  const paise = Math.round(amount * 100);
  const base = Math.floor(paise / count);
  const extra = paise - base * count;
  return Array.from({ length: count }, (_, i) => (base + (i < extra ? 1 : 0)) / 100);
}

/**
 * Record a cash receipt (through a cash agent) or cash outward (paid to an agent from the Agents
 * page), against UPS codes.
 *
 * A receipt names the vendor the cash came from and lists only that vendor's UPS codes. The
 * amount is divided equally over the codes chosen, and no code can carry more cash each way
 * than its amount.
 */
export function CashForm({
  direction,
  open,
  onOpenChange,
  onSaved,
  replaces,
}: {
  direction: Direction;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
  /** A voided entry this one replaces: the form starts filled from it. Mount with a key per entry. */
  replaces?: CashEntry;
}) {
  const isIn = direction === "IN";
  const { data: codes } = useApi<UpsCode[]>(open ? "/cash/codes" : null);
  // A receipt is carried by a cash agent; cash paid out goes to an agent from the Agents page.
  const { data: cashAgents } = useApi<CashAgent[]>(open && isIn ? "/cash/agents" : null);
  const { data: payees } = useApi<PayeeAgent[]>(open && !isIn ? "/cash/payee-agents" : null);
  const [date, setDate] = useState(indiaToday());
  const [amount, setAmount] = useState(replaces ? String(replaces.amount) : "");
  const replacedAgent = isIn ? replaces?.cash_agent_id : replaces?.agent_id;
  const [agentId, setAgentId] = useState(replacedAgent != null ? String(replacedAgent) : "");
  const [vendorId, setVendorId] = useState(replaces?.vendor_id != null ? String(replaces.vendor_id) : "");
  const [chosen, setChosen] = useState<number[]>(replaces ? replaces.lines.map((l) => l.assignment_id) : []);
  const [note, setNote] = useState(replaces?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Vendors that have UPS codes, for a receipt.
  const vendors = useMemo(() => {
    const seen = new Map<number, string>();
    for (const c of codes ?? []) if (!seen.has(c.vendor_id)) seen.set(c.vendor_id, c.vendor_name);
    return [...seen].map(([id, name]) => ({ value: String(id), label: name })).sort((a, b) => a.label.localeCompare(b.label));
  }, [codes]);
  const [projectId, setProjectId] = useState("");
  const vendorCodes = useMemo(
    () => (vendorId ? (codes ?? []).filter((c) => String(c.vendor_id) === vendorId) : []),
    [codes, vendorId],
  );
  // Projects the chosen vendor has UPS codes on, for a receipt.
  const projects = useMemo(() => {
    const seen = new Map<number, string>();
    for (const c of vendorCodes) if (!seen.has(c.project_id)) seen.set(c.project_id, `${c.project_code} · ${c.project_title}`);
    return [...seen].map(([id, label]) => ({ value: String(id), label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [vendorCodes]);
  // The project in use: the one chosen, else the one a replaced receipt was on, else the only one there is.
  const replacedProject = chosen.length ? (codes ?? []).find((c) => c.id === chosen[0])?.project_id : undefined;
  const activeProject =
    projectId || (replacedProject !== undefined ? String(replacedProject) : projects.length === 1 ? projects[0].value : "");
  const shownCodes = isIn ? vendorCodes.filter((c) => String(c.project_id) === activeProject) : codes;
  const agentsLoaded = isIn ? cashAgents !== null : payees !== null;
  const agentOptions = isIn
    ? (cashAgents ?? []).filter((a) => a.is_active).map((a) => ({ value: String(a.id), label: `${a.name} · ${a.commission_rate}%` }))
    : (payees ?? []).map((a) => ({ value: String(a.id), label: a.name }));
  // Only a cash agent who carries a receipt earns a commission on it.
  const agent = isIn ? (cashAgents ?? []).find((a) => a.is_active && String(a.id) === agentId) : undefined;

  const typed = Number(amount) || 0;
  const agentRate = agent?.commission_rate ?? 0;
  const byId = new Map((codes ?? []).map((c) => [c.id, c]));
  const chosenCodes = chosen.map((id) => byId.get(id)).filter((c): c is UpsCode => c !== undefined);
  // A cash-flow vendor's receipt keeps paise for its settlement; all other cash is recorded to the nearest rupee.
  const keepsPaise = isIn && chosenCodes.length > 0 && chosenCodes.every(inFlow);
  const value = keepsPaise ? typed : Math.round(typed);
  const shares = chosen.length && value > 0 ? (keepsPaise ? splitEqually : splitRupees)(value, chosen.length) : [];
  // On a receipt the gross (cash + agent commission) counts against a code, in the same proportion per share.
  const wholeGross = rupeeGross(value, agentRate);
  const grossRatio = wholeGross === null || value === 0 ? Infinity : wholeGross / value;
  /** What a share takes off a code's left: on a receipt, the gross it stands for (cash + agent commission). */
  const usedBy = (share: number) =>
    !isIn ? share : keepsPaise ? grossFor(share, agentRate) ?? Infinity : share * grossRatio;
  // The first chosen code whose share takes it past what is left on it.
  const overIndex = shares.findIndex((share, i) => {
    const code = byId.get(chosen[i]);
    return code !== undefined && usedBy(share) > leftOn(code, direction) + PAISA_TOLERANCE;
  });
  const over = overIndex >= 0 ? byId.get(chosen[overIndex]) : undefined;
  const ready = value > 0 && chosen.length > 0 && agentId !== "" && (!isIn || (vendorId !== "" && activeProject !== "")) && !over && !saving;

  function reset() {
    setDate(indiaToday());
    setAmount("");
    setAgentId("");
    setVendorId("");
    setProjectId("");
    setChosen([]);
    setNote("");
    setError(null);
  }

  function chooseVendor(id: string) {
    setVendorId(id);
    setProjectId("");
    setChosen([]); // codes belong to one vendor
  }

  function chooseProject(id: string) {
    setProjectId(id);
    setChosen([]); // codes belong to one project
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      await api.post("/cash", {
        direction,
        entry_date: date,
        amount: value,
        assignment_ids: chosen,
        cash_agent_id: isIn ? Number(agentId) : null,
        agent_id: isIn ? null : Number(agentId),
        vendor_id: isIn ? Number(vendorId) : null,
        note: note.trim() || null,
        replaces_entry_id: replaces?.id ?? null,
      });
      onSaved();
      onOpenChange(false);
      reset();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not record the cash");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) reset();
      }}
      title={replaces ? `Replace entry #${replaces.id}` : isIn ? "Record cash receipt" : "Record cash outward"}
      description={
        replaces
          ? "The earlier entry is voided. Check the details and record the corrected one."
          : isIn
          ? "Cash received from a vendor through an agent, against that vendor's UPS codes."
          : "Cash paid out to an agent (from the Agents page), against one or more UPS codes."
      }
    >
      <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Agent">
          <Select
            value={agentId}
            onValueChange={setAgentId}
            placeholder={
              agentsLoaded ? (agentOptions.length ? (isIn ? "Who carried the cash?" : "Paid to which agent?") : "No agent yet") : "Loading agents…"
            }
            options={agentOptions}
          />
        </Field>
        {isIn ? (
          <Field label="Vendor">
            <Select
              value={vendorId}
              onValueChange={chooseVendor}
              placeholder={codes ? (vendors.length ? "Cash received from" : "No vendor has a UPS code yet") : "Loading vendors…"}
              options={vendors}
            />
          </Field>
        ) : (
          <div className="hidden sm:block" aria-hidden />
        )}
        {isIn && vendorId && (
          <div className="sm:col-span-2">
            <Field label="Project">
              <Select value={activeProject} onValueChange={chooseProject} placeholder="Choose the project" options={projects} />
            </Field>
          </div>
        )}
        <Field label="Amount (₹)">
          <input {...NUMBER_RULES.money} required value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Date">
          <input type="date" required max={indiaToday()} value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        </Field>

        <div className="sm:col-span-2">
          {isIn && (!vendorId || !activeProject) ? (
            <p className="rounded-lg border border-dashed border-line px-3 py-3 text-sm text-ink-40">
              {vendorId ? "Choose the project to see its UPS codes." : "Choose the vendor to see their UPS codes."}
            </p>
          ) : (
            <UpsPicker codes={shownCodes} direction={direction} chosen={chosen} onChange={setChosen} />
          )}
          {chosen.length > 0 && value > 0 && (
            <p className={`mt-2 text-xs ${over ? "text-danger" : "text-secondary"}`}>
              {over
                ? isIn && inFlow(over)
                  ? `${over.code} can take only ${formatINR(leftOn(over, direction))} more gross: the vendor was paid ${formatINR(over.paid_to_vendor ?? 0)} and ${formatINR(over.gross_received ?? 0)} has come back. Lower the amount or choose more UPS codes.`
                  : `${over.code} has only ${formatINR(leftOn(over, direction))} left of its ${formatINR(isIn ? receiptLimit(over) : over.agreed_cost)} limit${isIn ? ", counting the cash with the agent's commission" : ""}. Lower the amount or choose more UPS codes.`
                : `${keepsPaise || value === typed ? "" : `Recorded as ${formatRupees(value)} (nearest rupee). `}Divided equally: ${(keepsPaise ? formatINR : formatRupees)(shares[0] ?? 0)} on each of ${chosen.length} UPS code${chosen.length === 1 ? "" : "s"}.`}
            </p>
          )}
          {isIn && chosenCodes.length > 0 && (
            <div className="mt-3">
              <CashBreakdown codes={chosenCodes} received={value} agentRate={agentRate} />
            </div>
          )}
        </div>

        <div className="sm:col-span-2">
          <Field label="Note (optional)">
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={TEXT_MAX} placeholder="Receipt number, anything to remember…" className={inputClass} />
          </Field>
        </div>

        {error && (
          <p role="alert" className="text-sm text-danger sm:col-span-2">
            ⚠ {error}
          </p>
        )}
        <ModalFooter>
          <Button type="button" variant="secondary" magnetic={false} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" magnetic={false} disabled={!ready}>
            {saving ? "Saving…" : "Record"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

/** Choose several UPS codes from a searchable list, each with what is left of its amount. */
function UpsPicker({
  codes,
  direction,
  chosen,
  onChange,
}: {
  codes: UpsCode[] | null;
  direction: Direction;
  chosen: number[];
  onChange: (ids: number[]) => void;
}) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (codes ?? []).filter(
      (c) => !term || [c.code, c.project_code, c.project_title, c.service_title, c.vendor_name].some((v) => v.toLowerCase().includes(term)),
    );
  }, [codes, q]);
  const toggle = (id: number) => onChange(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs tracking-eyebrow text-secondary">UPS codes</span>
        {chosen.length > 0 && (
          <button type="button" onClick={() => onChange([])} className="text-xs text-secondary hover:text-foreground">
            Clear ({chosen.length} chosen)
          </button>
        )}
      </div>
      <div className="overflow-hidden rounded-lg border border-line">
        <div className="relative border-b border-line">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-40" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by UPS code, project, service or vendor…"
            aria-label="Search UPS codes"
            className="h-10 w-full bg-transparent pl-9 pr-3 text-sm outline-none placeholder:text-ink-40"
          />
        </div>
        <div className="max-h-56 overflow-y-auto" data-lenis-prevent>
          {codes == null ? (
            <p className="px-3 py-3 text-sm text-ink-40">Loading UPS codes…</p>
          ) : shown.length === 0 ? (
            <p className="px-3 py-3 text-sm text-ink-40">{codes.length ? "No UPS code matches." : "No UPS codes yet. Assign vendors to a project first."}</p>
          ) : (
            shown.map((c) => {
              const left = leftOn(c, direction);
              const full = left <= 0 && !chosen.includes(c.id);
              return (
                <label
                  key={c.id}
                  className={`flex items-start gap-3 border-b border-line px-3 py-2 last:border-b-0 ${full ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-ink-06"}`}
                >
                  <input
                    type="checkbox"
                    checked={chosen.includes(c.id)}
                    disabled={full}
                    onChange={() => toggle(c.id)}
                    className="mt-0.5 h-4 w-4 accent-foreground"
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-mono text-xs">{c.code}</span>
                    <span className="truncate text-xs text-ink-40">
                      {c.project_title} · {c.service_title} · {c.vendor_name}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end text-xs tabular-nums">
                    {direction === "IN" && (
                      <span className="font-medium text-foreground" title="The vendor's invoices on this code, with GST and after TDS, less the vendor's commission">
                        {formatINR(c.payable_less_commission)}
                        <span className="font-normal text-ink-40"> payable - commission</span>
                      </span>
                    )}
                    <span className={left <= 0 ? "text-danger" : "text-secondary"}>{left <= 0 ? "Full" : `${formatINR(left)} left`}</span>
                  </span>
                </label>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
