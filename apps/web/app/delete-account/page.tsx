import { connection } from "next/server";
import { publicPolicy } from "../../public-policy.mjs";
import DeletionForm from "./form";
export const metadata = { title: "Delete your Construction OS account" };
export default async function DeleteAccountPage() {
  await connection();
  const policy = publicPolicy();
  return (
    <main
      style={{ maxWidth: "44rem", margin: "3rem auto", padding: "0 1.25rem" }}
    >
      <h1>Delete your Construction OS account</h1>
      <p>
        You can request permanent deletion here without the mobile app. Enter
        your account email and current password. If you enabled MFA, also enter
        an authenticator or backup code.
      </p>
      <DeletionForm />
      <h2>What happens to your data</h2>
      <p>
        When the request succeeds, Construction OS immediately removes your
        sign-in credentials, active sessions, MFA secrets and backup codes,
        recovery tokens and delivery records, and project invitations for your
        email. It removes your profile image, replaces your name and email with
        an erased-user alias, and revokes project memberships. Account access
        ends immediately.
      </p>
      <p>
        Company project records, submitted reports and photos, financial
        entries, approvals, notification and preference history, and immutable
        audit records remain with the company for its applicable retention
        period and any legal hold. Historical records can include information
        originally entered in a report or attachment. An account-erasure record
        retains a digest of the former email and a pseudonymous identifier.
        {policy.records} {policy.backups}
      </p>
      <p>
        Deletion from the mobile Account screen also clears that device’s saved
        drafts. After web deletion, use “Sign out and clear device data” on any
        device with saved offline work.
      </p>
      <h2>Company owners and account recovery</h2>
      <p>
        If you own a company, ask your organization’s Construction OS
        administrator or the developer support contact on the app’s store
        listing to arrange verified ownership transfer or company closure, then
        retry here. For a forgotten password, use the password recovery option
        on the sign-in screen. For a lost authenticator, use a backup code. If
        you cannot regain access, request verified deletion from the developer
        support contact and provide your account email and company name. Keep
        passwords and backup codes private.
      </p>
      <p>
        Contact {policy.operator} at{" "}
        <a href={"mailto:" + policy.email}>{policy.email}</a> for verified
        ownership transfer or deletion assistance.
      </p>
      <a href="/">Open Construction OS sign-in</a>
    </main>
  );
}
