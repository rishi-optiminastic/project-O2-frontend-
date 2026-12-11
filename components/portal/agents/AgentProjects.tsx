"use client";

import { useRouter } from "next/navigation";
import { Cell, Empty, Row, Table } from "@/components/portal/ui";
import { useApi } from "@/lib/useApi";
import { useMonth, withMonth } from "@/lib/month";
import { formatINR } from "@/lib/utils";
import type { Invoice, Project } from "@/lib/api";

/**
 * The agent's projects and the services on them: projects of the clients the agent referred,
 * plus projects of invoices credited to the agent (an invoice can name another agent than its client's).
 */
export function AgentProjects({ clientIds, invoices }: { clientIds: number[]; invoices: Invoice[] }) {
  const router = useRouter();
  const [month] = useMonth();
  const { data: projects } = useApi<Project[]>(withMonth("/projects", month));

  const invoiceProjectIds = new Set(invoices.map((i) => i.project_id).filter((id): id is number => id !== null));
  const clients = new Set(clientIds);
  const rows = (projects ?? []).filter(
    (p) => invoiceProjectIds.has(p.id) || (p.client_id !== null && clients.has(p.client_id)),
  );

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-sm font-medium tracking-eyebrow text-secondary">Projects and services</h2>
      {rows.length > 0 ? (
        <Table head={["Project", "Client", "Services", "Contract value"]}>
          {rows.map((p) => (
            <Row key={p.id} onClick={() => router.push(`/portal/projects/${p.id}`)}>
              <Cell className="font-medium">
                {p.code} · {p.title}
              </Cell>
              <Cell>{p.client_name ?? "-"}</Cell>
              <Cell className="whitespace-normal">
                {p.services.length ? p.services.map((s) => s.title).join(", ") : "-"}
              </Cell>
              <Cell className="tabular-nums">{p.contract_value > 0 ? formatINR(p.contract_value) : "-"}</Cell>
            </Row>
          ))}
        </Table>
      ) : (
        <Empty message="No projects for this agent's clients yet." />
      )}
    </div>
  );
}
