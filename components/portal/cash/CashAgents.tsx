"use client";

import { useState } from "react";
import { Pencil, Plus, UserRound } from "lucide-react";
import { Table, Row, Cell, Empty, Field, StatusPill, inputClass } from "@/components/portal/ui";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { useAuth } from "@/lib/auth";
import { api, ApiError, type CashAgent } from "@/lib/api";
import { FIELD_RULES, NAME_MAX, NUMBER_RULES } from "@/lib/validation";

/** Who may add or change cash agents (the server's NON_EXEC roles). */
const MANAGE_ROLES = ["ADMIN_CEO", "CFO", "FINANCE_MANAGER"] as const;

/** The cash agents: name, phone and commission. Group Co is built in at 0%. */
export function CashAgents() {
  const { hasRole } = useAuth();
  const canManage = hasRole(...MANAGE_ROLES);
  const { data, loading, refetch } = useApi<CashAgent[]>("/cash/agents");
  // null: closed; "new": adding; an agent: editing it.
  const [editing, setEditing] = useState<CashAgent | "new" | null>(null);

  const addButton = canManage && (
    <Button size="sm" magnetic={false} onClick={() => setEditing("new")}>
      <Plus className="h-4 w-4" /> New cash agent
    </Button>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex justify-end">{addButton}</div>
      {loading && !data ? (
        <Empty message="Loading cash agents…" />
      ) : data && data.length > 0 ? (
        <Table head={["Name", "Phone", "Commission", "Status", ...(canManage ? [""] : [])]}>
          {data.map((a) => (
            <Row key={a.id}>
              <Cell className="font-medium">
                {a.name}
                {a.is_group_company && <span className="block text-xs font-light text-ink-40">Built in · group companies</span>}
              </Cell>
              <Cell className="tabular-nums text-secondary">{a.phone ?? "-"}</Cell>
              <Cell className="tabular-nums">{a.commission_rate}%</Cell>
              <Cell>
                <StatusPill status={a.is_active ? "Active" : "Inactive"} />
              </Cell>
              {canManage && (
                <Cell>
                  <button
                    type="button"
                    onClick={() => setEditing(a)}
                    aria-label={`Edit ${a.name}`}
                    className="rounded-md p-1.5 text-ink-40 transition-colors hover:bg-mist hover:text-foreground"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                </Cell>
              )}
            </Row>
          ))}
        </Table>
      ) : (
        <Empty icon={<UserRound className="h-5 w-5" />} message="No cash agents yet." action={addButton || undefined} />
      )}
      <CashAgentForm agent={editing} onClose={() => setEditing(null)} onSaved={refetch} />
    </div>
  );
}

function CashAgentForm({ agent, onClose, onSaved }: { agent: CashAgent | "new" | null; onClose: () => void; onSaved: () => void }) {
  const existing = agent && agent !== "new" ? agent : null;
  const isGroup = existing?.is_group_company ?? false;
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function close() {
    setError(null);
    onClose();
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const body = {
      name: String(fd.get("name") ?? ""),
      phone: String(fd.get("phone") ?? ""),
      // Group Co always earns 0%; the field is not shown for it.
      ...(isGroup ? {} : { commission_rate: Number(fd.get("commission_rate")) }),
      ...(existing && !isGroup ? { is_active: fd.get("is_active") === "on" } : {}),
    };
    setSaving(true);
    setError(null);
    try {
      if (existing) await api.patch(`/cash/agents/${existing.id}`, body);
      else await api.post("/cash/agents", body);
      onSaved();
      close();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the cash agent");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={agent !== null}
      onOpenChange={(v) => !v && close()}
      title={existing ? `Edit ${existing.name}` : "New cash agent"}
      description={isGroup ? "Group Co is built in. It earns no commission and is always active." : "Someone who carries cash. The commission is a percentage of each cash entry made through them."}
    >
      {agent !== null && (
        <form key={existing?.id ?? "new"} onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Name">
            <input name="name" required maxLength={NAME_MAX} defaultValue={existing?.name} className={inputClass} />
          </Field>
          <Field label="Phone number">
            <input name="phone" required={!isGroup} {...FIELD_RULES.phone} defaultValue={existing?.phone ?? ""} className={inputClass} />
          </Field>
          {!isGroup && (
            <Field label="Commission (%)">
              <input
                name="commission_rate"
                required
                {...NUMBER_RULES.percent}
                defaultValue={existing ? String(existing.commission_rate) : ""}
                className={inputClass}
              />
            </Field>
          )}
          {existing && !isGroup && (
            <label className="flex items-center gap-2 self-end pb-3 text-sm text-secondary">
              <input type="checkbox" name="is_active" defaultChecked={existing.is_active} className="h-4 w-4 accent-foreground" />
              Active
            </label>
          )}
          {error && <p role="alert" className="text-sm text-danger sm:col-span-2">⚠ {error}</p>}
          <ModalFooter>
            <Button type="button" variant="secondary" magnetic={false} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" magnetic={false} disabled={saving}>
              {saving ? "Saving…" : existing ? "Save changes" : "Add cash agent"}
            </Button>
          </ModalFooter>
        </form>
      )}
    </Modal>
  );
}
