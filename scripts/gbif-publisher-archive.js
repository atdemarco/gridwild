// Read only selected entries of a large, immutable remote ZIP64 archive.
const https = require("node:https");
const zlib = require("node:zlib");
const { promisify } = require("node:util");
const inflate = promisify(zlib.inflateRaw);

function request(url, headers = {}, method = "GET") {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, headers }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode)) {
        res.resume();
        resolve(request(new URL(res.headers.location, url), headers, method));
      } else resolve(res);
    });
    req.setTimeout(120000, () => req.destroy(new Error("Archive request timed out")));
    req.on("error", reject);
    req.end();
  });
}

async function range(source, start, end) {
  const res = await request(source.url, {
    Range: `bytes=${start}-${end}`,
    "If-Match": source.etag,
    "Accept-Encoding": "identity"
  });
  if (
    res.statusCode !== 206 ||
    res.headers.etag !== source.etag ||
    res.headers["content-range"] !== `bytes ${start}-${end}/${source.bytes}`
  ) {
    res.destroy();
    const error = new Error(`Source changed or range rejected (${res.statusCode})`);
    error.httpStatus = res.statusCode;
    throw error;
  }
  return res;
}

async function bytes(source, start, end) {
  const chunks = [];
  for await (const chunk of await range(source, start, end)) chunks.push(chunk);
  const result = Buffer.concat(chunks);
  if (result.length !== end - start + 1) throw new Error("Truncated archive range");
  return result;
}

function centralEntries(buffer) {
  const entries = [];
  let p = 0;
  while (p < buffer.length) {
    if (buffer.readUInt32LE(p) !== 0x02014b50) throw new Error("Invalid ZIP directory");
    const nameLength = buffer.readUInt16LE(p + 28),
      extraLength = buffer.readUInt16LE(p + 30);
    const entry = {
      name: buffer.toString("utf8", p + 46, p + 46 + nameLength),
      flags: buffer.readUInt16LE(p + 8),
      method: buffer.readUInt16LE(p + 10),
      crc32: buffer.readUInt32LE(p + 16),
      compressed_bytes: buffer.readUInt32LE(p + 20),
      bytes: buffer.readUInt32LE(p + 24),
      offset: buffer.readUInt32LE(p + 42)
    };
    let x = p + 46 + nameLength;
    const extraEnd = x + extraLength;
    while (x < extraEnd) {
      const tag = buffer.readUInt16LE(x),
        size = buffer.readUInt16LE(x + 2);
      if (tag === 1) {
        let q = x + 4;
        for (const key of ["bytes", "compressed_bytes", "offset"]) {
          if (entry[key] === 0xffffffff) {
            entry[key] = Number(buffer.readBigUInt64LE(q));
            q += 8;
          }
        }
      }
      x += 4 + size;
    }
    if (![entry.bytes, entry.compressed_bytes, entry.offset].every(Number.isSafeInteger))
      throw new Error("Unsafe ZIP64 sizes");
    entries.push(entry);
    p += 46 + nameLength + extraLength + buffer.readUInt16LE(p + 32);
  }
  return entries;
}

async function locate(source, entry) {
  const header = await bytes(source, entry.offset, entry.offset + 29);
  if (header.readUInt32LE(0) !== 0x04034b50 || entry.flags & 1 || ![0, 8].includes(entry.method))
    throw new Error("Unsupported ZIP entry");
  const start = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  return { ...entry, start, end: start + entry.compressed_bytes - 1 };
}

async function inspect(url) {
  const head = await request(url, { "Accept-Encoding": "identity" }, "HEAD");
  if (head.statusCode !== 200 || !head.headers.etag) throw new Error("Cannot identify archive");
  const source = {
    url: String(url),
    etag: head.headers.etag,
    bytes: Number(head.headers["content-length"]),
    last_modified: head.headers["last-modified"],
    inspected_at: new Date().toISOString()
  };
  head.resume();
  const start = Math.max(0, source.bytes - 65577),
    tail = await bytes(source, start, source.bytes - 1);
  let eocd = -1;
  for (let p = tail.length - 22; p >= 0; p--) {
    if (tail.readUInt32LE(p) === 0x06054b50 && p + 22 + tail.readUInt16LE(p + 20) === tail.length) {
      eocd = p;
      break;
    }
  }
  if (eocd < 0) throw new Error("ZIP directory not found");
  let size = tail.readUInt32LE(eocd + 12),
    offset = tail.readUInt32LE(eocd + 16);
  if (size === 0xffffffff || offset === 0xffffffff) {
    const locator = eocd - 20;
    if (tail.readUInt32LE(locator) !== 0x07064b50) throw new Error("ZIP64 locator absent");
    const zip64Offset = Number(tail.readBigUInt64LE(locator + 8));
    const record = await bytes(source, zip64Offset, zip64Offset + 55);
    if (record.readUInt32LE(0) !== 0x06064b50) throw new Error("Invalid ZIP64 record");
    size = Number(record.readBigUInt64LE(40));
    offset = Number(record.readBigUInt64LE(48));
  }
  if (size > 1024 * 1024 || offset + size > source.bytes)
    throw new Error("Unexpected ZIP directory size");
  source.entries = centralEntries(await bytes(source, offset, offset + size - 1));
  for (const entry of source.entries) Object.assign(entry, await locate(source, entry));
  return source;
}

async function smallEntry(source, name) {
  const entry = source.entries.find((e) => e.name === name);
  if (!entry || entry.bytes > 4 * 1024 * 1024) throw new Error(`Missing or oversized ${name}`);
  const compressed = await bytes(source, entry.start, entry.end);
  const data = entry.method === 8 ? await inflate(compressed) : compressed;
  if (data.length !== entry.bytes || zlib.crc32(data) !== entry.crc32)
    throw new Error(`${name} integrity error`);
  return data;
}

module.exports = { inspect, range, bytes, smallEntry, centralEntries };
