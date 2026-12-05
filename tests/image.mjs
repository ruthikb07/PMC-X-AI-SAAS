import jpeg from "jpeg-js";
import { PNG } from "pngjs";
export function imageFixture(format = "jpeg", channel = 128) {
  const image = {
    width: 16,
    height: 16,
    data: Buffer.alloc(16 * 16 * 4, channel),
  };
  return Buffer.from(
    format === "png" ? PNG.sync.write(image) : jpeg.encode(image, 80).data,
  ).toString("base64");
}
