import { notFound } from "next/navigation";
import WorkspaceShell from "../../../components/workspace-shell";
import { findSection } from "../../../lib/workspace-routes";

export default async function Section({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string; section: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ projectId, section }, query] = await Promise.all([
    params,
    searchParams,
  ]);
  const route = findSection(section);
  if (!route) notFound();
  const { filter, order, candidate, defect, source } = query;
  return (
    <WorkspaceShell
      key={projectId}
      projectId={projectId}
      tab={route.label}
      options={{
        filter:
          filter === "overdue" || filter === "completed_late" ? filter : "all",
        order: typeof order === "string" ? order : undefined,
        candidate: typeof candidate === "string" ? candidate : undefined,
        defect: typeof defect === "string" ? defect : undefined,
        source:
          route.label === "RFIs" && typeof source === "string"
            ? source
            : undefined,
      }}
    />
  );
}
