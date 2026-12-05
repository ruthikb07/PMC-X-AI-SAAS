# Dependency and upstream evaluation · 2026-12-06

All five priority references were shallow-cloned outside the Construction OS repository. Each pinned root license was read. Application code, database migrations and branding in the pilot were authored independently. Reference checkouts excluded product secrets and customer data.

| Reference | Pinned source and evaluation | Disposition |
|---|---|---|
| OpenBuild | [2bea167](https://github.com/Hydrada/OpenBuild/tree/2bea167ee36a52f710adf3167fe37fbb549c920b), MIT. Read offline queue, sequential approval handling, authentication, limitations, manifests and tests. In the isolated checkout ran npm ci with scripts disabled, then Vitest 5.0.5 on test/field.test.ts and test/documents.test.ts. **20 tests passed across 2 files** | Useful evidence for field record IDs and document workflows. Use explicit correction and stale-decision rules in our shared project API. Upstream suites establish only the tested upstream behavior |
| BuildSuite Core | [56a448c](https://github.com/BuildSuite-io/buildsuite_core/tree/56a448c1446a771b7e68af522a3ecd8427fa854f), MIT root license.txt. Inspected progress-report aggregation, Python packaging and documented Frappe/ERPNext v16 requirements. ERPNext introduces a separate stack and GPL dependency | Domain reference for later measurement and billing. Full Frappe bench execution pending any proposed integration |
| OpenDailyReports | [d01351f](https://github.com/clawnify/OpenDailyReports/tree/d01351f37126f2bc480b11beb41bcdc7bd37a96d), MIT. Inspected reports route, replacement semantics, local D1/Workers startup and Vitest entry. Isolated frozen pnpm install with scripts disabled. Its src/shared/dates.test.ts passed **6 tests** | Adopted the domain idea of reviewed replacements. Our transaction and authorization tests independently exercise the actual Construction OS behavior |
| Next Shadcn Dashboard Starter | [19e3db0](https://github.com/Kiranism/next-shadcn-dashboard-starter/tree/19e3db06d678eb0283a6bef59e7315029e76eaaf), MIT. Inspected button primitives, package dependencies, Clerk organization/auth dependency and lint/typecheck entry points | A fresh Next app avoids replacing the starter’s hosted identity and billing. No starter UI copied. Full upstream app execution deferred |
| React Native Reusables | [7df9e76](https://github.com/founded-labs/react-native-reusables/tree/7df9e76c65c6f866a0865aa2697635c162d3484f), MIT. Inspected Uniwind Pressable/button variants, platform handling and package layout | Core React Native field controls for the pilot. Reconsider primitives after device accessibility feedback. No registry code copied |

The rest of the candidates, including ECharts, scheduling/optimization and provider-independent AI orchestration, retain their dispositions in the supplied [research report](OPEN_SOURCE_RESEARCH.md). PowerSync remains on license hold.

## Pinned production candidates under evaluation

| Component | Exact package | Verified use |
|---|---|---|
| Web | Next 16.5.0, React and react-dom 19.3.0 | Production build, browser form workflow, review, responsive screenshot |
| Native | Expo 58.1.1, React Native 0.88.1, expo-sqlite 58.0.18, expo-secure-store 58.0.3, expo-image-picker 58.0.10 | Android native configuration, SQLCipher Gradle setting, per-target Hermes bundles. Device tests open |
| API and contracts | Nest 12.6.3, Zod 4.6.7 | Real authenticated requests, input validation and scope checks |
| Identity | Better Auth 1.7.29 | Stateful cookies and native bearer contract, session invalidation |
| Database | pg 8.23.1, Drizzle 0.45.4, local PostgreSQL binary package 18.7.0-beta.19 | Four domain migrations plus identity migrations, real transactions, cold restoration |
| Objects | AWS S3 client 3.1185.0 | Adapter implemented. Local filesystem reads, writes and hashes verified. Private S3 service test pending |
| Image validation | jpeg-js 0.4.4 (BSD-3-Clause), pngjs 7.0.0 (MIT) | Bounded worker validation of JPEG and non-interlaced PNG, exact byte preservation |
| Verification | Playwright Core 1.65.2, TypeScript 5.9.3, Prettier 3.10.2 | Local Edge browser workflow, type checks, formatting checks |

The initial advisory scan found two moderate items for minimatch 10.2.6. The root override pins 11.0.10. Expo exports and Android project generation ran with the override. Final full and production pnpm advisory checks reported **no known vulnerabilities**. A review found the original optional Sharp Windows binary declares Apache-2.0 AND LGPL-3.0-or-later. Removed the direct API dependency, excluded Next’s optional Sharp package, and verified the pilot with the BSD/MIT image decoders. Next image optimization is outside this pilot.

## Distribution evidence

[Locked component inventory](../licenses/sbom.cdx.json), [license and hook register](../licenses/register.json), [retained package notices](../licenses/THIRD_PARTY_NOTICES.txt). The inventory contains 667 lockfile components with package integrity hashes where supplied, 604 manifests inspected on Windows, and 256 distinct license/notice texts. Installation used ignore-scripts. The register records declared install hooks. The two Brian White packages busboy and streamsearch omit an SPDX field in their manifests; their retained LICENSE files contain the MIT grant.

Commercial distribution clearance is open. Sixty-three lockfile components were absent from the Windows installation. Sixty-five installed packages lack a standalone root notice file matching the collector. Resolve upstream and nested/vendored notices against actual target artifacts, including the PostgreSQL binary distribution, Android/Apple SDKs, Gradle, pods, fonts and bundled native code. Expo Metro build tooling includes MPL-2.0 lightningcss. Keep it confined to build tooling and review actual distributions. Node-forge offers a BSD-3-Clause alternative. No upstream enterprise assets or construction application code were imported.
