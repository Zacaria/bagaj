export const MAX_FILES = 5000;
export const tooLarge = (limit: number) =>
  `Larger than ${limit < 1048576 ? `${limit / 1024} KB` : `${limit / 1048576} MB`}.`;
export type ZipEntry = {
  path: string;
  size: number;
  /** A symbolic link: its content is the path of another file. */
  link: boolean;
  read(limit: number): Promise<Uint8Array>;
};
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function ignored(path: string) {
  const parts = path.toLowerCase().replace(/\\/g, "/").split("/");
  return parts.some(
    (part) =>
      part === "__macosx" || part === ".git" || part === "node_modules" || part === ".ds_store",
  );
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (0xedb88320 & -(n & 1));
  return n >>> 0;
});
export function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

export async function readCapped(stream: ReadableStream<Uint8Array>, limit: number) {
  const reader = stream.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        throw new Error(tooLarge(limit));
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

type NewEntry = { path: string; bytes: Uint8Array };
/** Written file after file: an account's files do not fit in a Worker's memory. */
async function* writeZip(files: AsyncIterable<NewEntry> | Iterable<NewEntry>) {
  // shortcut: no ZIP64, so 65,535 files and 4 GB at most; only an unlimited account can pass that.
  const central: Uint8Array[] = [];
  let offset = 0;
  for await (const { path, bytes } of files) {
    const name = encoder.encode(path),
      crc = crc32(bytes);
    const local = new Uint8Array(30 + name.length),
      l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, 0x800, true);
    l.setUint16(12, 0x21, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, bytes.length, true);
    l.setUint32(22, bytes.length, true);
    l.setUint16(26, name.length, true);
    local.set(name, 30);
    const dir = new Uint8Array(46 + name.length),
      d = new DataView(dir.buffer);
    d.setUint32(0, 0x02014b50, true);
    d.setUint16(4, (3 << 8) | 20, true);
    d.setUint16(6, 20, true);
    d.setUint16(8, 0x800, true);
    d.setUint16(14, 0x21, true);
    d.setUint32(16, crc, true);
    d.setUint32(20, bytes.length, true);
    d.setUint32(24, bytes.length, true);
    d.setUint16(28, name.length, true);
    // Unix permissions: a file that starts with "#!" is meant to be run.
    d.setUint16(40, bytes[0] === 0x23 && bytes[1] === 0x21 ? 0o100755 : 0o100644, true);
    d.setUint32(42, offset, true);
    dir.set(name, 46);
    central.push(dir);
    offset += local.length + bytes.length;
    yield local;
    if (bytes.length) yield bytes;
  }
  const centralSize = central.reduce((n, p) => n + p.length, 0),
    end = new Uint8Array(22),
    e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, central.length, true);
  e.setUint16(10, central.length, true);
  e.setUint32(12, centralSize, true);
  e.setUint32(16, offset, true);
  yield* central;
  yield end;
}
export function zipStream(files: AsyncIterable<NewEntry> | Iterable<NewEntry>) {
  const chunks = writeZip(files);
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() {
      await chunks.return();
    },
  });
}

export function readZip(
  bytes: Uint8Array,
  inflate?: (data: Uint8Array, limit: number) => Uint8Array,
): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fail = (): never => {
    throw new Error("This ZIP is invalid or truncated. Nothing was read.");
  };
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (
      view.getUint32(i, true) === 0x06054b50 &&
      i + 22 + view.getUint16(i + 20, true) === bytes.length
    ) {
      end = i;
      break;
    }
  }
  if (end < 0) return fail();
  const count = view.getUint16(end + 10, true),
    size = view.getUint32(end + 12, true),
    start = view.getUint32(end + 16, true);
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff)
    throw new Error("ZIP64 archives are not supported.");
  if (
    view.getUint16(end + 4, true) ||
    view.getUint16(end + 6, true) ||
    view.getUint16(end + 8, true) !== count ||
    start + size !== end
  )
    return fail();
  const entries: ZipEntry[] = [];
  let pos = start;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || view.getUint32(pos, true) !== 0x02014b50) return fail();
    const flags = view.getUint16(pos + 8, true),
      method = view.getUint16(pos + 10, true),
      crc = view.getUint32(pos + 16, true);
    const compressed = view.getUint32(pos + 20, true),
      uncompressed = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true),
      extraLen = view.getUint16(pos + 30, true),
      commentLen = view.getUint16(pos + 32, true),
      local = view.getUint32(pos + 42, true);
    if (
      compressed === 0xffffffff ||
      uncompressed === 0xffffffff ||
      local === 0xffffffff ||
      view.getUint16(pos + 34, true) === 0xffff
    )
      throw new Error("ZIP64 archives are not supported.");
    if (
      pos + 46 + nameLen + extraLen + commentLen > end ||
      local + 30 > start ||
      view.getUint32(local, true) !== 0x04034b50
    )
      return fail();
    // Not fatal: old Windows tools write accented names in another encoding.
    const path = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen)).replace(/\\/g, "/");
    if (
      /^(?:\/|[A-Za-z]:)/.test(path) ||
      path.split("/").includes("..") ||
      // biome-ignore lint/suspicious/noControlCharactersInRegex: ZIP paths must not contain control characters.
      /[\x00-\x1f\x7f]/.test(path)
    )
      throw new Error(
        `This ZIP contains an unsafe path (${JSON.stringify(path)}). Nothing was read.`,
      );
    const dataStart =
      local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (dataStart + compressed > start) return fail();
    const entry = pos;
    pos += 46 + nameLen + extraLen + commentLen;
    if (ignored(path) || path.endsWith("/")) continue;
    if (entries.length >= MAX_FILES) throw new Error("This ZIP contains more than 5,000 files.");
    entries.push({
      path,
      size: uncompressed,
      link:
        view.getUint8(entry + 5) === 3 && (view.getUint16(entry + 40, true) & 0xf000) === 0xa000,
      async read(limit) {
        if (flags & 1) throw new Error("This ZIP entry is encrypted and cannot be read.");
        if (method !== 0 && method !== 8)
          throw new Error("This ZIP entry uses an unsupported compression method.");
        // Deflate adds a few bytes per block to what it cannot compress (about 0.03 % with Python's zipfile):
        // more input than this cannot fit the limit.
        if (compressed > limit + (limit >> 8) + 1024) throw new Error(tooLarge(limit));
        if (method && inflate) {
          const result = inflate(bytes.subarray(dataStart, dataStart + compressed), limit);
          if (result.length > limit) throw new Error(tooLarge(limit));
          if (crc32(result) !== crc || result.length !== uncompressed)
            throw new Error("This ZIP entry is corrupted.");
          return result;
        }
        const stored = new Blob([bytes.slice(dataStart, dataStart + compressed)]).stream();
        const result = await readCapped(
          method ? stored.pipeThrough(new DecompressionStream("deflate-raw")) : stored,
          limit,
        );
        if (crc32(result) !== crc || result.length !== uncompressed)
          throw new Error("This ZIP entry is corrupted.");
        return result;
      },
    });
  }
  if (pos !== end) return fail();
  return entries;
}
