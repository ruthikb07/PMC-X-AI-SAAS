"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Request } from "./rfqs";
type Notice = {
  id: string;
  candidate_id: string;
  name: string;
  attempt: number;
  step: number;
  event: "assigned" | "approve" | "reject" | "revise";
  delivered_at: string;
  read_at: string | null;
  actionable: boolean;
};
type Result = { items: Notice[]; next: string | null };
const titles = {
  assigned: "Review requested",
  approve: "Document issued",
  reject: "Submission rejected",
  revise: "Changes requested",
};
export default function WorkflowInbox({
  project,
  request,
  open,
}: {
  project: string;
  request: Request;
  open: (id: string) => void;
}) {
  const base = "/v1/projects/" + project + "/workflow-inbox";
  const [unread, setUnread] = useState(false),
    [rows, setRows] = useState<Notice[]>([]),
    [next, setNext] = useState<string | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(true);
  const generation = useRef(0);
  const load = useCallback(
    async (before?: string) => {
      const run = ++generation.current;
      setBusy(true);
      setError("");
      try {
        const q = new URLSearchParams({ unread: String(unread) });
        if (before) q.set("before", before);
        const page = await request<Result>(base + "?" + q);
        if (run !== generation.current) return;
        setRows((old) => (before ? [...old, ...page.items] : page.items));
        setNext(page.next);
      } catch (e) {
        if (run === generation.current) {
          setRows([]);
          setNext(null);
          setError((e as Error).message);
        }
      } finally {
        if (run === generation.current) setBusy(false);
      }
    },
    [base, unread, request],
  );
  useEffect(() => {
    setRows([]);
    setNext(null);
    void load();
    return () => {
      ++generation.current;
    };
  }, [load]);
  async function acknowledge(row: Notice, go: boolean) {
    const run = ++generation.current;
    setBusy(true);
    setError("");
    try {
      const receipt = await request<{ read_at: string }>(
        base + "/" + row.id + "/read",
        {},
      );
      if (run !== generation.current) return;
      setRows((old) =>
        unread
          ? old.filter((n) => n.id !== row.id)
          : old.map((n) =>
              n.id === row.id ? { ...n, read_at: receipt.read_at } : n,
            ),
      );
      if (go) open(row.candidate_id);
    } catch (e) {
      if (run === generation.current) {
        setRows([]);
        setNext(null);
        setError((e as Error).message);
      }
    } finally {
      if (run === generation.current) setBusy(false);
    }
  }
  return (
    <section className="panel boq safety-register">
      <div className="record-actions">
        <label>
          <input
            type="checkbox"
            checked={unread}
            onChange={(e) => setUnread(e.target.checked)}
          />
          Unread only
        </label>
        <button disabled={busy} onClick={() => void load()}>
          Refresh inbox
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Loading inbox…</p>}
      {!busy && !error && rows.length === 0 && (
        <p>
          {unread
            ? "No unread notifications."
            : "No document review notifications."}
        </p>
      )}
      {rows.map((n) => (
        <article
          className="safety-entry"
          aria-label={titles[n.event] + " · " + n.name}
          key={n.id}
        >
          <h3>
            {titles[n.event]} · {n.name}
          </h3>
          <p>
            Submission {n.attempt} · Step {n.step} ·{" "}
            {n.read_at ? "Read" : "Unread"}
          </p>
          <p>
            <time dateTime={n.delivered_at}>
              {new Date(n.delivered_at).toLocaleString()}
            </time>
          </p>
          {n.event === "assigned" && (
            <p>
              {n.actionable
                ? "Your review is due."
                : "This step is no longer awaiting your review."}
            </p>
          )}
          <div className="record-actions">
            <button disabled={busy} onClick={() => void acknowledge(n, true)}>
              Open submission
            </button>
            {!n.read_at && (
              <button
                disabled={busy}
                onClick={() => void acknowledge(n, false)}
              >
                Mark as read
              </button>
            )}
          </div>
        </article>
      ))}
      {next && (
        <button disabled={busy} onClick={() => void load(next)}>
          Show older notifications
        </button>
      )}
    </section>
  );
}
