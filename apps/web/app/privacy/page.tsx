import { connection } from "next/server";
import { publicPolicy } from "../../public-policy.mjs";
export const metadata = { title: "Construction OS Privacy Policy" };
export default async function PrivacyPage() {
  await connection();
  const policy = publicPolicy();
  return (
    <main className="public-policy">
      <h1>Construction OS Privacy Policy</h1>
      <p>
        {policy.operator} operates Construction OS. For privacy, access,
        correction or deletion requests, contact{" "}
        <a href={"mailto:" + policy.email}>{policy.email}</a>.
      </p>
      <h2>Account and project data</h2>
      <p>
        We process names, email addresses, profile images, company and project
        memberships, sign-in credentials, session and device information,
        recovery details and MFA records to authenticate users and control
        access. Security logs and rate limits can record the connecting IP
        address.
      </p>
      <p>
        Field teams submit quantities, dates, site notes, photographs, drawings,
        documents, attendance and inspection reports. The service stores
        project, procurement and financial records, approvals, notifications and
        audit logs to coordinate work and preserve its history. Photos and files
        are available to authorized project participants according to their
        roles.
      </p>
      <h2>Optional camera and on-device speech</h2>
      <p>
        You can type notes or choose to use the camera or microphone. Android
        processes dictation on-device. Construction OS does not upload
        microphone audio. Android may download an offline language pack from its
        speech service. Recognized text and suggested quantities become editable
        draft data. Submitted reports include the text and quantities you
        confirm.
      </p>
      <h2>Storage, encryption and processors</h2>
      <p>
        The mobile app stores offline drafts in an encrypted SQLCipher database
        with a device-protected key. It synchronizes queued submissions when
        connectivity returns. HTTPS protects hosted traffic. In the Mumbai
        staging configuration Google Cloud hosts the services, PostgreSQL
        database, backups and private evidence storage with encryption at rest.
        The configured email provider (Resend in this deployment configuration)
        processes recipient addresses and message content for invitations and
        account recovery. Authorized personnel use operational logs to maintain
        and secure the service.
      </p>
      <h2>Retention and deletion</h2>
      <p>
        {policy.records} {policy.backups} Noncurrent file versions have a
        separate storage lifecycle. Live project evidence remains subject to the
        project retention policy.
      </p>
      <p>
        Use Account → Delete account in the app or the{" "}
        <a href="/delete-account">account deletion page</a>. Successful deletion
        immediately removes credentials, MFA and recovery records, revokes
        sessions and project access, and anonymizes your profile. The company
        retains issued records, including information you entered in
        attachments, and a pseudonymous erasure record supports the audit trail.
      </p>
      <p>
        Company owners must arrange ownership transfer or company closure first.
        Contact the operator for help if you are locked out. Mobile deletion
        clears unsent drafts on that device. After web deletion, use “Sign out
        and clear device data” on other devices with offline work.
      </p>
    </main>
  );
}
