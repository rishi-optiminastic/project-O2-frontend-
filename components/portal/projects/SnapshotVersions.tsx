"use client";

import { useState } from "react";
import { SettlementSteps } from "@/components/portal/projects/SettlementSteps";
import { Badge, Cell, Empty, Row, Table } from "@/components/portal/ui";
import { formatDate } from "@/lib/utils";
import { ApiError, getSettlementVersion, type SettlementVersions, type SettlementVersionView } from "@/lib/api";

const HASH_PREFIX_LENGTH = 12;

/** Every finalized snapshot, the status history, and any one snapshot's steps with its hash check. */
export function SnapshotVersions({ projectId, versions }: { projectId: number; versions: SettlementVersions }) {
  const [open, setOpen] = useState<SettlementVersionView>();
  const [error, setError] = useState<string | null>(null);

  async function view(version: number) {
    setError(null);
    try {
      setOpen(await getSettlementVersion(projectId, version));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load that version");
    }
  }

  return (
    <section className="flex flex-col gap-4" aria-label="Finalized versions">
      <h2 className="text-sm font-medium tracking-eyebrow text-secondary">Finalized versions</h2>
      {error && <p role="alert" className="text-sm text-danger">{"⚠"} {error}</p>}
      {versions.snapshots.length === 0 ? (
        <Empty message="Not finalized yet." />
      ) : (
        <Table head={["Version", "Finalized by", "When", "Hash"]}>
          {versions.snapshots.map((s) => (
            <Row key={s.version} onClick={() => view(s.version)}>
              <Cell className="font-medium">v{s.version}</Cell>
              <Cell className="text-secondary">{s.finalized_by_name ?? "-"}</Cell>
              <Cell className="text-ink-40">{formatDate(s.finalized_at)}</Cell>
              <Cell className="font-mono text-xs">{s.content_hash.slice(0, HASH_PREFIX_LENGTH)}</Cell>
            </Row>
          ))}
        </Table>
      )}

      {open && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-medium">Version {open.version}</h3>
            <Badge tone={open.hash_valid ? "success" : "danger"}>{open.hash_valid ? "Hash valid" : "Hash mismatch"}</Badge>
            <button type="button" onClick={() => setOpen(undefined)} className="text-xs text-secondary hover:text-foreground">
              Close
            </button>
          </div>
          <SettlementSteps steps={open.settlement.steps} />
        </div>
      )}

      {versions.events.length > 0 && (
        <Table head={["Change", "Reason", "By", "When"]}>
          {versions.events.map((e, i) => (
            <Row key={i}>
              <Cell>
                {e.from_status} {"->"} {e.to_status}
                {e.snapshot_version !== null && <span className="ml-2 text-xs text-ink-40">v{e.snapshot_version}</span>}
              </Cell>
              <Cell className="max-w-[260px] whitespace-normal text-secondary">{e.reason ?? "-"}</Cell>
              <Cell className="text-secondary">{e.user_name ?? "-"}</Cell>
              <Cell className="text-ink-40">{formatDate(e.created_at)}</Cell>
            </Row>
          ))}
        </Table>
      )}
    </section>
  );
}
