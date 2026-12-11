import { ForbiddenException } from "@nestjs/common";
import {
  hasCapability,
  type ProjectCapability,
  type ProjectRole,
} from "../../../packages/contracts/roles.ts";

export function requireCapability(
  role: ProjectRole,
  capability: ProjectCapability,
  allowField: boolean,
) {
  if (
    hasCapability(role, capability) ||
    (allowField && hasCapability(role, "field"))
  )
    return;
  throw new ForbiddenException("Project authorization required.");
}
