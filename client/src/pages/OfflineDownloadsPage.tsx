import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  HardDrive,
  MapPin,
  PauseCircle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import mapQualityFallback from '../data/mapQualityFallback.json';
import { db } from '../database/offlineDb';
import { invalidatePmtilesArchive } from '../maps/localPmtilesProtocol';
import { resetRoutingWorker } from '../navigation/routeClient';
import {
  computeSha256Hex,
  deleteOfflineBinary,
  downloadAndVerifyBinary,
  getStorageQuotaInfo,
  hasOfflineBinary,
  readOfflineBinaryFull,
} from '../offline/opfsStorage';
import type { LanguageCode, MapQualityReport, OfflineRegion } from '../types';

interface OfflineDownloadsPageProps {
  regions: OfflineRegion[];
  language: LanguageCode;
  easyMode: boolean;
  isEffectiveOffline: boolean;
  onRegionsChanged: () => Promise<void>;
}

const ROUTING_GRAPH_KEY = 'jk-routing-graph.bin.gz';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatSpeed(bytesPerSec: number): string {
  if (!bytesPerSec || bytesPerSec <= 0) return 'Calculating...';
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
}

/**
 * Clean minimalist cartographic thumbnail rendered strictly with SVG geography & bbox focus
 * (no cartoonish illustrations or external images).
 */
function RegionMapPreview({
  region,
  verified,
}: {
  region: OfflineRegion;
  verified: boolean;
}) {
  // Map J&K UT bounds roughly [73.72, 32.24] -> [76.82, 34.82] into 84x64 viewBox
  const minLon = 73.6;
  const maxLon = 77.0;
  const minLat = 32.15;
  const maxLat = 34.9;
  const [w, s, e, n] = region.bbox;
  const x1 = Math.max(4, Math.min(76, ((w - minLon) / (maxLon - minLon)) * 76 + 4));
  const x2 = Math.max(x1 + 8, Math.min(80, ((e - minLon) / (maxLon - minLon)) * 76 + 4));
  const y2 = Math.max(4, Math.min(60, (1 - (s - minLat) / (maxLat - minLat)) * 56 + 4));
  const y1 = Math.max(4, Math.min(y2 - 8, (1 - (n - minLat) / (maxLat - minLat)) * 56 + 4));

  return (
    <div
      aria-hidden="true"
      className="w-20 h-16 rounded-xl bg-[#F1EFE9] border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center"
    >
      <svg viewBox="0 0 84 64" className="w-full h-full">
        <path
          d="M12 18 L34 10 L58 14 L74 28 L66 48 L40 54 L18 46 Z"
          fill="#EAE7E0"
          stroke="#CBD5E1"
          strokeWidth="1"
        />
        <path
          d="M8 38 C24 34, 44 26, 72 22"
          fill="none"
          stroke="#AAD3F2"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M28 52 C34 40, 46 32, 60 16"
          fill="none"
          stroke="#EAB656"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <rect
          x={x1}
          y={y1}
          width={Math.max(8, x2 - x1)}
          height={Math.max(8, y2 - y1)}
          rx="3"
          fill={verified ? 'rgba(22, 132, 91, 0.16)' : 'rgba(20, 42, 67, 0.12)'}
          stroke={verified ? '#16845B' : '#142A43'}
          strokeWidth="1.5"
        />
      </svg>
    </div>
  );
}

export function OfflineDownloadsPage({
  regions,
  language,
  easyMode,
  isEffectiveOffline,
  onRegionsChanged,
}: OfflineDownloadsPageProps) {
  const [quota, setQuota] = useState({ usageBytes: 0, quotaBytes: 0, availableBytes: 0 });
  const [activeRegionId, setActiveRegionId] = useState<string | null>(null);
  const [failedRegionId, setFailedRegionId] = useState<string | null>(null);
  const [progress, setProgress] = useState<{
    percent: number;
    loaded: number;
    total: number;
    speedBps: number;
    stage: string;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [partialRegions, setPartialRegions] = useState<Record<string, boolean>>({});
  const [qualityReport, setQualityReport] = useState<MapQualityReport | null>(
    mapQualityFallback as unknown as MapQualityReport
  );
  const [showQuality, setShowQuality] = useState(true);
  const [showDistricts, setShowDistricts] = useState(false);
  const [districtDivisionFilter, setDistrictDivisionFilter] = useState<'all' | 'jammu' | 'kashmir'>(
    'all'
  );
  const [routingValidatedLocal, setRoutingValidatedLocal] = useState(false);
  const [poiCountLocal, setPoiCountLocal] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      const cached = localStorage.getItem('zerobar_quality_report');
      if (cached) setQualityReport(JSON.parse(cached));
    } catch {
      // Ignore
    }
    if (!isEffectiveOffline) {
      fetch('/api/quality-report')
        .then(async (r) => {
          const ct = (r.headers.get('content-type') || '').toLowerCase();
          return r.ok && ct.includes('application/json') ? r.json() : null;
        })
        .then((rep) => {
          if (rep) {
            setQualityReport(rep);
            localStorage.setItem('zerobar_quality_report', JSON.stringify(rep));
          }
        })
        .catch(() => {});
    }
  }, [isEffectiveOffline]);

  async function refreshQuotaAndPartials() {
    const q = await getStorageQuotaInfo();
    setQuota(q);

    const partialMap: Record<string, boolean> = {};
    const routePart = await db.offline_files.get(`${ROUTING_GRAPH_KEY}.part`);
    for (const r of regions) {
      const part = await db.offline_files.get(`${r.region_id}.pmtiles.part`);
      if (part || routePart) partialMap[r.region_id] = true;
    }
    setPartialRegions(partialMap);

    const rMeta = await db.routing_metadata.get('active_graph');
    const rExists = await hasOfflineBinary(ROUTING_GRAPH_KEY);
    setRoutingValidatedLocal(Boolean(rMeta?.validated && rExists));
    setPoiCountLocal(await db.poi.count());
  }

  useEffect(() => {
    refreshQuotaAndPartials();
  }, [regions]);

  const masterRegion = useMemo(
    () => regions.find((r) => r.region_id === 'jk-complete'),
    [regions]
  );
  const overviewRegion = useMemo(
    () => regions.find((r) => r.region_id === 'jk-overview'),
    [regions]
  );
  const divisionRegions = useMemo(
    () => regions.filter((r) => r.group === 'division'),
    [regions]
  );
  const districtRegions = useMemo(() => {
    return regions.filter((r) => {
      if (r.group !== 'district') return false;
      if (districtDivisionFilter === 'all') return true;
      return r.division === districtDivisionFilter;
    });
  }, [regions, districtDivisionFilter]);
  const optionalUtRegions = useMemo(
    () => regions.filter((r) => r.group === 'optional_ut'),
    [regions]
  );

  // Real calculated readiness from verified OPFS/IndexedDB state (never hardcoded!)
  const coverageStats = useMemo(() => {
    const jammuDiv = regions.find((r) => r.region_id === 'jammu-division');
    const kashmirDiv = regions.find((r) => r.region_id === 'kashmir-division');
    const jkOverview = regions.find((r) => r.region_id === 'jk-overview');

    const jammuDownloaded = Boolean(jammuDiv?.downloaded && jammuDiv?.validated);
    const kashmirDownloaded = Boolean(kashmirDiv?.downloaded && kashmirDiv?.validated);
    const overviewDownloaded = Boolean(jkOverview?.downloaded && jkOverview?.validated);
    const allDistricts = regions.filter((r) => r.group === 'district');
    const downloadedDistricts = allDistricts.filter((r) => r.downloaded && r.validated).length;

    const requiredUnits = 4;
    const readyUnits =
      (overviewDownloaded ? 1 : 0) +
      (jammuDownloaded ? 1 : 0) +
      (kashmirDownloaded ? 1 : 0) +
      (routingValidatedLocal ? 1 : 0);
    const geographicReadinessPct = Math.round((readyUnits / requiredUnits) * 100);

    return {
      jammuDownloaded,
      kashmirDownloaded,
      overviewDownloaded,
      downloadedDistricts,
      totalDistricts: allDistricts.length,
      geographicReadinessPct,
      readyUnits,
      requiredUnits,
    };
  }, [regions, routingValidatedLocal]);

  async function handleDownloadRegion(region: OfflineRegion) {
    if (isEffectiveOffline) {
      setStatusMessage('Cannot download packages while offline. Reconnect to internet to download.');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setActiveRegionId(region.region_id);
    setFailedRegionId(null);
    setStatusMessage(null);

    const startedAtMs = performance.now();

    try {
      const shardIds =
        region.shards && region.shards.length > 0 ? region.shards : [region.region_id];
      const shardRecords: OfflineRegion[] = shardIds
        .map((id) => regions.find((r) => r.region_id === id))
        .filter((r): r is OfflineRegion => Boolean(r));
      const effectiveShards = shardRecords.length > 0 ? shardRecords : [region];

      const routingRequiredSize = region.routing_size_bytes;
      const totalMapsSize = effectiveShards.reduce((sum, s) => sum + s.pmtiles_size_bytes, 0);
      const totalCombined = totalMapsSize + routingRequiredSize;

      let completedBytes = 0;
      let lastBackend: 'opfs' | 'indexeddb' = 'opfs';

      const computeSpeed = (totalLoadedNow: number) => {
        const elapsedSec = Math.max(0.2, (performance.now() - startedAtMs) / 1000);
        return Math.round(totalLoadedNow / elapsedSec);
      };

      for (let i = 0; i < effectiveShards.length; i++) {
        const shard = effectiveShards[i];
        const shardKey = `${shard.region_id}.pmtiles`;
        const label =
          effectiveShards.length > 1
            ? `Shard ${i + 1}/${effectiveShards.length}: ${shard.region_name}`
            : `Vector Map: ${shard.region_name}`;

        const alreadyValid =
          Boolean(
            shard.downloaded && shard.validated && shard.local_version === shard.dataset_version
          ) && (await hasOfflineBinary(shardKey));

        if (alreadyValid) {
          completedBytes += shard.pmtiles_size_bytes;
          setProgress({
            percent: Math.min(99, Math.round((completedBytes / totalCombined) * 100)),
            loaded: completedBytes,
            total: totalCombined,
            speedBps: 0,
            stage: `${label} (already verified)`,
          });
          continue;
        }

        setProgress({
          percent: Math.min(99, Math.max(1, Math.round((completedBytes / totalCombined) * 100))),
          loaded: completedBytes,
          total: totalCombined,
          speedBps: computeSpeed(completedBytes),
          stage: `Downloading ${label}...`,
        });

        const pmRes = await downloadAndVerifyBinary(
          shard.pmtiles_url,
          shardKey,
          shard.sha256_checksum,
          shard.pmtiles_size_bytes,
          (loaded) => {
            const totalLoadedNow = completedBytes + loaded;
            setProgress({
              percent: Math.min(99, Math.round((totalLoadedNow / totalCombined) * 100)),
              loaded: totalLoadedNow,
              total: totalCombined,
              speedBps: computeSpeed(totalLoadedNow),
              stage: `Downloading ${label}...`,
            });
          },
          controller.signal
        );

        lastBackend = pmRes.backend;
        completedBytes += shard.pmtiles_size_bytes;

        const shardNow = new Date().toISOString();
        await db.offline_regions.put({
          ...shard,
          downloaded: true,
          validated: true,
          storage_backend: pmRes.backend,
          local_version: shard.dataset_version,
          downloaded_at: shardNow,
        });
        invalidatePmtilesArchive(shard.region_id);
      }

      const existingRoutingMeta = await db.routing_metadata.get('active_graph');
      const hasRoutingFile = await hasOfflineBinary(ROUTING_GRAPH_KEY);

      if (
        !hasRoutingFile ||
        !existingRoutingMeta?.validated ||
        existingRoutingMeta.sha256 !== region.routing_sha256
      ) {
        const routingRes = await downloadAndVerifyBinary(
          region.routing_graph_url,
          ROUTING_GRAPH_KEY,
          region.routing_sha256,
          region.routing_size_bytes,
          (loaded) => {
            const totalLoadedNow = completedBytes + loaded;
            setProgress({
              percent: Math.min(99, Math.round((totalLoadedNow / totalCombined) * 100)),
              loaded: totalLoadedNow,
              total: totalCombined,
              speedBps: computeSpeed(totalLoadedNow),
              stage: 'Downloading J&K A* road routing graph...',
            });
          },
          controller.signal
        );
        lastBackend = routingRes.backend;
      }

      const nowIso = new Date().toISOString();
      await db.routing_metadata.put({
        id: 'active_graph',
        version: region.dataset_version,
        node_count: region.routing_node_count ?? 0,
        edge_count: region.routing_edge_count ?? 0,
        sha256: region.routing_sha256,
        storage_backend: lastBackend,
        validated: true,
        updated_at: nowIso,
      });

      await db.roads_metadata.put({
        id: region.region_id,
        version: region.dataset_version,
        node_count: region.routing_node_count ?? 0,
        edge_count: region.routing_edge_count ?? 0,
        sha256: region.routing_sha256,
        downloaded: true,
        validated: true,
        updated_at: nowIso,
      });

      await db.offline_regions.put({
        ...region,
        downloaded: true,
        validated: true,
        storage_backend: lastBackend,
        local_version: region.dataset_version,
        downloaded_at: nowIso,
      });

      invalidatePmtilesArchive('all');
      resetRoutingWorker();
      await onRegionsChanged();
      await refreshQuotaAndPartials();

      setProgress({
        percent: 100,
        loaded: totalCombined,
        total: totalCombined,
        speedBps: computeSpeed(totalCombined),
        stage: 'SHA-256 Verified!',
      });
      setStatusMessage(
        `${region.region_name} downloaded & SHA-256 verified in ${lastBackend.toUpperCase()}.`
      );
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setStatusMessage(`Paused download for ${region.region_name}. Tap Resume anytime.`);
      } else {
        setFailedRegionId(region.region_id);
        setStatusMessage(`Download failed for ${region.region_name}: ${(err as Error).message}`);
      }
      await onRegionsChanged();
      await refreshQuotaAndPartials();
    } finally {
      setActiveRegionId(null);
      abortRef.current = null;
      setTimeout(() => setProgress(null), 1800);
    }
  }

  function handlePauseDownload() {
    if (abortRef.current) {
      abortRef.current.abort();
    }
  }

  async function handleVerifyIntegrity(region: OfflineRegion) {
    const shardIds = region.shards && region.shards.length > 0 ? region.shards : [region.region_id];
    const shardsToCheck = shardIds
      .map((id) => regions.find((r) => r.region_id === id))
      .filter((r): r is OfflineRegion => Boolean(r));
    const checkList = shardsToCheck.length > 0 ? shardsToCheck : [region];

    let allOk = true;
    const verifiedHashes: string[] = [];

    for (const s of checkList) {
      const buf = await readOfflineBinaryFull(`${s.region_id}.pmtiles`);
      if (!buf) {
        allOk = false;
        await db.offline_regions.update(s.region_id, { downloaded: false, validated: false });
        continue;
      }
      const actual = await computeSha256Hex(buf);
      const valid = actual === s.sha256_checksum;
      await db.offline_regions.update(s.region_id, { validated: valid });
      if (!valid) allOk = false;
      verifiedHashes.push(actual.slice(0, 8));
    }

    const rBuf = await readOfflineBinaryFull(ROUTING_GRAPH_KEY);
    if (!rBuf) {
      allOk = false;
      await db.routing_metadata.update('active_graph', { validated: false });
    } else {
      const rSha = await computeSha256Hex(rBuf);
      const rValid = rSha === region.routing_sha256;
      await db.routing_metadata.update('active_graph', { validated: rValid });
      if (!rValid) allOk = false;
    }

    await db.offline_regions.update(region.region_id, {
      downloaded: allOk,
      validated: allOk,
    });
    await onRegionsChanged();
    await refreshQuotaAndPartials();

    setStatusMessage(
      allOk
        ? `SHA-256 Integrity Passed for ${region.region_name} (${verifiedHashes.join(', ')}...).`
        : `Integrity check found missing or mismatched shards in ${region.region_name}. Please retry/redownload.`
    );
  }

  async function handleDeleteRegion(region: OfflineRegion) {
    const shardIds = region.shards && region.shards.length > 0 ? region.shards : [region.region_id];
    for (const sId of shardIds) {
      await deleteOfflineBinary(`${sId}.pmtiles`);
      invalidatePmtilesArchive(sId);
      await db.offline_regions.update(sId, {
        downloaded: false,
        validated: false,
        local_version: undefined,
        downloaded_at: undefined,
      });
    }

    await db.offline_regions.update(region.region_id, {
      downloaded: false,
      validated: false,
      local_version: undefined,
      downloaded_at: undefined,
    });

    const remaining = (await db.offline_regions.toArray()).some(
      (r) => r.downloaded && r.validated && r.region_id !== 'jk-complete'
    );
    if (!remaining) {
      await deleteOfflineBinary(ROUTING_GRAPH_KEY);
      await db.routing_metadata.delete('active_graph');
      resetRoutingWorker();
    }

    await onRegionsChanged();
    await refreshQuotaAndPartials();
    setStatusMessage(`Deleted offline map package for ${region.region_name}.`);
  }

  const quotaPct =
    quota.quotaBytes > 0 ? Math.min(100, Math.round((quota.usageBytes / quota.quotaBytes) * 100)) : 0;

  function renderRegionCard(reg: OfflineRegion, highlight = false) {
    const isDownloading = activeRegionId === reg.region_id;
    const isDownloaded = Boolean(reg.downloaded && reg.validated);
    const isOutdated =
      Boolean(reg.downloaded) && Boolean(reg.local_version) && reg.local_version !== reg.dataset_version;
    const hasPartial = Boolean(partialRegions[reg.region_id]);
    const isFailed = failedRegionId === reg.region_id;

    return (
      <article
        key={reg.region_id}
        data-testid={`region-card-${reg.region_id}`}
        className={`rounded-2xl bg-white border p-4 shadow-[0_1px_3px_rgba(23,33,43,0.05)] space-y-3.5 ${
          isDownloaded
            ? 'border-[#16845B]'
            : highlight
              ? 'border-[#142A43]'
              : 'border-slate-200'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3.5 flex-1 min-w-0">
            <RegionMapPreview region={reg} verified={isDownloaded && !isOutdated} />

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-semibold text-[#17212B] leading-snug">
                  {language === 'en' ? reg.region_name : reg.region_name_hi || reg.region_name}
                </h2>
                {isDownloaded && !isOutdated && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 text-[#16845B] px-2.5 py-0.5 text-[11px] font-semibold">
                    <CheckCircle2 className="w-3 h-3" />
                    Verified ({reg.storage_backend?.toUpperCase() || 'LOCAL'})
                  </span>
                )}
                {isOutdated && (
                  <span className="rounded-full bg-amber-50 border border-amber-200 text-[#D97706] px-2.5 py-0.5 text-[11px] font-semibold">
                    Update Available
                  </span>
                )}
              </div>
              {reg.description && (
                <p className="text-xs sm:text-sm text-[#64748B] mt-1">{reg.description}</p>
              )}
            </div>
          </div>

          <div className="sm:text-right text-xs text-[#64748B] shrink-0 tabular-nums">
            <div>Map: {formatBytes(reg.pmtiles_size_bytes)}</div>
            <div>Routing: {formatBytes(reg.routing_size_bytes)}</div>
            <div className="text-[#17212B] font-bold text-sm mt-0.5">
              {formatBytes(reg.download_size_bytes)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 text-[11px] font-medium text-[#64748B] tabular-nums">
          <span className="rounded-md bg-[#F7F8FA] border border-slate-200 px-2 py-0.5">
            v{reg.dataset_version}
          </span>
          <span className="rounded-md bg-[#F7F8FA] border border-slate-200 px-2 py-0.5">
            {reg.poi_count.toLocaleString()} POIs
          </span>
          <span className="rounded-md bg-[#F7F8FA] border border-slate-200 px-2 py-0.5">
            {reg.road_segment_count.toLocaleString()} Roads
          </span>
          <span className="rounded-md bg-[#F7F8FA] border border-slate-200 px-2 py-0.5">
            Updated {new Date(reg.last_updated).toLocaleDateString()}
          </span>
          <span className="rounded-md bg-[#F7F8FA] border border-slate-200 px-2 py-0.5 font-mono">
            SHA {reg.sha256_checksum.slice(0, 10)}…
          </span>
        </div>

        <div className="flex flex-wrap gap-2 pt-0.5">
          {(!isDownloaded || isOutdated) && (
            <button
              type="button"
              disabled={Boolean(activeRegionId) || isEffectiveOffline}
              onClick={() => handleDownloadRegion(reg)}
              data-testid={highlight ? 'download-all-jk-btn' : `download-btn-${reg.region_id}`}
              className={`inline-flex items-center justify-center gap-2 rounded-xl ${
                highlight
                  ? 'bg-[#D97706] hover:bg-amber-700 text-white'
                  : 'bg-[#142A43] hover:bg-[#1e3a5f] text-white'
              } font-semibold px-4 disabled:opacity-50 transition-colors ${
                easyMode ? 'min-h-[52px] text-base' : 'min-h-[40px] text-xs sm:text-sm'
              }`}
            >
              {isFailed ? (
                <RotateCcw className="w-4 h-4" />
              ) : isOutdated ? (
                <RefreshCw className="w-4 h-4" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                {isDownloading
                  ? 'Downloading...'
                  : isFailed
                    ? 'Retry Download'
                    : isOutdated
                      ? 'Update Package'
                      : hasPartial
                        ? 'Resume Download'
                        : highlight
                          ? 'DOWNLOAD ALL (Complete J&K)'
                          : 'Download Pack'}
              </span>
            </button>
          )}

          {isDownloaded && (
            <>
              <button
                type="button"
                onClick={() => handleVerifyIntegrity(reg)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-emerald-200 text-[#16845B] px-3 py-1.5 text-xs font-semibold hover:bg-emerald-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Verify Checksum</span>
              </button>
              <button
                type="button"
                disabled={Boolean(activeRegionId) || isEffectiveOffline}
                onClick={() => handleDownloadRegion(reg)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-200 text-[#17212B] px-3 py-1.5 text-xs font-medium hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Redownload</span>
              </button>
              <button
                type="button"
                onClick={() => handleDeleteRegion(reg)}
                data-testid={`delete-btn-${reg.region_id}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-red-200 text-[#DC4545] px-3 py-1.5 text-xs font-semibold hover:bg-red-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </>
          )}
        </div>
      </article>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#17212B]">
            {language === 'en' ? 'Offline Maps' : 'ऑफलाइन मैप्स डाउनलोड'}
          </h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            OpenStreetMap PMTiles vector maps &amp; Binary A* routing graphs verified locally with SHA-256.
          </p>
        </div>
        <SpeakButton
          id="downloads-intro"
          text="यहाँ से पूरे जम्मू और कश्मीर का ऑफलाइन मैप और रास्ता पैक एक बटन में डाउनलोड करें। दोनों संभाग और सभी 20 जिले बिना इंटरनेट काम करेंगे।"
          uiLang={language}
          easyMode={easyMode}
        />
      </div>

      {/* Storage Usage Visualization Card */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-[0_1px_3px_rgba(23,33,43,0.05)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#142A43] flex items-center justify-center shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-[#64748B]">Device Offline Storage Usage</p>
              <p className="text-sm sm:text-base font-semibold text-[#17212B] tabular-nums">
                {formatBytes(quota.usageBytes)} used •{' '}
                {quota.quotaBytes > 0
                  ? `${formatBytes(quota.availableBytes)} available`
                  : 'Browser managed'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowQuality(!showQuality)}
              data-testid="toggle-quality-report-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F7F8FA] hover:bg-slate-100 border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#142A43]"
            >
              <BarChart3 className="w-3.5 h-3.5 text-[#D97706]" />
              <span>{showQuality ? 'Hide Coverage Control' : 'Coverage & Quality Control'}</span>
            </button>
          </div>
        </div>

        {/* Clean Storage Quota Bar */}
        <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full bg-[#142A43] rounded-full transition-all"
            style={{ width: `${Math.max(quotaPct, quota.usageBytes > 0 ? 3 : 0)}%` }}
          />
        </div>

        {statusMessage && (
          <div
            data-testid="download-status-msg"
            className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-medium text-[#17212B]"
          >
            {statusMessage}
          </div>
        )}
      </section>

      {/* Active Download Progress Component */}
      {progress && activeRegionId && (
        <section
          data-testid="download-progress-card"
          className="rounded-2xl bg-[#142A43] text-white p-4 space-y-2.5 shadow-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-semibold">
            <span>{progress.stage}</span>
            <span className="text-amber-300 tabular-nums">
              {progress.percent}% • {formatBytes(progress.loaded)} / {formatBytes(progress.total)}
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full bg-[#16845B] transition-all"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 tabular-nums">
            <span>
              Speed: {formatSpeed(progress.speedBps)} • Remaining:{' '}
              {formatBytes(Math.max(0, progress.total - progress.loaded))}
            </span>
            <button
              type="button"
              onClick={handlePauseDownload}
              className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 text-white px-3 py-1 text-xs font-semibold"
            >
              <PauseCircle className="w-3.5 h-3.5" />
              <span>Pause</span>
            </button>
          </div>
        </section>
      )}

      {/* Master Package: Complete Jammu & Kashmir */}
      {masterRegion && (
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#64748B]">
            <MapPin className="w-3.5 h-3.5 text-[#D97706]" />
            <span>Complete Union Territory Package (Recommended)</span>
          </div>
          {renderRegionCard(masterRegion, true)}
        </section>
      )}

      {/* Real Coverage & Quality Control Dashboard */}
      {showQuality && (
        <section
          data-testid="quality-report-card"
          className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-[0_1px_3px_rgba(23,33,43,0.05)] space-y-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-[#17212B]">
                Jammu &amp; Kashmir Territory Coverage &amp; Quality Control
              </h2>
              <p className="text-xs text-[#64748B]">
                Computed strictly from locally verified shards and OpenStreetMap audit metrics.
              </p>
            </div>
            <span
              data-testid="coverage-readiness-pct"
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold tabular-nums border ${
                coverageStats.geographicReadinessPct === 100
                  ? 'bg-emerald-50 text-[#16845B] border-emerald-200'
                  : 'bg-amber-50 text-[#D97706] border-amber-200'
              }`}
            >
              {coverageStats.geographicReadinessPct}% Local Ready ({coverageStats.readyUnits}/
              {coverageStats.requiredUnits} Core Packs)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              className={`rounded-xl border p-3 ${
                coverageStats.jammuDownloaded
                  ? 'bg-emerald-50/50 border-emerald-200'
                  : 'bg-[#F7F8FA] border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#17212B]">Jammu Division (10 Districts)</span>
                <span
                  className={`font-semibold text-[11px] ${
                    coverageStats.jammuDownloaded ? 'text-[#16845B]' : 'text-[#D97706]'
                  }`}
                >
                  {coverageStats.jammuDownloaded ? 'VERIFIED OFFLINE' : 'NOT DOWNLOADED'}
                </span>
              </div>
              <p className="text-[11px] text-[#64748B] mt-1 tabular-nums">
                Verified POIs: {qualityReport?.divisions?.jammu_division_pois?.toLocaleString() ?? '—'}
              </p>
            </div>

            <div
              className={`rounded-xl border p-3 ${
                coverageStats.kashmirDownloaded
                  ? 'bg-emerald-50/50 border-emerald-200'
                  : 'bg-[#F7F8FA] border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#17212B]">Kashmir Division (10 Districts)</span>
                <span
                  className={`font-semibold text-[11px] ${
                    coverageStats.kashmirDownloaded ? 'text-[#16845B]' : 'text-[#D97706]'
                  }`}
                >
                  {coverageStats.kashmirDownloaded ? 'VERIFIED OFFLINE' : 'NOT DOWNLOADED'}
                </span>
              </div>
              <p className="text-[11px] text-[#64748B] mt-1 tabular-nums">
                Verified POIs: {qualityReport?.divisions?.kashmir_division_pois?.toLocaleString() ?? '—'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
            <div className="rounded-xl bg-[#F7F8FA] border border-slate-200 p-2.5">
              <p className="text-[#64748B] font-medium">Road Segments</p>
              <p className="text-base font-bold text-[#17212B]">
                {qualityReport?.roads_summary.total_segments.toLocaleString() ?? '—'}
              </p>
              <p className="text-[11px] text-[#64748B]">
                {qualityReport?.roads_summary.missing_street_names_pct ?? '—'}% unnamed lanes
              </p>
            </div>
            <div className="rounded-xl bg-[#F7F8FA] border border-slate-200 p-2.5">
              <p className="text-[#64748B] font-medium">Buildings &amp; Streets</p>
              <p className="text-base font-bold text-[#17212B]">
                {qualityReport?.buildings_and_landuse.building_footprints.toLocaleString() ?? '—'}
              </p>
              <p className="text-[11px] text-[#64748B]">
                Named streets: {qualityReport?.roads_summary.unique_named_streets.toLocaleString() ?? '—'}
              </p>
            </div>
            <div className="rounded-xl bg-[#F7F8FA] border border-slate-200 p-2.5">
              <p className="text-[#64748B] font-medium">Local POIs</p>
              <p className="text-base font-bold text-[#17212B]">{poiCountLocal.toLocaleString()}</p>
              <p className="text-[11px] text-[#64748B]">
                Hospitals/Pharm: {qualityReport?.pois_summary.hospitals_and_pharmacies ?? '—'}
              </p>
            </div>
            <div className="rounded-xl bg-[#F7F8FA] border border-slate-200 p-2.5">
              <p className="text-[#64748B] font-medium">Routing Graph</p>
              <p
                className={`text-base font-bold ${
                  routingValidatedLocal ? 'text-[#16845B]' : 'text-[#D97706]'
                }`}
              >
                {routingValidatedLocal ? 'VALIDATED' : 'MISSING'}
              </p>
              <p className="text-[11px] text-[#64748B]">
                Connectivity: {qualityReport?.routing_graph_connectivity?.largest_component_pct ?? '—'}%
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] text-[#64748B]">
            <span className="rounded-md bg-[#F7F8FA] border border-slate-200 px-2.5 py-1">
              UT Base (z5–9): Cached in App Shell
            </span>
            <span className="rounded-md bg-[#F7F8FA] border border-slate-200 px-2.5 py-1">
              UT Overview (z5–11): {coverageStats.overviewDownloaded ? 'Verified' : 'Not Downloaded'}
            </span>
            <span className="rounded-md bg-[#F7F8FA] border border-slate-200 px-2.5 py-1">
              District Packs: {coverageStats.downloadedDistricts}/{coverageStats.totalDistricts}
            </span>
          </div>

          {qualityReport && (
            <div className="rounded-xl bg-[#F7F8FA] border border-slate-200 p-3 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-[#17212B]">
                <AlertTriangle className="w-3.5 h-3.5 text-[#D97706]" />
                <span>Identified Coverage Gaps (OpenStreetMap Audit):</span>
              </div>
              <ul className="list-disc pl-4 text-[#64748B] space-y-0.5">
                {qualityReport.known_gaps.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Division Packages */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
          Jammu &amp; Kashmir Division Packages
        </h2>
        <div className="space-y-3">
          {divisionRegions.map((r) => renderRegionCard(r))}
          {overviewRegion && renderRegionCard(overviewRegion)}
        </div>
      </section>

      {/* Individual Districts (20 Districts) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowDistricts(!showDistricts)}
            className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#142A43] hover:text-[#D97706]"
          >
            {showDistricts ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            <span>Individual District Packages (20 Districts)</span>
          </button>

          {showDistricts && (
            <div className="flex gap-1.5">
              {(['all', 'jammu', 'kashmir'] as const).map((div) => (
                <button
                  key={div}
                  type="button"
                  onClick={() => setDistrictDivisionFilter(div)}
                  className={`rounded-full px-3 py-1 text-xs font-medium capitalize border ${
                    districtDivisionFilter === div
                      ? 'bg-[#142A43] text-white border-[#142A43]'
                      : 'bg-white text-[#64748B] border-slate-200'
                  }`}
                >
                  {div === 'all' ? 'All (20)' : `${div} Division`}
                </button>
              ))}
            </div>
          )}
        </div>

        {showDistricts && (
          <div className="space-y-3">{districtRegions.map((r) => renderRegionCard(r))}</div>
        )}
      </section>

      {/* Optional Separate UT: Ladakh */}
      {optionalUtRegions.length > 0 && (
        <section className="space-y-2.5 pt-3 border-t border-slate-200">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Optional Neighboring Union Territory (Ladakh)
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Maintained separately from Jammu &amp; Kashmir UT.
            </p>
          </div>
          {optionalUtRegions.map((r) => renderRegionCard(r))}
        </section>
      )}
    </div>
  );
}
