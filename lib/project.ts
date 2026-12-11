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
