"use client";

import { WORK_ROLES } from "@/lib/rbac";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FolderKanban, Plus } from "lucide-react";
import { PortalShell } from "@/components/portal/PortalShell";
import { PageHeading, Table, Row, Cell, Empty } from "@/components/portal/ui";
import { MonthFilter } from "@/components/portal/MonthFilter";
import { ProjectForm } from "@/components/portal/projects/ProjectForm";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { useAuth } from "@/lib/auth";
import { formatMarginRate, formatPlannedMarginRate, plannedMargin } from "@/lib/project";
import { useMonth, withMonth } from "@/lib/month";
import { formatDate, formatINR } from "@/lib/utils";
import type { Project } from "@/lib/api";

export default function ProjectsPage() {
  const router = useRouter();
  const { hasRole } = useAuth();
  const [month] = useMonth();
  const { data, loading } = useApi<Project[]>(withMonth("/projects", month));
  const [formOpen, setFormOpen] = useState(false);
  const canManage = hasRole(...WORK_ROLES);

  const newButton = canManage && (
    <Button size="sm" magnetic={false} onClick={() => setFormOpen(true)}>
      <Plus className="h-4 w-4" /> New project
    </Button>
  );

  return (
    <PortalShell>
      <div className="flex flex-col gap-8">
        <PageHeading
          title="Projects"
          description="Client work, the services it bills and the fee agreed. Shows projects running in the chosen month."
          action={
            <div className="flex flex-wrap items-center gap-3">
              <MonthFilter />
              {newButton}
            </div>
          }
        />

        {data && data.length > 0 ? (
          <Table head={["Project", "Client", "Services", "Contract value", "Margin", "Start month"]}>
            {data.map((p) => (
              <Row key={p.id} onClick={() => router.push(`/portal/projects/${p.id}`)}>
                <Cell className="font-medium">
                  {p.title}
                  <span className="block font-mono text-xs text-ink-40">{p.code}</span>
                </Cell>
                <Cell className="text-ink-40">{p.client_name ?? "-"}</Cell>
                <Cell className="whitespace-normal text-ink-40">
                  {p.services.length ? p.services.map((s) => s.title).join(", ") : "-"}
                </Cell>
                <Cell className="tabular-nums">
                  {p.contract_value ? formatINR(p.contract_value) : "-"}
                  <span className="block text-xs text-ink-40">{formatINR(p.billed)} billed</span>
                </Cell>
                <MarginCell project={p} />
                <Cell className="text-ink-40">
                  {p.start_date ? new Date(`${p.start_date}T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : "-"}
                  <span className="block text-xs">Report due {p.expected_report_date ? formatDate(p.expected_report_date) : "-"}</span>
                </Cell>
              </Row>
            ))}
          </Table>
        ) : (
          <Empty
            message={loading ? "Loading projects…" : "No projects running in this month."}
            icon={<FolderKanban className="h-5 w-5" strokeWidth={1.6} />}
            action={loading ? undefined : newButton || undefined}
          />
        )}
      </div>

      {formOpen && (
        <ProjectForm open={formOpen} onOpenChange={setFormOpen} onSaved={(p) => router.push(`/portal/projects/${p.id}`)} />
      )}
    </PortalShell>
  );
}

/**
 * Once billing starts: billed less vendor invoices, as a % of billed. Before that, from the moment
 * vendors are allocated: the planned margin, contract value less agreed vendor costs.
 */
function MarginCell({ project }: { project: Project }) {
  const planned = plannedMargin(project);
  const billing = project.billed > 0;
  const amount = billing ? project.margin : planned;
  return (
    <Cell className={"tabular-nums " + (amount !== null && amount < 0 ? "text-danger" : "")}>
      {amount === null ? "-" : formatINR(amount)}
      <span className="block text-xs text-ink-40">
        {billing
          ? `${formatMarginRate(project)} of billed`
          : planned !== null
            ? `${formatPlannedMarginRate(project)} planned`
            : "Allocate vendors"}
      </span>
    </Cell>
  );
}
