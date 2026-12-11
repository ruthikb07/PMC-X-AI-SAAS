import { publicOrigin } from "../../../packages/contracts/public-origin.ts";

export function databaseOptions(env: NodeJS.ProcessEnv) {
  const input = env.DATABASE_URL;
  if (!input) throw Error("DATABASE_URL is required.");
  let url: URL, host: string;
  try {
    url = new URL(input);
    if (!["postgres:", "postgresql:"].includes(url.protocol)) throw Error();
    host =
      url.searchParams.get("host") ||
      decodeURIComponent(url.hostname) ||
      env.PGHOST ||
      "localhost";
  } catch {
    throw Error("DATABASE_URL must be a PostgreSQL connection URL.");
  }
  const params = url.searchParams;
  if (params.getAll("host").length > 1)
    throw Error("DATABASE_URL has multiple host values.");
  const flags = [...params.keys()].filter((k) =>
    k.toLowerCase().startsWith("ssl"),
  );
  const mode = env.DATABASE_SSL;
  if (host.startsWith("/cloudsql/") || host === "/cloudsql") {
    const name = host.slice("/cloudsql/".length);
    if (!/^[a-z0-9-]+:[a-z0-9-]+:[a-z0-9-]+$/.test(name))
      throw Error("Expected /cloudsql/project:region:instance.");
    if (name.length > 71)
      throw Error(
        "Cloud Run instance connection names must be at most 71 characters.",
      );
    if (flags.length || mode || (env.PGSSLMODE && env.PGSSLMODE !== "disable"))
      throw Error(
        "Cloud SQL socket connections must omit PostgreSQL SSL options.",
      );
    return { connectionString: input, ssl: false };
  }
  if (mode && flags.length)
    throw Error("Configure TLS in DATABASE_SSL or DATABASE_URL, not both.");
  const local =
    ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host) ||
    host.startsWith("/");
  if (!local) {
    if (
      (mode && !["true", "require"].includes(mode)) ||
      (env.PGSSLMODE && !["verify-full", "require"].includes(env.PGSSLMODE)) ||
      flags.some(
        (k) => !["sslmode", "sslrootcert", "sslcert", "sslkey"].includes(k),
      ) ||
      params.getAll("sslmode").some((v) => v !== "verify-full") ||
      (flags.length > 0 && params.get("sslmode") !== "verify-full")
    )
      throw Error(
        "Remote PostgreSQL TCP connections require verified TLS. Use DATABASE_SSL=require or sslmode=verify-full.",
      );
    return { connectionString: input, ssl: { rejectUnauthorized: true } };
  }
  if (mode && !["true", "require", "no-verify"].includes(mode))
    throw Error("DATABASE_SSL must be require, true or no-verify.");
  return {
    connectionString: input,
    ssl: mode ? { rejectUnauthorized: mode !== "no-verify" } : undefined,
  };
}

export function allowedOrigins(canonical: string, env: NodeJS.ProcessEnv) {
  const extras = env.ALLOWED_ORIGINS?.split(",").map((s) => s.trim()) ?? [];
  const trusted = new Set([canonical]);
  // Keep loopback WEB_ORIGIN available to local development and tests.
  if (env.NODE_ENV === "production" && publicOrigin(canonical) !== canonical)
    throw Error("WEB_ORIGIN must be an exact public HTTPS origin.");
  for (const site of extras) {
    if (!site || publicOrigin(site) !== site)
      throw Error("ALLOWED_ORIGINS requires exact public HTTPS origins.");
    trusted.add(site);
  }
  return trusted;
}

export function clientIpHeaders(env: NodeJS.ProcessEnv) {
  const headers = env.TRUSTED_IP_HEADERS?.trim()
    ? env.TRUSTED_IP_HEADERS.split(",").map((v) => v.trim().toLowerCase())
    : undefined;
  if (
    headers?.length &&
    (headers.length !== 1 ||
      !/^[a-z][a-z0-9-]*$/.test(headers[0]) ||
      ["forwarded", "x-forwarded-for", "x-real-ip"].includes(headers[0]) ||
      (env.NODE_ENV === "production" &&
        !["x-gcp-connecting-ip", "cf-connecting-ip"].includes(headers[0])))
  )
    throw Error(
      "TRUSTED_IP_HEADERS must select one header overwritten by the trusted ingress.",
    );
  return (
    headers ?? (env.NODE_ENV === "production" ? ["x-gcp-connecting-ip"] : [])
  );
}
