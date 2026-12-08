import { ForbiddenException } from "@nestjs/common";
import type { PoolClient } from "pg";

export async function requireExternalExports(
  db: PoolClient,
  companyId: string,
) {
  const { rows } = await db.query(
    "SELECT allow_external_exports FROM current_organization_settings WHERE company_id=$1",
    [companyId],
  );
  if (rows[0]?.allow_external_exports === false) {
    throw new ForbiddenException(
      "External exports are disabled by organization retention policy.",
    );
  }
}
