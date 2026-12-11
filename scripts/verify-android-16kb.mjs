import { readFileSync } from "node:fs";
import { crc32, inflateRawSync } from "node:zlib";

// APK signing blocks and ZIP data descriptors make scanning local headers
// unreliable. The central directory supplies final sizes and header offsets.
function centralDirectory(zip) {
  for (
    let end = zip.length - 22;
    end >= Math.max(0, zip.length - 65557);
    end--
  ) {
    if (
      zip.readUInt32LE(end) !== 0x06054b50 ||
      end + 22 + zip.readUInt16LE(end + 20) !== zip.length
    )
      continue;
    const count = zip.readUInt16LE(end + 10);
    const start = zip.readUInt32LE(end + 16);
    if (
      zip.readUInt32LE(end + 4) ||
      zip.readUInt16LE(end + 8) !== count ||
      start + zip.readUInt32LE(end + 12) !== end
    )
      throw Error("Unsupported or corrupt ZIP directory");
    return { start, end, count };
  }
  throw Error("Missing ZIP directory");
}

function loadAlignments(elf, abi) {
  if (
    elf.length < 64 ||
    elf.readUInt32BE(0) !== 0x7f454c46 ||
    elf[4] !== 2 ||
    elf[5] !== 1 ||
    elf.readUInt16LE(18) !== (abi === "arm64-v8a" ? 183 : 62)
  )
    throw Error("Expected a little-endian ELF64 library for " + abi);
  const offset = Number(elf.readBigUInt64LE(32)),
    size = elf.readUInt16LE(54),
    count = elf.readUInt16LE(56);
  if (offset < 64 || size < 56 || offset + size * count > elf.length)
    throw Error("Invalid ELF program header table");
  const alignments = [];
  for (let i = 0; i < count; i++) {
    const header = offset + i * size;
    if (elf.readUInt32LE(header) === 1)
      alignments.push(elf.readBigUInt64LE(header + 48));
  }
  if (!alignments.length) throw Error("Missing PT_LOAD");
  return alignments;
}

function library(zip, central, name) {
  const offset = zip.readUInt32LE(central + 42);
  const method = zip.readUInt16LE(central + 10);
  if (
    zip.readUInt32LE(offset) !== 0x04034b50 ||
    method !== zip.readUInt16LE(offset + 8) ||
    zip.readUInt16LE(central + 8) & 1
  )
    throw Error("Invalid or encrypted local entry");
  const nameEnd = offset + 30 + zip.readUInt16LE(offset + 26);
  if (zip.toString("utf8", offset + 30, nameEnd) !== name)
    throw Error("Local entry name mismatch");
  const start = nameEnd + zip.readUInt16LE(offset + 28);
  const end = start + zip.readUInt32LE(central + 20);
  const size = zip.readUInt32LE(central + 24);
  if (end > zip.length || !size) throw Error("Invalid entry size");
  const data = zip.subarray(start, end);
  if (method !== 0 && method !== 8)
    throw Error("Unsupported ZIP compression " + method);
  const elf =
    method === 0 ? data : inflateRawSync(data, { maxOutputLength: size });
  if (elf.length !== size || crc32(elf) !== zip.readUInt32LE(central + 16))
    throw Error("ZIP integrity check failed");
  return elf;
}

try {
  const file = process.argv[2];
  if (process.argv.length !== 3 || !/\.(apk|aab)$/i.test(file))
    throw Error(
      "Usage: node scripts/verify-android-16kb.mjs <artifact.apk|artifact.aab>",
    );
  const zip = readFileSync(file);
  const { start, end, count } = centralDirectory(zip);
  let central = start,
    checked = 0;
  for (let i = 0; i < count; i++) {
    if (central + 46 > end || zip.readUInt32LE(central) !== 0x02014b50)
      throw Error("Invalid central directory entry");
    const nameEnd = central + 46 + zip.readUInt16LE(central + 28);
    const name = zip.toString("utf8", central + 46, nameEnd);
    const match = /^(?:[^/]+\/)?lib\/(arm64-v8a|x86_64)\/[^/]+\.so$/.exec(name);
    if (match) {
      checked++;
      try {
        const aligns = loadAlignments(library(zip, central, name), match[1]);
        const pass = aligns.every((n) => n >= 16384n && (n & (n - 1n)) === 0n);
        console.log(
          `${pass ? "PASS" : "FAIL"} ${name} PT_LOAD p_align: ${aligns.join(", ")}`,
        );
        if (!pass) process.exitCode = 1;
      } catch (error) {
        console.error("FAIL", name, error.message);
        process.exitCode = 1;
      }
    }
    central =
      nameEnd + zip.readUInt16LE(central + 30) + zip.readUInt16LE(central + 32);
  }
  if (central !== end) throw Error("Central directory size mismatch");
  if (!checked) throw Error("No arm64-v8a or x86_64 shared libraries found");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
