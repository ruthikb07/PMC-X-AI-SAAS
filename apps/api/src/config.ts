import { Pool } from "pg";
import { betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins";

import {
  databaseOptions,
  allowedOrigins,
  clientIpHeaders,
} from "./deployment-config.ts";

export const webOrigin = process.env.WEB_ORIGIN ?? "http://127.0.0.1:3210";
const secret = process.env.BETTER_AUTH_SECRET;
if (!secret || secret.length < 32 || secret.startsWith("GENERATE_"))
  throw Error("Set a random BETTER_AUTH_SECRET.");
if (!process.env.DATABASE_URL) throw Error("DATABASE_URL is required.");
if (
  process.env.NODE_ENV === "production" &&
  (!webOrigin.startsWith("https://") ||
    !(process.env.COS_FIREBASE_BUCKET || process.env.S3_BUCKET))
)
  throw Error("Production requires HTTPS and private object storage.");
function positiveSetting(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 && value <= 2147483647
    ? value
    : fallback;
}
export const trustedOrigins = allowedOrigins(webOrigin, process.env);
export const pool = new Pool({
  ...databaseOptions(process.env),
  max: positiveSetting("PG_POOL_MAX", 10),
  idleTimeoutMillis: positiveSetting("PG_POOL_IDLE_TIMEOUT_MS", 10000),
  connectionTimeoutMillis: positiveSetting(
    "PG_POOL_CONNECTION_TIMEOUT_MS",
    5000,
  ),
});
pool.on("error", (error) => {
  console.error("Idle PostgreSQL client disconnected", error.name);
});
export const auth = betterAuth({
  database: pool,
  secret,
  baseURL: webOrigin,
  basePath: "/api/auth",
  trustedOrigins: [...trustedOrigins],
  emailAndPassword: { enabled: true, minPasswordLength: 12 },
  plugins: [bearer()],
  session: { expiresIn: 60 * 60 * 24 },
  rateLimit: { enabled: true, storage: "database" },
  advanced: {
    useSecureCookies: webOrigin.startsWith("https://"),
    ipAddress: {
      ipAddressHeaders: clientIpHeaders(process.env),
    },
  },
});
