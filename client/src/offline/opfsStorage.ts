import { db } from '../database/offlineDb';
import { mapApiAssetToMirrorUrl, resolveOfflineDownloadUrl } from '../utils/offlineCdn';

const OPFS_DIR_NAME = 'zerobar-offline-archives';

export async function isOpfsSupported(): Promise<boolean> {
  try {
    return (
      typeof navigator !== 'undefined' &&
      'storage' in navigator &&
      typeof navigator.storage.getDirectory === 'function'
    );
  } catch {
    return false;
  }
}

async function getOpfsFolder(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (!(await isOpfsSupported())) return null;
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OPFS_DIR_NAME, { create: true });
  } catch {
    return null;
  }
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuf = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(hashBuf);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function getStorageQuotaInfo(): Promise<{
  usageBytes: number;
  quotaBytes: number;
  availableBytes: number;
}> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      const usage = est.usage ?? 0;
      const quota = est.quota ?? 0;
      return {
        usageBytes: usage,
        quotaBytes: quota,
        availableBytes: Math.max(0, quota - usage),
      };
    }
  } catch {
    // Ignore unsupported
  }
  return { usageBytes: 0, quotaBytes: 0, availableBytes: 0 };
}

export async function writeOfflineBinary(
  key: string,
  buffer: ArrayBuffer,
  sha256: string
): Promise<'opfs' | 'indexeddb'> {
  const folder = await getOpfsFolder();
  if (folder) {
    try {
      const handle = await folder.getFileHandle(key, { create: true });
      const writable = await handle.createWritable();
      await writable.write(buffer);
      await writable.close();
      // Remove any stale partial chunk file
      try {
        await folder.removeEntry(`${key}.part`);
      } catch {
        // Ignore if absent
      }
      return 'opfs';
    } catch {
      // Fallback to IndexedDB
    }
  }

  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  await db.offline_files.put({
    key,
    blob,
    size_bytes: buffer.byteLength,
    sha256,
    updated_at: new Date().toISOString(),
  });
  return 'indexeddb';
}

export async function readOfflineBinaryBytes(
  key: string,
  offset: number,
  length: number
): Promise<ArrayBuffer | null> {
  const folder = await getOpfsFolder();
  if (folder) {
    try {
      const handle = await folder.getFileHandle(key);
      const file = await handle.getFile();
      const slice = file.slice(offset, offset + length);
      return await slice.arrayBuffer();
    } catch {
      // Check IndexedDB fallback
    }
  }

  const rec = await db.offline_files.get(key);
  if (!rec) return null;
  return await rec.blob.slice(offset, offset + length).arrayBuffer();
}

export async function readOfflineBinaryFull(key: string): Promise<ArrayBuffer | null> {
  const folder = await getOpfsFolder();
  if (folder) {
    try {
      const handle = await folder.getFileHandle(key);
      const file = await handle.getFile();
      return await file.arrayBuffer();
    } catch {
      // Check IndexedDB fallback
    }
  }

  const rec = await db.offline_files.get(key);
  if (!rec) return null;
  return await rec.blob.arrayBuffer();
}

export async function hasOfflineBinary(key: string): Promise<boolean> {
  const folder = await getOpfsFolder();
  if (folder) {
    try {
      await folder.getFileHandle(key);
      return true;
    } catch {
      // Check IndexedDB
    }
  }
  const rec = await db.offline_files.get(key);
  return Boolean(rec);
}

export async function deleteOfflineBinary(key: string): Promise<void> {
  const folder = await getOpfsFolder();
  if (folder) {
    try {
      await folder.removeEntry(key);
    } catch {
      // Ignore
    }
    try {
      await folder.removeEntry(`${key}.part`);
    } catch {
      // Ignore
    }
  }
  await db.offline_files.delete(key);
}

export interface DownloadProgressInfo {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  stage: 'downloading_map' | 'verifying_map' | 'downloading_routing' | 'verifying_routing' | 'done';
}

/**
 * Resumable HTTP Range downloader with progress callback and SHA-256 verification.
 * Stores partial download buffer in IndexedDB `offline_files` under `${key}.part`
 * so interrupted downloads can resume cleanly without restarting from 0%.
 */
export async function downloadAndVerifyBinary(
  url: string,
  storageKey: string,
  expectedSha256: string,
  expectedSizeBytes: number,
  onProgress: (loadedBytes: number, totalBytes: number) => void,
  signal?: AbortSignal
): Promise<{ backend: 'opfs' | 'indexeddb'; sizeBytes: number; sha256: string }> {
  const partKey = `${storageKey}.part`;
  const existingPart = await db.offline_files.get(partKey);
  let chunks: Uint8Array[] = [];
  let loaded = 0;

  if (existingPart && existingPart.size_bytes > 0 && existingPart.size_bytes < expectedSizeBytes) {
    const prevBuf = await existingPart.blob.arrayBuffer();
    chunks.push(new Uint8Array(prevBuf));
    loaded = prevBuf.byteLength;
    onProgress(loaded, expectedSizeBytes);
  }

  const resolvedUrl = await resolveOfflineDownloadUrl(url);

  const headers: Record<string, string> = {};
  if (loaded > 0) {
    headers.Range = `bytes=${loaded}-`;
  }

  let res = await fetch(resolvedUrl, { headers, signal, cache: 'no-store' });
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if ((!res.ok && res.status !== 206) || ct.includes('text/html')) {
    const mirrorUrl = mapApiAssetToMirrorUrl(url);
    if (mirrorUrl !== resolvedUrl) {
      res = await fetch(mirrorUrl, { headers, signal, cache: 'no-store' });
    }
  }
  const finalCt = (res.headers.get('content-type') || '').toLowerCase();
  if ((!res.ok && res.status !== 206) || finalCt.includes('text/html')) {
    throw new Error(`Download failed (${res.status}) for ${url}`);
  }

  // If server ignored Range and returned 200 full body, reset partial buffer
  if (loaded > 0 && res.status === 200) {
    chunks = [];
    loaded = 0;
  }

  const contentLengthHeader = Number(res.headers.get('content-length') || 0);
  const total =
    res.status === 206
      ? loaded + contentLengthHeader
      : contentLengthHeader || expectedSizeBytes;

  if (!res.body) {
    const buf = await res.arrayBuffer();
    chunks = [new Uint8Array(buf)];
    loaded = buf.byteLength;
    onProgress(loaded, total || loaded);
  } else {
    const reader = res.body.getReader();
    let lastCheckpoint = loaded;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        onProgress(loaded, total || expectedSizeBytes);

        // Persist resume checkpoint every ~512 KB
        if (loaded - lastCheckpoint >= 524288) {
          lastCheckpoint = loaded;
          await db.offline_files.put({
            key: partKey,
            blob: new Blob(chunks as BlobPart[]),
            size_bytes: loaded,
            sha256: '',
            updated_at: new Date().toISOString(),
          });
        }
      }
    }
  }

  // Save part if aborted? Handled in catch by caller if desired; merge chunks cleanly now
  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }

  const actualSha = await computeSha256Hex(merged.buffer);
  if (expectedSha256 && actualSha !== expectedSha256) {
    await db.offline_files.delete(partKey);
    throw new Error(
      `SHA-256 mismatch for ${storageKey}: expected ${expectedSha256.slice(0, 10)}..., got ${actualSha.slice(0, 10)}...`
    );
  }

  const backend = await writeOfflineBinary(storageKey, merged.buffer, actualSha);
  await db.offline_files.delete(partKey);
  return { backend, sizeBytes: merged.byteLength, sha256: actualSha };
}
