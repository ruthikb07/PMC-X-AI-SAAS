"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { verifiedCopyDigest } from "../../../packages/sync/controlled-copy";

type Request = <T>(path: string, body?: unknown) => Promise<T>;
type Status =
  "invited" | "active" | "acknowledged" | "withdrawn" | "unavailable";
const statusText: Record<Status, string> = {
  invited: "Awaiting claim",
  active: "Awaiting receipt",
  acknowledged: "Receipt confirmed",
  withdrawn: "Withdrawn",
  unavailable: "Unavailable",
};
type Issue = {
  id: string;
  document_name: string;
  revision: number;
  contractor_name: string;
  status: Status;
};
type OfficeCopy = Issue & { recipient_email: string };
type InboxCopy = Issue & { project_name: string; digest: string };
type Contact = {
  id: string;
  revision: number;
  name: string;
  contact_email: string;
  active: boolean;
};
type DrawingRevision = {
  id: string;
  name: string;
  current_revision: number;
  audience: string;
  managers_only: boolean;
};
function hex(bytes: ArrayBuffer | Uint8Array) {
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

// A failed read clears the visible list, including previously available downloads.
function useRegister<T>(load: () => Promise<T>) {
  const [rows, setRows] = useState<T | null>(null);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const version = ++sequence.current;
    if (!navigator.onLine) {
      setRows(null);
      setError("Reconnect to check drawing access.");
      return;
    }
    try {
      const result = await load();
      if (version === sequence.current) {
        setRows(result);
        setError("");
      }
    } catch (e) {
      if (version === sequence.current) {
        setRows(null);
        setError((e as Error).message);
      }
    }
  }, [load]);
  useEffect(() => {
    void refresh();
    const resumed = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(resumed, 15000);
    document.addEventListener("visibilitychange", resumed);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      sequence.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resumed);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, [refresh]);
  return { rows, error, refresh };
}

export function ContractorDeliveries({
  project,
  documents,
  request,
}: {
  project: string;
  documents: DrawingRevision[];
  request: Request;
}) {
  const base = "/v1/projects/" + project;
  const path = base + "/contractor-copies";
  const load = useCallback(async () => {
    const [contacts, copies] = await Promise.all([
      request<Contact[]>(base + "/contractors"),
      request<OfficeCopy[]>(path),
    ]);
    return {
      contacts: contacts.filter((c) => c.active && c.contact_email),
      copies,
    };
  }, [base, path, request]);
  const { rows, error: loadError, refresh } = useRegister(load);
  const drawings = documents.filter(
    (d) => d.audience === "project" && !d.managers_only,
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [issued, setIssued] = useState<{
    id: string;
    email: string;
    code: string;
  } | null>(null);
  const pending = useRef<{
    key: string;
    operation: string;
    code: string;
  } | null>(null);
  const submitting = useRef(false);
  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const fields = new FormData(event.currentTarget);
    const contact = rows?.contacts.find((c) => c.id === fields.get("contact"));
    const drawing = drawings.find((d) => d.id === fields.get("document"));
    if (!contact || !drawing) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    setIssued(null);
    try {
      const key = [
        contact.id,
        contact.revision,
        drawing.id,
        drawing.current_revision,
      ].join("/");
      if (pending.current?.key !== key) {
        pending.current = {
          key,
          operation: crypto.randomUUID(),
          code: hex(crypto.getRandomValues(new Uint8Array(32))),
        };
      }
      const { operation, code } = pending.current;
      const codeHash = hex(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)),
      );
      const saved = await request<{ id: string }>(path, {
        operation,
        contractorId: contact.id,
        contractorRevision: contact.revision,
        documentId: drawing.id,
        revision: drawing.current_revision,
        codeHash,
      });
      pending.current = null;
      setIssued({ id: saved.id, email: contact.contact_email, code });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  async function withdraw(event: FormEvent<HTMLFormElement>, copy: OfficeCopy) {
    event.preventDefault();
    if (submitting.current) return;
    const reason = String(
      new FormData(event.currentTarget).get("reason") ?? "",
    ).trim();
    if (!reason) {
      setError("Enter a withdrawal reason.");
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await request(path + "/" + copy.id + "/withdraw", { reason });
      if (issued?.id === copy.id) setIssued(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      await refresh();
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <section aria-label="Contractor drawing deliveries">
      <h2>Contractor drawing deliveries</h2>
      {(loadError || error) && <p role="alert">{error || loadError}</p>}
      {!rows && !loadError && (
        <p role="status">Loading contractor deliveries…</p>
      )}
      {rows && (
        <>
          <details className="safety-entry">
            <summary>Issue drawing to contractor</summary>
            {!rows.contacts.length ? (
              <p>
                Add an active contractor with a contact email in Contractors.
              </p>
            ) : !drawings.length ? (
              <p>Issue a project drawing to make a revision available.</p>
            ) : (
              <form onSubmit={issue}>
                <label>
                  Contractor contact
                  <select
                    aria-label="Contractor contact"
                    name="contact"
                    required
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select a contact
                    </option>
                    {rows.contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.contact_email}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Drawing revision for contractor
                  <select
                    aria-label="Drawing revision for contractor"
                    name="document"
                    required
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select a drawing
                    </option>
                    {drawings.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} · R{d.current_revision}
                      </option>
                    ))}
                  </select>
                </label>
                <button disabled={busy}>Issue contractor copy</button>
              </form>
            )}
          </details>
          {issued &&
            rows.copies.some(
              (c) => c.id === issued.id && c.status === "invited",
            ) && (
              <div className="safety-entry">
                <p>
                  Give this code privately to {issued.email}. It is shown here
                  until you leave this screen.
                </p>
                <label>
                  Contractor claim code
                  <input
                    value={issued.code}
                    readOnly
                    onFocus={(e) => e.target.select()}
                  />
                </label>
                <button type="button" onClick={() => setIssued(null)}>
                  Hide claim code
                </button>
              </div>
            )}
          {!rows.copies.length && <p>No drawings issued to contractors.</p>}
          {rows.copies.map((c) => (
            <article
              key={c.id}
              className="safety-entry"
              aria-label={c.document_name + " · " + c.contractor_name}
            >
              <h3>
                {c.document_name} · R{c.revision}
              </h3>
              <p>
                {c.contractor_name} · {c.recipient_email} ·{" "}
                <span>{statusText[c.status]}</span>
              </p>
              {c.status !== "withdrawn" && (
                <form onSubmit={(e) => void withdraw(e, c)}>
                  <label>
                    Withdrawal reason
                    <input name="reason" required maxLength={500} />
                  </label>
                  <button disabled={busy}>Withdraw contractor copy</button>
                </form>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}

export function ContractorInbox({ request }: { request: Request }) {
  const base = "/v1/contractor-inbox";
  const load = useCallback(() => request<InboxCopy[]>(base), [request]);
  const { rows, error: loadError, refresh } = useRegister(load);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const submitting = useRef(false);
  async function act(action: () => Promise<void>) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      await refresh();
      submitting.current = false;
      setBusy(false);
    }
  }
  function claim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = String(new FormData(form).get("code") ?? "").trim();
    void act(async () => {
      await request(base + "/claim", { code });
      form.reset();
      setNotice("Drawing claimed.");
    });
  }
  function acknowledge(copy: InboxCopy) {
    const path = base + "/" + copy.id;
    void act(async () => {
      const digest = await verifiedCopyDigest(
        path + "/file",
        copy.digest,
        (bytes) => crypto.subtle.digest("SHA-256", bytes),
      );
      await request(path + "/receipt", { digest });
      setNotice("Drawing receipt recorded.");
    });
  }
  return (
    <details
      className="contractor-claim"
      open={Boolean(rows?.length || loadError)}
    >
      <summary>
        {rows?.length || loadError
          ? "Your contractor drawings"
          : "Have a contractor drawing code?"}
      </summary>
      <section aria-label="Contractor drawing inbox">
        <h2>Contractor drawing inbox</h2>
        <form onSubmit={claim}>
          <label>
            Drawing claim code
            <input
              name="code"
              required
              autoComplete="off"
              spellCheck={false}
              maxLength={64}
            />
          </label>
          <button disabled={busy}>Claim drawing</button>
        </form>
        {(error || loadError) && <p role="alert">{error || loadError}</p>}
        {notice && <p role="status">{notice}</p>}
        {!rows && !loadError && <p role="status">Loading drawings…</p>}
        {rows?.length === 0 && <p>No claimed contractor drawings.</p>}
        {rows?.map((copy) => (
          <article
            className="safety-entry"
            key={copy.id}
            aria-label={copy.document_name + " · " + copy.contractor_name}
          >
            <h3>
              {copy.document_name} · R{copy.revision}
            </h3>
            <p>
              {copy.project_name} · {copy.contractor_name} ·{" "}
              <span>{statusText[copy.status]}</span>
            </p>
            {(copy.status === "active" || copy.status === "acknowledged") && (
              <div className="record-actions">
                <a download href={base + "/" + copy.id + "/file"}>
                  Download contractor drawing
                </a>
                {copy.status === "active" && (
                  <button disabled={busy} onClick={() => acknowledge(copy)}>
                    Confirm drawing receipt
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
      </section>
    </details>
  );
}
