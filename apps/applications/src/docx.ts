/** Reads the XML parts of a .docx (a zip file), enough to find the links in it. */
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";

/** Text of every entry whose name passes `want`. Entries that can't be read are skipped. */
export function zipTexts(path: string, want: (name: string) => boolean): { name: string; text: string }[] {
  const data = readFileSync(path);
  // End of central directory: signature 0x06054b50, within the last 64 KiB + 22 bytes.
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65_557); i--) {
    if (data.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return [];
  const count = data.readUInt16LE(eocd + 10);
  let at = data.readUInt32LE(eocd + 16);
  const out: { name: string; text: string }[] = [];
  for (let n = 0; n < count && at + 46 <= data.length; n++) {
    if (data.readUInt32LE(at) !== 0x02014b50) break;
    const method = data.readUInt16LE(at + 10);
    const size = data.readUInt32LE(at + 20);
    const nameLength = data.readUInt16LE(at + 28);
    const extraLength = data.readUInt16LE(at + 30);
    const commentLength = data.readUInt16LE(at + 32);
    const local = data.readUInt32LE(at + 42);
    const name = data.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    at += 46 + nameLength + extraLength + commentLength;
    if (!want(name) || local + 30 > data.length || data.readUInt32LE(local) !== 0x04034b50) continue;
    const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
    const raw = data.subarray(start, start + size);
    try {
      const bytes = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : undefined;
      if (bytes) out.push({ name, text: bytes.toString("utf8") });
    } catch {
      // A damaged entry: skip it, as a reader that ignores errors would.
    }
  }
  return out;
}
