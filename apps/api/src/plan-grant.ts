import { createPublicKey, verify } from "node:crypto";
import { z } from "zod";

export const planTerms = z.strictObject({
  operation: z.uuid(),
  planName: z.string().trim().min(1).max(80),
  status: z.enum(["active", "suspended", "expired"]),
  effectiveFrom: z.iso.date(),
  expiresOn: z.iso.date(),
  enabledModules: z
    .array(
      z.enum([
        "core",
        "commercial",
        "procurement",
        "scheduling",
        "quality",
        "documents",
        "handover",
        "intelligence",
        "integrations",
      ]),
    )
    .min(1),
  maxActiveProjects: z.number().int().positive().max(10000),
  reason: z.string().trim().min(1).max(1000),
});

export const entitlementSchema = planTerms
  .extend({
    vendorGrant: z
      .strictObject({
        expectedRevision: z.number().int().nonnegative().max(2147483646),
        signature: z.string().regex(/^[a-zA-Z0-9+/]{86}==$/),
      })
      .optional(),
  })
  .refine(
    (v) => v.expiresOn >= v.effectiveFrom,
    "Plan expiry precedes its start date.",
  );

type Terms = z.infer<typeof planTerms>;
type Grant = z.infer<typeof entitlementSchema>["vendorGrant"];

// Legacy owner-configured plans remain available only on a local development stack.
export function managedPlans(env: NodeJS.ProcessEnv = process.env) {
  if (env.NODE_ENV === "production" || env.COS_PLAN_PUBLIC_KEY) return true;
  // Firebase sets K_SERVICE even in a local Functions worker. Only the
  // dedicated local demo with its loopback storage emulator is a fixture.
  if (env.K_SERVICE || env.FUNCTIONS_EMULATOR) {
    if (
      env.FUNCTIONS_EMULATOR !== "true" ||
      env.GCLOUD_PROJECT !== "demo-construction-os" ||
      env.FIREBASE_STORAGE_EMULATOR_HOST !== "127.0.0.1:9199"
    )
      return true;
  }
  return !/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(
    env.WEB_ORIGIN ?? "",
  );
}

export function planPublicKey(value: string | undefined) {
  try {
    if (!value || value.length > 128) throw Error();
    const key = createPublicKey({
      key: Buffer.from(value, "base64"),
      format: "der",
      type: "spki",
    });
    if (
      key.asymmetricKeyType !== "ed25519" ||
      key.export({ format: "der", type: "spki" }).toString("base64") !== value
    )
      throw Error();
    return key;
  } catch {
    throw Error(
      "COS_PLAN_PUBLIC_KEY requires the vendor Ed25519 public key in base64 SPKI format.",
    );
  }
}

export function planBytes(company: string, revision: number, terms: Terms) {
  return Buffer.from(
    JSON.stringify([
      "construction-os/plan/v1",
      z.uuid().parse(company),
      revision,
      planTerms.parse(terms),
    ]),
  );
}
export function authorizedPlan(company: string, terms: Terms, grant: Grant) {
  if (!grant) return false;
  try {
    const signature = Buffer.from(grant.signature, "base64");
    return (
      signature.toString("base64") === grant.signature &&
      verify(
        null,
        planBytes(company, grant.expectedRevision, terms),
        planPublicKey(process.env.COS_PLAN_PUBLIC_KEY),
        signature,
      )
    );
  } catch {
    return false;
  }
}

// Previously self-assigned revisions must never silently become paid grants.
export const verifiedRevision = `EXISTS(SELECT 1 FROM audit a
 WHERE a.company_id=current_organization_entitlements.company_id
 AND a.entity=current_organization_entitlements.id AND a.action='organization.entitlement.updated'
 AND a.revision=current_organization_entitlements.revision AND a.details->>'authority'='vendor-v1')`;
