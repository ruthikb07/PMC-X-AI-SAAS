import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { chromium } from "playwright-core";

// Evaluation only. Use the pinned package from an isolated npm installation.
const root = resolve(".local/pdf-evaluation/node_modules/pdfjs-dist");
const output = resolve(".local/pdf-evaluation");
const version = JSON.parse(
  await readFile(join(root, "package.json"), "utf8"),
).version;
assert.equal(version, "6.5.438");
const fixture = await readFile("tests/fixtures/coordination-sheets.pdf");
const allowed = new Map([
  ["/pdf.mjs", "build/pdf.mjs"],
  ["/worker.mjs", "build/pdf.worker.mjs"],
  [
    "/fonts/LiberationSans-Regular.ttf",
    "standard_fonts/LiberationSans-Regular.ttf",
  ],
  ["/fonts/LiberationSans-Bold.ttf", "standard_fonts/LiberationSans-Bold.ttf"],
]);
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; font-src 'self' blob:; style-src 'unsafe-inline'; img-src data: blob:",
  );
  if (req.url === "/") {
    res.setHeader("Content-Type", "text/html");
    res.end(
      '<!doctype html><meta charset="utf-8"><title>Private viewer evaluation</title><canvas></canvas>',
    );
    return;
  }
  const file = allowed.get(req.url);
  if (!file) {
    res.writeHead(404).end();
    return;
  }
  try {
    res.setHeader(
      "Content-Type",
      file.endsWith(".mjs") ? "text/javascript" : "font/ttf",
    );
    res.end(await readFile(join(root, file)));
  } catch {
    res.writeHead(500).end();
  }
});
await new Promise((ok, fail) =>
  server.once("error", fail).listen(0, "127.0.0.1", ok),
);
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({
    channel: "msedge",
    headless: true,
    chromiumSandbox: true,
  });
  const context = await browser.newContext({ serviceWorkers: "block" });
  const destinations = new Set();
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    destinations.add(url.origin);
    return url.origin === origin ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  await page.goto(origin);
  const result = await page.evaluate(
    async ({ data, version }) => {
      const pdf = await import("/pdf.mjs");
      if (pdf.version !== version) throw Error("PDF.js version mismatch");
      pdf.GlobalWorkerOptions.workerSrc = "/worker.mjs";
      const job = pdf.getDocument({
        data: Uint8Array.from(data),
        useSystemFonts: false,
        disableFontFace: true,
        useWasm: false,
        enableXfa: false,
        standardFontDataUrl: "/fonts/",
        stopAtErrors: true,
        maxImageSize: 16000000,
      });
      const doc = await job.promise;
      try {
        const pages = [];
        if (doc.numPages !== 2) throw Error("Unexpected page count");
        for (let number = 1; number <= doc.numPages; number++) {
          const sheet = await doc.getPage(number),
            view = sheet.getViewport({ scale: 1 });
          if (view.width !== 420 || view.height !== 280)
            throw Error("Unexpected dimensions");
          const canvas = document.querySelector("canvas");
          canvas.width = 420;
          canvas.height = 280;
          await sheet.render({ canvas, viewport: view }).promise;
          const title = (await sheet.getTextContent()).items
            .map((i) => i.str)
            .join(" ");
          pages.push({
            title,
            pixel: Array.from(
              canvas.getContext("2d").getImageData(10, 10, 1, 1).data,
            ),
            png: canvas.toDataURL("image/png"),
          });
          sheet.cleanup();
        }
        return pages;
      } finally {
        await job.destroy();
      }
    },
    { data: Array.from(fixture), version },
  );
  await mkdir(output, { recursive: true });
  for (const [i, r] of result.entries()) {
    assert.ok(r.title.includes(["West gate access", "Delivery bays"][i]));
    assert.deepEqual(
      r.pixel,
      [
        [32, 104, 128, 255],
        [166, 83, 41, 255],
      ][i],
    );
    await writeFile(
      join(output, "edge-page-" + (i + 1) + ".png"),
      Buffer.from(r.png.split(",")[1], "base64"),
    );
  }
  assert.deepEqual([...destinations], [origin]);
  console.log(
    "PASS: two distinct private fixture pages rendered with the browser canvas, pinned worker and loopback assets.",
  );
} finally {
  try {
    await browser?.close();
  } finally {
    await new Promise((done) => server.close(done));
  }
}
