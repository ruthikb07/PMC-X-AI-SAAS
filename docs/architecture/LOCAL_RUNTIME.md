# Local runtime

Web and mobile use the same versioned API. Next proxies requests to the construction Firebase function on loopback port 5001 under demo-construction-os/us-central1/construction. PostgreSQL stores identity, domain data, quantities, revision metadata and audit history. The function streams files from the private Storage emulator on 9199 after checking project authorization. The local-only hub uses 4400. The previous standalone Nest adapter remains available on 4210 for isolated regression tests. API_INTERNAL_ORIGIN selects an explicit web build destination.

Start with `pnpm local` from the repository root. Windows uses the ignored project-local JDK, SDK and PostgreSQL binaries. The launcher reuses healthy services and applies checked migrations. `pnpm firebase:local` starts just the backend and storage. Use `node --import tsx --test tests/firebase.test.ts` for isolated synthetic records on the local stack. Build new Functions artifacts with `pnpm firebase:build`.

Firebase emulation runs without a real project, key or paid service. The Functions packaging path is .local/firebase-functions. It contains a compiled runtime and dependency manifest; no deployment is authorized. The Storage emulator may lose its in-memory index on exit. The API retains local evidence under .local/evidence/firebase and can restore a missing emulated object from matching bytes.
