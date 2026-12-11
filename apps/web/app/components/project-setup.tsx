"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import type { Named } from "../../../../packages/contracts/views";
import type { ScreenProps } from "../lib/workspace-routes";
import { Entry, Choice, Field } from "./forms";
import { useWorkspace } from "./workspace-context";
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
  return (
    <div className="setup">
      <ContractorInbox key={ws.user.id} request={request} />
      <section>
        <Entry
          title="Create company"
          label="Create company"
          submit={async (v) => {
            await changeMembership(() => request<void>("/v1/companies", v));
          }}
        >
          <Field name="name" label="Company name" />
        </Entry>
      </section>
      {!!ws.companies.length && (
        <section>
          <Entry
            title="Create project"
            label="Create project"
            submit={async (v) => {
              await changeMembership(
                () =>
                  request<Named>("/v1/companies/" + v.company + "/projects", {
                    name: v.name,
                  }),
                "Project setup",
              );
            }}
          >
            <Choice name="company" label="Company" items={ws.companies} />
            <Field name="name" label="Project name" />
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
      {manager && data && (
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
              {data.companyOwner && (
                <label>
                  Project role
                  <select
                    name="role"
                    aria-label="Project role"
                    defaultValue="engineer"
                  >
                    <option value="engineer">Site engineer</option>
                    <option value="manager">Project manager</option>
                  </select>
                </label>
              )}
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
                      {i.email} · {i.role}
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
                  {member.name} · {member.owner ? "Company owner" : member.role}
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
          {["locations", "packages"].map((k) => (
            <section key={k}>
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
            </section>
          ))}
          <section>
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
    </div>
  );
}
