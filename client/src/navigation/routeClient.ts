import type { NavigationRouteResult } from '../types';

let worker: Worker | null = null;
let reqCounter = 0;

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./routingWorker.ts', import.meta.url), { type: 'module' });
  }
  return worker;
}

export function calculateOfflineRoute(params: {
  startLat: number;
  startLon: number;
  endLat: number;
  endLon: number;
  mode: 'vehicle' | 'pedestrian';
  allowNetworkGraphFallback?: boolean;
}): Promise<NavigationRouteResult> {
  return new Promise((resolve, reject) => {
    const w = getWorker();
    const id = `rt-${++reqCounter}`;

    const handleMsg = (ev: MessageEvent) => {
      if (ev.data?.id !== id) return;
      w.removeEventListener('message', handleMsg);
      if (ev.data.ok) {
        resolve(ev.data.result as NavigationRouteResult);
      } else {
        reject(new Error(ev.data.error || 'Offline route calculation failed'));
      }
    };

    w.addEventListener('message', handleMsg);
    w.postMessage({
      id,
      type: 'route',
      startLat: params.startLat,
      startLon: params.startLon,
      endLat: params.endLat,
      endLon: params.endLon,
      mode: params.mode,
      graphUrl: params.allowNetworkGraphFallback
        ? '/api/offline/files/routing/jk-routing-graph.bin.gz'
        : undefined,
    });
  });
}

export function resetRoutingWorker(): void {
  if (!worker) return;
  worker.postMessage({ id: `reset-${Date.now()}`, type: 'reset' });
}
