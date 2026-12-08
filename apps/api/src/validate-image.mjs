import { parentPort, workerData } from "node:worker_threads";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
try {
  const bytes = Buffer.from(workerData);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const { width, height } = jpeg.decode(bytes, {
      maxResolutionInMP: 20,
      maxMemoryUsageInMB: 192,
      tolerantDecoding: false,
      useTArray: true,
    });
    parentPort.postMessage({ format: "jpeg", width, height });
  } else {
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (
      bytes.length < 33 ||
      !bytes.subarray(0, 8).equals(signature) ||
      bytes.toString("ascii", 12, 16) !== "IHDR"
    )
      throw Error();
    const width = bytes.readUInt32BE(16),
      height = bytes.readUInt32BE(20);
    if (!width || !height || width * height > 20000000 || bytes[28] !== 0)
      throw Error();
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const size = bytes.readUInt32BE(offset),
        kind = bytes.toString("ascii", offset + 4, offset + 8);
      if (kind === "acTL" || offset + 12 + size > bytes.length) throw Error();
      offset += size + 12;
    }
    PNG.sync.read(bytes, { checkCRC: true });
    parentPort.postMessage({ format: "png", width, height });
  }
} catch {
  parentPort.postMessage(null);
}
