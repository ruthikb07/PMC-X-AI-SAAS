"use client";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import {
  projectRoles,
  type ProjectRole,
} from "../../../../packages/contracts/roles";
import type { Named } from "../../../../packages/contracts/views";
import type { ScreenProps } from "../lib/workspace-routes";
import { Entry, Choice, Field } from "./forms";
import { useWorkspace } from "./workspace-context";
const roleLabels: Record<ProjectRole, string> = {
  manager: "Project manager",
  engineer: "Site engineer",
  client_viewer: "Client viewer",
  planner: "Planner",
  qa_hse: "Quality and safety",
  procurement_store: "Procurement and stores",
  commercial_manager: "Commercial manager",
};
const PlanActivation = dynamic(() => import("./plan-activation"));
const ContractorInbox = dynamic(
  () => import("../contractor-drawings").then((m) => m.ContractorInbox),
  { loading: () => <p role="status">Loading module…</p> },
);
export default function ProjectSetup({
  overview: data,
  refresh,
  post,
  project,
  manager,
  setError,
}: Pick<
  ScreenProps,
  "refresh" | "post" | "project" | "manager" | "setError"
> & { overview: ScreenProps["overview"] | null }) {
  const [code, setCode] = useState("");
  const { ws, request, changeMembership } = useWorkspace();
  const base = "/v1/projects/" + project;
  const root = useRef<HTMLDivElement>(null);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const checklist = [
    {
      label: "Invite a site engineer",
      field: "email",
      ready: data?.members.some((m) => m.role === "engineer"),
      hint: data?.pendingInvitations?.some((i) => i.role === "engineer")
        ? "Waiting for acceptance"
        : "Send a private invitation",
    },
    {
      label: "Add a site location",
      field: "location",
      ready: data?.locations.length,
      hint: "For example, Tower A",
    },
    {
      label: "Add a work package",
      field: "package",
      ready: data?.packages.length,
      hint: "For example, Concrete",
    },
    {
      label: "Assign a task",
      field: "assignee",
      ready: data?.tasks.length,
      hint: "Choose who, how much and when",
    },
  ];
  const done = checklist.filter((x) => x.ready).length;
  function go(field: string) {
    const selector =
      field === "package" || field === "location"
        ? '[data-step="' + field + '"] input'
        : '[name="' + field + '"]';
    const target = root.current?.querySelector<HTMLElement>(selector);
    target?.scrollIntoView({ block: "center" });
    target?.focus({ preventScroll: true });
  }
  // Keep only a digest and a random ID in this tab. Never persist private form text.
  async function create(
    path: string,
    payload: Record<string, string>,
    isProject = false,
  ) {
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify([ws.user.id, path, payload])),
    );
    const key =
      "cos.setup." +
      Array.from(new Uint8Array(bytes), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
    let operation: string | undefined;
    try {
      operation = sessionStorage.getItem(key) ?? crypto.randomUUID();
      sessionStorage.setItem(key, operation);
    } catch {
      operation = undefined;
    }
    try {
      await changeMembership(
        () => request<Named>(path, { ...payload, operation }),
        isProject ? "Project setup" : "Overview",
      );
    } catch (e) {
      if ((e as { status?: number }).status === 0)
        throw new Error(
          "We could not confirm the save. Reconnect and submit the same details to check it safely.",
        );
      throw e;
    }
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* The server also accepts unkeyed retries. */
    }
  }
  return (
    <div className="setup" ref={root}>
      {!project && (
        <section className="setup-intro guide" aria-label="Getting started">
          <p className="kicker">
            {ws.companies.length ? "Step 2 of 3" : "Step 1 of 3"}
          </p>
          <h2>
            {ws.companies.length
              ? "Where are you building?"
              : "Start a project or join your team"}
          </h2>
          <p>
            {ws.companies.length
              ? "Name your project and check its local time zone. Next you’ll invite your team."
              : "Managing the project? Create your company first. If someone invited you, use their code to join."}
          </p>
          <div className="guide-actions">
            <button
              onClick={() => go(ws.companies.length ? "company" : "name")}
            >
              {ws.companies.length ? "Set up my project" : "Set up my company"}
            </button>
            <button className="quiet" onClick={() => go("code")}>
              I have an invitation
            </button>
          </div>
        </section>
      )}
      {manager && data && !data.archived && (
        <section className="setup-intro guide" aria-label="Project checklist">
          <p className="kicker">Step 3 of 3 · {done} of 4 complete</p>
          <h2>
            {done === 4 ? "Your team is ready" : "Set up your team and work"}
          </h2>
          <div className="check-steps">
            {checklist.map((step, i) => (
              <button
                key={step.field}
                onClick={() => go(step.field)}
                aria-label={step.label}
                className={step.ready ? "ready" : ""}
              >
                <span>{step.ready ? "✓" : i + 1}</span>
                <span>
                  {step.label}
                  <small>{step.ready ? "Complete" : step.hint}</small>
                </span>
              </button>
            ))}
          </div>
          {done < 3 && (
            <p>
              Assign work once the engineer accepts and both the location and
              work package are ready.
            </p>
          )}
        </section>
      )}
      {manager && data && !data.archived && (
        <>
          <section>
            <Entry
              title="Invite project member"
              label="Create invitation"
              submit={async (v) => {
                setCode(
                  (await request<{ code: string }>(base + "/invitations", v))
                    .code,
                );
                await refresh();
              }}
            >
              <Field name="email" label="Invitee email" type="email" />
              <label>
                Project role
                <select
                  name="role"
                  aria-label="Project role"
                  defaultValue="engineer"
                >
                  {projectRoles
                    .filter((role) => role !== "manager" || data.companyOwner)
                    .map((role) => (
                      <option key={role} value={role}>
                        {roleLabels[role]}
                      </option>
                    ))}
                </select>
              </label>
            </Entry>
            {code && (
              <p>
                Share privately with the invitee. Expires in 48 hours.
                <br />
                <code>{code}</code>
              </p>
            )}
            {!!data.pendingInvitations?.length && (
              <>
                <h3>Pending invitations</h3>
                {data.pendingInvitations.map((i) => (
                  <details key={i.id}>
                    <summary>
                      {i.email} · {roleLabels[i.role]}
                    </summary>
                    <Entry
                      label="Cancel invitation"
                      submit={async () => {
                        await post("/invitations/" + i.id + "/cancel", {});
                        setCode("");
                      }}
                    >
                      <p>Cancel the invitation for {i.email}.</p>
                    </Entry>
                  </details>
                ))}
              </>
            )}
            <h3>Project members</h3>
            {data.members.map((member) => (
              <div key={member.id}>
                <p>
                  {member.name} ·{" "}
                  {member.owner
                    ? "Company owner"
                    : (roleLabels[member.role as ProjectRole] ?? member.role)}
                </p>
                {!member.owner &&
                  (data.companyOwner || member.role === "engineer") && (
                    <details>
                      <summary>Manage access for {member.name}</summary>
                      <Entry
                        label="Revoke project access"
                        submit={async () => {
                          await post(
                            "/members/" +
                              encodeURIComponent(member.id) +
                              "/revoke",
                            {},
                          );
                          setCode("");
                        }}
                      >
                        <p>
                          Remove {member.name} from this project and cancel
                          their outstanding invitations.
                        </p>
                      </Entry>
                    </details>
                  )}
              </div>
            ))}
          </section>
          {(["locations", "packages"] as const).map((k) => (
            <section
              key={k}
              data-step={k === "locations" ? "location" : "package"}
            >
              <Entry
                title={k === "locations" ? "Site location" : "Work package"}
                label={k === "locations" ? "Add location" : "Add package"}
                submit={(v) => post("/dimensions/" + k, v)}
              >
                <Field
                  name="name"
                  label={k === "locations" ? "Location name" : "Package name"}
                />
              </Entry>
              {data[k].length > 0 && (
                <ul className="saved-items">
                  {data[k].map((item) => (
                    <li key={item.id}>{item.name}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
          <section>
            {(!data.locations.length ||
              !data.packages.length ||
              !data.members.some((m) => m.role === "engineer")) && (
              <p>
                Waiting for{" "}
                {[
                  !data.members.some((m) => m.role === "engineer") &&
                    "an engineer",
                  !data.locations.length && "a location",
                  !data.packages.length && "a work package",
                ]
                  .filter(Boolean)
                  .join(", ")}
                .
              </p>
            )}
            <Entry
              title="Assign task"
              label="Assign task"
              submit={(v) => post("/tasks", v)}
            >
              <Field name="name" label="Task name" />
              <Choice
                name="assignee"
                label="Engineer"
                items={data.members.filter((x) => x.role === "engineer")}
              />
              <Choice
                name="location_id"
                label="Location"
                items={data.locations}
              />
              <Choice name="package_id" label="Package" items={data.packages} />
              <Field
                name="planned"
                label="Planned quantity"
                type="number"
                min="0.001"
                step="0.001"
              />
              <Choice
                name="unit"
                label="Unit"
                items={["m", "m²", "m³", "kg", "t", "each"].map((id) => ({
                  id,
                  name: id,
                }))}
              />
              <Field name="due" label="Due date" type="date" />
            </Entry>
            <button
              className="quiet"
              onClick={() => refresh().catch((e) => setError(e.message))}
            >
              Refresh members
            </button>
          </section>
        </>
      )}
      {manager && data && (
        <section>
          <h3>Project records</h3>
          <p>
            Download quantities, report history, drawing checksums and audit
            events.
          </p>
          <a href={base + "/export"} download="project-records.json">
            Export project JSON
          </a>
        </section>
      )}
      {project && (
        <h2 className="setup-intro">Other projects and invitations</h2>
      )}

      <section className={ws.companies.length ? "secondary-setup" : ""}>
        <Entry
          title="Create company"
          label="Create company"
          submit={async (v) => {
            await create("/v1/companies", { name: v.name.trim() });
          }}
        >
          <Field name="name" label="Company name" />
        </Entry>
      </section>
      {ws.managedPlans && !!ws.companies.length && <PlanActivation />}
      {!!ws.companies.length && (
        <section>
          <Entry
            title="Create project"
            label="Create project"
            submit={async (v) => {
              await create(
                "/v1/companies/" + v.company + "/projects",
                {
                  name: v.name.trim(),
                  reportingTimezone: v.reportingTimezone.trim(),
                },
                true,
              );
            }}
          >
            <label>
              Company
              <select
                aria-label="Company"
                name="company"
                required
                defaultValue={
                  ws.companies.length === 1 ? ws.companies[0].id : ""
                }
              >
                <option value="" disabled>
                  Choose company
                </option>
                {ws.companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <Field name="name" label="Project name" />
            <label>
              Project time zone
              <input
                aria-label="Project time zone"
                name="reportingTimezone"
                defaultValue={zone}
                required
                list="reporting-zones"
              />
            </label>
            <datalist id="reporting-zones">
              {[
                ...new Set([
                  zone,
                  "UTC",
                  "Asia/Kolkata",
                  "Asia/Dubai",
                  ...(Intl.supportedValuesOf?.("timeZone") ?? []),
                ]),
              ].map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
            <small>
              Daily reports use this local date. Use the site’s time zone.
            </small>
          </Entry>
        </section>
      )}
      <section>
        <Entry
          title="Join project"
          label="Accept invitation"
          submit={async (v) => {
            await changeMembership(
              () => request<Named>("/v1/join", v),
              "Overview",
            );
          }}
        >
          <Field name="code" label="Invitation code" />
        </Entry>
      </section>

      <ContractorInbox key={ws.user.id} request={request} />
    </div>
  );
}
