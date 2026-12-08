# Dependency register

Android SQLCipher uses the same OpenSSL Prefab archive pinned by expo-sqlite 58.0.18, `io.github.ronickg:openssl:3.3.2-1`. The app packages its libcrypto dependency for local device testing. The AAR includes the Apache 2.0 license, copied into [native notices](licenses/android-openssl-NOTICE.txt). Its Maven POM carries a legacy license label. The [upstream license](https://openssl-library.org/source/license/) confirms Apache 2.0 for OpenSSL 3. The native archive's SHA-256 is in the SBOM. Commercial distribution requires switching to a maintained native build and repeating the encrypted-database and ABI checks. See [upstream release support](https://openssl-library.org/policies/releasestrat/).

The machine-readable [register](licenses/register.json), [CycloneDX SBOM](licenses/sbom.cdx.json) and [notices](licenses/THIRD_PARTY_NOTICES.txt) track exact package versions, licenses and integrity. New packages include firebase-admin 14.5.1 (Apache-2.0), firebase-functions 7.4.0 (MIT), firebase-tools 15.38.1 (MIT, development), and esbuild 0.28.2 (MIT, build). Functions and object storage were tested on the official emulators. Retain the [upstream evaluation](research/PILOT_EVALUATION.md) and its target-specific distribution holds. JDK/SDK/Gradle run as host tools. SDK installation uses the Google package manager and the owner's personal standard SDK license acceptance.

BOQ CSV parsing uses csv-parse 7.0.3 (MIT). The lockfile already contained that exact version through the Firebase CLI. Inspected its sync parser, package manifest, npm integrity and license. It has no runtime dependencies and now appears directly in the API manifest. The production package audit returned zero known advisories. The existing SBOM and license notices include this exact version.

The native field camera now uses the already installed MIT-licensed expo-file-system 58.0.16 directly to remove the camera result file from the application cache after capturing its bytes. The version, integrity and Expo/React Native peers match the existing lockfile snapshot. The package has no added production dependency subtree. The SDK 58 package and license are already in the SBOM and notices. [Expo FileSystem reference](https://docs.expo.dev/versions/latest/sdk/filesystem/).

The private photograph viewer reads the response bytes into memory and uses base64-js 1.5.1 to display them. This avoids a second native blob-store copy observed on Android. The existing SBOM and notices already contain its pinned MIT license (Jameson Little), npm integrity and version. The package has no runtime dependencies. A frozen offline lockfile check and the production advisory audit passed.

### PDF page rendering

The five runtime libraries and their SHA-512 hashes are listed in [the renderer manifest](../tools/pdf-renderer/components.json) and the [CycloneDX SBOM](licenses/sbom.cdx.json). PDFBox core, PDFBox IO and FontBox are pinned at 3.0.8, JBIG2 ImageIO at 3.0.5 and Commons Logging at 1.4.0. Each JAR carries Apache-2.0 licensing and its own bundled resource notices. The original license and notice texts are retained in [PDF renderer notices](licenses/pdf-renderer-NOTICES.txt). The local setup verifies each artifact before use. These server dependencies are separate from the Android and iOS application bundles. [Apache releases](https://pdfbox.apache.org/download.html)

An OSV lookup for the exact Maven components returned zero findings for all five on the evaluation date. The initial standalone PDFBox utility also packaged `bcprov-jdk18on@1.84`, for which OSV returned GHSA-9pwp-9qqc-pr26 and GHSA-qp49-qgx5-5m26. The final worker's explicit classpath excludes the utility and its cryptography libraries. The checks apply to these pinned versions and must be repeated for release. [Apache security guidance](https://pdfbox.apache.org/security.html)

### Android scheduled field delivery

Pinned Expo Background Task 58.0.14, Expo Task Manager 58.0.15 and the transitive Expo app loader 58.0.2. The first two match the installed Expo SDK 58 compatibility manifest. All three packages include the MIT license from 650 Industries. Their npm integrity values and license texts are in the generated register and notices. Installation used pnpm 9.7.0 with lifecycle scripts disabled. The production npm audit on December 9 still reported two moderate and one high advisory in the existing ExcelJS tree, with no finding attributed to the three Expo packages.

On Android, Expo uses WorkManager 2.10.5. Both runtime AAR SHA-512 values matched the Gradle module metadata. The packaged POMs identify Apache-2.0 and both AARs include identical license bytes. The native AAR digests are in the SBOM. [Bundled WorkManager license](licenses/androidx-work-LICENSE.txt) and [Expo background task documentation](https://docs.expo.dev/versions/latest/sdk/background-task/).

### Workbook dependency remediation

Scoped workspace and standalone Functions overrides preserve ExcelJS 4.4.0 and pin unzipper 0.12.4 (MIT), uuid 11.1.1 (MIT) and glob 14.0.6 (BlueOak-1.0.0) beneath the affected parents. The updated register, notices and CycloneDX file include the resolved graph. Both production audits returned zero known advisories. Distribution review remains open. [Verification](TEST_EVIDENCE.md).
