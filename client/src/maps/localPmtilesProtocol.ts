import maplibregl from 'maplibre-gl';
import { PMTiles, Protocol, type RangeResponse, type Source } from 'pmtiles';
import { db } from '../database/offlineDb';
import { hasOfflineBinary, readOfflineBinaryBytes } from '../offline/opfsStorage';
import type { OfflineRegion } from '../types';
import { hasSameOriginBackend, mapApiAssetToMirrorUrl } from '../utils/offlineCdn';

/**
 * Custom PMTiles Source backed by OPFS (or IndexedDB fallback) for zero-network offline map rendering.
 */
class LocalArchiveSource implements Source {
  private protocolKey: string;
  private storageKey: string;

  constructor(protocolKey: string, storageKey: string) {
    this.protocolKey = protocolKey;
    this.storageKey = storageKey;
  }

  getKey(): string {
    return this.protocolKey;
  }

  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const buf = await readOfflineBinaryBytes(this.storageKey, offset, length);
    if (!buf) {
      throw new Error(`Offline PMTiles archive "${this.storageKey}" not found in local storage.`);
    }
    return { data: buf };
  }
}

/**
 * Lightweight in-memory PMTiles Source for the bundled 1.37 MB z5-9 J&K overview archive,
 * avoiding HTTP 206 dependencies across Workbox / Vite preview responses.
 */
class MemoryArchiveSource implements Source {
  private key: string;
  private buffer: ArrayBuffer;

  constructor(key: string, buffer: ArrayBuffer) {
    this.key = key;
    this.buffer = buffer;
  }

  getKey(): string {
    return this.key;
  }

  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const end = Math.min(this.buffer.byteLength, offset + length);
    return { data: this.buffer.slice(offset, end) };
  }
}

let registered = false;
let protocolInstance: Protocol | null = null;
const addedArchives = new Set<string>();

// Composite resolver caches
const localArchiveCache = new Map<string, PMTiles | null>();
const localPendingPromises = new Map<string, Promise<PMTiles | null>>();
const remoteArchiveCache = new Map<string, PMTiles>();
let bundledOverviewPromise: Promise<PMTiles | null> | null = null;
let cachedRegionsMeta: OfflineRegion[] | null = null;
let compositeNetworkFallback = false;

export function setCompositeNetworkFallback(allow: boolean): void {
  compositeNetworkFallback = allow;
}

export function invalidatePmtilesArchive(regionId: string): void {
  cachedRegionsMeta = null;
  if (regionId === 'composite-jk' || regionId === 'jk-complete' || regionId === 'all') {
    localArchiveCache.clear();
    localPendingPromises.clear();
  } else {
    const storageKey = regionId.endsWith('.pmtiles') ? regionId : `${regionId}.pmtiles`;
    localArchiveCache.delete(storageKey);
    localPendingPromises.delete(storageKey);
  }
  if (protocolInstance) {
    protocolInstance = new Protocol();
    addedArchives.clear();
  }
}

async function getRegionsMetadata(): Promise<OfflineRegion[]> {
  if (cachedRegionsMeta) return cachedRegionsMeta;
  try {
    const all = await db.offline_regions.toArray();
    cachedRegionsMeta = all;
    return all;
  } catch {
    return [];
  }
}

async function getLocalArchive(storageKey: string): Promise<PMTiles | null> {
  if (localArchiveCache.has(storageKey)) {
    return localArchiveCache.get(storageKey) ?? null;
  }
  const existing = localPendingPromises.get(storageKey);
  if (existing) return existing;

  const loader = (async () => {
    try {
      const exists = await hasOfflineBinary(storageKey);
      if (!exists) {
        localArchiveCache.set(storageKey, null);
        return null;
      }
      const archive = new PMTiles(new LocalArchiveSource(`zerobar-local/${storageKey}`, storageKey));
      localArchiveCache.set(storageKey, archive);
      return archive;
    } catch {
      localArchiveCache.set(storageKey, null);
      return null;
    } finally {
      localPendingPromises.delete(storageKey);
    }
  })();

  localPendingPromises.set(storageKey, loader);
  return loader;
}

async function getBundledOverviewArchive(): Promise<PMTiles | null> {
  if (!bundledOverviewPromise) {
    bundledOverviewPromise = (async () => {
      try {
        const res = await fetch('/maps/jk-base-overview.pmtiles');
        if (!res.ok) return null;
        const buf = await res.arrayBuffer();
        return new PMTiles(new MemoryArchiveSource('bundled-jk-base-overview', buf));
      } catch {
        bundledOverviewPromise = null;
        return null;
      }
    })();
  }
  return bundledOverviewPromise;
}

function getRemoteArchive(url: string): PMTiles {
  const cached = remoteArchiveCache.get(url);
  if (cached) return cached;
  const archive = new PMTiles(url);
  remoteArchiveCache.set(url, archive);
  return archive;
}

function tileToBbox(z: number, x: number, y: number): [number, number, number, number] {
  const n = 2 ** z;
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const latNorth = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const latSouth = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n))) * 180) / Math.PI;
  return [west, latSouth, east, latNorth];
}

function bboxesIntersect(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

async function tryGetTile(
  archive: PMTiles | null,
  z: number,
  x: number,
  y: number,
  signal: AbortSignal
): Promise<ArrayBuffer | null> {
  if (!archive) return null;
  try {
    const res = await archive.getZxy(z, x, y, signal);
    if (res && res.data && res.data.byteLength > 0) {
      return res.data;
    }
  } catch {
    // Missing or unreadable shard tile; continue fallback chain
  }
  return null;
}

async function resolveCompositeMaxZoom(): Promise<number> {
  if (compositeNetworkFallback) return 14;
  const regions = await getRegionsMetadata();
  let maxLocalZoom = 9; // Bundled jk-base-overview.pmtiles guarantees z5-9

  for (const r of regions) {
    if (!r.downloaded || !r.validated) continue;
    if (r.region_id === 'jk-complete' || r.group === 'division') {
      maxLocalZoom = Math.max(maxLocalZoom, 14);
    } else if (r.region_id === 'jk-overview') {
      maxLocalZoom = Math.max(maxLocalZoom, 11);
    } else if (r.group === 'optional_ut') {
      maxLocalZoom = Math.max(maxLocalZoom, r.max_zoom ?? 12);
    } else if (r.group === 'district') {
      // Only allow 14 from districts when division packs aren't missing low-zoom bridges
      maxLocalZoom = Math.max(maxLocalZoom, r.max_zoom ?? 14);
    }
  }
  return maxLocalZoom;
}

async function resolveCompositeTile(
  z: number,
  x: number,
  y: number,
  signal: AbortSignal
): Promise<Uint8Array | ArrayBuffer> {
  const tBbox = tileToBbox(z, x, y);
  const centerLat = (tBbox[1] + tBbox[3]) / 2;
  const centerLng = (tBbox[0] + tBbox[2]) / 2;
  const regions = await getRegionsMetadata();

  // 1. Check downloaded high-detail district shards first (z >= 11)
  if (z >= 11) {
    for (const r of regions) {
      if (r.group !== 'district' || !r.downloaded || !r.validated) continue;
      if (z < (r.min_zoom ?? 11) || z > (r.max_zoom ?? 15)) continue;
      if (!bboxesIntersect(tBbox, r.bbox)) continue;
      const arch = await getLocalArchive(`${r.region_id}.pmtiles`);
      const bytes = await tryGetTile(arch, z, x, y, signal);
      if (bytes) return bytes;
    }
  }

  // 2. Check downloaded division / Ladakh UT shards (z >= 6 && z <= 14)
  if (z >= 6 && z <= 14) {
    const divisionCandidates = regions.filter(
      (r) =>
        (r.group === 'division' || r.group === 'optional_ut') &&
        r.downloaded &&
        r.validated &&
        z >= (r.min_zoom ?? 6) &&
        z <= (r.max_zoom ?? 14) &&
        bboxesIntersect(tBbox, r.bbox)
    );
    // Prioritize closer division by latitude
    divisionCandidates.sort((a, b) => {
      const aMid = (a.bbox[1] + a.bbox[3]) / 2;
      const bMid = (b.bbox[1] + b.bbox[3]) / 2;
      return Math.abs(centerLat - aMid) - Math.abs(centerLat - bMid);
    });
    for (const r of divisionCandidates) {
      const arch = await getLocalArchive(`${r.region_id}.pmtiles`);
      const bytes = await tryGetTile(arch, z, x, y, signal);
      if (bytes) return bytes;
    }
  }

  // 3. Check downloaded UT Overview shard (z <= 11)
  if (z <= 11) {
    const overviewArch = await getLocalArchive('jk-overview.pmtiles');
    const bytes = await tryGetTile(overviewArch, z, x, y, signal);
    if (bytes) return bytes;
  }

  // 4. Always fall back to precached bundled PWA overview (z5-9)
  if (z <= 9) {
    const bundled = await getBundledOverviewArchive();
    const bytes = await tryGetTile(bundled, z, x, y, signal);
    if (bytes) return bytes;
  }

  // 5. Online fallback to same-origin backend API (or GitHub CDN mirror on static hosts like Vercel)
  if (compositeNetworkFallback) {
    const hasBackend = await hasSameOriginBackend();
    const toUrl = (p: string) => (hasBackend ? p : mapApiAssetToMirrorUrl(p));

    if (z <= 11) {
      const bytes = await tryGetTile(
        getRemoteArchive(toUrl('/api/offline/files/pmtiles/jk-overview.pmtiles')),
        z,
        x,
        y,
        signal
      );
      if (bytes) return bytes;
    }
    if (z >= 10 && z <= 14) {
      const orderedDivisions =
        centerLat >= 33.48
          ? ['/api/offline/files/pmtiles/kashmir-division.pmtiles', '/api/offline/files/pmtiles/jammu-division.pmtiles']
          : ['/api/offline/files/pmtiles/jammu-division.pmtiles', '/api/offline/files/pmtiles/kashmir-division.pmtiles'];

      if (centerLng >= 76.2 && centerLat >= 33.4) {
        orderedDivisions.push('/api/offline/files/pmtiles/ladakh-ut.pmtiles');
      }

      for (const remoteUrl of orderedDivisions) {
        const bytes = await tryGetTile(getRemoteArchive(toUrl(remoteUrl)), z, x, y, signal);
        if (bytes) return bytes;
      }
    }
  }

  return new Uint8Array(0);
}

export function registerOfflinePmtilesProtocol(): void {
  if (registered) return;
  protocolInstance = new Protocol();

  maplibregl.addProtocol('pmtiles', async (params, abortController) => {
    // Virtual composite J&K UT protocol: merges overview + divisions + district shards + bundled base
    if (params.url === 'pmtiles://zerobar-local/composite-jk') {
      const maxzoom = await resolveCompositeMaxZoom();
      return {
        data: {
          tilejson: '3.0.0',
          tiles: ['pmtiles://zerobar-local/composite-jk/{z}/{x}/{y}'],
          minzoom: 5,
          maxzoom,
          bounds: [73.5, 32.1, 79.6, 35.8],
          attribution: '© OpenStreetMap contributors (ODbL) via Geofabrik',
        },
      };
    }

    if (params.url.startsWith('pmtiles://zerobar-local/composite-jk/')) {
      const tail = params.url.slice('pmtiles://zerobar-local/composite-jk/'.length);
      const [zStr, xStr, yStr] = tail.split('/');
      const z = Number(zStr);
      const x = Number(xStr);
      const y = Number(yStr);
      if (Number.isFinite(z) && Number.isFinite(x) && Number.isFinite(y)) {
        const data = await resolveCompositeTile(z, x, y, abortController.signal);
        return { data };
      }
      return { data: new Uint8Array(0) };
    }

    // Direct single-archive OPFS/IndexedDB lookup: `pmtiles://zerobar-local/<regionId>.pmtiles`
    if (params.url.startsWith('pmtiles://zerobar-local/')) {
      const rest = params.url.slice('pmtiles://'.length);
      const parts = rest.split('/');
      const storageKey = parts[1];
      const protocolKey = `zerobar-local/${storageKey}`;

      if (!addedArchives.has(protocolKey)) {
        const exists = await hasOfflineBinary(storageKey);
        if (!exists) {
          throw new Error(`Offline map "${storageKey}" is not downloaded yet.`);
        }
        const archive = new PMTiles(new LocalArchiveSource(protocolKey, storageKey));
        protocolInstance!.add(archive);
        addedArchives.add(protocolKey);
      }
    }

    return protocolInstance!.tile(params, abortController);
  });

  registered = true;
}

/**
 * Builds a clean MapLibre GL JS vector style.
 * Uses the unified composite J&K UT layer by default (combining OPFS/IndexedDB shards + bundled z5-9 J&K overview),
 * or loads an individual downloaded shard if explicitly chosen in the Layer Selector.
 */
export async function buildMapStyleForRegion(
  preferredRegionId: string,
  allowNetworkFallback: boolean
): Promise<maplibregl.StyleSpecification> {
  setCompositeNetworkFallback(allowNetworkFallback);

  const res = await fetch('/styles/jammu-offline-style.json');
  const style = (await res.json()) as maplibregl.StyleSpecification;

  if (!preferredRegionId || preferredRegionId === 'composite-jk' || preferredRegionId === 'jk-complete') {
    style.sources = {
      jk: {
        type: 'vector',
        url: 'pmtiles://zerobar-local/composite-jk',
      },
    };
    return style;
  }

  const storageKey = `${preferredRegionId}.pmtiles`;
  const hasLocal = await hasOfflineBinary(storageKey);

  if (hasLocal) {
    style.sources = {
      jk: {
        type: 'vector',
        url: `pmtiles://zerobar-local/${storageKey}`,
      },
    };
  } else if (allowNetworkFallback) {
    const hasBackend = await hasSameOriginBackend();
    const rawUrl = `/api/offline/files/pmtiles/${storageKey}`;
    style.sources = {
      jk: {
        type: 'vector',
        url: `pmtiles://${hasBackend ? rawUrl : mapApiAssetToMirrorUrl(rawUrl)}`,
      },
    };
  } else {
    // Offline and explicit single region not downloaded -> fall back seamlessly to composite local J&K shards/overview
    style.sources = {
      jk: {
        type: 'vector',
        url: 'pmtiles://zerobar-local/composite-jk',
      },
    };
  }

  return style;
}
