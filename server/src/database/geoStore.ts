import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import {
  queryHospitalsPostGIS,
  queryNearbyPoisPostGIS,
  queryTransitStopsPostGIS,
  queryVectorTilePostGIS,
} from '../gis/postgisQueries.js';
import {
  CHECKLISTS_DATA,
  CONNECTIVITY_HUBS_DATA,
  HELPLINES_DATA,
  SURVIVAL_PHRASES_DATA,
  TRANSIT_ROUTES_DATA,
} from '../services/survivalData.js';
import { haversineKm } from '../utils/geo.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../../..');
const OSM_DIR = path.join(ROOT_DIR, 'maps/osm');
const PMTILES_DIR = path.join(ROOT_DIR, 'maps/pmtiles');
const ROUTING_DIR = path.join(ROOT_DIR, 'maps/routing');
const SERVER_DATA_DIR = path.resolve(__dirname, '../../data');

fs.mkdirSync(SERVER_DATA_DIR, { recursive: true });
const REPORTS_JSON_PATH = path.join(SERVER_DATA_DIR, 'crowd_reports.json');

export interface CrowdReportInput {
  id?: string;
  report_type:
    | 'bus_stop_availability'
    | 'transport_disruption'
    | 'fare_alert'
    | 'hospital_info'
    | 'wifi_status'
    | 'sim_store_status'
    | 'map_correction';
  target_id: string;
  status_value: string;
  note?: string;
  latitude?: number | null;
  longitude?: number | null;
  created_at?: string;
}

class GeoStore {
  private pool: Pool | null = null;
  private pgConnected = false;

  // Cached validated OSM files (for fast fallback if PostgreSQL is not running)
  private poisCache: any[] = [];
  private hospitalsCache: any[] = [];
  private stopsCache: any[] = [];
  private streetsCache: any[] = [];
  private qualityReportCache: any = null;
  private manifestCache: any = { dataset_version: '2.0.0', regions: [] };
  private reportsCache: any[] = [];

  async init(): Promise<void> {
    this.loadLocalOsmExtracts();

    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      console.warn(
        '[GeoStore] DATABASE_URL not set — running validated OSM JSON fallback (no SQLite). Configure PostgreSQL+PostGIS for full PostGIS mode.'
      );
      return;
    }

    try {
      const candidate = new Pool({
        connectionString: dbUrl,
        connectionTimeoutMillis: 2500,
      });
      await candidate.query('SELECT PostGIS_Version()');
      this.pool = candidate;
      this.pgConnected = true;
      console.log('[GeoStore] Connected to PostgreSQL + PostGIS as geographical source of truth.');
    } catch (err) {
      console.warn(
        `[GeoStore] PostgreSQL/PostGIS unreachable (${(err as Error).message}). Using validated OSM JSON fallback.`
      );
      this.pgConnected = false;
    }
  }

  private loadLocalOsmExtracts(): void {
    const readJson = (p: string, fallback: any) => {
      if (!fs.existsSync(p)) return fallback;
      try {
        return JSON.parse(fs.readFileSync(p, 'utf-8'));
      } catch {
        return fallback;
      }
    };

    this.poisCache = readJson(path.join(OSM_DIR, 'validated-pois.json'), []);
    this.hospitalsCache = readJson(path.join(OSM_DIR, 'validated-hospitals.json'), []);
    this.stopsCache = readJson(path.join(OSM_DIR, 'validated-transit-stops.json'), []);
    this.streetsCache = readJson(path.join(OSM_DIR, 'validated-streets.json'), []);
    this.qualityReportCache = readJson(path.join(OSM_DIR, 'map-quality-report.json'), null);
    this.manifestCache = readJson(path.join(PMTILES_DIR, 'offline-regions-manifest.json'), {
      dataset_version: '2.0.0',
      regions: [],
    });
    this.reportsCache = readJson(REPORTS_JSON_PATH, []);
  }

  getStorageMode(): 'postgis' | 'osm-file-fallback' {
    return this.pgConnected ? 'postgis' : 'osm-file-fallback';
  }

  getDatasetVersion(): string {
    return this.manifestCache?.dataset_version || '2.0.0';
  }

  getOfflineManifest() {
    this.manifestCache = fs.existsSync(path.join(PMTILES_DIR, 'offline-regions-manifest.json'))
      ? JSON.parse(
          fs.readFileSync(path.join(PMTILES_DIR, 'offline-regions-manifest.json'), 'utf-8')
        )
      : this.manifestCache;
    return this.manifestCache;
  }

  async getOfflineRegions() {
    if (this.pgConnected && this.pool) {
      const res = await this.pool.query(
        `SELECT region_id, region_name, region_name_hi, description,
                ARRAY[bbox_west, bbox_south, bbox_east, bbox_north] AS bbox,
                pmtiles_path AS pmtiles_url, routing_graph_path AS routing_graph_url,
                dataset_version, pmtiles_size_bytes, routing_size_bytes, download_size_bytes,
                sha256_checksum, routing_sha256, poi_count, road_segment_count, last_updated
         FROM offline_regions ORDER BY download_size_bytes DESC`
      );
      if (res.rows.length > 0) return res.rows;
    }
    return this.getOfflineManifest().regions || [];
  }

  async getPois(opts: { category?: string; subcategory?: string; q?: string; page?: number; limit?: number }) {
    const limit = Math.min(Math.max(opts.limit ?? 100, 1), 35000);
    const page = Math.max(opts.page ?? 1, 1);
    const offset = (page - 1) * limit;

    if (this.pgConnected && this.pool) {
      const where: string[] = [];
      const params: unknown[] = [];
      if (opts.category && opts.category !== 'all') {
        params.push(opts.category);
        where.push(`category = $${params.length}`);
      }
      if (opts.subcategory) {
        params.push(opts.subcategory);
        where.push(`subcategory = $${params.length}`);
      }
      if (opts.q) {
        params.push(`%${opts.q}%`);
        where.push(`(name ILIKE $${params.length} OR COALESCE(address, '') ILIKE $${params.length})`);
      }
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const countRes = await this.pool.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM poi ${whereSql}`,
        params
      );
      params.push(limit, offset);
      const rowsRes = await this.pool.query(
        `SELECT * FROM poi ${whereSql} ORDER BY name ASC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params
      );
      return { total: Number(countRes.rows[0]?.cnt ?? 0), page, limit, pois: rowsRes.rows };
    }

    let list = this.poisCache;
    if (opts.category && opts.category !== 'all') {
      list = list.filter((p) => p.category === opts.category);
    }
    if (opts.subcategory) {
      list = list.filter((p) => p.subcategory === opts.subcategory);
    }
    if (opts.q) {
      const q = opts.q.toLowerCase();
      list = list.filter(
        (p) =>
          (p.name || '').toLowerCase().includes(q) ||
          (p.address || '').toLowerCase().includes(q) ||
          (p.subcategory || '').toLowerCase().includes(q)
      );
    }
    return {
      total: list.length,
      page,
      limit,
      pois: list.slice(offset, offset + limit),
    };
  }

  async getNearbyPois(lat: number, lng: number, radiusKm: number, category?: string, limit = 50) {
    if (this.pgConnected && this.pool) {
      return queryNearbyPoisPostGIS(this.pool, lat, lng, radiusKm * 1000, category, limit);
    }

    let list = this.poisCache;
    if (category && category !== 'all') {
      list = list.filter((p) => p.category === category);
    }
    return list
      .map((p) => ({
        ...p,
        distance_km: Number(haversineKm(lat, lng, p.latitude, p.longitude).toFixed(3)),
      }))
      .filter((p) => p.distance_km <= radiusKm)
      .sort((a, b) => a.distance_km - b.distance_km)
      .slice(0, limit);
  }

  async getHospitals(opts: {
    lat?: number;
    lng?: number;
    radiusKm?: number;
    type?: string;
    q?: string;
    limit?: number;
  }) {
    if (this.pgConnected && this.pool) {
      return queryHospitalsPostGIS(this.pool, {
        lat: opts.lat,
        lng: opts.lng,
        radiusMeters: opts.radiusKm ? opts.radiusKm * 1000 : undefined,
        hospitalType: opts.type,
        q: opts.q,
        limit: opts.limit,
      });
    }

    const hasGeo = Number.isFinite(opts.lat) && Number.isFinite(opts.lng);
    let list = this.hospitalsCache;
    if (opts.type && opts.type !== 'all') {
      list = list.filter((h) => h.hospital_type === opts.type);
    }
    if (opts.q) {
      const q = opts.q.toLowerCase();
      list = list.filter(
        (h) =>
          (h.hospital_name || '').toLowerCase().includes(q) ||
          (h.address || '').toLowerCase().includes(q)
      );
    }

    const mapped = list.map((h) => ({
      ...h,
      distance_km: hasGeo
        ? Number(haversineKm(opts.lat!, opts.lng!, h.latitude, h.longitude).toFixed(3))
        : null,
    }));

    const filtered =
      hasGeo && opts.radiusKm && opts.radiusKm > 0
        ? mapped.filter((h) => h.distance_km !== null && h.distance_km <= opts.radiusKm!)
        : mapped;

    filtered.sort((a, b) => {
      if (hasGeo && a.distance_km !== null && b.distance_km !== null) {
        return a.distance_km - b.distance_km;
      }
      return (a.hospital_name || '').localeCompare(b.hospital_name || '');
    });

    return filtered.slice(0, opts.limit ?? 200);
  }

  async getTransitStops(opts: {
    lat?: number;
    lng?: number;
    radiusKm?: number;
    category?: string;
    q?: string;
    limit?: number;
  }) {
    if (this.pgConnected && this.pool) {
      return queryTransitStopsPostGIS(this.pool, {
        lat: opts.lat,
        lng: opts.lng,
        radiusMeters: opts.radiusKm ? opts.radiusKm * 1000 : undefined,
        category: opts.category,
        q: opts.q,
        limit: opts.limit,
      });
    }

    const hasGeo = Number.isFinite(opts.lat) && Number.isFinite(opts.lng);
    let list = this.stopsCache;
    if (opts.category && opts.category !== 'all') {
      list = list.filter((s) => s.stop_category === opts.category);
    }
    if (opts.q) {
      const q = opts.q.toLowerCase();
      list = list.filter(
        (s) =>
          (s.stop_name || '').toLowerCase().includes(q) ||
          (s.nearby_landmarks || '').toLowerCase().includes(q)
      );
    }
    const mapped = list.map((s) => ({
      ...s,
      distance_km: hasGeo
        ? Number(haversineKm(opts.lat!, opts.lng!, s.latitude, s.longitude).toFixed(3))
        : null,
    }));
    const filtered =
      hasGeo && opts.radiusKm && opts.radiusKm > 0
        ? mapped.filter((s) => s.distance_km !== null && s.distance_km <= opts.radiusKm!)
        : mapped;
    filtered.sort((a, b) =>
      hasGeo && a.distance_km !== null && b.distance_km !== null
        ? a.distance_km - b.distance_km
        : (a.stop_name || '').localeCompare(b.stop_name || '')
    );
    return filtered.slice(0, opts.limit ?? 200);
  }

  getTransitRoutes(opts: { origin?: string; dest?: string; type?: string }) {
    let list = TRANSIT_ROUTES_DATA;
    if (opts.origin) {
      const o = opts.origin.toLowerCase();
      list = list.filter(
        (r) => r.origin_id.toLowerCase() === o || r.origin_name.toLowerCase().includes(o)
      );
    }
    if (opts.dest) {
      const d = opts.dest.toLowerCase();
      list = list.filter(
        (r) => r.dest_id.toLowerCase() === d || r.dest_name.toLowerCase().includes(d)
      );
    }
    if (opts.type) {
      list = list.filter((r) => r.transport_type === opts.type);
    }
    return list;
  }

  getConnectivityHubs(type?: string) {
    const reports = this.reportsCache;
    const hubs = CONNECTIVITY_HUBS_DATA.map((h) => {
      const extraVerified = reports.filter(
        (r) =>
          r.target_id === h.id &&
          (r.report_type === 'wifi_status' || r.report_type === 'sim_store_status') &&
          (r.status_value === 'working' || r.status_value === 'confirmed')
      ).length;
      return { ...h, verified_count: h.verified_count + extraVerified };
    });
    if (type && type !== 'all') {
      return hubs.filter((h) => h.hub_type === type);
    }
    return hubs;
  }

  async getReports(limit = 50) {
    if (this.pgConnected && this.pool) {
      const res = await this.pool.query(
        `SELECT * FROM crowd_reports ORDER BY created_at DESC LIMIT $1`,
        [limit]
      );
      return res.rows;
    }
    return [...this.reportsCache]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  }

  async saveReports(items: CrowdReportInput[]) {
    const normalized = items.map((item) => ({
      id: item.id || `rep-${crypto.randomUUID().slice(0, 12)}`,
      report_type: item.report_type,
      target_id: item.target_id,
      status_value: item.status_value,
      note: (item.note ?? '').slice(0, 280),
      latitude: item.latitude ?? null,
      longitude: item.longitude ?? null,
      created_at: item.created_at || new Date().toISOString(),
    }));

    let insertedCount = 0;

    if (this.pgConnected && this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        for (const r of normalized) {
          const res = await client.query(
            `INSERT INTO crowd_reports (id, report_type, target_id, status_value, note, latitude, longitude, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
             ON CONFLICT (id) DO NOTHING`,
            [
              r.id,
              r.report_type,
              r.target_id,
              r.status_value,
              r.note,
              r.latitude,
              r.longitude,
              r.created_at,
            ]
          );
          if ((res.rowCount ?? 0) > 0) insertedCount += 1;
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    } else {
      const existingIds = new Set(this.reportsCache.map((r) => r.id));
      for (const r of normalized) {
        if (!existingIds.has(r.id)) {
          this.reportsCache.unshift(r);
          existingIds.add(r.id);
          insertedCount += 1;
        }
      }
      fs.writeFileSync(REPORTS_JSON_PATH, JSON.stringify(this.reportsCache.slice(0, 500), null, 2));
    }

    const recent = await this.getReports(50);
    return {
      saved_count: insertedCount,
      received_count: normalized.length,
      deduplicated_count: normalized.length - insertedCount,
      reports: recent,
      updated_hubs: this.getConnectivityHubs(),
    };
  }

  getStreets(q?: string) {
    if (!q) return this.streetsCache;
    const ql = q.toLowerCase();
    return this.streetsCache.filter(
      (s) => s.name.toLowerCase().includes(ql) || (s.name_hi || '').toLowerCase().includes(ql)
    );
  }

  getQualityReport() {
    return this.qualityReportCache;
  }

  async getBootstrapPayload() {
    const manifest = this.getOfflineManifest();
    const poisRes = await this.getPois({ limit: 30000 });
    const hospitals = await this.getHospitals({ limit: 2000 });
    const transitStops = await this.getTransitStops({ limit: 2000 });
    const reports = await this.getReports(50);

    return {
      version: this.getDatasetVersion(),
      storage_mode: this.getStorageMode(),
      attribution: 'Map data © OpenStreetMap contributors (ODbL) via Geofabrik',
      pois: poisRes.pois,
      hospitals,
      transit_stops: transitStops,
      streets: this.streetsCache,
      map_quality_report: this.qualityReportCache,
      transit_routes: TRANSIT_ROUTES_DATA,
      connectivity_hubs: this.getConnectivityHubs(),
      survival_phrases: SURVIVAL_PHRASES_DATA,
      helplines: HELPLINES_DATA,
      checklists: CHECKLISTS_DATA,
      offline_regions: manifest.regions || [],
      crowd_reports: reports,
    };
  }

  async getMvtTile(z: number, x: number, y: number): Promise<Buffer | null> {
    if (this.pgConnected && this.pool) {
      return queryVectorTilePostGIS(this.pool, z, x, y);
    }
    return null;
  }

  resolveOfflineAssetPath(kind: 'pmtiles' | 'routing', filename: string): string | null {
    const safeName = path.basename(filename);
    const dir = kind === 'pmtiles' ? PMTILES_DIR : ROUTING_DIR;
    const fullPath = path.join(dir, safeName);
    if (!fs.existsSync(fullPath)) return null;
    return fullPath;
  }
}

export const geoStore = new GeoStore();
