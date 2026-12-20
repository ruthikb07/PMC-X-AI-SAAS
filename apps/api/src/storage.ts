import { ImageSlots } from "./image-slots.ts";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import sharp from "sharp";
// Cap libvips worker threads per decode so concurrent uploads do not starve
// Node, the proxy, or PostgreSQL on multi-core hosts.
sharp.concurrency(Math.min(2, sharp.concurrency()));
import { Worker } from "node:worker_threads";
import {
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";

import { getApps, initializeApp } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
const firebaseBucket = process.env.COS_FIREBASE_BUCKET;
function storageBucket() {
  if (!firebaseBucket)
    throw Error("Configure COS_FIREBASE_BUCKET for Firebase evidence.");
  const app =
    getApps().find((a) => a.name === "construction-evidence") ??
    initializeApp({ storageBucket: firebaseBucket }, "construction-evidence");
  return getStorage(app).bucket();
}
const bucket = process.env.S3_BUCKET;
const s3 = bucket
  ? new S3Client({
      region: process.env.S3_REGION,
      endpoint: process.env.S3_ENDPOINT,
      forcePathStyle: true,
    })
  : null;
const root = resolve(process.env.EVIDENCE_DIR ?? ".local/evidence");
// Leave one thread free in Node's default 4-thread libuv pool so concurrent
// file writes and reads do not stall behind image decodes.
const imageSlots = new ImageSlots(3, 9, 3000);
// All calls through this helper read or write the same content-addressed object.
export async function retryEvidenceTransport<T>(
  send: () => Promise<T>,
): Promise<T> {
  const isTransient = (error: unknown) =>
    ["ECONNABORTED", "ECONNRESET", "EPIPE", "ETIMEDOUT"].includes(
      (error as NodeJS.ErrnoException | null)?.code ?? "",
    );
  try {
    return await send();
  } catch (error) {
    if (!isTransient(error)) throw error;
  }
  await delay(150);
  try {
    return await send();
  } catch (error) {
    if (!isTransient(error)) throw error;
    throw new ServiceUnavailableException(
      "Evidence storage is temporarily unavailable. Retry the same operation.",
    );
  }
}
type DecodedImage = { format: "jpeg" | "png"; width: number; height: number };

export async function inspectImage(bytes: Buffer) {
  await imageSlots.acquire();
  try {
    // Decode every pixel asynchronously. A single output channel caps the
    // temporary output at 20 MB. Store the exact original bytes separately.
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      try {
        const { info } = await sharp(bytes, {
          failOn: "warning",
          limitInputPixels: 20_000_000,
          sequentialRead: true,
        })
          .timeout({ seconds: 8 })
          .greyscale()
          .raw()
          .toBuffer({ resolveWithObject: true });
        return {
          format: "jpeg" as const,
          width: info.width,
          height: info.height,
        };
      } catch {
        throw new BadRequestException("Use a valid JPEG under 20 megapixels.");
      }
    }
    return await new Promise<DecodedImage>((ok, fail) => {
      const worker = new Worker(
        new URL("./validate-image.mjs", import.meta.url),
        { workerData: bytes, resourceLimits: { maxOldGenerationSizeMb: 256 } },
      );
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        void worker.terminate();
      }, 8000);
      let result: DecodedImage | undefined;
      let invalid = false;
      worker.once("message", (v) => {
        if (v && v.format === "png" && v.width > 0 && v.height > 0) result = v;
        else invalid = true;
      });
      worker.once("error", () => {
        result = undefined;
      });
      // Do not reuse the slot until the decoder has actually exited.
      worker.once("exit", (code) => {
        clearTimeout(timer);
        if (timedOut) fail(new BadRequestException("Image decode timed out."));
        else if (invalid)
          fail(
            new BadRequestException(
              "Use a valid JPEG or non-interlaced PNG under 20 megapixels.",
            ),
          );
        else if (code === 0 && result) ok(result);
        else fail(new BadRequestException("Image could not be decoded."));
      });
    });
  } finally {
    imageSlots.release();
  }
}
export async function inspectDrawing(encoded: string | Buffer) {
  const bytes =
    typeof encoded === "string" ? Buffer.from(encoded, "base64") : encoded;
  const { format } = await inspectImage(bytes);
  return { bytes, format };
}
export async function saveDrawing(project: string, encoded: string | Buffer) {
  const { bytes, format } = await inspectDrawing(encoded);
  return writeDocumentBytes(project, bytes, format);
}
export async function writeDocumentBytes(
  project: string,
  clean: Buffer,
  format: "jpeg" | "png" | "pdf",
) {
  const type = format === "pdf" ? "application/pdf" : "image/" + format;
  const hash = createHash("sha256").update(clean).digest("hex");
  const key = project + "/" + hash + "." + (format === "jpeg" ? "jpg" : format);
  if (firebaseBucket) {
    const storedKey = "firebase/" + key;
    const file = storageBucket().file(storedKey);
    await retryEvidenceTransport(() =>
      file.save(clean, {
        resumable: false,
        metadata: {
          contentType: type,
          cacheControl: "private, no-store",
          metadata: { sha256: hash },
        },
      }),
    );
    if (process.env.FIREBASE_STORAGE_EMULATOR_HOST)
      await writeLocal(storedKey, clean);
    return { key: storedKey, hash, type };
  }
  if (s3)
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: clean,
        ContentType: type,
      }),
    );
  else await writeLocal(key, clean);
  return { key, hash, type };
}
async function writeLocal(key: string, clean: Buffer) {
  const file = resolve(root, key);
  await mkdir(dirname(file), { recursive: true });
  // Atomic replacement lets concurrent uploads safely share content-addressed evidence.
  const tmp = file + "." + randomUUID();
  await writeFile(tmp, clean);
  try {
    await rename(tmp, file);
  } catch (error) {
    // Content-addressed evidence can be written by concurrent requests. On
    // Windows, the second rename may report EPERM while the first writer has
    // already installed the identical bytes. Reuse that verified object.
    let existing: Buffer;
    try {
      existing = await readFile(file);
    } catch {
      throw error;
    }
    if (!existing.equals(clean)) throw error;
  } finally {
    await unlink(tmp).catch(() => {});
  }
}
export async function readPhoto(key: string) {
  if (key.startsWith("firebase/")) {
    const file = storageBucket().file(key);
    try {
      return (await retryEvidenceTransport(() => file.download()))[0];
    } catch (e) {
      if (
        !process.env.FIREBASE_STORAGE_EMULATOR_HOST ||
        (e as { code?: number }).code !== 404
      )
        throw e;
      const data = await readFile(resolve(root, key));
      const hash = createHash("sha256").update(data).digest("hex");
      if (
        !key.endsWith("/" + hash + ".jpg") &&
        !key.endsWith("/" + hash + ".png") &&
        !key.endsWith("/" + hash + ".pdf")
      )
        throw Error("Evidence checksum mismatch.");
      await retryEvidenceTransport(() =>
        file.save(data, {
          resumable: false,
          metadata: {
            contentType: key.endsWith(".pdf")
              ? "application/pdf"
              : key.endsWith(".png")
                ? "image/png"
                : "image/jpeg",
            cacheControl: "private, no-store",
            metadata: { sha256: hash },
          },
        }),
      );
      return data;
    }
  }

  if (s3) {
    const result = await s3.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    return Buffer.from(await result.Body!.transformToByteArray());
  }
  return readFile(resolve(root, key));
}
