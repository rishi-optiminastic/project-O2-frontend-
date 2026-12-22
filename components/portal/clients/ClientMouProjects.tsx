"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BellRing, FolderKanban } from "lucide-react";
import { Cell, Empty, Panel, Row, Table } from "@/components/portal/ui";
import { Button } from "@/components/ui/Button";
import { useApi } from "@/lib/useApi";
import { formatDate } from "@/lib/utils";
import { api, ApiError, type ClientMouProject, type MouReminderSent } from "@/lib/api";

/** What happened to the reminder, in one line for the person who sent it. */
function reminderMessage(r: MouReminderSent): string {
  const what = `${r.projects} MOU${r.projects === 1 ? "" : "s"}`;
  const copied = r.cc.length ? ` (copied to ${r.cc.join(", ")})` : "";
  if (r.emailed) return `Reminder for ${what} emailed to ${r.to_email}${copied}.`;
  return r.failed
    ? `Sending the reminder to ${r.to_email} failed. Try again.`
    : `Email isn't set up, so the reminder was not sent to ${r.to_email}.`;
}

/**
 * The client's projects with when each MOU was emailed, and one button that reminds the client
 * to return the signed MOU of every project whose MOU was sent.
 */
export function ClientMouProjects({ clientId, canManage }: { clientId: number; canManage: boolean }) {
  const router = useRouter();
  const { data: projects, refetch } = useApi<ClientMouProject[]>(`/clients/${clientId}/mou/projects`);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const sentCount = (projects ?? []).filter((p) => p.mou_sent_at).length;

  async function remind() {
    setSending(true);
    setMessage(null);
    try {
      const r = await api.post<MouReminderSent>(`/clients/${clientId}/mou/remind`);
      setMessage({ text: reminderMessage(r), error: !r.emailed });
      refetch();
    } catch (err) {
      setMessage({ text: err instanceof ApiError ? err.message : "Could not send the reminder", error: true });
    } finally {
      setSending(false);
    }
  }

  return (
    <Panel>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-sm font-medium tracking-eyebrow text-secondary">Projects and their MOUs</h2>
        {canManage && (
          <div className="flex flex-col items-start gap-1 sm:items-end">
            <Button size="sm" variant="secondary" magnetic={false} disabled={sending || sentCount === 0} onClick={remind}>
              <BellRing className="h-4 w-4" />
              {sending ? "Sending…" : `Send signed MOU reminder${sentCount ? ` (${sentCount})` : ""}`}
            </Button>
            {sentCount === 0 && projects && projects.length > 0 && (
              <span className="text-xs text-ink-40">Send a project&apos;s MOU first.</span>
            )}
          </div>
        )}
      </div>
      {message && (
        <p role="status" className={`mb-4 text-sm ${message.error ? "text-danger" : "text-secondary"}`}>
          {message.text}
        </p>
      )}
      {projects === null ? (
        <p className="text-sm text-ink-40">Loading projects…</p>
      ) : projects.length === 0 ? (
        <Empty icon={<FolderKanban className="h-5 w-5" />} message="This client has no projects yet." />
      ) : (
        <Table head={["Project", "Title", "Start month", "MOU emailed"]}>
          {projects.map((p) => (
            <Row key={p.id} onClick={() => router.push(`/portal/projects/${p.id}`)}>
              <Cell className="font-mono text-xs">{p.code}</Cell>
              <Cell className="font-medium">{p.title}</Cell>
              <Cell className="text-secondary">{p.start_date ? formatDate(p.start_date) : "-"}</Cell>
              <Cell className={p.mou_sent_at ? "text-secondary" : "text-ink-40"}>
                {p.mou_sent_at ? formatDate(p.mou_sent_at) : "Not sent yet"}
              </Cell>
            </Row>
          ))}
        </Table>
      )}
    </Panel>
  );
}
