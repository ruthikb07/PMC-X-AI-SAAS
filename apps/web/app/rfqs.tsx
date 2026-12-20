"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useState, useRef, type FormEvent } from "react";
import SupplierOffers from "./supplier-offers";
type Supplier = { id: string; code: string; name: string; revision: number };
type Recipient = Supplier & { contact: string };
export type Enquiry = {
  id: string;
  number: number;
  request_number: number;
  request_revision: number;
  package: string;
  purpose: string;
  required_by: string;
  closing_date: string;
  instructions: string;
  issuer: string;
  issued_at: string;
  recipients: Recipient[];
  lines: {
    id: string;
    code: string;
    name: string;
    specification: string;
    unit: string;
    quantity: string;
    revision: number;
  }[];
};
type Register = {
  suppliers: Supplier[];
  demand: {
    id: string;
    number: number;
    revision: number;
    purpose: string;
    required_by: string;
  }[];
  issued: Enquiry[];
};
export type Request = <T>(url: string, body?: unknown) => Promise<T>;
function download(e: Enquiry, r: Recipient, projectName: string) {
  const content = [
    projectName,
    `Request for quotation RFQ-${e.number}`,
    `Issued by ${e.issuer} on ${e.issued_at.slice(0, 10)}`,
    `To ${r.name} (${r.code})`,
    r.contact,
    `Quotation due ${e.closing_date}`,
    `Delivery required ${e.required_by}`,
    `Work package: ${e.package}`,
    `MR-${e.request_number} revision ${e.request_revision}: ${e.purpose}`,
    "",
    e.instructions,
    "",
    ...e.lines.map(
      (l) =>
        `${l.code} · ${l.name} · revision ${l.revision}\n${l.specification}\nQuantity: ${l.quantity} ${l.unit}`,
    ),
  ].join("\r\n");
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/plain;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `RFQ-${e.number}-${r.code}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function QuotationRequests({
  project,
  projectName,
  request,
}: {
  project: string;
  projectName: string;
  request: Request;
}) {
  const url = "/v1/projects/" + project + "/rfqs";
  const [data, setData] = useState<Register | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [formKey, setFormKey] = useState(0);
  const pending = useRef<{ key: string; operation: string } | null>(null);
  useEffect(() => {
    let alive = true;
    request<Register>(url)
      .then((d) => {
        if (alive) setData(d);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [request, url]);
  async function refresh(write?: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await write?.();
      setData(await request<Register>(url));
      setNotice(result ?? "Register refreshed.");
      setFormKey((k) => k + 1);
      pending.current = null;
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0))
        setData(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    const fields = new FormData(event.currentTarget),
      selected = new Set(fields.getAll("supplier"));
    const recipients = data.suppliers
      .filter((s) => selected.has(s.id))
      .map((s) => ({ supplier: s.id, revision: s.revision }));
    if (!recipients.length) {
      setError("Select at least one supplier.");
      return;
    }
    const body = {
      requisition: fields.get("requisition"),
      closingDate: fields.get("closingDate"),
      instructions: fields.get("instructions"),
      recipients,
    };
    const key = JSON.stringify(body);
    if (pending.current?.key !== key)
      pending.current = { key, operation: crypto.randomUUID() };
    const operation = pending.current.operation;
    void refresh(async () => {
      const r = await request<{ number: number }>(url, { ...body, operation });
      return "Issued RFQ-" + r.number + ".";
    });
  }
  return (
    <section className="panel boq">
      <h2>Requests for quotation</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button disabled={busy} onClick={() => void refresh()}>
        Refresh enquiries
      </button>
      {!data && !error && <p role="status">Loading enquiries…</p>}
      {data && (
        <>
          {data.suppliers.length && data.demand.length ? (
            <form key={formKey} onSubmit={submit}>
              <h3>Issue an enquiry</h3>
              <label>
                Approved requisition
                <select
                  name="requisition"
                  aria-label="Approved requisition"
                  required
                  defaultValue=""
                >
                  <option value="" disabled>
                    Select requisition
                  </option>
                  {data.demand.map((d) => (
                    <option key={d.id} value={d.id}>
                      MR-{d.number} · Revision {d.revision} · {d.purpose}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Quotation due
                <input
                  type="date"
                  name="closingDate"
                  min={new Date().toISOString().slice(0, 10)}
                  required
                />
              </label>
              <label>
                Quotation instructions
                <textarea name="instructions" maxLength={3000} required />
              </label>
              <fieldset>
                <legend>Suppliers to invite</legend>
                {data.suppliers.map((s) => (
                  <label className="supplier-choice" key={s.id}>
                    <input type="checkbox" name="supplier" value={s.id} />
                    {s.code} · {s.name}
                  </label>
                ))}
              </fieldset>
              <button disabled={busy}>Issue request for quotation</button>
            </form>
          ) : (
            <p>
              An approved requisition with current material specifications and
              an active supplier are required to issue an enquiry.
              <NextStep to="Suppliers" />
              <NextStep to="Requisitions" />
            </p>
          )}
          <h3>Issued enquiries</h3>
          {data.issued.length === 0 && (
            <p>No enquiries issued for this project.</p>
          )}
          {data.issued.map((e) => (
            <article key={e.id}>
              <h4>
                RFQ-{e.number} · {e.package}
              </h4>
              <p>
                MR-{e.request_number} revision {e.request_revision} ·{" "}
                {e.purpose}
              </p>
              <p>
                Quotation due {e.closing_date} · Delivery required{" "}
                {e.required_by}
              </p>
              <p>{e.instructions}</p>
              <div className="boq-ledger">
                <table aria-label={"RFQ-" + e.number + " materials"}>
                  <thead>
                    <tr>
                      <th>Material</th>
                      <th>Specification</th>
                      <th>Requested</th>
                    </tr>
                  </thead>
                  <tbody>
                    {e.lines.map((l) => (
                      <tr key={l.code}>
                        <td>
                          {l.code} · {l.name} · Rev {l.revision}
                        </td>
                        <td>{l.specification}</td>
                        <td>
                          {l.quantity} {l.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                Issued by {e.issuer} ·{" "}
                {new Date(e.issued_at).toLocaleDateString()}
              </p>
              {e.recipients.map((r) => (
                <div key={r.id}>
                  <p>
                    {r.code} · {r.name} · Rev {r.revision}
                    {r.contact && " · " + r.contact}
                  </p>
                  <button onClick={() => download(e, r, projectName)}>
                    Download enquiry for {r.code}
                  </button>
                </div>
              ))}
              <SupplierOffers
                base={"/v1/projects/" + project}
                enquiry={e}
                request={request}
              />
            </article>
          ))}
        </>
      )}
    </section>
  );
}
