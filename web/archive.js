// Stored ZIP writer and bounded reader for the browser preview.
const Archive = (() => {
  const encode = (value) => new TextEncoder().encode(value);
  const decode = (value) =>
    new TextDecoder("utf-8", { fatal: true }).decode(value);
  const table = Array.from({ length: 256 }, (_, i) => {
    for (let k = 0; k < 8; k++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
    return i;
  });
  function crc(bytes) {
    let c = 0xffffffff;
    for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  const hash = async (bytes) =>
    Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (v) => v.toString(16).padStart(2, "0"),
    ).join("");
  function check(ok, msg = "This archive is incomplete or unsupported.") {
    if (!ok) throw Error(msg);
  }
  function pack(doc, files, manifest = "document.json") {
    const body = [],
      directory = [];
    let offset = 0,
      size = 0;
    for (const [name, bytes] of [
      [manifest, encode(JSON.stringify(doc))],
      ...files,
    ]) {
      const label = encode(name),
        header = new Uint8Array(30),
        index = new Uint8Array(46);
      const h = new DataView(header.buffer),
        d = new DataView(index.buffer);
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 2048, true);
      h.setUint16(12, 33, true);
      h.setUint32(14, crc(bytes), true);
      h.setUint32(18, bytes.length, true);
      h.setUint32(22, bytes.length, true);
      h.setUint16(26, label.length, true);
      d.setUint32(0, 0x02014b50, true);
      d.setUint16(4, 20, true);
      index.set(header.slice(4), 6);
      d.setUint32(42, offset, true);
      body.push(header, label, bytes);
      directory.push(index, label);
      offset += 30 + bytes.length + label.length;
      size += 46 + label.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, directory.length / 2, true);
    end.setUint16(10, directory.length / 2, true);
    end.setUint32(12, size, true);
    end.setUint32(16, offset, true);
    return new Blob([...body, ...directory, end], { type: "application/zip" });
  }
  async function read(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const u16 = (i) => v.getUint16(i, true),
      u32 = (i) => v.getUint32(i, true);
    let end = bytes.length - 22;
    while (end >= 0 && end >= bytes.length - 65557 && u32(end) !== 0x06054b50)
      end--;
    check(
      end >= 0 &&
        u32(end) === 0x06054b50 &&
        end + 22 + u16(end + 20) === bytes.length,
    );
    const count = u16(end + 10),
      files = new Map(),
      seen = new Set();
    check(count <= 10000);
    let pos = u32(end + 16),
      total = 0;
    for (let i = 0; i < count; i++) {
      check(u32(pos) === 0x02014b50);
      const method = u16(pos + 10),
        compressed = u32(pos + 20),
        length = u32(pos + 24);
      const start = u32(pos + 42),
        name = decode(bytes.subarray(pos + 46, pos + 46 + u16(pos + 28)));
      const key = name.toLowerCase();
      check(
        !seen.has(key) &&
          !/[\\:\0]/.test(name) &&
          !name
            .replace(/\/$/, "")
            .split("/")
            .some((p) => !p || p === "." || p === ".."),
      );
      seen.add(key);
      check(
        !(u16(pos + 8) & 1) &&
          [0, 8].includes(method) &&
          u32(start) === 0x04034b50,
      );
      check(
        !key.endsWith("vbaproject.bin"),
        "Macro documents cannot be imported.",
      );
      total += length;
      check(
        total <= 128000000 && length <= 25000000,
        "This file exceeds the browser import limits.",
      );
      const at = start + 30 + u16(start + 26) + u16(start + 28);
      check(at + compressed <= bytes.length);
      let raw = bytes.subarray(at, at + compressed);
      if (method === 8) {
        const stream = new Blob([raw])
          .stream()
          .pipeThrough(new DecompressionStream("deflate-raw"));
        const reader = stream.getReader();
        raw = new Uint8Array(length);
        let n = 0;
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (n + value.length > length) {
            await reader.cancel();
            throw Error("Unexpected archive size.");
          }
          raw.set(value, n);
          n += value.length;
        }
        check(n === length);
      }
      check(raw.length === length && crc(raw) === u32(pos + 16));
      if (!name.endsWith("/")) files.set(name, raw);
      pos += 46 + u16(pos + 28) + u16(pos + 30) + u16(pos + 32);
    }
    return files;
  }
  return { read, pack, hash, check, encode, decode };
})();
