import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { createHash } from "node:crypto";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { Worker } from "node:worker_threads";
import {
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";

const bucket = process.env.S3_BUCKET;
const s3 = bucket
  ? new S3Client({
      region: process.env.S3_REGION,
      endpoint: process.env.S3_ENDPOINT,
      forcePathStyle: true,
    })
  : null;
const root = resolve(process.env.EVIDENCE_DIR ?? ".local/evidence");
let validating = 0;
export async function saveDrawing(project: string, encoded: string) {
  if (validating >= 4)
    throw new ServiceUnavailableException(
      "Upload processing is busy. Retry shortly.",
    );
  validating++;
  try {
    const bytes = Buffer.from(encoded, "base64");
    const format = await new Promise<"jpeg" | "png">((ok, fail) => {
      const worker = new Worker(
        new URL("./validate-image.mjs", import.meta.url),
        { workerData: bytes, resourceLimits: { maxOldGenerationSizeMb: 256 } },
      );
      const timer = setTimeout(() => {
        void worker.terminate();
        fail(new BadRequestException("Image decode timed out."));
      }, 8000);
      worker.once("message", (v) => {
        if (v === "jpeg" || v === "png") ok(v);
        else
          fail(
            new BadRequestException(
              "Use a valid JPEG or non-interlaced PNG under 20 megapixels.",
            ),
          );
      });
      worker.once("error", () =>
        fail(new BadRequestException("Image could not be decoded.")),
      );
      worker.once("exit", () => {
        clearTimeout(timer);
        fail(new BadRequestException("Image could not be decoded."));
      });
    });
    return await writeImage(project, bytes, format);
  } finally {
    validating--;
  }
}
async function writeImage(
  project: string,
  clean: Buffer,
  format: "jpeg" | "png",
) {
  const type = "image/" + format;
  const hash = createHash("sha256").update(clean).digest("hex");
  const key = project + "/" + hash + (format === "jpeg" ? ".jpg" : ".png");
  if (s3)
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: clean,
        ContentType: type,
      }),
    );
  else {
    const file = resolve(root, key);
    await mkdir(dirname(file), { recursive: true });
    // Atomic replacement lets concurrent uploads safely share content-addressed evidence.
    const { randomUUID } = await import("node:crypto");
    const { rename, unlink } = await import("node:fs/promises");
    const tmp = file + "." + randomUUID();
    await writeFile(tmp, clean);
    try {
      await rename(tmp, file);
    } finally {
      await unlink(tmp).catch(() => {});
    }
  }
  return { key, hash, type };
}
export async function readPhoto(key: string) {
  if (s3) {
    const result = await s3.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    return Buffer.from(await result.Body!.transformToByteArray());
  }
  return readFile(resolve(root, key));
}
