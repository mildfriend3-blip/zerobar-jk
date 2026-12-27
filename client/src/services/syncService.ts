import { DEFAULT_PREFS, DEFAULT_SOS_PROFILE, db } from '../database/offlineDb';
import offlineManifestFallback from '../data/offlineManifestFallback.json';
import {
  CHECKLISTS_FALLBACK,
  CONNECTIVITY_FALLBACK,
  HELPLINES_FALLBACK,
  JAMMU_CORE_TRANSIT_FALLBACK,
  PHRASES_FALLBACK,
} from '../data/seedBundle';
import { mapApiAssetToMirrorUrl } from '../utils/offlineCdn';
import type {
  ChecklistItem,
  ConnectivityHub,
  CrowdReport,
  Helpline,
  HospitalRecord,
  MapQualityReport,
  OfflineRegion,
  PoiRecord,
  StreetRecord,
  TransitRouteRecord,
  TransitStopRecord,
} from '../types';

export async function ensureClientDefaultsSeeded(): Promise<void> {
  const prefs = await db.user_preferences.get('prefs');
  if (!prefs) await db.user_preferences.put(DEFAULT_PREFS);

  const sos = await db.sos_profile.get('me');
  if (!sos) await db.sos_profile.put(DEFAULT_SOS_PROFILE);

  // Seed lightweight survival tables only if Dexie has never hydrated yet
  if ((await db.survival_phrases.count()) === 0) {
    await db.survival_phrases.bulkPut(PHRASES_FALLBACK);
  }
  if ((await db.helplines.count()) === 0) {
    await db.helplines.bulkPut(HELPLINES_FALLBACK);
  }
  if ((await db.checklists.count()) === 0) {
    await db.checklists.bulkPut(CHECKLISTS_FALLBACK);
  }
  if ((await db.transit_routes.count()) < JAMMU_CORE_TRANSIT_FALLBACK.length) {
    await db.transit_routes.bulkPut(JAMMU_CORE_TRANSIT_FALLBACK);
  }
  if ((await db.connectivity_hubs.count()) < CONNECTIVITY_FALLBACK.length) {
    await db.connectivity_hubs.bulkPut(CONNECTIVITY_FALLBACK);
  }
  const fallbackRegions = (offlineManifestFallback as unknown as { regions?: OfflineRegion[] }).regions ?? [];
  if ((await db.offline_regions.count()) === 0 && fallbackRegions.length > 0) {
    await db.offline_regions.bulkPut(
      fallbackRegions.map((reg) => ({
        ...reg,
        downloaded: false,
        validated: false,
      }))
    );
  }
}

async function fetchJsonSafe<T>(url: string, signal: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(url, { signal });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.includes('application/json') && !url.endsWith('.json')) {
      return null;
    }
    const text = await res.text();
    if (text.trimStart().startsWith('<')) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function syncBootstrapFromServer(): Promise<{
  synced: boolean;
  version: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    let data: {
      version: string;
      pois: PoiRecord[];
      hospitals: HospitalRecord[];
      transit_stops: TransitStopRecord[];
      streets?: StreetRecord[];
      map_quality_report?: MapQualityReport | null;
      transit_routes: TransitRouteRecord[];
      connectivity_hubs: ConnectivityHub[];
      survival_phrases: typeof PHRASES_FALLBACK;
      helplines: Helpline[];
      checklists: ChecklistItem[];
      offline_regions: OfflineRegion[];
      crowd_reports: CrowdReport[];
    } | null = null;

    try {
      const res = await fetch('/api/bootstrap', { signal: controller.signal });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.includes('application/json')) {
        data = await res.json();
      }
    } catch {
      data = null;
    }

    // Vercel / static-host fallback: hydrate directly from bundled manifest + CORS-enabled GitHub JSON extracts
    if (!data) {
      const [mPois, mHosp, mStops, mStreets] = await Promise.all([
        fetchJsonSafe<PoiRecord[]>(mapApiAssetToMirrorUrl('/api/osm/validated-pois.json'), controller.signal),
        fetchJsonSafe<HospitalRecord[]>(mapApiAssetToMirrorUrl('/api/osm/validated-hospitals.json'), controller.signal),
        fetchJsonSafe<TransitStopRecord[]>(mapApiAssetToMirrorUrl('/api/osm/validated-transit-stops.json'), controller.signal),
        fetchJsonSafe<StreetRecord[]>(mapApiAssetToMirrorUrl('/api/osm/validated-streets.json'), controller.signal),
      ]);
      const manifest = offlineManifestFallback as unknown as {
        dataset_version?: string;
        regions?: OfflineRegion[];
      };
      data = {
        version: manifest.dataset_version || '3.0.0',
        pois: mPois ?? [],
        hospitals: mHosp ?? [],
        transit_stops: mStops ?? [],
        streets: mStreets ?? [],
        transit_routes: JAMMU_CORE_TRANSIT_FALLBACK,
        connectivity_hubs: CONNECTIVITY_FALLBACK,
        survival_phrases: PHRASES_FALLBACK,
        helplines: HELPLINES_FALLBACK,
        checklists: CHECKLISTS_FALLBACK,
        offline_regions: manifest.regions ?? [],
        crowd_reports: [],
      };
    }
    clearTimeout(timer);

    await db.transaction(
      'rw',
      [
        db.poi,
        db.hospitals,
        db.transit_stops,
        db.streets,
        db.transit_routes,
        db.connectivity_hubs,
        db.survival_phrases,
        db.helplines,
        db.checklists,
        db.offline_regions,
        db.crowd_reports,
        db.user_preferences,
      ],
      async () => {
        if (data.pois?.length) await db.poi.bulkPut(data.pois);
        if (data.hospitals?.length) await db.hospitals.bulkPut(data.hospitals);
        if (data.transit_stops?.length) await db.transit_stops.bulkPut(data.transit_stops);
        if (data.streets?.length) await db.streets.bulkPut(data.streets);
        if (data.transit_routes?.length) await db.transit_routes.bulkPut(data.transit_routes);
        if (data.connectivity_hubs?.length) await db.connectivity_hubs.bulkPut(data.connectivity_hubs);
        if (data.survival_phrases?.length) await db.survival_phrases.bulkPut(data.survival_phrases);
        if (data.helplines?.length) await db.helplines.bulkPut(data.helplines);
        if (data.checklists?.length) await db.checklists.bulkPut(data.checklists);
        if (data.crowd_reports?.length) await db.crowd_reports.bulkPut(data.crowd_reports);

        // Merge offline_regions while preserving local downloaded/validated status!
        if (data.offline_regions?.length) {
          for (const reg of data.offline_regions) {
            const existing = await db.offline_regions.get(reg.region_id);
            await db.offline_regions.put({
              ...reg,
              downloaded: existing?.downloaded ?? false,
              validated:
                existing?.validated && existing?.local_version === reg.dataset_version
                  ? true
                  : existing?.validated ?? false,
              storage_backend: existing?.storage_backend,
              local_version: existing?.local_version,
              downloaded_at: existing?.downloaded_at,
            });
          }
        }

        const prefs = (await db.user_preferences.get('prefs')) ?? DEFAULT_PREFS;
        await db.user_preferences.put({
          ...prefs,
          dataset_version: data.version,
          last_synced_at: new Date().toISOString(),
        });
      }
    );

    return { synced: true, version: data.version };
  } catch {
    clearTimeout(timer);
    return { synced: false, version: 'offline' };
  }
}

export async function submitOrQueueCrowdReport(
  payload: Omit<CrowdReport, 'id' | 'created_at'>,
  isSimulatedOffline: boolean
): Promise<{ status: 'synced' | 'queued' }> {
  const report: CrowdReport = {
    ...payload,
    id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    created_at: new Date().toISOString(),
  };

  await db.crowd_reports.put(report);

  if (
    (payload.report_type === 'wifi_status' || payload.report_type === 'sim_store_status') &&
    (payload.status_value === 'working' || payload.status_value === 'confirmed')
  ) {
    const hub = await db.connectivity_hubs.get(payload.target_id);
    if (hub) {
      await db.connectivity_hubs.update(payload.target_id, {
        verified_count: hub.verified_count + 1,
      });
    }
  }

  if (navigator.onLine && !isSimulatedOffline) {
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reports: [report] }),
      });
      if (res.ok) {
        const result = (await res.json()) as { updated_hubs?: ConnectivityHub[] };
        if (result.updated_hubs?.length) {
          await db.connectivity_hubs.bulkPut(result.updated_hubs);
        }
        const prefs = (await db.user_preferences.get('prefs')) ?? DEFAULT_PREFS;
        await db.user_preferences.put({
          ...prefs,
          synced_reports_total: (prefs.synced_reports_total ?? 0) + 1,
          last_synced_at: new Date().toISOString(),
        });
        return { status: 'synced' };
      }
    } catch {
      // Fall back to offline outbox queue
    }
  }

  await db.offline_outbox.add({
    id: report.id,
    payload: report,
    created_at: report.created_at,
    synced: 0,
  });

  return { status: 'queued' };
}

export async function flushOfflineOutbox(isSimulatedOffline: boolean): Promise<number> {
  if (!navigator.onLine || isSimulatedOffline) return 0;

  const pending = await db.offline_outbox.where('synced').equals(0).toArray();
  if (pending.length === 0) return 0;

  try {
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reports: pending.map((p) => p.payload) }),
    });
    if (!res.ok) return 0;

    const result = (await res.json()) as {
      saved_count: number;
      updated_hubs?: ConnectivityHub[];
      reports?: CrowdReport[];
    };

    await db.transaction(
      'rw',
      [db.offline_outbox, db.connectivity_hubs, db.crowd_reports, db.user_preferences],
      async () => {
        for (const item of pending) {
          if (item.autoId !== undefined) {
            await db.offline_outbox.update(item.autoId, { synced: 1 });
          }
        }
        if (result.updated_hubs?.length) {
          await db.connectivity_hubs.bulkPut(result.updated_hubs);
        }
        if (result.reports?.length) {
          await db.crowd_reports.bulkPut(result.reports);
        }
        const prefs = (await db.user_preferences.get('prefs')) ?? DEFAULT_PREFS;
        await db.user_preferences.put({
          ...prefs,
          synced_reports_total: (prefs.synced_reports_total ?? 0) + pending.length,
          last_synced_at: new Date().toISOString(),
        });
      }
    );

    return pending.length;
  } catch {
    return 0;
  }
}
