import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  HardDrive,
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
  const [districtDivisionFilter, setDistrictDivisionFilter] = useState<'all' | 'jammu' | 'kashmir'>('all');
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

  // Real calculated coverage dashboard metrics (never hardcoded!)
  const coverageStats = useMemo(() => {
    const jammuDiv = regions.find((r) => r.region_id === 'jammu-division');
    const kashmirDiv = regions.find((r) => r.region_id === 'kashmir-division');
    const jkOverview = regions.find((r) => r.region_id === 'jk-overview');

    const jammuDownloaded = Boolean(jammuDiv?.downloaded && jammuDiv?.validated);
    const kashmirDownloaded = Boolean(kashmirDiv?.downloaded && kashmirDiv?.validated);
    const overviewDownloaded = Boolean(jkOverview?.downloaded && jkOverview?.validated);
    const allDistricts = regions.filter((r) => r.group === 'district');
    const downloadedDistricts = allDistricts.filter((r) => r.downloaded && r.validated).length;

    const requiredUnits = 4; // overview + jammu-division + kashmir-division + routing graph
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
      setStatusMessage('Cannot download new packages while offline. Turn internet ON to download.');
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

      // Fallback if shard lookup didn't match (single region download)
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

      // 1. Download & SHA-256 verify each PMTiles archive shard sequentially
      for (let i = 0; i < effectiveShards.length; i++) {
        const shard = effectiveShards[i];
        const shardKey = `${shard.region_id}.pmtiles`;
        const label =
          effectiveShards.length > 1
            ? `Shard ${i + 1}/${effectiveShards.length}: ${shard.region_name}`
            : `Vector Map: ${shard.region_name}`;

        const alreadyValid =
          Boolean(shard.downloaded && shard.validated && shard.local_version === shard.dataset_version) &&
          (await hasOfflineBinary(shardKey));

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

      // 2. Download & SHA-256 verify complete J&K Binary CSR routing graph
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
              stage: 'Downloading complete J&K A* road routing graph...',
            });
          },
          controller.signal
        );
        lastBackend = routingRes.backend;
      }

      // 3. Persist validated metadata in Dexie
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

    // Check if any PMTiles region remains downloaded; if none, also clear routing graph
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
        className={`rounded-3xl border-2 p-4 shadow-sm space-y-3 ${
          isDownloaded
            ? 'bg-emerald-50/75 border-[#059669]'
            : highlight
              ? 'bg-gradient-to-br from-amber-50 via-white to-orange-50 border-[#D97706] shadow-md'
              : 'bg-white border-slate-300'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex-1 min-w-[200px]">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className={`${highlight ? 'text-lg sm:text-xl' : 'text-base sm:text-lg'} font-black text-[#0F172A]`}>
                {language === 'en' ? reg.region_name : reg.region_name_hi || reg.region_name}
              </h2>
              {isDownloaded && !isOutdated && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#059669] text-white px-2.5 py-0.5 text-[11px] font-black">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  SHA-256 Verified ({reg.storage_backend?.toUpperCase() || 'LOCAL'})
                </span>
              )}
              {isOutdated && (
                <span className="rounded-full bg-amber-500 text-white px-2.5 py-0.5 text-[11px] font-black">
                  Update Available
                </span>
              )}
            </div>
            {reg.description && (
              <p className="text-xs sm:text-sm text-slate-700 font-medium mt-1">{reg.description}</p>
            )}
          </div>

          <div className="text-right text-xs font-extrabold text-slate-700 shrink-0">
            <div>Vector Map: {formatBytes(reg.pmtiles_size_bytes)}</div>
            <div>Routing Graph: {formatBytes(reg.routing_size_bytes)}</div>
            <div className="text-[#0F172A] font-black text-sm mt-0.5">
              Total: {formatBytes(reg.download_size_bytes)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 text-[11px] font-bold text-slate-600">
          <span className="rounded-lg bg-slate-100 px-2 py-1">v{reg.dataset_version}</span>
          <span className="rounded-lg bg-slate-100 px-2 py-1">
            POIs: {reg.poi_count.toLocaleString()}
          </span>
          <span className="rounded-lg bg-slate-100 px-2 py-1">
            Roads: {reg.road_segment_count.toLocaleString()}
          </span>
          <span className="rounded-lg bg-slate-100 px-2 py-1">
            Updated: {new Date(reg.last_updated).toLocaleDateString()}
          </span>
          <span className="rounded-lg bg-slate-100 px-2 py-1 font-mono">
            SHA-256: {reg.sha256_checksum.slice(0, 12)}…
          </span>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          {(!isDownloaded || isOutdated) && (
            <button
              type="button"
              disabled={Boolean(activeRegionId) || isEffectiveOffline}
              onClick={() => handleDownloadRegion(reg)}
              data-testid={highlight ? 'download-all-jk-btn' : `download-btn-${reg.region_id}`}
              className={`inline-flex items-center justify-center gap-2 rounded-2xl ${
                highlight
                  ? 'bg-[#D97706] hover:bg-amber-700 text-white border-b-4 border-amber-900'
                  : 'bg-[#0F172A] hover:bg-slate-800 text-amber-300 border-b-4 border-slate-950'
              } font-black px-5 py-2.5 disabled:opacity-50 active:scale-95 ${
                easyMode ? 'min-h-[64px] text-base' : 'min-h-[46px] text-xs sm:text-sm'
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
                    ? 'Retry Failed Download'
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
                className="inline-flex items-center gap-1.5 rounded-2xl bg-white border-2 border-emerald-500 text-[#059669] px-3.5 py-2 text-xs font-black hover:bg-emerald-50"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Verify Checksum</span>
              </button>
              <button
                type="button"
                disabled={Boolean(activeRegionId) || isEffectiveOffline}
                onClick={() => handleDownloadRegion(reg)}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-900 px-3.5 py-2 text-xs font-black hover:bg-amber-100 disabled:opacity-50"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Redownload</span>
              </button>
              <button
                type="button"
                onClick={() => handleDeleteRegion(reg)}
                data-testid={`delete-btn-${reg.region_id}`}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-red-50 border-2 border-red-300 text-[#DC2626] px-3.5 py-2 text-xs font-black hover:bg-red-100"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete</span>
              </button>
            </>
          )}
        </div>
      </article>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#0F172A]">
            {language === 'en'
              ? '⬇️ DOWNLOAD COMPLETE JAMMU & KASHMIR MAP'
              : '⬇️ संपूर्ण जम्मू-कश्मीर ऑफलाइन मैप डाउनलोड'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 font-medium">
            OpenStreetMap PMTiles vector shards + Binary A* routing graph for the entire Jammu &amp; Kashmir UT stored locally in OPFS / IndexedDB.
          </p>
        </div>
        <SpeakButton
          id="downloads-intro"
          text="यहाँ से पूरे जम्मू और कश्मीर का ऑफलाइन मैप और रास्ता पैक एक बटन में डाउनलोड करें। दोनों संभाग और सभी 20 जिले बिना इंटरनेट काम करेंगे।"
          uiLang={language}
          easyMode={easyMode}
        />
      </div>

      {/* Browser Storage Quota Banner */}
      <section className="rounded-3xl bg-white border-2 border-slate-300 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-slate-100 flex items-center justify-center text-[#0F172A]">
            <HardDrive className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-black uppercase text-slate-500">Device Offline Storage Quota</p>
            <p className="text-sm sm:text-base font-black text-[#0F172A]">
              Used: {formatBytes(quota.usageBytes)} • Available:{' '}
              {quota.quotaBytes > 0 ? formatBytes(quota.availableBytes) : 'Browser managed'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowQuality(!showQuality)}
            data-testid="toggle-quality-report-btn"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 px-3 py-1.5 text-xs font-black text-[#0F172A]"
          >
            <BarChart3 className="w-4 h-4 text-[#D97706]" />
            <span>{showQuality ? 'Hide Coverage & Quality Control' : 'Coverage & Quality Control'}</span>
          </button>
          {statusMessage && (
            <span
              data-testid="download-status-msg"
              className="text-xs font-black px-3 py-1.5 rounded-xl bg-amber-100 text-amber-950 border border-amber-400"
            >
              {statusMessage}
            </span>
          )}
        </div>
      </section>

      {/* Active Download Progress Bar */}
      {progress && activeRegionId && (
        <section
          data-testid="download-progress-card"
          className="rounded-3xl bg-[#0F172A] text-white border-2 border-[#D97706] p-4 space-y-2.5 shadow-lg"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-black">
            <span>{progress.stage}</span>
            <span className="text-amber-300">
              {progress.percent}% • {formatBytes(progress.loaded)} / {formatBytes(progress.total)}
            </span>
          </div>
          <div className="w-full h-3.5 rounded-full bg-slate-700 overflow-hidden">
            <div
              className="h-full bg-[#059669] transition-all"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-300">
            <span>Speed: {formatSpeed(progress.speedBps)}</span>
            <span>
              Remaining: {formatBytes(Math.max(0, progress.total - progress.loaded))}
            </span>
          </div>
          <button
            type="button"
            onClick={handlePauseDownload}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 text-[#0F172A] px-3.5 py-1.5 text-xs font-black"
          >
            <PauseCircle className="w-4 h-4" />
            <span>Pause Download</span>
          </button>
        </section>
      )}

      {/* MASTER ONE-TAP J&K DOWNLOAD CARD */}
      {masterRegion && (
        <section className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-[#D97706]">
            <Compass className="w-4 h-4" />
            <span>Recommended • Complete Union Territory Package</span>
          </div>
          {renderRegionCard(masterRegion, true)}
        </section>
      )}

      {/* REAL COVERAGE & QUALITY CONTROL DASHBOARD */}
      {showQuality && (
        <section
          data-testid="quality-report-card"
          className="rounded-3xl bg-white border-2 border-[#0F172A] p-4 shadow-md space-y-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-black text-[#0F172A]">
                Jammu &amp; Kashmir Territory Coverage &amp; Quality Control
              </h2>
              <p className="text-[11px] text-slate-600 font-semibold">
                Calculated from actual verified local shards in OPFS/IndexedDB &amp; Geofabrik OSM audit.
              </p>
            </div>
            <div className="text-right">
              <span
                data-testid="coverage-readiness-pct"
                className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-black ${
                  coverageStats.geographicReadinessPct === 100
                    ? 'bg-emerald-100 text-[#059669] border border-emerald-400'
                    : 'bg-amber-100 text-amber-900 border border-amber-400'
                }`}
              >
                {coverageStats.geographicReadinessPct}% Local Ready ({coverageStats.readyUnits}/{coverageStats.requiredUnits} Core Packs)
              </span>
            </div>
          </div>

          {/* Division Readiness Matrix */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              className={`rounded-2xl border-2 p-3 ${
                coverageStats.jammuDownloaded
                  ? 'bg-emerald-50 border-[#059669]'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-black text-[#0F172A]">Jammu Division (10 Districts)</span>
                <span
                  className={`font-black text-[11px] ${
                    coverageStats.jammuDownloaded ? 'text-[#059669]' : 'text-amber-700'
                  }`}
                >
                  {coverageStats.jammuDownloaded ? 'VERIFIED OFFLINE' : 'NOT DOWNLOADED'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mt-1">
                Verified POIs: {qualityReport?.divisions?.jammu_division_pois?.toLocaleString() ?? '—'}
              </p>
            </div>

            <div
              className={`rounded-2xl border-2 p-3 ${
                coverageStats.kashmirDownloaded
                  ? 'bg-emerald-50 border-[#059669]'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-black text-[#0F172A]">Kashmir Division (10 Districts)</span>
                <span
                  className={`font-black text-[11px] ${
                    coverageStats.kashmirDownloaded ? 'text-[#059669]' : 'text-amber-700'
                  }`}
                >
                  {coverageStats.kashmirDownloaded ? 'VERIFIED OFFLINE' : 'NOT DOWNLOADED'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mt-1">
                Verified POIs: {qualityReport?.divisions?.kashmir_division_pois?.toLocaleString() ?? '—'}
              </p>
            </div>
          </div>

          {/* Core Component Health Matrix */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
              <p className="text-slate-500 font-bold">Road Segments</p>
              <p className="text-base font-black">
                {qualityReport?.roads_summary.total_segments.toLocaleString() ?? '—'}
              </p>
              <p className="text-[11px] text-amber-700 font-bold">
                {qualityReport?.roads_summary.missing_street_names_pct ?? '—'}% unnamed lanes
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
              <p className="text-slate-500 font-bold">Buildings &amp; Named Streets</p>
              <p className="text-base font-black">
                {qualityReport?.buildings_and_landuse.building_footprints.toLocaleString() ?? '—'}
              </p>
              <p className="text-[11px] text-slate-600">
                Named streets: {qualityReport?.roads_summary.unique_named_streets.toLocaleString() ?? '—'}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
              <p className="text-slate-500 font-bold">Local POI Dataset</p>
              <p className="text-base font-black">{poiCountLocal.toLocaleString()}</p>
              <p className="text-[11px] text-slate-600">
                Hospitals/Pharm: {qualityReport?.pois_summary.hospitals_and_pharmacies ?? '—'}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
              <p className="text-slate-500 font-bold">Routing Graph</p>
              <p
                className={`text-base font-black ${
                  routingValidatedLocal ? 'text-[#059669]' : 'text-amber-700'
                }`}
              >
                {routingValidatedLocal ? 'VALIDATED' : 'MISSING'}
              </p>
              <p className="text-[11px] text-slate-600">
                Connectivity: {qualityReport?.routing_graph_connectivity?.largest_component_pct ?? '—'}%
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] font-bold">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1">
              UT Base (z5–9): Cached in App Shell
            </span>
            <span className="rounded-lg bg-slate-100 px-2.5 py-1">
              UT Overview (z5–11): {coverageStats.overviewDownloaded ? 'Verified' : 'Not Downloaded'}
            </span>
            <span className="rounded-lg bg-slate-100 px-2.5 py-1">
              Local Fonts/Glyphs: Noto Sans PBF Bundled
            </span>
            <span className="rounded-lg bg-slate-100 px-2.5 py-1">
              Extra District Packs: {coverageStats.downloadedDistricts}/{coverageStats.totalDistricts}
            </span>
          </div>

          {qualityReport && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 space-y-1">
              <div className="flex items-center gap-1.5 font-black text-amber-950">
                <AlertTriangle className="w-3.5 h-3.5 text-[#D97706]" />
                <span>Identified Coverage Gaps (Honest OSM Audit):</span>
              </div>
              <ul className="list-disc pl-4 text-slate-700 space-y-0.5">
                {qualityReport.known_gaps.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* OPTIONAL REGIONAL DIVISION PACKAGES */}
      <section className="space-y-3">
        <h2 className="text-sm font-black uppercase tracking-wider text-slate-700">
          Division &amp; Base Packages (Jammu &amp; Kashmir)
        </h2>
        {divisionRegions.map((r) => renderRegionCard(r))}
        {overviewRegion && renderRegionCard(overviewRegion)}
      </section>

      {/* OPTIONAL 20 INDIVIDUAL DISTRICT PACKAGES */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowDistricts(!showDistricts)}
            className="inline-flex items-center gap-2 text-sm font-black uppercase tracking-wider text-[#0F172A] hover:text-[#D97706]"
          >
            {showDistricts ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            <span>Individual District Packs (20 Districts — Optional Zoom Detail)</span>
          </button>

          {showDistricts && (
            <div className="flex gap-1.5">
              {(['all', 'jammu', 'kashmir'] as const).map((div) => (
                <button
                  key={div}
                  type="button"
                  onClick={() => setDistrictDivisionFilter(div)}
                  className={`rounded-xl px-2.5 py-1 text-xs font-black capitalize border ${
                    districtDivisionFilter === div
                      ? 'bg-[#0F172A] text-amber-300 border-[#0F172A]'
                      : 'bg-white text-slate-700 border-slate-300'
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

      {/* OPTIONAL SEPARATE TERRITORY: LADAKH UT */}
      {optionalUtRegions.length > 0 && (
        <section className="space-y-2.5 pt-2 border-t-2 border-slate-200">
          <div>
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-600">
              Optional Neighboring Union Territory (Separate from J&amp;K)
            </h2>
            <p className="text-xs text-slate-500 font-medium">
              Ladakh UT (Leh &amp; Kargil) is maintained as a separate optional archive and is never substituted for Jammu &amp; Kashmir.
            </p>
          </div>
          {optionalUtRegions.map((r) => renderRegionCard(r))}
        </section>
      )}
    </div>
  );
}
