import { redirect } from "next/navigation";
import WorkspaceShell from "./components/workspace-shell";
import { legacyTab, projectPath } from "./lib/workspace-routes";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{
    project?: string | string[];
    tab?: string | string[];
  }>;
}) {
  const { project, tab } = await searchParams;
  const label = legacyTab(typeof tab === "string" ? tab : undefined);
  if (typeof project === "string" && /^[\w-]+$/.test(project))
    redirect(projectPath(project, label));
  return <WorkspaceShell tab={label} />;
}
