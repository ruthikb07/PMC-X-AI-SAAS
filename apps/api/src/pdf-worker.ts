import { ImageSlots } from "./image-slots.ts";
import components from "../../../tools/pdf-renderer/components.json" with { type: "json" };
import {
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve, join, delimiter } from "node:path";
// One short-lived JVM per burst or preview. Two units for a rendered page and one for
// inspection keep combined heap and direct memory limits at 384 and 128 MiB.
const pdfSlots = new ImageSlots(4, 10, 3000);
export async function pdfWorker(
  input: Buffer,
  page?: number,
  scope?: PdfScope,
): Promise<Buffer> {
  if (
    input.length > 4500000 ||
    !input.subarray(0, 5).equals(Buffer.from("%PDF-"))
  )
    throw new BadRequestException("Select a PDF under 4.5 MB.");
  const runtime = resolve(process.env.COS_PDF_RUNTIME ?? ".local/pdf-renderer"),
    localJdk = resolve(".local/toolchains/jdk-21"),
    jdk =
      process.env.COS_PDF_JAVA_HOME ??
      (existsSync(localJdk) ? localJdk : process.env.JAVA_HOME);
  if (!jdk || !existsSync(join(runtime, "RenderPdf.class")))
    throw new ServiceUnavailableException("The PDF processor is unavailable.");
  if (
    scope &&
    page === undefined &&
    existsSync(join(runtime, "RenderPdf$Frames.class"))
  )
    return inspectBurst(scope, input, () =>
      openReader(jdk, runtime, undefined, true),
    );
  const weight = page === undefined ? 1 : 2;
  await pdfSlots.acquire(weight);
  try {
    return await new Promise<Buffer>((ok, fail) => {
      const child = openReader(jdk, runtime, page);
      const chunks: Buffer[] = [];
      let size = 0,
        limited = false;
      const stop = () => {
          limited = true;
          child.kill("SIGKILL");
        },
        timer = setTimeout(stop, 30000);
      child.stdout.on("data", (part: Buffer) => {
        size += part.length;
        if (size > (page === undefined ? 12 : 18 * 1024 * 1024)) {
          stop();
          return;
        }
        chunks.push(part);
      });
      child.stdin.on("error", () => {}); // A worker may reject a stream before its writer finishes.
      child.once("error", () => {
        clearTimeout(timer);
        fail(
          new ServiceUnavailableException("Cannot start the PDF processor."),
        );
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        if (limited || code !== 0) {
          fail(
            new BadRequestException(
              "PDF cannot be processed within the supported limits.",
            ),
          );
          return;
        }
        ok(Buffer.concat(chunks));
      });
      child.stdin.end(input);
    });
  } finally {
    pdfSlots.release(weight);
  }
}

function openReader(
  jdk: string,
  runtime: string,
  page?: number,
  stream = false,
) {
  return spawn(
    join(jdk, "bin", process.platform === "win32" ? "java.exe" : "java"),
    [
      // CPU-bound inspection is short lived. Avoid starting parallel
      // collectors and optimizing compiler threads for one document.
      ...(page === undefined
        ? [
            "-XX:+UseSerialGC",
            "-XX:TieredStopAtLevel=1",
            "-XX:ActiveProcessorCount=1",
          ]
        : []),
      page === undefined ? "-Xmx96m" : "-Xmx192m",
      page === undefined
        ? "-XX:MaxDirectMemorySize=32m"
        : "-XX:MaxDirectMemorySize=64m",
      "-Djava.awt.headless=true",
      "-Duser.home=" + runtime,
      "-cp",
      [
        runtime,
        ...components.map((c) =>
          join(runtime, c.name + "-" + c.version + ".jar"),
        ),
      ].join(delimiter),
      "RenderPdf",
      stream ? "inspect-stream" : page === undefined ? "inspect" : String(page),
    ],
    {
      cwd: runtime,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
      env: {
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
      },
    },
  );
}
// A burst only includes overlapping grants for the same authenticated person,
// project and audience. We never keep a reader idle for a future upload.
type PdfScope = { actor: string; project: string; audience: string };
type Job = {
  bytes: Buffer;
  done: (count: Buffer) => void;
  fail: (error: unknown) => void;
};
type Burst = { jobs: Job[]; accepted: number };
const active = new Map<string, Burst>();
function inspectBurst(
  scope: PdfScope,
  input: Buffer,
  launch: () => ReturnType<typeof openReader>,
) {
  const key = JSON.stringify([scope.actor, scope.project, scope.audience]);
  const previous = active.get(key);
  const group: Burst = previous ?? { jobs: [], accepted: 0 };
  function detach() {
    if (active.get(key) === group) active.delete(key);
  }
  return new Promise<Buffer>((done, fail) => {
    group.jobs.push({ bytes: input, done, fail });
    if (!previous) active.set(key, group);
    if (++group.accepted === 12) detach();
    if (!previous)
      void drainBurst(group, launch, detach).catch((err) => {
        detach();
        for (const job of group.jobs.splice(0)) job.fail(err);
      });
  });
}

async function drainBurst(
  group: Burst,
  launch: () => ReturnType<typeof openReader>,
  detach: () => void,
) {
  await pdfSlots.acquire();
  try {
    await new Promise<void>((resolve, reject) => {
      const child = launch();
      let stopped = false;
      function stop() {
        if (stopped) return;
        stopped = true;
        detach();
        child.kill("SIGKILL");
      }
      const timer = setTimeout(stop, 30000);
      function send() {
        const job = group.jobs[0];
        if (!job) {
          detach();
          child.stdin.end();
          return;
        }
        const size = Buffer.alloc(4);
        size.writeUInt32BE(job.bytes.length);
        child.stdin.write(size);
        child.stdin.write(job.bytes);
      }
      // Only one record is outstanding. A reader fault can never shift the
      // count of a later document into the current revision.
      let response = Buffer.alloc(0);
      child.stdout.on("data", (chunk: Buffer) => {
        if (stopped) return;
        if (!group.jobs.length || response.length + chunk.length > 2) {
          stop();
          return;
        }
        response = Buffer.concat([response, chunk]);
        if (response.length !== 2) return;
        const pages = response.readUInt16BE(0);
        if (pages > 500) {
          stop();
          return;
        }
        response = Buffer.alloc(0);
        const job = group.jobs.shift()!;
        if (pages === 0)
          job.fail(
            new BadRequestException(
              "Use a valid unencrypted PDF with 1 to 500 pages.",
            ),
          );
        else job.done(Buffer.from(String(pages), "ascii"));
        send();
      });
      child.stdin.on("error", stop);
      child.stdout.on("error", stop);
      child.once("error", stop);
      child.once("close", () => {
        clearTimeout(timer);
        detach();
        if (group.jobs.length)
          reject(
            new ServiceUnavailableException(
              "The PDF reader stopped. Retry this upload.",
            ),
          );
        else resolve();
      });
      send();
    });
  } finally {
    pdfSlots.release();
  }
}
