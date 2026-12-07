import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
} from "@nestjs/common";
import { fromNodeHeaders } from "better-auth/node";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { auth, pool } from "./config.ts";
import { id } from "../../../packages/contracts/input.ts";

export async function identity(req: IncomingMessage) {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(req.headers),
  });
  if (!session) throw new UnauthorizedException("Sign in to continue.");
  return session.user;
}
export async function transaction<T>(fn: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    const code = (e as { code?: string }).code;
    if (code === "P0403") throw new ForbiddenException((e as Error).message);
    if (code === "P0409") throw new ConflictException((e as Error).message);
    if (code === "23505") throw new ConflictException("Record already exists.");
    if (["23503", "23514", "22003", "22008"].includes(code ?? ""))
      throw new BadRequestException("Invalid project relationship or value.");
    throw e;
  } finally {
    db.release();
  }
}
export async function projectAccess(
  db: PoolClient,
  project: string,
  user: string,
  manager = false,
) {
  id.parse(project);
  const row = (
    await db.query(
      "SELECT p.company_id,m.role,c.owner_id FROM projects p JOIN companies c ON c.id=p.company_id JOIN members m ON m.project_id=p.id WHERE p.id=$1 AND m.user_id=$2 AND m.revoked_at IS NULL FOR SHARE OF m",
      [project, user],
    )
  ).rows[0];
  if (!row) throw new NotFoundException("Project unavailable.");
  if (manager && row.role !== "manager")
    throw new ForbiddenException("Project manager access required.");
  return row as { company_id: string; role: string; owner_id: string };
}
export async function lockMembership(db: PoolClient, project: string) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,9))",
    [id.parse(project)],
  );
}
export async function audit(
  db: PoolClient,
  company: string,
  project: string | null,
  actor: string,
  action: string,
  entity: string,
  version = 1,
  details: Record<string, string> = {},
) {
  await db.query(
    "INSERT INTO audit(company_id,project_id,actor,action,entity,revision,details) VALUES($1,$2,$3,$4,$5,$6,$7)",
    [company, project, actor, action, entity, version, JSON.stringify(details)],
  );
}
