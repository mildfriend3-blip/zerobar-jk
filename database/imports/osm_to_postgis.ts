import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OSM_DIR = path.resolve(__dirname, '../../maps/osm');
const PMTILES_DIR = path.resolve(__dirname, '../../maps/pmtiles');

async function main() {
  const databaseUrl =
    process.env.DATABASE_URL || 'postgres://zerobar:zerobar_dev_password@localhost:5432/zerobar_jk';
  const pool = new Pool({ connectionString: databaseUrl });

  const pois = JSON.parse(fs.readFileSync(path.join(OSM_DIR, 'validated-pois.json'), 'utf-8')) as any[];
  const hospitals = JSON.parse(
    fs.readFileSync(path.join(OSM_DIR, 'validated-hospitals.json'), 'utf-8')
  ) as any[];
  const stops = JSON.parse(
    fs.readFileSync(path.join(OSM_DIR, 'validated-transit-stops.json'), 'utf-8')
  ) as any[];
  const roadsGeo = JSON.parse(
    fs.readFileSync(path.join(OSM_DIR, 'validated-roads.geojson'), 'utf-8')
  ) as { features: any[] };
  const manifest = JSON.parse(
    fs.readFileSync(path.join(PMTILES_DIR, 'offline-regions-manifest.json'), 'utf-8')
  ) as { dataset_version: string; regions: any[] };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    for (const p of pois) {
      await client.query(
        `INSERT INTO poi (
          id, osm_id, osm_type, name, name_hi, name_dogri, category, subcategory, description,
          latitude, longitude, address, phone, opening_hours, source, source_url, verification_status, last_verified_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          category = EXCLUDED.category,
          subcategory = EXCLUDED.subcategory,
          latitude = EXCLUDED.latitude,
          longitude = EXCLUDED.longitude,
          address = EXCLUDED.address,
          phone = EXCLUDED.phone,
          opening_hours = EXCLUDED.opening_hours,
          updated_at = NOW()`,
        [
          p.id,
          p.osm_id,
          p.osm_type,
          p.name,
          p.name_hi,
          p.name_dogri,
          p.category,
          p.subcategory,
          p.description,
          p.latitude,
          p.longitude,
          p.address,
          p.phone,
          p.opening_hours,
          p.source,
          p.source_url,
          p.verification_status,
          p.last_verified_at,
        ]
      );
    }

    for (const h of hospitals) {
      await client.query(
        `INSERT INTO hospitals (
          id, osm_id, hospital_name, hospital_name_hi, latitude, longitude,
          hospital_type, emergency_available, phone_number, address, opening_hours,
          source, source_url, verification_status, last_verified_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        ON CONFLICT (id) DO UPDATE SET
          hospital_name = EXCLUDED.hospital_name,
          hospital_type = EXCLUDED.hospital_type,
          emergency_available = EXCLUDED.emergency_available,
          phone_number = EXCLUDED.phone_number,
          address = EXCLUDED.address,
          opening_hours = EXCLUDED.opening_hours,
          updated_at = NOW()`,
        [
          h.id,
          h.osm_id,
          h.hospital_name,
          h.hospital_name_hi,
          h.latitude,
          h.longitude,
          h.hospital_type,
          h.emergency_available,
          h.phone_number,
          h.address,
          h.opening_hours,
          h.source,
          h.source_url,
          h.verification_status,
          h.last_verified_at,
        ]
      );
    }

    for (const s of stops) {
      await client.query(
        `INSERT INTO transit_stops (
          id, osm_id, stop_name, hindi_name, latitude, longitude,
          stop_category, transport_operators, nearby_landmarks, connected_destinations,
          estimated_fare_note, accessibility, source, source_url, verification_status, last_verified_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        ON CONFLICT (id) DO UPDATE SET
          stop_name = EXCLUDED.stop_name,
          stop_category = EXCLUDED.stop_category,
          updated_at = NOW()`,
        [
          s.id,
          s.osm_id,
          s.stop_name,
          s.hindi_name,
          s.latitude,
          s.longitude,
          s.stop_category,
          s.transport_operators,
          s.nearby_landmarks,
          s.connected_destinations,
          s.estimated_fare_note,
          s.accessibility,
          s.source,
          s.source_url,
          s.verification_status,
          s.last_verified_at,
        ]
      );
    }

    for (const r of roadsGeo.features) {
      const p = r.properties;
      await client.query(
        `INSERT INTO roads (
          id, osm_id, road_name, road_category, geom, road_direction, one_way,
          surface, access_restrictions, pedestrian_accessible, vehicle_accessible, max_speed_kmh
        ) VALUES (
          $1, $2, $3, $4, ST_SetSRID(ST_GeomFromGeoJSON($5), 4326),
          $6, $7, $8, $9, $10, $11, $12
        )
        ON CONFLICT (id) DO NOTHING`,
        [
          p.id,
          p.osm_id,
          p.road_name,
          p.road_category,
          JSON.stringify(r.geometry),
          p.road_direction,
          p.one_way,
          p.surface,
          p.access_restrictions,
          p.pedestrian_accessible,
          p.vehicle_accessible,
          p.max_speed_kmh,
        ]
      );
    }

    for (const reg of manifest.regions) {
      await client.query(
        `INSERT INTO offline_regions (
          region_id, region_name, region_name_hi, description,
          bbox_west, bbox_south, bbox_east, bbox_north,
          pmtiles_path, routing_graph_path, dataset_version,
          pmtiles_size_bytes, routing_size_bytes, download_size_bytes,
          sha256_checksum, routing_sha256, poi_count, road_segment_count, last_updated
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
        ON CONFLICT (region_id) DO UPDATE SET
          dataset_version = EXCLUDED.dataset_version,
          pmtiles_size_bytes = EXCLUDED.pmtiles_size_bytes,
          routing_size_bytes = EXCLUDED.routing_size_bytes,
          download_size_bytes = EXCLUDED.download_size_bytes,
          sha256_checksum = EXCLUDED.sha256_checksum,
          routing_sha256 = EXCLUDED.routing_sha256,
          poi_count = EXCLUDED.poi_count,
          road_segment_count = EXCLUDED.road_segment_count,
          last_updated = EXCLUDED.last_updated`,
        [
          reg.region_id,
          reg.region_name,
          reg.region_name_hi,
          reg.description,
          reg.bbox[0],
          reg.bbox[1],
          reg.bbox[2],
          reg.bbox[3],
          reg.pmtiles_url,
          reg.routing_graph_url,
          reg.dataset_version,
          reg.pmtiles_size_bytes,
          reg.routing_size_bytes,
          reg.download_size_bytes,
          reg.sha256_checksum,
          reg.routing_sha256,
          reg.poi_count,
          reg.road_segment_count,
          reg.last_updated,
        ]
      );
    }

    await client.query(
      `INSERT INTO app_meta (key, value) VALUES ('dataset_version', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [manifest.dataset_version]
    );

    await client.query('COMMIT');
    console.log(
      `[PostGIS Seed] Imported POIs=${pois.length}, Hospitals=${hospitals.length}, Stops=${stops.length}, Roads=${roadsGeo.features.length}, Regions=${manifest.regions.length}`
    );
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[PostGIS Seed] Error:', err.message);
  process.exit(1);
});
