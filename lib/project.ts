import type { Project } from "@/lib/api";

const PERCENT = 100;

/**
 * The project's margin as a percentage of what is billed to the client (the base the margin
 * amount is computed on: billed minus vendor invoices). Null while nothing is billed.
 */
export function marginRate(project: Pick<Project, "margin" | "billed">): number | null {
  if (!(project.billed > 0)) return null;
  return (project.margin / project.billed) * PERCENT;
}

/** The margin percentage for display, such as "12.5%", or "-" while nothing is billed. */
export function formatMarginRate(project: Pick<Project, "margin" | "billed">): string {
  const rate = marginRate(project);
  return rate === null ? "-" : `${rate.toFixed(1)}%`;
}

type PlanFields = Pick<Project, "contract_value" | "committed_cost">;

/**
 * The margin the project is set to make once vendors are allocated: the contract value less the
 * vendor costs agreed so far. Null until the project has a contract value and an allocated vendor.
 */
export function plannedMargin(project: PlanFields): number | null {
  if (!(project.contract_value > 0) || !(project.committed_cost > 0)) return null;
  return project.contract_value - project.committed_cost;
}

/** That planned margin as a percentage of the contract value. */
export function plannedMarginRate(project: PlanFields): number | null {
  const margin = plannedMargin(project);
  return margin === null ? null : (margin / project.contract_value) * PERCENT;
}

/** The planned margin percentage for display, such as "10.0%", or "-" before vendors are allocated. */
export function formatPlannedMarginRate(project: PlanFields): string {
  const rate = plannedMarginRate(project);
  return rate === null ? "-" : `${rate.toFixed(1)}%`;
}
