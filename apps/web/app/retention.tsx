"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
type Request = <T>(url: string, body?: unknown) => Promise<T>;
type Ledger = {
  bills: {
    bill: string;
    reference: string;
    work_order: string;
    currency: string;
    retained: string;
    released: string;
    outstanding: string;
    order_outstanding: string;
  }[];
  documents: { id: string; name: string; revision: number }[];
  entries: {
    id: string;
    bill_id: string;
    work_order: string;
    currency: string;
    created_at: string;
    reviewed_at: string | null;
    reference: string;
    amount: string;
    restores: string | null;
    document: string;
    document_id: string;
    revision: number;
    reason: string;
    own: boolean;
    requester: string;
    status: string;
    reviewer: string | null;
    review_reason: string | null;
    restorable: string | null;
  }[];
};
export default function Retention({
  project,
  request,
}: {
  project: string;
  request: Request;
}) {
  const base = "/v1/projects/" + project,
    url = base + "/retention";
  const [ledger, setLedger] = useState<Ledger | null>(null),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const pending = useRef(new Map<string, string>());
  useEffect(() => {
    let active = true;
    request<Ledger>(url)
      .then((data) => {
        if (active) setLedger(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [url, request]);
  async function perform(action?: () => Promise<unknown>, message = "") {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await action?.();
      setLedger(await request<Ledger>(url));
      setNotice(message);
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0))
        setLedger(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function form(bill: string, restores?: string) {
    if (!ledger?.documents.length)
      return (
        <p>Issue the supporting document in Drawings to record a request.</p>
      );
    const title = restores
      ? "Request restoration"
      : "Request retention release";
    function submit(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      const form = e.currentTarget,
        fields = Object.fromEntries(new FormData(form));
      const doc = ledger?.documents.find((d) => d.id === fields.document);
      if (!doc) return;
      const body = { ...fields, bill, restores, revision: doc.revision },
        key = JSON.stringify(body),
        operation = pending.current.get(key) ?? crypto.randomUUID();
      pending.current.set(key, operation);
      void perform(async () => {
        await request(url, { ...body, operation });
        pending.current.delete(key);
        form.reset();
      }, "Retention request recorded.");
    }
    return (
      <details>
        <summary>{title}</summary>
        <form onSubmit={submit}>
          <fieldset disabled={busy}>
            <legend>{title}</legend>
            <label>
              Amount
              <input
                name="amount"
                inputMode="decimal"
                pattern="[0-9]+(\.[0-9]{1,2})?"
                required
              />
            </label>
            <label>
              Supporting document
              <select name="document" required defaultValue="">
                <option value="" disabled>
                  Select issued revision
                </option>
                {ledger.documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} · Revision {d.revision}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Contractual basis
              <textarea name="reason" maxLength={1000} required />
            </label>
            <button>Submit request</button>
          </fieldset>
        </form>
      </details>
    );
  }
  return (
    <section className="panel boq">
      <h2>Contract retention</h2>
      <button disabled={busy} onClick={() => void perform()}>
        Refresh retention
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!ledger && !error && <p role="status">Loading retention balances…</p>}
      {ledger && (
        <>
          <h3>Held on accepted bills</h3>
          {!ledger.bills.length && <p>No accepted bills carry retention.</p>}
          {ledger.bills.map((b, index) => (
            <article key={b.bill}>
              {ledger.bills[index - 1]?.work_order !== b.work_order && (
                <p>
                  Held on {b.work_order} · {b.currency} {b.order_outstanding}
                </p>
              )}
              <h3>
                {b.work_order} · {b.reference}
              </h3>
              <p>
                Retained · {b.currency} {b.retained}
              </p>
              <p>
                Released · {b.currency} {b.released}
              </p>
              <p>
                Outstanding · {b.currency} {b.outstanding}
              </p>
              {b.outstanding !== "0.00" && form(b.bill)}
            </article>
          ))}
          <h3>Release history</h3>
          {!ledger.entries.length && <p>No retention requests recorded.</p>}
          {ledger.entries.map((r) => (
            <article key={r.id} id={"retention-" + r.id}>
              <h3>
                {r.reference} · {r.restores ? "Restoration" : "Release"} ·{" "}
                {r.status}
              </h3>
              <p>
                {r.work_order} · {r.currency} {r.amount} · {r.reason}
              </p>
              <p>
                Requested by {r.requester} ·{" "}
                {new Date(r.created_at).toLocaleString()}
                {r.reviewer && " · Reviewed by " + r.reviewer}
                {r.reviewed_at &&
                  " · " + new Date(r.reviewed_at).toLocaleString()}
              </p>
              {r.restores && (
                <p>
                  <a href={"#retention-" + r.restores}>
                    Original retention release
                  </a>
                </p>
              )}
              <a
                href={base + "/documents/" + r.document_id + "/" + r.revision}
                target="_blank"
                rel="noreferrer"
              >
                {r.document} · Revision {r.revision}
              </a>
              {r.review_reason && <p>{r.review_reason}</p>}
              {r.restorable && r.restorable !== "0.00" && (
                <>
                  <p>Available to restore · {r.restorable}</p>
                  {form(r.bill_id, r.id)}
                </>
              )}
              {r.status === "pending" &&
                (r.own ? (
                  <p>Awaiting a different project manager.</p>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const v = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      void perform(
                        () => request(url + "/" + r.id + "/review", v),
                        "Retention decision recorded.",
                      );
                    }}
                  >
                    <fieldset disabled={busy}>
                      <legend>Independent review</legend>
                      <label>
                        Retention decision
                        <select name="decision" required defaultValue="">
                          <option disabled value="">
                            Choose decision
                          </option>
                          <option value="approved">Approve</option>
                          <option value="declined">Decline</option>
                        </select>
                      </label>
                      <label>
                        Review basis
                        <input name="reason" required maxLength={1000} />
                      </label>
                      <button>Record retention decision</button>
                    </fieldset>
                  </form>
                ))}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
