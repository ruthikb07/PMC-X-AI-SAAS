"use client";
import { useState, useRef, type FormEvent } from "react";
import { readImage } from "./read-image";
import type { Enquiry, Request } from "./rfqs";
type Offer = {
  id: string;
  supplier_id: string;
  revision: number;
  reference: string;
  currency: string;
  received_on: string;
  valid_until: string;
  expired: boolean;
  late: boolean;
  subtotal: string;
  freight: string;
  tax: string;
  total: string;
  complete: boolean;
  terms: string;
  document_id: string;
  document_revision: number;
  document_name: string;
  recorder: string;
  lines: {
    material: string;
    code: string;
    quantity: string;
    rate: string;
    amount: string;
  }[];
};
type Award = {
  id: string;
  offer_id: string;
  revision: number;
  basis: string;
  recorded_at: string;
  author: string;
  reference: string;
  currency: string;
  supplier_code: string;
};
type Book = {
  offers: Offer[];
  documents: { id: string; name: string; revision: number }[];
  awards?: Award[];
};
export default function SupplierOffers({
  base,
  enquiry,
  request,
}: {
  base: string;
  enquiry: Enquiry;
  request: Request;
}) {
  const path = base + "/rfqs/" + enquiry.id + "/offers";
  const [book, setBook] = useState<Book | null>(null),
    [editing, setEditing] = useState(""),
    [awardOffer, setAwardOffer] = useState(""),
    [awardBasis, setAwardBasis] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const lastOperation = useRef<{ key: string; id: string } | null>(null);
  async function reload(write?: () => Promise<string>) {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const msg = await write?.();
      setBook(await request<Book>(path));
      setEditing("");
      lastOperation.current = null;
      setNotice(msg ?? "");
    } catch (e) {
      if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
        setBook(null);
        setEditing("");
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const latest = book?.offers.find((o) => o.supplier_id === editing);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const get = (key: string) => String(fields.get(key) ?? "").trim();
    const [document, version] = get("document").split("/");
    const lines = enquiry.lines
      .map((l) => ({
        material: l.id,
        quantity: get("quantity-" + l.id),
        rate: get("rate-" + l.id),
      }))
      .filter((l) => l.quantity !== "" || l.rate !== "");
    if (!lines.length || lines.some((l) => !l.quantity || !l.rate)) {
      setError(
        "Enter both the offered quantity and unit rate for each quoted item.",
      );
      return;
    }
    const data = {
      reference: get("reference"),
      currency: get("currency"),
      receivedOn: get("received"),
      validUntil: get("valid"),
      freight: get("freight"),
      tax: get("tax"),
      terms: get("terms"),
      document,
      documentRevision: Number(version),
      lines,
      supplier: editing,
      expectedRevision: latest?.revision ?? 0,
    };
    const key = JSON.stringify(data);
    if (lastOperation.current?.key !== key)
      lastOperation.current = { key, id: crypto.randomUUID() };
    const operation = lastOperation.current.id;
    void reload(async () => {
      const r = await request<{ revision: number }>(path, {
        ...data,
        operation,
      });
      return "Recorded quotation revision " + r.revision + ".";
    });
  }
  return (
    <section aria-label={"Offers for RFQ-" + enquiry.number}>
      <h4>Supplier quotations</h4>
      <button disabled={busy} onClick={() => void reload()}>
        {book ? "Refresh quotation comparison" : "Open quotation comparison"}
      </button>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {book && (
        <>
          <div className="boq-ledger">
            <table aria-label="Supplier comparison">
              <thead>
                <tr>
                  {[
                    "Supplier",
                    "Response",
                    "Validity",
                    "Coverage",
                    "Goods",
                    "Freight",
                    "Tax",
                    "Total",
                  ].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {enquiry.recipients.map((r) => {
                  const offer = book.offers.find((o) => o.supplier_id === r.id);
                  return (
                    <tr key={r.id}>
                      <th scope="row">{r.name}</th>
                      {offer ? (
                        <>
                          <td>
                            {offer.reference} · Rev {offer.revision}
                            {offer.late && " · Late receipt"}
                          </td>
                          <td>
                            {offer.valid_until}
                            {offer.expired && " · Expired"}
                          </td>
                          <td>
                            {offer.complete ? "Full demand" : "Partial demand"}
                          </td>
                          {[
                            offer.subtotal,
                            offer.freight,
                            offer.tax,
                            offer.total,
                          ].map((v, i) => (
                            <td key={i}>
                              {offer.currency} {v}
                            </td>
                          ))}
                        </>
                      ) : (
                        <td colSpan={7}>Awaiting quotation</td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p>
            Totals use each supplier’s quoted currency and offered quantities.
          </p>
          {book.offers.length > 0 && (
            <div className="boq-ledger">
              <table aria-label="Quoted items by supplier">
                <thead>
                  <tr>
                    <th>Requested material</th>
                    {enquiry.recipients.map((r) => (
                      <th key={r.id}>{r.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {enquiry.lines.map((l) => (
                    <tr key={l.id}>
                      <th scope="row">
                        {l.code} · {l.quantity} {l.unit}
                      </th>
                      {enquiry.recipients.map((r) => {
                        const offer = book.offers.find(
                            (o) => o.supplier_id === r.id,
                          ),
                          line = offer?.lines.find((i) => i.material === l.id);
                        return (
                          <td key={r.id}>
                            {offer && line ? (
                              <>
                                {line.quantity} {l.unit} at {offer.currency}{" "}
                                {line.rate}
                              </>
                            ) : offer ? (
                              "Item omitted"
                            ) : (
                              "Awaiting quotation"
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <details>
            <summary>Attach a supplier quotation</summary>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget,
                  fields = new FormData(form),
                  name = String(fields.get("name")).trim();
                void reload(async () => {
                  const image = await readImage(fields.get("file") as File);
                  await request(base + "/documents", {
                    name,
                    image,
                    audience: "procurement",
                    expectedRevision:
                      book.documents.find((d) => d.name === name)?.revision ??
                      0,
                  });
                  form.reset();
                  return "Private quotation evidence saved.";
                });
              }}
            >
              <label>
                Quotation document name
                <input name="name" maxLength={140} required />
              </label>
              <label>
                Quotation image (JPEG or PNG)
                <input
                  type="file"
                  name="file"
                  accept="image/jpeg,image/png"
                  required
                />
              </label>
              <button disabled={busy}>Save quotation evidence</button>
            </form>
          </details>
          {book.documents.length === 0 && (
            <p>
              Attach a supplier quotation to record an offer. Procurement
              evidence is available to project managers.
            </p>
          )}
          {enquiry.recipients.map((s) => (
            <button
              key={s.id}
              disabled={busy || !book.documents.length}
              onClick={() => {
                setEditing(s.id);
                setError("");
                setNotice("");
                lastOperation.current = null;
              }}
            >
              {book.offers.some((o) => o.supplier_id === s.id)
                ? "Revise offer for "
                : "Record offer for "}
              {s.code}
            </button>
          ))}
          {editing && (
            <form
              key={editing + "-" + (latest?.revision ?? 0)}
              onSubmit={submit}
            >
              <h4>
                Quotation from{" "}
                {enquiry.recipients.find((r) => r.id === editing)?.name}
              </h4>
              <label>
                Supplier quotation reference
                <input
                  name="reference"
                  maxLength={140}
                  defaultValue={latest?.reference}
                  required
                />
              </label>
              <label>
                Quote currency
                <select
                  name="currency"
                  aria-label="Quote currency"
                  defaultValue={latest?.currency ?? ""}
                  required
                >
                  <option value="" disabled>
                    Select currency
                  </option>
                  {["AED", "EUR", "GBP", "INR", "USD"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Received on
                <input
                  type="date"
                  name="received"
                  min={enquiry.issued_at.slice(0, 10)}
                  max={new Date().toISOString().slice(0, 10)}
                  defaultValue={new Date().toISOString().slice(0, 10)}
                  required
                />
              </label>
              <label>
                Offer valid until
                <input
                  type="date"
                  name="valid"
                  defaultValue={latest?.valid_until}
                  required
                />
              </label>
              <label>
                Quoted evidence
                <select
                  name="document"
                  aria-label="Quoted evidence"
                  required
                  defaultValue=""
                >
                  <option value="" disabled>
                    Select source revision
                  </option>
                  {book.documents.map((d) => (
                    <option
                      key={d.id + "/" + d.revision}
                      value={d.id + "/" + d.revision}
                    >
                      {d.name} · Revision {d.revision}
                    </option>
                  ))}
                </select>
              </label>
              {enquiry.lines.map((l) => {
                const old = latest?.lines.find((row) => row.material === l.id);
                return (
                  <fieldset key={l.id}>
                    <legend>
                      {l.code} · {l.name} · {l.quantity} {l.unit} requested
                    </legend>
                    <label>
                      Offered quantity for {l.code}
                      <input
                        name={"quantity-" + l.id}
                        inputMode="decimal"
                        defaultValue={old?.quantity}
                      />
                    </label>
                    <label>
                      Unit rate for {l.code}
                      <input
                        name={"rate-" + l.id}
                        inputMode="decimal"
                        defaultValue={old?.rate}
                      />
                    </label>
                  </fieldset>
                );
              })}
              <label>
                Quoted freight
                <input
                  name="freight"
                  inputMode="decimal"
                  defaultValue={latest?.freight ?? "0.00"}
                  required
                />
              </label>
              <label>
                Quoted tax amount
                <input
                  name="tax"
                  inputMode="decimal"
                  defaultValue={latest?.tax ?? "0.00"}
                  required
                />
              </label>
              <label>
                Delivery and payment terms
                <textarea
                  name="terms"
                  defaultValue={latest?.terms}
                  maxLength={3000}
                  required
                />
              </label>
              <button disabled={busy}>Save supplier quotation</button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing("")}
              >
                Cancel entry
              </button>
            </form>
          )}
          {book.offers.length > 0 && (
            <details>
              <summary>Commercial award recommendation</summary>
              {book.awards && book.awards.length > 0 && (
                <p>
                  Recommended offer: {book.awards[0].supplier_code} ·{" "}
                  {book.awards[0].reference} ({book.awards[0].currency}) ·{" "}
                  {book.awards[0].basis} — {book.awards[0].author}
                </p>
              )}
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const expectedRevision = book.awards?.[0]?.revision ?? 0;
                  const payload = {
                    expectedRevision,
                    basis: awardBasis,
                  };
                  const key = JSON.stringify([awardOffer, payload]);
                  if (lastOperation.current?.key !== key)
                    lastOperation.current = { key, id: crypto.randomUUID() };
                  const operation = lastOperation.current.id;
                  void reload(async () => {
                    const r = await request<{ revision: number }>(
                      path + "/" + awardOffer + "/recommend",
                      { ...payload, operation },
                    );
                    setAwardOffer("");
                    setAwardBasis("");
                    return (
                      "Recorded award recommendation revision " +
                      r.revision +
                      "."
                    );
                  });
                }}
              >
                <label>
                  Recommended quotation
                  <select
                    aria-label="Recommended quotation"
                    value={awardOffer}
                    onChange={(e) => setAwardOffer(e.target.value)}
                    required
                  >
                    <option value="" disabled>
                      Select quotation
                    </option>
                    {book.offers.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.reference} · Rev {o.revision} · {o.currency}{" "}
                        {o.total}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Award recommendation rationale
                  <textarea
                    value={awardBasis}
                    onChange={(e) => setAwardBasis(e.target.value)}
                    maxLength={1500}
                    required
                  />
                </label>
                <button disabled={busy || !awardOffer}>
                  Recommend offer for award
                </button>
              </form>
            </details>
          )}
          {book.offers.length > 0 && (
            <>
              <h4>Quotation history</h4>
              {book.offers.map((o) => (
                <details key={o.id}>
                  <summary>
                    {
                      enquiry.recipients.find((r) => r.id === o.supplier_id)
                        ?.name
                    }{" "}
                    · {o.reference} · Revision {o.revision}
                  </summary>
                  <p>
                    Received {o.received_on} · Valid until {o.valid_until} ·
                    Recorded by {o.recorder}
                  </p>
                  <p>{o.terms}</p>
                  <div className="boq-ledger">
                    <table>
                      <thead>
                        <tr>
                          <th>Material</th>
                          <th>Offered quantity</th>
                          <th>Unit rate</th>
                          <th>Line amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {o.lines.map((l) => (
                          <tr key={l.material}>
                            <td>{l.code}</td>
                            <td>
                              {l.quantity}{" "}
                              {
                                enquiry.lines.find((q) => q.id === l.material)
                                  ?.unit
                              }
                            </td>
                            <td>
                              {o.currency} {l.rate}
                            </td>
                            <td>
                              {o.currency} {l.amount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p>
                    Freight {o.currency} {o.freight} · Tax {o.currency} {o.tax}{" "}
                    · Total {o.currency} {o.total}
                  </p>
                  <a
                    href={
                      base +
                      "/documents/" +
                      o.document_id +
                      "/" +
                      o.document_revision
                    }
                  >
                    {o.document_name} · Revision {o.document_revision}
                  </a>
                </details>
              ))}
            </>
          )}
        </>
      )}
    </section>
  );
}
