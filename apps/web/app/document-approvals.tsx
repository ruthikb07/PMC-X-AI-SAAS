"use client";
import { NextStep } from "./components/next-step";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Request } from "./rfqs";
import { readImage } from "./read-image";
import DocumentPolicy, {
  routeLabels,
  type Manager,
  type Policy,
  type WorkflowAuthority,
} from "./document-policy";
import {
  reviewStatus as statusLabel,
  type DocumentCandidate as Candidate,
} from "../../../packages/contracts/document-inbox";
type Register = {
  reviewers: { id: string; name: string }[];
  managers: Manager[];
  policies: Policy[];
  authorities?: WorkflowAuthority[];
  folders?: {
    id: string;
    code: string;
    name: string;
    classification: string;
    audience: string;
  }[];
  viewer: string;
  owner: boolean;
  candidates: Candidate[];
  issued: { name: string; audience: string; revision: number }[];
};
export default function DocumentApprovals({
  project,
  request,
  selectedCandidate,
}: {
  project: string;
  request: Request;
  selectedCandidate?: string | null;
}) {
  const base = "/v1/projects/" + project + "/document-approvals";
  const selectedNode = useRef<HTMLElement | null>(null),
    didFocus = useRef<string | null>(null);
  const [audience, setAudience] = useState("project");
  const [data, setData] = useState<Register | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [documentName, setDocumentName] = useState("");
  const register = base + "?conditionalRoutes=true";
  const issuedRevision =
    data?.issued.find(
      (d) => d.audience === audience && d.name === documentName.trim(),
    )?.revision ?? 0;
  const route = issuedRevision ? "revision" : "initial";
  const matching = data?.policies.find(
    (p) => p.audience === audience && p.route_kind === route,
  );
  const policy = matching?.reviewers.length
    ? matching
    : data?.policies.find(
        (p) => p.audience === audience && p.route_kind === "default",
      );
  useEffect(() => {
    if (
      selectedCandidate &&
      selectedNode.current &&
      didFocus.current !== selectedCandidate
    ) {
      selectedNode.current.focus();
      didFocus.current = selectedCandidate;
    }
  }, [selectedCandidate, data]);
  const fixed = Boolean(policy?.reviewers.length);
  const unavailable =
    fixed &&
    policy?.reviewers.some((id) => !data?.reviewers.some((r) => r.id === id));
  useEffect(() => {
    let current = true;
    request<Register>(register)
      .then((r) => {
        if (current) setData(r);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [register, request]);
  async function act(event: FormEvent<HTMLFormElement>, candidate?: Candidate) {
    event.preventDefault();
    if (!data || busy) return;
    const form = event.currentTarget,
      f = new FormData(form);
    setBusy(true);
    setError("");
    try {
      if (candidate) {
        const evFile = f.get("evidenceFile") as File | null;
        let evPayload: Record<string, string> = {};
        if (evFile && evFile.size > 0) {
          const evPdf =
            evFile.type === "application/pdf" || /\.pdf$/i.test(evFile.name);
          evPayload = {
            [evPdf ? "pdf" : "image"]: await readImage(
              evFile,
              evPdf ? "Choose a PDF up to 4.5 MB." : undefined,
            ),
          };
        }
        await request(base + "/" + candidate.id + "/review", {
          operation: crypto.randomUUID(),
          outcome: f.get("outcome"),
          reason: f.get("reason"),
          ...evPayload,
        });
      } else {
        const name = String(f.get("name")).trim(),
          audience = String(f.get("audience")),
          classification = String(f.get("classification") ?? "general"),
          folderId = String(f.get("folderId") ?? "").trim(),
          amount = String(f.get("amount") ?? "").trim(),
          currency = String(f.get("currency") ?? "").trim(),
          file = f.get("file") as File;
        const pdf =
          file.type === "application/pdf" || /\.pdf$/i.test(file.name);
        await request(base, {
          operation: crypto.randomUUID(),
          name,
          audience,
          classification,
          ...(folderId ? { folderId } : {}),
          ...(amount ? { amount, currency: currency || "INR" } : {}),
          ...(fixed ? { chain: policy?.id } : { reviewer: f.get("reviewer") }),
          note: f.get("note"),
          expectedAttempt:
            data.candidates.find(
              (c) => c.name === name && c.audience === audience,
            )?.attempt ?? 0,
          expectedRevision:
            data.issued.find((c) => c.name === name && c.audience === audience)
              ?.revision ?? 0,
          [pdf ? "pdf" : "image"]: await readImage(
            file,
            pdf ? "Choose a PDF up to 4.5 MB." : undefined,
          ),
        });
      }
      form.reset();
      if (!candidate) setDocumentName("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      try {
        setData(await request<Register>(register));
      } catch (e) {
        setData(null);
        setError((e as Error).message);
      }
      setBusy(false);
    }
  }
  return (
    <section className="panel boq safety-register">
      {error && <p role="alert">{error}</p>}
      {!data ? (
        !error && <p role="status">Loading submissions…</p>
      ) : (
        <>
          <DocumentPolicy
            policies={data.policies}
            managers={data.managers}
            authorities={data.authorities ?? []}
            owner={data.owner}
            save={async (body) => {
              try {
                await request(base + "/policies", body);
              } finally {
                try {
                  setData(await request<Register>(register));
                } catch (e) {
                  setData(null);
                  setError((e as Error).message);
                }
              }
            }}
            saveAuthority={async (body) => {
              try {
                await request(base + "/authorities", body);
              } finally {
                try {
                  setData(await request<Register>(register));
                } catch (e) {
                  setData(null);
                  setError((e as Error).message);
                }
              }
            }}
          />
          <h3>Submit for independent review</h3>
          <p>
            Submitting a document places this name and audience under review for
            every future revision.
          </p>
          {data.reviewers.length === 0 ? (
            <p>
              A second project manager is required. The organization owner can
              invite one in Project setup.
              <NextStep to="Project setup" />
            </p>
          ) : (
            <form onSubmit={(e) => void act(e)}>
              <label>
                Document name
                <input
                  name="name"
                  value={documentName}
                  onChange={(e) => setDocumentName(e.target.value)}
                  maxLength={140}
                  required
                />
              </label>
              <label>
                Audience
                <select
                  aria-label="Audience"
                  name="audience"
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                >
                  <option value="project">Project team</option>
                  <option value="procurement">Procurement managers</option>
                </select>
              </label>
              {fixed ? (
                <div>
                  <strong>Policy revision {policy?.revision}</strong> ·{" "}
                  {policy && routeLabels[policy.route_kind]}
                  <ol>
                    {policy?.names.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ol>
                  {unavailable && (
                    <p role="status">
                      {policy?.reviewers.includes(data.viewer)
                        ? "A manager outside this review chain must submit the file."
                        : "A reviewer has lost project access. The owner must revise the policy before submission."}
                    </p>
                  )}
                </div>
              ) : (
                <label>
                  Independent reviewer
                  <select
                    aria-label="Independent reviewer"
                    name="reviewer"
                    required
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Select a manager
                    </option>
                    {data.reviewers.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Document classification
                <select name="classification" defaultValue="general">
                  <option value="general">General document</option>
                  <option value="drawing">Drawing</option>
                  <option value="work_instruction">Work instruction</option>
                  <option value="specification">Specification</option>
                  <option value="submittal">Submittal pack</option>
                  <option value="commercial">Commercial record</option>
                </select>
              </label>
              {(data.folders ?? []).filter((fl) => fl.audience === audience)
                .length > 0 && (
                <label>
                  Target repository folder (optional)
                  <select name="folderId" defaultValue="">
                    <option value="">None</option>
                    {(data.folders ?? [])
                      .filter((fl) => fl.audience === audience)
                      .map((fl) => (
                        <option key={fl.id} value={fl.id}>
                          {fl.code} · {fl.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label>
                Submission financial currency (optional)
                <select name="currency" defaultValue="INR">
                  <option value="INR">INR</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                  <option value="GBP">GBP</option>
                  <option value="AED">AED</option>
                </select>
              </label>
              <label>
                Submission financial value (optional)
                <input name="amount" pattern="^\d{1,16}(\.\d{1,2})?$" />
              </label>
              <label>
                Submission note
                <textarea name="note" maxLength={2000} required />
              </label>
              <label>
                Candidate file
                <input
                  name="file"
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  required
                />
              </label>
              <button disabled={busy || unavailable}>Submit for review</button>
            </form>
          )}
          <h3>Submission history</h3>
          {!data.candidates.length && <p>No documents submitted for review.</p>}
          {data.candidates.map((c) => (
            <article
              className="safety-entry"
              ref={c.id === selectedCandidate ? selectedNode : undefined}
              tabIndex={-1}
              key={c.id}
              aria-label={c.name + " submission " + c.attempt}
            >
              <h4>
                {c.name} · Submission {c.attempt}
              </h4>
              <strong>{statusLabel[c.status]}</strong>
              <p>
                {c.audience === "project"
                  ? "Project team"
                  : "Procurement managers"}{" "}
                · Proposed revision {c.base_revision + 1}
                {c.classification ? ` · ${c.classification}` : ""}
                {c.amount ? ` · ${c.currency} ${c.amount}` : ""}
              </p>
              <p>
                Submitted by {c.author} for {c.reviewer}
              </p>
              <p>{c.note}</p>
              {c.policy_revision !== null && (
                <>
                  <p>
                    Submitted under policy revision {c.policy_revision}
                    {c.policy_route &&
                      c.policy_route !== "default" &&
                      " · " + routeLabels[c.policy_route]}
                  </p>
                  <ol aria-label="Review steps">
                    {c.steps.map((s, i) => (
                      <li key={i}>
                        <strong>
                          {s.label ? `${s.label} (${s.name})` : s.name}
                        </strong>{" "}
                        ·{" "}
                        {s.outcome === "approve"
                          ? "Approved"
                          : s.outcome
                            ? statusLabel[s.outcome]
                            : "No decision"}
                        {s.requiredRole === "owner" ? " · Owner required" : ""}
                        {s.maxAmount
                          ? ` · Limit ${s.currency} ${s.maxAmount}`
                          : ""}
                        {s.requireEvidence ? " · Evidence required" : ""}
                        {s.reason && <p>{s.reason}</p>}
                        {s.evidenceDigest && (
                          <p>
                            <a
                              href={
                                base +
                                "/" +
                                c.id +
                                "/steps/" +
                                (s.stepNumber ?? i + 1) +
                                "/evidence"
                              }
                              download
                            >
                              Download approval evidence (
                              {s.evidenceDigest.slice(0, 12)})
                            </a>
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                </>
              )}
              <a href={base + "/" + c.id + "/file"} download>
                Download submitted file
              </a>
              {c.reason && <p>Review decision · {c.reason}</p>}
              {c.document_id && (
                <a
                  href={
                    "/v1/projects/" +
                    project +
                    "/documents/" +
                    c.document_id +
                    "/" +
                    c.revision
                  }
                  download
                >
                  Download issued revision {c.revision}
                </a>
              )}
              {c.assigned &&
                c.status === "pending" &&
                (() => {
                  const pendingStep = c.steps.find((st) => !st.outcome);
                  const needsEvidence = Boolean(pendingStep?.requireEvidence);
                  return (
                    <form onSubmit={(e) => void act(e, c)}>
                      {needsEvidence && (
                        <p role="note">
                          Step requires mandatory supporting evidence to
                          approve.
                        </p>
                      )}
                      <label>
                        Decision
                        <select
                          aria-label="Decision"
                          name="outcome"
                          required
                          defaultValue=""
                        >
                          <option value="" disabled>
                            Select a decision
                          </option>
                          <option value="revise">Request changes</option>
                          <option value="reject">Reject</option>
                          <option value="approve">
                            {c.steps.filter((s) => !s.outcome).length > 1
                              ? "Approve this step"
                              : "Approve and issue"}
                          </option>
                        </select>
                      </label>
                      <label>
                        Decision reason
                        <textarea name="reason" maxLength={2000} required />
                      </label>
                      <label>
                        Supporting approval evidence{" "}
                        {needsEvidence ? "(required on approve)" : "(optional)"}
                        <input
                          name="evidenceFile"
                          type="file"
                          accept="application/pdf,image/jpeg,image/png"
                        />
                      </label>
                      <button disabled={busy}>Record decision</button>
                    </form>
                  );
                })()}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
