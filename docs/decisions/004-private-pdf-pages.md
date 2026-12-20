# Private PDF revisions and page previews

## Local decision

Use server-rendered page previews for the office and native field apps. Store the exact uploaded PDF in the existing private evidence store and attach its digest, media type and page count to the document revision. The original remains downloadable through the authorized document route. Search, transmittals and project exports continue to use the same revision identifiers.

A short-lived Java 21 process reads from standard input and emits either page counts or a single PNG. For direct uploads a manager can share one reader across up to 12 overlapping files in the same project and audience. Each file is fully framed and opened separately. The reader exits as soon as there is no pending input. A malformed PDF cannot contribute a count to a later file. The API verifies access before inspection, then verifies it again before saving the file and recording its revision. The API checks the current project and procurement grant for each original and each page request. The job gets no database credentials, cloud credentials, project paths from users or document filenames. Process arguments select the compiled renderer and an integer page. Each API process permits four units of work. An inspection reader uses one unit and a preview uses two units. The API caps execution time at 30 seconds per process, input at 4.5 MB, page count at 500 and the preview's longest edge at 2,048 pixels. The worker uses a bounded Java heap and direct-memory allowance. These controls still require an operating-system isolation and load test in the release environment.

## Renderer selection

PDF.js 6.5.438 rendered both original test pages in a loopback Edge worker. Pixel differences from an independent Poppler render averaged less than one level per RGB channel on each page. This establishes behavior for the fixture. It does not establish fidelity across fonts, scans, engineering layers or complex drawing sets. PDF.js stays an isolated comparison tool.

The product worker uses the PDFBox core, PDFBox IO, FontBox, JBIG2 and Commons Logging libraries. Both apps can display the resulting private page without a platform-specific PDF binary. Open-source notices and exact SHA-512 hashes accompany the repository. Check the selected runtime against representative supplier drawings, font substitution, specialist image codecs and high-detail plans before commercial release. [Dependency register](../DEPENDENCY_REGISTER.md)

## Operation

Run `node scripts/setup-pdf.mjs` from the repository root with JDK 21. The command fetches the five pinned JARs from Maven Central when absent, checks each SHA-512, compiles the renderer and installs it under `.local/pdf-renderer`. Supply a directory of the same JARs as the optional argument to install offline. Repeat setup after changing the Java worker. Both `RenderPdf.class` and `RenderPdf$Frames.class` are required for burst processing. A previous installation without the frame reader continues to inspect one file per JVM until upgraded. `COS_PDF_RUNTIME` identifies the directory containing its class and JARs. `COS_PDF_JAVA_HOME` identifies the runtime JDK when the project-local JDK is unavailable. The emulator launcher supplies the absolute worker path.

Both clients require connectivity to open pages. The Android viewer fetches a private image into memory. Web users can download the original and examine detail beyond the preview resolution. Signed or encrypted PDF workflows, printing, text selection and OCR require separate work. The local renderer has no authority to certify an issued document.
