"use client";
import { createContext, useContext } from "react";
import type { ProjectRole } from "../../../../packages/contracts/roles";
import { canOpen, routes, type Tab, projectUrl } from "../lib/workspace-routes";
import { guides } from "../lib/daily-guide";
export const PageAccess = createContext<{
  project: string;
  role: ProjectRole;
} | null>(null);
export function NextStep({ to }: { to: Tab }) {
  const active = useContext(PageAccess);
  if (!active || !routes.some((r) => r.label === to && canOpen(active.role, r)))
    return null;
  if (to === "Project setup" && active.role !== "manager")
    return (
      <small className="step-note">
        Ask the project manager to set this up.
      </small>
    );
  return (
    <a className="step-link" href={projectUrl(active.project, to)}>
      {guides[to]}
      <span aria-hidden="true"> →</span>
    </a>
  );
}
