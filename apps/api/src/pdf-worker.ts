import components from "../../../tools/pdf-renderer/components.json" with { type: "json" };
import {
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve, join, delimiter } from "node:path";
let active = 0;
export async function pdfWorker(input: Buffer, page?: number): Promise<Buffer> {
  if (
    input.length > 4500000 ||
    !input.subarray(0, 5).equals(Buffer.from("%PDF-"))
  )
    throw new BadRequestException("Select a PDF under 4.5 MB.");
  if (active >= 2)
    throw new ServiceUnavailableException(
      "PDF rendering is busy. Retry shortly.",
    );
  const runtime = resolve(process.env.COS_PDF_RUNTIME ?? ".local/pdf-renderer"),
    localJdk = resolve(".local/toolchains/jdk-21"),
    jdk =
      process.env.COS_PDF_JAVA_HOME ??
      (existsSync(localJdk) ? localJdk : process.env.JAVA_HOME);
  if (!jdk || !existsSync(join(runtime, "RenderPdf.class")))
    throw new ServiceUnavailableException("The PDF processor is unavailable.");
  active++;
  try {
    return await new Promise<Buffer>((ok, fail) => {
      const child = spawn(
        join(jdk, "bin", process.platform === "win32" ? "java.exe" : "java"),
        [
          "-Xmx192m",
          "-XX:MaxDirectMemorySize=64m",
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
          page === undefined ? "inspect" : String(page),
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
    active--;
  }
}
