# Local Firebase backend and Android setup

On 2026-12-06 the owner chose Firebase for the backend and storage, then explicitly selected local Firebase for now. The owner personally accepted the Android SDK License Agreement. Public deployment, service accounts, billing activation and store distribution require separate authorization.

Firebase Functions exposes the existing NestJS application as one HTTPS function. The API continues to enforce PostgreSQL membership, work assignment, immutable reviews and transaction integrity. Better Auth continues serving existing identities and sessions. This decision preserves the previously verified project database and account identifiers. A Firestore or Firebase Auth data migration would be a separate change.

New evidence in Firebase mode uses the Admin SDK and project-scoped content hashes. Cloud Storage client rules deny direct reads and writes. Existing local object references retain their original resolver. In the local Storage emulator, a verified local copy supports emulated service restarts and cold database/evidence backups. Cloud execution would require a private bucket, protected secrets, a reachable PostgreSQL database, least-privilege IAM and independently tested recovery.

The new directive supersedes the kickoff phase sequencing rule. Native release acceptance remains mandatory. Independent work on domain modules continues during native validation. AGENTS.md and the execution state define the next task.
