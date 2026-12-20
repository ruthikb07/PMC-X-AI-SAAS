"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { Request } from "./rfqs";

type HandoverPackage = {
  id: string;
  code: string;
  revision: number;
  title: string;
  package_notes: string;
  unresolved_items: { kind: string; reference: string; detail: string }[];
  integrity_manifest: {
    checklistCount: number;
    finalInspectionCount: number;
    snagListCount: number;
    warrantyCount: number;
    certificateCount: number;
    documentRevisionDigests: {
      documentId: string;
      revision: number;
      digest: string;
    }[];
    unresolvedCount: number;
  };
  manifest_digest: string;
  compiler_name: string;
  recorded_at: string;
  approval_decision: "approved" | "returned" | null;
  approval_reason: string | null;
  approver_name: string | null;
};

type ManifestVerification = {
  manifestDigest: string;
  integrityVerified: boolean;
  metadataVerified: boolean;
  files: {
    documentId: string;
    revision: number;
    name: string;
    status: "verified" | "unavailable" | "checksum_mismatch";
  }[];
};

type ArchiveEvent = {
  id: string;
  revision: number;
  action: "archived" | "restored_active";
  handover_package_id: string | null;
  retention_until: string | null;
  reason: string;
  actor_name: string;
  recorded_at: string;
};

type HandoverPackagesData = {
  manager: boolean;
  companyOwner: boolean;
  archived: boolean;
  currentArchive: ArchiveEvent | null;
  archiveEvents: ArchiveEvent[];
  packages: HandoverPackage[];
};

type EnterpriseOverview = {
  company: { id: string; name: string; owner_id: string };
  isOwner: boolean;
  settings: {
    revision: number;
    default_currency: string;
    timezone: string;
    code_prefix: string;
    fiscal_year_start_month: number;
    retention_days: number;
    export_watermark: string;
    allow_external_exports: boolean;
  } | null;
  needsPlanApproval?: boolean;
  entitlement: {
    revision: number;
    plan_name: string;
    status: string;
    effective_from: string;
    expires_on: string;
    enabled_modules: string[];
    max_active_projects: number;
    is_expired: boolean;
  } | null;
  masterData: {
    id: string;
    catalog: string;
    code: string;
    revision: number;
    label: string;
    description: string;
    active: boolean;
    reason: string;
  }[];
  notifications: {
    id: string;
    category: string;
    severity: string;
    title: string;
    body: string;
    is_read: boolean;
    created_at: string;
  }[];
  apiClients: {
    id: string;
    name: string;
    api_version: string;
    scopes: string[];
    token_prefix: string;
    active: boolean;
    revoked_at: string | null;
  }[];
  webhooks: {
    id: string;
    name: string;
    url: string;
    api_version: string;
    events: string[];
    active: boolean;
  }[];
  deliveries: {
    id: string;
    endpoint_name: string;
    event_type: string;
    dedup_key: string;
    attempt_count: number;
    status: string;
    last_http_status: number | null;
    last_error: string | null;
  }[];
};

export function HandoverPackagesPanel({
  project,
  request,
  onArchiveChanged,
}: {
  project: string;
  request: Request;
  onArchiveChanged: () => Promise<void>;
}) {
  const base = `/v1/projects/${project}/handover-packages`;
  const [data, setData] = useState<HandoverPackagesData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pkgCode, setPkgCode] = useState("HO-MAIN");
  const [pkgTitle, setPkgTitle] = useState("");
  const [pkgNotes, setPkgNotes] = useState("");
  const [archiveReason, setArchiveReason] = useState("");
  const [archiveRetention, setArchiveRetention] = useState("2036-12-31");
  const [selectedManifest, setSelectedManifest] = useState<
    (ManifestVerification & { label: string }) | null
  >(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    setSelectedManifest(null);
    try {
      setData(await request<HandoverPackagesData>(base));
    } catch (e) {
      setData(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [base, request]);

  useEffect(() => {
    void load();
  }, [load]);

  async function verifyManifest(pkg: HandoverPackage) {
    setBusy(true);
    setError("");
    setSelectedManifest(null);
    try {
      const result = await request<ManifestVerification>(
        `${base}/${pkg.id}/manifest`,
      );
      setSelectedManifest({ ...result, label: `${pkg.code} R${pkg.revision}` });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onCompile(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(base, {
        operation: crypto.randomUUID(),
        code: pkgCode,
        title: pkgTitle,
        packageNotes: pkgNotes,
      });
      setPkgTitle("");
      setPkgNotes("");
      setNotice(
        "Handover documentation package compiled with integrity manifest.",
      );
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onReview(
    pkg: HandoverPackage,
    decision: "approved" | "returned",
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(`${base}/${pkg.id}/review`, {
        operation: crypto.randomUUID(),
        decision,
        reason:
          decision === "approved"
            ? "Independent handover verification complete"
            : "Returned for closure of open handover items",
        expectedManifestDigest: pkg.manifest_digest,
      });
      setNotice(`Handover package ${pkg.code} R${pkg.revision} ${decision}.`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onArchiveToggle(action: "archived" | "restored_active") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const latestPkg = data?.packages[0]?.id;
      await request(`${base}/archive`, {
        operation: crypto.randomUUID(),
        action,
        ...(action === "archived" && latestPkg
          ? { handoverPackageId: latestPkg }
          : {}),
        ...(action === "archived" && archiveRetention
          ? { retentionUntil: archiveRetention }
          : {}),
        reason:
          archiveReason ||
          (action === "archived"
            ? "Handover closed and project archived"
            : "Restored to active by owner"),
      });
      setArchiveReason("");
      setNotice(
        action === "archived"
          ? "Project archived as read-only."
          : "Project restored to active status.",
      );
      await load();
      await onArchiveChanged();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="panel boq safety-register"
      aria-label="Handover packages and project archival"
    >
      <div className="section-head">
        <div>
          <h2>Authorized Handover Package &amp; Project Archival</h2>
          <p className="muted">
            Archive status:{" "}
            <strong>
              {data?.archived ? "ARCHIVED (Read-only lock active)" : "Active"}
            </strong>
          </p>
        </div>
        <button type="button" disabled={busy} onClick={() => void load()}>
          Refresh handover packages
        </button>
      </div>

      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {data?.manager && !data.archived && (
        <article className="safety-entry">
          <h3>Compile Handover Package</h3>
          <form onSubmit={onCompile} aria-label="Compile handover package form">
            <label>
              Package code
              <input
                type="text"
                aria-label="Package code"
                value={pkgCode}
                onChange={(e) => setPkgCode(e.target.value)}
                required
              />
            </label>
            <label>
              Package title
              <input
                type="text"
                aria-label="Package title"
                value={pkgTitle}
                onChange={(e) => setPkgTitle(e.target.value)}
                required
              />
            </label>
            <label>
              Package notes
              <input
                type="text"
                aria-label="Package notes"
                value={pkgNotes}
                onChange={(e) => setPkgNotes(e.target.value)}
              />
            </label>
            <button type="submit" disabled={busy}>
              Compile handover package
            </button>
          </form>
        </article>
      )}

      {data && (
        <article className="safety-entry">
          <h3>Project Archival &amp; Restore Controls</h3>
          {data.manager && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void onArchiveToggle(
                  data.archived ? "restored_active" : "archived",
                );
              }}
              aria-label="Project archive toggle form"
            >
              <label>
                Archival / restore reason
                <input
                  type="text"
                  aria-label="Archival / restore reason"
                  value={archiveReason}
                  onChange={(e) => setArchiveReason(e.target.value)}
                  required
                />
              </label>
              {!data.archived && (
                <label>
                  Retention until
                  <input
                    type="date"
                    aria-label="Retention until"
                    value={archiveRetention}
                    onChange={(e) => setArchiveRetention(e.target.value)}
                  />
                </label>
              )}
              {!data.archived ? (
                <button type="submit" disabled={busy}>
                  Archive project (read-only)
                </button>
              ) : (
                data.companyOwner && (
                  <button type="submit" disabled={busy}>
                    Restore project to active
                  </button>
                )
              )}
            </form>
          )}
        </article>
      )}

      <div className="boq-ledger">
        <table>
          <thead>
            <tr>
              <th>Package</th>
              <th>Revision</th>
              <th>Title</th>
              <th>Manifest SHA-256</th>
              <th>Unresolved</th>
              <th>Approval</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {(data?.packages ?? []).map((p) => (
              <tr key={p.id}>
                <td>{p.code}</td>
                <td>R{p.revision}</td>
                <td>{p.title}</td>
                <td>{p.manifest_digest.slice(0, 16)}</td>
                <td>{p.unresolved_items.length}</td>
                <td>{p.approval_decision ?? "pending_review"}</td>
                <td>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void verifyManifest(p)}
                  >
                    Verify manifest
                  </button>
                  {data?.manager && !data.archived && !p.approval_decision && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onReview(p, "approved")}
                    >
                      Approve package
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {(data?.packages.length ?? 0) === 0 && (
              <tr>
                <td colSpan={7}>No compiled handover packages yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {selectedManifest && (
        <article
          className="safety-entry"
          aria-label="Verified handover manifest summary"
        >
          <h3>{selectedManifest.label}</h3>
          <p role="status">
            {selectedManifest.integrityVerified
              ? "Package integrity verified"
              : "Package integrity check failed"}
          </p>
          <p style={{ overflowWrap: "anywhere" }}>
            SHA-256 {selectedManifest.manifestDigest}
          </p>
          <p>
            Package metadata{" "}
            {selectedManifest.metadataVerified
              ? "verified"
              : "checksum mismatch"}
          </p>
          <p>
            Verified files:{" "}
            {
              selectedManifest.files.filter(
                (file) => file.status === "verified",
              ).length
            }{" "}
            of {selectedManifest.files.length}
          </p>
          <ul>
            {selectedManifest.files.map((file) => (
              <li key={`${file.documentId}:${file.revision}`}>
                {file.name} (revision {file.revision}):{" "}
                {file.status === "checksum_mismatch"
                  ? "checksum mismatch"
                  : file.status}
              </li>
            ))}
          </ul>
        </article>
      )}
    </section>
  );
}

export function EnterpriseAdminPanel({
  companyId,
  request,
}: {
  companyId: string;
  request: Request;
}) {
  const base = `/v1/companies/${companyId}/enterprise`;
  const [data, setData] = useState<EnterpriseOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Org settings state
  const [currency, setCurrency] = useState("INR");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [codePrefix, setCodePrefix] = useState("COS");
  const [retentionDays, setRetentionDays] = useState("3650");
  const [allowExternalExports, setAllowExternalExports] = useState(true);
  const [settingsReason, setSettingsReason] = useState(
    "Initial organization policy",
  );

  // Master data state
  const [mdCatalog, setMdCatalog] = useState("units");
  const [mdCode, setMdCode] = useState("CUM");
  const [mdLabel, setMdLabel] = useState("Cubic Meter");
  const [mdExpectedRev, setMdExpectedRev] = useState("0");
  const [mdReason, setMdReason] = useState("Standard unit catalog");

  // Webhook state
  const [whName, setWhName] = useState("");
  const [whUrl, setWhUrl] = useState("");
  const [whSecret, setWhSecret] = useState("");
  const [newApiKey, setNewApiKey] = useState("");

  const loadGeneration = useRef(0);
  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    setBusy(true);
    setError("");
    try {
      const res = await request<EnterpriseOverview>(base);
      if (generation !== loadGeneration.current) return;
      setData(res);
      setAllowExternalExports(res.settings?.allow_external_exports ?? true);
      if (res.settings) {
        setCurrency(res.settings.default_currency);
        setTimezone(res.settings.timezone);
        setCodePrefix(res.settings.code_prefix);
        setRetentionDays(String(res.settings.retention_days));
      }
    } catch (e) {
      if (generation === loadGeneration.current) {
        setData(null);
        setError((e as Error).message);
      }
    } finally {
      if (generation === loadGeneration.current) setBusy(false);
    }
  }, [base, request]);

  useEffect(() => {
    void load();
    return () => {
      loadGeneration.current++;
    };
  }, [load]);

  async function onSaveSettings(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(`${base}/settings`, {
        operation: crypto.randomUUID(),
        defaultCurrency: currency,
        timezone,
        codePrefix,
        expectedRevision: data?.settings?.revision ?? 0,
        fiscalYearStartMonth: data?.settings?.fiscal_year_start_month ?? 4,
        retentionDays: Number(retentionDays || 3650),
        exportWatermark:
          data?.settings?.export_watermark ?? "CONTROLLED RECORD",
        allowExternalExports,
        reason: settingsReason,
      });
      setNotice("Organization settings revision saved.");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onSaveMasterData(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(`${base}/master-data`, {
        operation: crypto.randomUUID(),
        catalog: mdCatalog,
        code: mdCode,
        expectedRevision: Number(mdExpectedRev || 0),
        label: mdLabel,
        description: mdLabel,
        active: true,
        metadata: {},
        reason: mdReason,
      });
      setNotice("Master data revision saved.");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onCreateApiClient() {
    setBusy(true);
    setError("");
    try {
      const created = await request<{ plaintextKey?: string }>(
        `${base}/api-clients`,
        {
          operation: crypto.randomUUID(),
          name: "Handover External Reader",
          scopes: ["read:handover", "read:projects"],
        },
      );
      if (created.plaintextKey) setNewApiKey(created.plaintextKey);
      setNotice("Scoped external API key issued.");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onSaveWebhook(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(`${base}/webhooks`, {
        operation: crypto.randomUUID(),
        name: whName,
        url: whUrl,
        events: [
          "handover.package.created",
          "project.archived",
          "enterprise.test",
        ],
        secret: whSecret,
      });
      setWhName("");
      setWhUrl("");
      setWhSecret("");
      setNotice("Webhook endpoint registered.");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="panel boq safety-register"
      aria-label="Organization admin, master data, entitlements and webhooks"
    >
      <div className="section-head">
        <div>
          <h2>Organization Administration, Entitlements &amp; Integrations</h2>
          <p className="muted">
            Organization: <strong>{data?.company.name ?? "Loading…"}</strong> ·
            Plan:{" "}
            <strong>
              {!data
                ? "Loading…"
                : data.needsPlanApproval
                  ? "Waiting for vendor approval"
                  : data.entitlement
                    ? `${data.entitlement.plan_name} (${data.entitlement.status}${data.entitlement.is_expired ? " - expired" : ""})`
                    : "Local development"}
            </strong>
          </p>
        </div>
        <button type="button" disabled={busy} onClick={() => void load()}>
          Refresh organization admin
        </button>
      </div>

      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {data?.isOwner && (
        <article className="safety-entry">
          <h3>
            Organization Settings (Revision {data.settings?.revision ?? 0})
          </h3>
          <form
            onSubmit={onSaveSettings}
            aria-label="Organization settings form"
          >
            <label>
              Default currency
              <select
                aria-label="Default currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option value="INR">INR</option>
                <option value="USD">USD</option>
                <option value="AED">AED</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
              </select>
            </label>
            <label>
              Timezone
              <input
                type="text"
                aria-label="Timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                required
              />
            </label>
            <label>
              Code prefix
              <input
                type="text"
                aria-label="Code prefix"
                value={codePrefix}
                onChange={(e) => setCodePrefix(e.target.value)}
                required
              />
            </label>
            <label>
              Retention days
              <input
                type="number"
                aria-label="Retention days"
                value={retentionDays}
                onChange={(e) => setRetentionDays(e.target.value)}
                required
              />
            </label>
            <label className="inline-check">
              <input
                type="checkbox"
                disabled={busy}
                checked={allowExternalExports}
                onChange={(e) => setAllowExternalExports(e.target.checked)}
              />
              Allow external exports
            </label>
            <label>
              Settings change reason
              <input
                type="text"
                aria-label="Settings change reason"
                value={settingsReason}
                onChange={(e) => setSettingsReason(e.target.value)}
                required
              />
            </label>
            <button type="submit" disabled={busy}>
              Save organization settings
            </button>
          </form>
        </article>
      )}

      {data?.isOwner && (
        <article className="safety-entry">
          <h3>Configurable Master Data</h3>
          <form onSubmit={onSaveMasterData} aria-label="Master data form">
            <label>
              Master catalog
              <select
                aria-label="Master catalog"
                value={mdCatalog}
                onChange={(e) => setMdCatalog(e.target.value)}
              >
                <option value="units">Units</option>
                <option value="trades">Trades</option>
                <option value="severities">Severities</option>
                <option value="issue_categories">Issue categories</option>
              </select>
            </label>
            <label>
              Master code
              <input
                type="text"
                aria-label="Master code"
                value={mdCode}
                onChange={(e) => setMdCode(e.target.value)}
                required
              />
            </label>
            <label>
              Master label
              <input
                type="text"
                aria-label="Master label"
                value={mdLabel}
                onChange={(e) => setMdLabel(e.target.value)}
                required
              />
            </label>
            <label>
              Expected revision
              <input
                type="number"
                aria-label="Expected revision"
                value={mdExpectedRev}
                onChange={(e) => setMdExpectedRev(e.target.value)}
              />
            </label>
            <label>
              Master data reason
              <input
                type="text"
                aria-label="Master data reason"
                value={mdReason}
                onChange={(e) => setMdReason(e.target.value)}
                required
              />
            </label>
            <button type="submit" disabled={busy}>
              Save master data revision
            </button>
          </form>

          <div className="boq-ledger">
            <table>
              <thead>
                <tr>
                  <th>Catalog</th>
                  <th>Code</th>
                  <th>Revision</th>
                  <th>Label</th>
                  <th>Active</th>
                </tr>
              </thead>
              <tbody>
                {data.masterData.map((m) => (
                  <tr key={m.id}>
                    <td>{m.catalog}</td>
                    <td>{m.code}</td>
                    <td>R{m.revision}</td>
                    <td>{m.label}</td>
                    <td>{m.active ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      )}

      <article className="safety-entry">
        <h3>
          Enterprise Notifications (
          {data?.notifications.filter((n) => !n.is_read).length ?? 0} unread)
        </h3>
        <div className="boq-ledger">
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Severity</th>
                <th>Detail</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(data?.notifications ?? []).map((n) => (
                <tr key={n.id}>
                  <td>{n.title}</td>
                  <td>{n.severity}</td>
                  <td>{n.body}</td>
                  <td>
                    {n.is_read ? (
                      "Read"
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          await request(
                            `${base}/notifications/${n.id}/read`,
                            {},
                          );
                          await load();
                        }}
                      >
                        Mark read
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {(data?.notifications.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={4}>No enterprise notifications yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>

      {data?.isOwner && (
        <article className="safety-entry">
          <h3>Versioned External API Keys &amp; Signed Webhooks (v1)</h3>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onCreateApiClient()}
          >
            Issue scoped external API key
          </button>
          {newApiKey && (
            <p role="status" style={{ overflowWrap: "anywhere" }}>
              One-time API key: <code>{newApiKey}</code>
            </p>
          )}
          <form
            onSubmit={onSaveWebhook}
            aria-label="Register webhook endpoint form"
          >
            <label>
              Webhook name
              <input
                type="text"
                aria-label="Webhook name"
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
                required
              />
            </label>
            <label>
              Endpoint URL
              <input
                type="url"
                aria-label="Endpoint URL"
                value={whUrl}
                onChange={(e) => setWhUrl(e.target.value)}
                required
              />
            </label>
            <label>
              Signing secret
              <input
                type="text"
                aria-label="Signing secret"
                value={whSecret}
                onChange={(e) => setWhSecret(e.target.value)}
                required
              />
            </label>
            <button type="submit" disabled={busy}>
              Register webhook endpoint
            </button>
          </form>
        </article>
      )}
    </section>
  );
}
