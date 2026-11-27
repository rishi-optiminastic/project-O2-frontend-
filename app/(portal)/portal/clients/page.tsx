"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Building2 } from "lucide-react";
import { PortalShell } from "@/components/portal/PortalShell";
import { PageHeading, Table, Row, Cell, Empty, Field, inputClass } from "@/components/portal/ui";
import { Modal, ModalFooter } from "@/components/portal/Modal";
import { ClientFields, clientBody } from "@/components/portal/clients/ClientFields";
import {
  CLIENT_DOCUMENTS,
  CLIENT_DOCUMENT_ACCEPT,
  clientDocumentPath,
  type ClientDocumentKind,
} from "@/components/portal/clients/ClientDocuments";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { useAuth } from "@/lib/auth";
import { api, ApiError, type Client, type AgentOption } from "@/lib/api";
import { formatDate } from "@/lib/utils";

export default function ClientsPage() {
  const { data, loading, refetch } = useApi<Client[]>("/clients");
  const { data: agents } = useApi<AgentOption[]>("/agents/options");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const agentName = (id: number) => agents?.find((a) => a.id === id)?.business_name;

  return (
    <PortalShell>
      <div className="flex flex-col gap-8">
        <PageHeading
          title="Clients"
          description="Onboarded businesses available for invoicing, taxation and reporting."
          action={
            <Button size="sm" magnetic={false} onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" /> New client
            </Button>
          }
        />

        {data && data.length > 0 ? (
          <Table head={["Business", "Email", "GST", "MSME", "Referral agent", "Onboarded"]}>
            {data.map((c) => (
              <Row key={c.id} onClick={() => router.push(`/portal/clients/${c.id}`)}>
                <Cell className="font-medium">
                  {c.business_name}
                  {c.legal_name && <span className="block text-xs text-ink-40">{c.legal_name}</span>}
                </Cell>
                <Cell>{c.email}</Cell>
                <Cell className="text-ink-40">{c.gst_number ?? "—"}</Cell>
                <Cell>{c.msme ? "Yes" : "No"}</Cell>
                <Cell className="text-secondary">
                  {agentName(c.agent_id) ? (
                    <Link
                      href={`/portal/agents/${c.agent_id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="underline-offset-4 hover:text-foreground hover:underline"
                    >
                      {agentName(c.agent_id)}
                    </Link>
                  ) : (
                    "-"
                  )}
                </Cell>
                <Cell className="text-ink-40">{formatDate(c.created_at)}</Cell>
              </Row>
            ))}
          </Table>
        ) : (
          <Empty
            message={loading ? "Loading clients…" : "No clients yet. Onboard your first to start invoicing."}
            icon={<Building2 className="h-5 w-5" strokeWidth={1.6} />}
            action={
              loading ? undefined : (
                <Button size="sm" magnetic={false} onClick={() => setOpen(true)}>
                  <Plus className="h-4 w-4" /> New client
                </Button>
              )
            }
          />
        )}
      </div>

      <ClientForm open={open} onOpenChange={setOpen} onSaved={refetch} agents={agents} />
    </PortalShell>
  );
}

type DocumentFiles = Partial<Record<ClientDocumentKind, File | null>>;

function ClientForm({
  open,
  onOpenChange,
  onSaved,
  agents,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
  agents: AgentOption[] | null;
}) {
  const { hasRole } = useAuth();
  // Attaching a client's documents needs the same roles as editing the client.
  const canAttach = hasRole("ADMIN_CEO", "CFO", "FINANCE_MANAGER");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [files, setFiles] = useState<DocumentFiles>({});
  // Set once the client is created but a file failed: saving again would create a duplicate.
  const [savedWithErrors, setSavedWithErrors] = useState(false);

  function changeOpen(v: boolean) {
    if (!v) {
      setError(null);
      setFiles({});
      setSavedWithErrors(false);
    }
    onOpenChange(v);
  }

  /** Uploads the chosen files to the new client; returns a message per file that failed. */
  async function uploadDocuments(clientId: number): Promise<string[]> {
    const failures: string[] = [];
    for (const { kind, label } of CLIENT_DOCUMENTS) {
      const file = files[kind];
      if (!file) continue;
      try {
        await api.upload(clientDocumentPath(clientId, kind), file);
      } catch (err) {
        failures.push(`the ${label} was not uploaded: ${err instanceof ApiError ? err.message : "upload failed"}`);
      }
    }
    return failures;
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const created = await api.post<Client>("/clients", clientBody(new FormData(e.currentTarget)));
      const failures = canAttach ? await uploadDocuments(created.id) : [];
      onSaved();
      if (failures.length > 0) {
        // The client is saved; only a file failed. Say so rather than lose the client.
        setError(`Client saved, but ${failures.join("; ")}. Upload it from the client's page.`);
        setSavedWithErrors(true);
        return;
      }
      changeOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onOpenChange={changeOpen} title="Onboard a client" description="Capture the client intake details.">
      <form onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {open && <ClientFields agents={agents} />}
        {open &&
          canAttach &&
          CLIENT_DOCUMENTS.map(({ kind, label }) => (
            <Field key={kind} label={`${label} (optional)`}>
              <input
                type="file"
                accept={CLIENT_DOCUMENT_ACCEPT}
                onChange={(e) => setFiles((prev) => ({ ...prev, [kind]: e.target.files?.[0] ?? null }))}
                className={`${inputClass} h-auto py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-mist file:px-3 file:py-1.5 file:text-sm`}
              />
            </Field>
          ))}
        {error && <p className="sm:col-span-2 text-sm text-danger">⚠ {error}</p>}
        <ModalFooter>
          <Button type="button" variant="secondary" magnetic={false} onClick={() => changeOpen(false)}>
            {savedWithErrors ? "Close" : "Cancel"}
          </Button>
          {!savedWithErrors && (
            <Button type="submit" magnetic={false} disabled={saving}>
              {saving ? "Saving…" : "Save client"}
            </Button>
          )}
        </ModalFooter>
      </form>
    </Modal>
  );
}
