import { redirect } from "next/navigation";
import { projectPath } from "../../lib/workspace-routes";

export default async function Project({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  redirect(projectPath(projectId, "Overview"));
}
