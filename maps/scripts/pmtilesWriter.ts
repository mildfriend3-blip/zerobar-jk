import fs from 'node:fs';
import zlib from 'node:zlib';

/**
 * Pure TypeScript spec-compliant PMTiles v3 writer with automatic Root + Leaf
 * directory splitting so Header + Root Directory always fit inside the
 * PMTiles 16,384-byte initial header fetch window.
 */

const HEADER_SIZE = 127;
const MAX_HEADER_PLUS_ROOT = 16384;

export interface TileEntryInput {
  z: number;
  x: number;
  y: number;
  data: Buffer; // Gzipped MVT bytes
}

interface DirEntry {
  tileId: bigint;
  offset: number;
  length: number;
  runLength: number;
}

function rotate(n: bigint, x: bigint, y: bigint, rx: bigint, ry: bigint): [bigint, bigint] {
  if (ry === 0n) {
    if (rx === 1n) {
      x = n - 1n - x;
      y = n - 1n - y;
    }
    return [y, x];
  }
  return [x, y];
}

export function zxyToTileId(z: number, x: number, y: number): bigint {
  if (z === 0) return 0n;
  let acc = 0n;
  for (let i = 0; i < z; i++) {
    acc += 1n << BigInt(2 * i);
  }
  const n = 1n << BigInt(z);
  let px = BigInt(x);
  let py = BigInt(y);
  let d = 0n;
  for (let s = n >> 1n; s > 0n; s >>= 1n) {
    const rx = (px & s) > 0n ? 1n : 0n;
    const ry = (py & s) > 0n ? 1n : 0n;
    d += s * s * ((3n * rx) ^ ry);
    [px, py] = rotate(s, px, py, rx, ry);
  }
  return acc + d;
}

function writeVarint(out: number[], value: number | bigint) {
  let v = typeof value === 'bigint' ? value : BigInt(value);
  while (v >= 0x80n) {
    out.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  out.push(Number(v));
}

function serializeDirectory(entries: DirEntry[], explicitOffsets = false): Buffer {
  const bytes: number[] = [];
  writeVarint(bytes, entries.length);

  let lastId = 0n;
  for (const e of entries) {
    writeVarint(bytes, e.tileId - lastId);
    lastId = e.tileId;
  }
  for (const e of entries) {
    writeVarint(bytes, e.runLength);
  }
  for (const e of entries) {
    writeVarint(bytes, e.length);
  }
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!explicitOffsets && i > 0 && e.offset === entries[i - 1].offset + entries[i - 1].length) {
      writeVarint(bytes, 0);
    } else {
      writeVarint(bytes, e.offset + 1);
    }
  }
  return zlib.gzipSync(Buffer.from(bytes));
}

export function writePmTilesV3(
  outPath: string,
  tiles: TileEntryInput[],
  meta: {
    name: string;
    attribution: string;
    bounds: [number, number, number, number]; // [w, s, e, n]
    center: [number, number, number]; // [lon, lat, zoom]
    minZoom: number;
    maxZoom: number;
    vectorLayers: Array<{ id: string; description?: string; minzoom: number; maxzoom: number }>;
  }
): { sizeBytes: number; tileCount: number } {
  const sorted = tiles
    .map((t) => ({ ...t, tileId: zxyToTileId(t.z, t.x, t.y) }))
    .sort((a, b) => (a.tileId < b.tileId ? -1 : a.tileId > b.tileId ? 1 : 0));

  const dirEntries: DirEntry[] = [];
  const dataChunks: Buffer[] = [];
  let dataOffset = 0;

  for (const t of sorted) {
    dirEntries.push({
      tileId: t.tileId,
      offset: dataOffset,
      length: t.data.length,
      runLength: 1,
    });
    dataChunks.push(t.data);
    dataOffset += t.data.length;
  }

  let rootDirBuf = serializeDirectory(dirEntries);
  let leafDirsBuf: Buffer = Buffer.alloc(0);

  // PMTiles v3 requires Header (127 bytes) + Root Directory to fit within initial 16,384 bytes
  if (HEADER_SIZE + rootDirBuf.length > MAX_HEADER_PLUS_ROOT) {
    const leafSize = 1500;
    const rootEntries: DirEntry[] = [];
    const leafChunks: Buffer[] = [];
    let leafOffset = 0;

    for (let i = 0; i < dirEntries.length; i += leafSize) {
      const slice = dirEntries.slice(i, i + leafSize);
      const leafBuf = serializeDirectory(slice);
      rootEntries.push({
        tileId: slice[0].tileId,
        offset: leafOffset,
        length: leafBuf.length,
        runLength: 0, // Leaf directory pointer
      });
      leafChunks.push(leafBuf);
      leafOffset += leafBuf.length;
    }

    rootDirBuf = serializeDirectory(rootEntries, true);
    leafDirsBuf = Buffer.concat(leafChunks);
  }

  const metadataJson = JSON.stringify({
    name: meta.name,
    format: 'pbf',
    attribution: meta.attribution,
    vector_layers: meta.vectorLayers,
  });
  const metadataBuf = zlib.gzipSync(Buffer.from(metadataJson, 'utf-8'));

  const rootDirOffset = HEADER_SIZE;
  const rootDirLength = rootDirBuf.length;
  const metadataOffset = rootDirOffset + rootDirLength;
  const metadataLength = metadataBuf.length;
  const leafDirsOffset = metadataOffset + metadataLength;
  const leafDirsLength = leafDirsBuf.length;
  const tileDataOffset = leafDirsOffset + leafDirsLength;
  const tileDataLength = dataOffset;

  const header = Buffer.alloc(HEADER_SIZE);
  header.write('PMTiles', 0, 'ascii');
  header.writeUInt8(3, 7); // Version 3
  header.writeBigUInt64LE(BigInt(rootDirOffset), 8);
  header.writeBigUInt64LE(BigInt(rootDirLength), 16);
  header.writeBigUInt64LE(BigInt(metadataOffset), 24);
  header.writeBigUInt64LE(BigInt(metadataLength), 32);
  header.writeBigUInt64LE(BigInt(leafDirsOffset), 40);
  header.writeBigUInt64LE(BigInt(leafDirsLength), 48);
  header.writeBigUInt64LE(BigInt(tileDataOffset), 56);
  header.writeBigUInt64LE(BigInt(tileDataLength), 64);
  header.writeBigUInt64LE(BigInt(sorted.length), 72); // NumAddressedTiles
  header.writeBigUInt64LE(BigInt(dirEntries.length), 80); // NumTileEntries
  header.writeBigUInt64LE(BigInt(sorted.length), 88); // NumTileContents
  header.writeUInt8(1, 96); // Clustered = true (sorted by tileId, offsets monotonic)
  header.writeUInt8(2, 97); // InternalCompression = Gzip
  header.writeUInt8(2, 98); // TileCompression = Gzip
  header.writeUInt8(1, 99); // TileType = MVT (1)
  header.writeUInt8(meta.minZoom, 100);
  header.writeUInt8(meta.maxZoom, 101);
  header.writeInt32LE(Math.round(meta.bounds[0] * 1e7), 102);
  header.writeInt32LE(Math.round(meta.bounds[1] * 1e7), 106);
  header.writeInt32LE(Math.round(meta.bounds[2] * 1e7), 110);
  header.writeInt32LE(Math.round(meta.bounds[3] * 1e7), 114);
  header.writeUInt8(meta.center[2], 118);
  header.writeInt32LE(Math.round(meta.center[0] * 1e7), 119);
  header.writeInt32LE(Math.round(meta.center[1] * 1e7), 123);

  const parts = [header, rootDirBuf, metadataBuf];
  if (leafDirsBuf.length > 0) parts.push(leafDirsBuf);
  parts.push(...dataChunks);

  const fullBuffer = Buffer.concat(parts);
  fs.writeFileSync(outPath, fullBuffer);

  return { sizeBytes: fullBuffer.length, tileCount: sorted.length };
}
