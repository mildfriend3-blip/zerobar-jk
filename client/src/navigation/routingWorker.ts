import { readOfflineBinaryFull } from '../offline/opfsStorage';
import { mapApiAssetToMirrorUrl } from '../utils/offlineCdn';
import { OfflineRouter } from './astarEngine';

let routerInstance: OfflineRouter | null = null;

async function decompressGzip(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([buffer]).stream().pipeThrough(ds);
  return await new Response(stream).arrayBuffer();
}

async function ensureRouterLoaded(graphUrl?: string): Promise<OfflineRouter> {
  if (routerInstance) return routerInstance;

  // 1. Prefer locally downloaded & validated Binary CSR routing graph in OPFS / IndexedDB
  const localGzBuf = await readOfflineBinaryFull('jk-routing-graph.bin.gz');
  if (localGzBuf) {
    const rawBuf = await decompressGzip(localGzBuf);
    routerInstance = OfflineRouter.fromBinaryCsr(rawBuf);
    return routerInstance;
  }

  // 2. If online fallback URL allowed before offline pack download
  if (graphUrl) {
    let res = await fetch(graphUrl);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || ct.includes('text/html')) {
      const mirrorUrl = mapApiAssetToMirrorUrl(graphUrl);
      if (mirrorUrl !== graphUrl) {
        res = await fetch(mirrorUrl);
      }
    }
    if (!res.ok) throw new Error('Offline routing graph not downloaded yet.');
    const gzBuf = await res.arrayBuffer();
    const rawBuf = await decompressGzip(gzBuf);
    routerInstance = OfflineRouter.fromBinaryCsr(rawBuf);
    return routerInstance;
  }

  throw new Error(
    'Offline J&K routing graph not downloaded. Open "Download Complete J&K Map" first.'
  );
}

self.onmessage = async (event: MessageEvent) => {
  const msg = event.data as {
    id: string;
    type: 'route' | 'preload' | 'reset';
    startLat?: number;
    startLon?: number;
    endLat?: number;
    endLon?: number;
    mode?: 'vehicle' | 'pedestrian';
    graphUrl?: string;
  };

  try {
    if (msg.type === 'reset') {
      routerInstance = null;
      self.postMessage({ id: msg.id, ok: true });
      return;
    }

    const router = await ensureRouterLoaded(msg.graphUrl);
    if (msg.type === 'preload') {
      self.postMessage({
        id: msg.id,
        ok: true,
        nodeCount: router.nodeCount,
        edgeCount: router.edgeCount,
      });
      return;
    }

    if (
      msg.type === 'route' &&
      typeof msg.startLat === 'number' &&
      typeof msg.startLon === 'number' &&
      typeof msg.endLat === 'number' &&
      typeof msg.endLon === 'number'
    ) {
      const result = router.route(
        msg.startLat,
        msg.startLon,
        msg.endLat,
        msg.endLon,
        msg.mode ?? 'vehicle'
      );
      self.postMessage({ id: msg.id, ok: true, result });
    }
  } catch (err) {
    self.postMessage({ id: msg.id, ok: false, error: (err as Error).message });
  }
};
