import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OSM_DIR = path.resolve(__dirname, '../maps/osm');
const ROUTING_DIR = path.resolve(__dirname, '../maps/routing');

fs.mkdirSync(ROUTING_DIR, { recursive: true });

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Binary CSR format (`ZBJK` magic, version 1):
 * - Header (24 bytes):
 *   0..3:  'ZBJK'
 *   4..7:  uint32 version = 1
 *   8..11: uint32 nodeCount (N)
 *   12..15: uint32 edgeCount (E)
 *   16..19: uint32 namesJsonByteLength (L)
 *   20..23: uint32 reserved
 * - Sections (all 4-byte aligned, little-endian):
 *   - nodeLatE6: Int32Array(N)
 *   - nodeLonE6: Int32Array(N)
 *   - adjHead:   Uint32Array(N + 1)
 *   - edgeTo:    Uint32Array(E)
 *   - edgeDistM: Uint32Array(E)
 *   - edgeMeta:  Uint32Array(E)  [bits 0..7 = speedKmh, bits 8..11 = flags (bit0=veh,bit1=ped,bit2=oneway), bits 12..31 = nameIdx]
 *   - namesJson: UTF-8 JSON array of unique road names
 */
function main() {
  const roadsPath = path.join(OSM_DIR, 'validated-roads.geojson');
  if (!fs.existsSync(roadsPath)) {
    throw new Error('Missing validated-roads.geojson.');
  }

  console.log('[Routing Graph] Loading validated-roads.geojson for complete J&K UT CSR build...');
  const roads = JSON.parse(fs.readFileSync(roadsPath, 'utf-8')) as { features: any[] };

  const coordToId = new Map<string, number>();
  const nodeLats: number[] = [];
  const nodeLons: number[] = [];
  const names: string[] = [''];
  const nameToId = new Map<string, number>([['', 0]]);

  // Collect directed edges per node using compact parallel arrays
  const edgeFromList: number[] = [];
  const edgeToList: number[] = [];
  const edgeDistList: number[] = [];
  const edgeMetaList: number[] = [];

  function getOrCreateNode(lon: number, lat: number): number {
    const latE6 = Math.round(lat * 1e6);
    const lonE6 = Math.round(lon * 1e6);
    const key = `${latE6},${lonE6}`;
    let id = coordToId.get(key);
    if (id === undefined) {
      id = nodeLats.length;
      coordToId.set(key, id);
      nodeLats.push(latE6);
      nodeLons.push(lonE6);
    }
    return id;
  }

  function getNameIdx(name: string | null): number {
    const clean = name ?? '';
    let idx = nameToId.get(clean);
    if (idx === undefined) {
      idx = names.length;
      nameToId.set(clean, idx);
      names.push(clean);
    }
    return idx;
  }

  function packMeta(speedKmh: number, flags: number, nameIdx: number): number {
    const spd = Math.min(255, Math.max(1, Math.round(speedKmh)));
    return ((nameIdx & 0xfffff) << 12) | ((flags & 0xf) << 8) | (spd & 0xff);
  }

  for (const feat of roads.features) {
    const coords = feat.geometry?.coordinates as Array<[number, number]>;
    if (!coords || coords.length < 2) continue;

    const p = feat.properties;
    const vehicle = Boolean(p.vehicle_accessible);
    const pedestrian = Boolean(p.pedestrian_accessible);
    if (!vehicle && !pedestrian) continue;

    const oneWay = Boolean(p.one_way);
    const reverseOnly = p.road_direction === 'reverse';
    const speedKmh = Number(p.max_speed_kmh) || 25;
    const nameIdx = getNameIdx(p.road_name ?? null);
    const flags = (vehicle ? 1 : 0) | (pedestrian ? 2 : 0) | (oneWay ? 4 : 0);

    for (let i = 0; i < coords.length - 1; i++) {
      const [lonA, latA] = coords[i];
      const [lonB, latB] = coords[i + 1];
      const aId = getOrCreateNode(lonA, latA);
      const bId = getOrCreateNode(lonB, latB);
      if (aId === bId) continue;

      const distM = Math.max(1, Math.round(haversineMeters(latA, lonA, latB, lonB)));

      if (!oneWay) {
        edgeFromList.push(aId);
        edgeToList.push(bId);
        edgeDistList.push(distM);
        edgeMetaList.push(packMeta(speedKmh, flags, nameIdx));

        edgeFromList.push(bId);
        edgeToList.push(aId);
        edgeDistList.push(distM);
        edgeMetaList.push(packMeta(speedKmh, flags, nameIdx));
      } else if (reverseOnly) {
        edgeFromList.push(bId);
        edgeToList.push(aId);
        edgeDistList.push(distM);
        edgeMetaList.push(packMeta(speedKmh, flags, nameIdx));
        if (pedestrian) {
          edgeFromList.push(aId);
          edgeToList.push(bId);
          edgeDistList.push(distM);
          edgeMetaList.push(packMeta(5, 2 | 4, nameIdx));
        }
      } else {
        edgeFromList.push(aId);
        edgeToList.push(bId);
        edgeDistList.push(distM);
        edgeMetaList.push(packMeta(speedKmh, flags, nameIdx));
        if (pedestrian) {
          edgeFromList.push(bId);
          edgeToList.push(aId);
          edgeDistList.push(distM);
          edgeMetaList.push(packMeta(5, 2 | 4, nameIdx));
        }
      }
    }
  }

  const N = nodeLats.length;
  const E = edgeFromList.length;

  // Build CSR (Compressed Sparse Row) arrays
  const degrees = new Uint32Array(N);
  for (let i = 0; i < E; i++) degrees[edgeFromList[i]]++;

  const adjHead = new Uint32Array(N + 1);
  for (let i = 0; i < N; i++) adjHead[i + 1] = adjHead[i] + degrees[i];

  const writePos = new Uint32Array(adjHead);
  const edgeTo = new Uint32Array(E);
  const edgeDistM = new Uint32Array(E);
  const edgeMeta = new Uint32Array(E);

  for (let i = 0; i < E; i++) {
    const pos = writePos[edgeFromList[i]]++;
    edgeTo[pos] = edgeToList[i];
    edgeDistM[pos] = edgeDistList[i];
    edgeMeta[pos] = edgeMetaList[i];
  }

  const nodeLatE6 = Int32Array.from(nodeLats);
  const nodeLonE6 = Int32Array.from(nodeLons);
  const namesBuf = Buffer.from(JSON.stringify(names), 'utf-8');

  const headerSize = 24;
  const totalBytes =
    headerSize +
    nodeLatE6.byteLength +
    nodeLonE6.byteLength +
    adjHead.byteLength +
    edgeTo.byteLength +
    edgeDistM.byteLength +
    edgeMeta.byteLength +
    namesBuf.byteLength;

  const outBuf = Buffer.allocUnsafe(totalBytes);
  outBuf.write('ZBJK', 0, 'ascii');
  outBuf.writeUInt32LE(1, 4);
  outBuf.writeUInt32LE(N, 8);
  outBuf.writeUInt32LE(E, 12);
  outBuf.writeUInt32LE(namesBuf.byteLength, 16);
  outBuf.writeUInt32LE(0, 20);

  let offset = headerSize;
  const copyTyped = (arr: ArrayBufferView) => {
    Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).copy(outBuf, offset);
    offset += arr.byteLength;
  };

  copyTyped(nodeLatE6);
  copyTyped(nodeLonE6);
  copyTyped(adjHead);
  copyTyped(edgeTo);
  copyTyped(edgeDistM);
  copyTyped(edgeMeta);
  namesBuf.copy(outBuf, offset);

  const gzBuf = zlib.gzipSync(outBuf, { level: 6 });
  const gzPath = path.join(ROUTING_DIR, 'jk-routing-graph.bin.gz');
  fs.writeFileSync(gzPath, gzBuf);

  // Connected components analysis using CSR
  const visited = new Uint8Array(N);
  let componentCount = 0;
  let largestComponent = 0;
  for (let i = 0; i < N; i++) {
    if (visited[i] || adjHead[i] === adjHead[i + 1]) continue;
    componentCount++;
    let size = 0;
    const stack = [i];
    visited[i] = 1;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      size++;
      const start = adjHead[cur];
      const end = adjHead[cur + 1];
      for (let eIdx = start; eIdx < end; eIdx++) {
        const nb = edgeTo[eIdx];
        if (!visited[nb]) {
          visited[nb] = 1;
          stack.push(nb);
        }
      }
    }
    if (size > largestComponent) largestComponent = size;
  }

  const qualityPath = path.join(OSM_DIR, 'map-quality-report.json');
  if (fs.existsSync(qualityPath)) {
    const qr = JSON.parse(fs.readFileSync(qualityPath, 'utf-8'));
    qr.routing_graph_connectivity = {
      total_nodes: N,
      total_directed_edges: E,
      connected_components: componentCount,
      largest_component_nodes: largestComponent,
      largest_component_pct: Number(((largestComponent / Math.max(1, N)) * 100).toFixed(1)),
    };
    fs.writeFileSync(qualityPath, JSON.stringify(qr, null, 2));
  }

  console.log(
    `[Routing Graph] Built binary CSR jk-routing-graph.bin.gz: nodes=${N}, edges=${E}, raw=${(totalBytes / (1024 * 1024)).toFixed(2)} MB, gzip=${(gzBuf.length / (1024 * 1024)).toFixed(2)} MB, components=${componentCount}`
  );
}

main();
