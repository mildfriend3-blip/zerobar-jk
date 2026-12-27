const GITHUB_RAW_BASE =
  'https://raw.githubusercontent.com/mildfriend3-blip/zerobar-jk/main';

let backendApiAvailable: boolean | null = null;
let backendProbePromise: Promise<boolean> | null = null;

/**
 * Probes whether a live same-origin `/api/health` backend is responding with JSON.
 * Cached per session so static deployments (e.g. Vercel without Express server)
 * seamlessly switch to bundled fallback manifests + CORS/Range-enabled GitHub mirrors.
 */
export async function hasSameOriginBackend(): Promise<boolean> {
  if (backendApiAvailable !== null) return backendApiAvailable;
  if (backendProbePromise) return backendProbePromise;

  backendProbePromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch('/api/health', { signal: controller.signal, cache: 'no-store' });
      clearTimeout(timer);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      backendApiAvailable = res.ok && ct.includes('application/json');
      return backendApiAvailable;
    } catch {
      clearTimeout(timer);
      backendApiAvailable = false;
      return false;
    } finally {
      backendProbePromise = null;
    }
  })();

  return backendProbePromise;
}

export function mapApiAssetToMirrorUrl(url: string): string {
  if (url.startsWith('/api/offline/files/pmtiles/')) {
    const file = url.slice('/api/offline/files/pmtiles/'.length);
    return `${GITHUB_RAW_BASE}/maps/pmtiles/${file}`;
  }
  if (url.startsWith('/api/offline/files/routing/')) {
    const file = url.slice('/api/offline/files/routing/'.length);
    return `${GITHUB_RAW_BASE}/maps/routing/${file}`;
  }
  if (url.startsWith('/api/osm/')) {
    const file = url.slice('/api/osm/'.length);
    return `${GITHUB_RAW_BASE}/maps/osm/${file}`;
  }
  return url;
}

export async function resolveOfflineDownloadUrl(url: string): Promise<string> {
  if (!url.startsWith('/api/offline/files/')) return url;
  const hasApi = await hasSameOriginBackend();
  return hasApi ? url : mapApiAssetToMirrorUrl(url);
}
