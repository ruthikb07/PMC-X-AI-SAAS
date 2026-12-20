"use client";
import { useEffect, useState } from "react";
import {
  projectUrl,
  type ScreenProps,
  type Tab,
} from "../lib/workspace-routes";
import { ReportCard } from "./reports";
type Props = Pick<
  ScreenProps,
  "overview" | "post" | "project" | "request" | "navigate"
>;
type Link = { label: string; tab: Tab; target: string };
type Item = {
  id: string;
  number: string | number;
  reference: string;
  own: boolean;
  replaced?: boolean;
  status: string;
  step1_own?: boolean;
  step2_owner_only?: boolean;
};

export default function ApprovalQueue({
  overview,
  project,
  post,
  request,
  navigate,
  revision,
}: Props & { revision: number }) {
  const [links, setLinks] = useState<Link[]>([]),
    [unavailable, setUnavailable] = useState<string[]>([]),
    [loading, setLoading] = useState(true);
  const reports = overview.reports.filter(
    (r) => r.status === "submitted" && !r.own,
  );
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setLinks([]);
    setUnavailable([]);
    const base = "/v1/projects/" + project + "/";
    const groups = ["Material requests", "Purchase orders", "Contractor bills"];
    async function load() {
      const results = await Promise.allSettled([
        request<{ records: Item[] }>(
          base + "requisitions",
          undefined,
          abort.signal,
        ).then(({ records }) =>
          records
            .filter((r) => !r.own && !r.replaced && r.status === "submitted")
            .map((r): Link => ({
              tab: "Requisitions",
              label: "Material request MR-" + r.number,
              target: "request-" + r.id,
            })),
        ),
        request<{ orders: Item[]; owner: boolean }>(
          base + "purchase-orders",
          undefined,
          abort.signal,
        ).then(({ orders, owner }) =>
          orders
            .filter(
              (o) =>
                !o.own &&
                !o.replaced &&
                (o.status === "submitted" ||
                  (o.status === "step1_approved" &&
                    !o.step1_own &&
                    (!o.step2_owner_only || owner))),
            )
            .map((o): Link => ({
              tab: "Purchase orders",
              label: "Purchase order PO-" + o.number,
              target: "purchase-" + o.id,
            })),
        ),
        request<{ bills: Item[] }>(
          base + "contractor-bills",
          undefined,
          abort.signal,
        ).then(({ bills }) =>
          bills
            .filter((b) => !b.own && b.status === "submitted")
            .map((b): Link => ({
              tab: "Contractor bills",
              label: "Contractor bill " + b.reference,
              target: "bill-" + b.id,
            })),
        ),
      ]);
      if (abort.signal.aborted) return;
      setLinks(
        results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])),
      );
      setUnavailable(groups.filter((_, i) => results[i].status === "rejected"));
      setLoading(false);
    }
    void load();
    return () => abort.abort();
  }, [project, request, revision]);
  return (
    <>
      <section
        className="guide review-queue"
        aria-label="Site reports to review"
      >
        <p className="kicker">Approvals</p>
        <h2>Site reports to review</h2>
        {!reports.length && <p>No site reports waiting.</p>}
        {reports.map((r) => (
          <ReportCard
            key={r.id}
            report={r}
            project={project}
            review={!overview.archived}
            post={post}
          />
        ))}
        <button className="quiet" onClick={() => navigate("Reports")}>
          See report history
        </button>
      </section>
      <section
        className="guide review-queue"
        aria-label="Purchasing and billing"
      >
        <h2>Purchasing and billing</h2>
        <p>
          Open the original request to check its evidence and approval limits.
        </p>
        {loading ? (
          <p role="status">Checking requests…</p>
        ) : (
          <>
            {unavailable.length > 0 && (
              <p role="alert">
                Could not check {unavailable.join(", ")}. Refresh the inbox to
                retry.
              </p>
            )}
            {!links.length && !unavailable.length && (
              <p>
                No other requests waiting in material requests, purchase orders
                or contractor bills.
              </p>
            )}
            {links.map((item) => (
              <a
                className="review-link"
                key={item.target}
                href={projectUrl(project, item.tab) + "#" + item.target}
              >
                {item.label} →
              </a>
            ))}
          </>
        )}
      </section>
    </>
  );
}
