"use client";
import { useState } from "react";
import { useWorkspace } from "./workspace-context";
type Document = {
  company: string;
  plan: {
    planName: string;
    maxActiveProjects: number;
    status: string;
    expiresOn: string;
    effectiveFrom: string;
    vendorGrant: { expectedRevision: number; signature: string };
  };
};
export default function PlanActivation() {
  const { ws, request } = useWorkspace();
  const [offer, setOffer] = useState<Document | null>(null);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const company = ws.companies.find((c) => c.id === offer?.company);
  async function preview(file?: File) {
    setOffer(null);
    setMessage("");
    setFailure("");
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 32768) throw Error();
      const doc: Document = JSON.parse(await file.text());
      if (!doc || !ws.companies.some((c) => c.id === doc.company)) {
        setFailure(
          "This file is for a different company. Check the company ID with support.",
        );
        return;
      }
      const p = doc.plan;
      if (
        !p ||
        typeof p.planName !== "string" ||
        !Number.isSafeInteger(p.maxActiveProjects) ||
        typeof p.expiresOn !== "string" ||
        typeof p.effectiveFrom !== "string" ||
        typeof p.status !== "string" ||
        !p.vendorGrant?.signature ||
        !Number.isSafeInteger(p.vendorGrant.expectedRevision)
      )
        throw Error();
      setOffer(doc);
    } catch {
      setFailure(
        "Choose the original approval file from support. This file could not be read.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (!offer || !company || busy) return;
    setBusy(true);
    setFailure("");
    try {
      const path = "/v1/companies/" + company.id + "/enterprise";
      await request(path + "/entitlements", offer.plan);
      const current = await request<{
        entitlement: { revision: number; plan_name: string; status: string };
      }>(path);
      const { plan_name, status, revision } = current.entitlement;
      setMessage(
        company.name +
          " · Current plan " +
          plan_name +
          " (" +
          status +
          "), revision " +
          revision +
          ".",
      );
      setOffer(null);
    } catch (error) {
      setFailure(
        error instanceof Error
          ? error.message
          : "Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <details>
        <summary>Activate or renew a company plan</summary>
        <p>Share your company ID with support to get a plan approval file.</p>
        {ws.companies.map((c) => (
          <p key={c.id}>
            <strong>{c.name}</strong>{" "}
            <code style={{ overflowWrap: "anywhere" }}>{c.id}</code>
          </p>
        ))}
        <label>
          Plan approval file
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              void preview(file);
            }}
          />
        </label>
        {offer && company && (
          <>
            <p>Review before applying</p>
            <p>
              <strong>
                {company.name} · {offer.plan.planName}
              </strong>{" "}
              · {offer.plan.status} · Up to {offer.plan.maxActiveProjects}{" "}
              active projects · {offer.plan.effectiveFrom} to{" "}
              {offer.plan.expiresOn}
            </p>
            <button disabled={busy} onClick={() => void apply()}>
              Verify and apply plan
            </button>
            <button
              className="quiet"
              disabled={busy}
              onClick={() => {
                setOffer(null);
                setFailure("");
              }}
            >
              Cancel
            </button>
          </>
        )}
        {busy && <p role="status">Checking plan…</p>}
        {failure && <p role="alert">{failure}</p>}
        {message && <p role="status">{message}</p>}
      </details>
    </section>
  );
}
