import { Pool } from "pg";
import { betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins";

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
export const pool = new Pool({ connectionString: process.env.DATABASE_URL });
export const auth = betterAuth({
  database: pool,
  secret,
  baseURL: webOrigin,
  basePath: "/api/auth",
  trustedOrigins: [webOrigin],
  emailAndPassword: { enabled: true, minPasswordLength: 12 },
  plugins: [bearer()],
  session: { expiresIn: 60 * 60 * 24 },
  rateLimit: { enabled: true },
  advanced: { useSecureCookies: webOrigin.startsWith("https://") },
});
