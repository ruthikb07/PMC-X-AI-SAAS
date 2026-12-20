// Run only in the vendor's offline signing environment. Never install the private key on the API.
import { readFileSync } from "node:fs";
import { createPrivateKey, sign } from "node:crypto";
import { z } from "zod";
import {
  planTerms,
  planBytes,
  entitlementSchema,
} from "../apps/api/src/plan-grant.ts";
const { company, expectedRevision, plan } = z
  .strictObject({
    company: z.uuid(),
    expectedRevision: z.number().int().nonnegative(),
    plan: planTerms,
  })
  .parse(JSON.parse(readFileSync(process.argv[2], "utf8")));
const privateKey = createPrivateKey(readFileSync(0));
if (privateKey.asymmetricKeyType !== "ed25519")
  throw Error("Use the vendor Ed25519 signing key.");
const signature = sign(
  null,
  planBytes(company, expectedRevision, plan),
  privateKey,
).toString("base64");
const approval = entitlementSchema.parse({
  ...plan,
  vendorGrant: { expectedRevision, signature },
});
process.stdout.write(JSON.stringify({ company, plan: approval }) + "\n");
