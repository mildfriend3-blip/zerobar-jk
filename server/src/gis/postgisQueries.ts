import { Pool } from 'pg';

export async function queryNearbyPoisPostGIS(
  pool: Pool,
  lat: number,
  lng: number,
  radiusMeters: number,
  category?: string,
  limit = 50
) {
  const params: unknown[] = [lng, lat, radiusMeters, limit];
  const catFilter = category ? `AND category = $5` : '';
  if (category) params.push(category);

  const sql = `
    SELECT
      id, osm_id, osm_type, name, name_hi, name_dogri, category, subcategory,
      description, latitude, longitude, address, phone, opening_hours,
      source, source_url, verification_status, last_verified_at, updated_at,
      ROUND((ST_Distance(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) / 1000.0)::numeric, 3) AS distance_km
    FROM poi
    WHERE ST_DWithin(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $3)
      ${catFilter}
    ORDER BY distance_km ASC
    LIMIT $4
  `;
  const res = await pool.query(sql, params);
  return res.rows;
}

export async function queryHospitalsPostGIS(
  pool: Pool,
  opts: {
    lat?: number;
    lng?: number;
    radiusMeters?: number;
    hospitalType?: string;
    q?: string;
    limit?: number;
  }
) {
  const hasGeo = Number.isFinite(opts.lat) && Number.isFinite(opts.lng);
  const limit = Math.min(opts.limit ?? 100, 200);
  const params: unknown[] = [];
  const where: string[] = [];

  if (hasGeo) {
    params.push(opts.lng, opts.lat);
    if (opts.radiusMeters && opts.radiusMeters > 0) {
      params.push(opts.radiusMeters);
      where.push(
        `ST_DWithin(location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $${params.length})`
      );
    }
  }

  if (opts.hospitalType && opts.hospitalType !== 'all') {
    params.push(opts.hospitalType);
    where.push(`hospital_type = $${params.length}`);
  }

  if (opts.q) {
    params.push(`%${opts.q}%`);
    where.push(`(hospital_name ILIKE $${params.length} OR COALESCE(address, '') ILIKE $${params.length})`);
  }

  params.push(limit);
  const limitIdx = params.length;

  const distExpr = hasGeo
    ? `ROUND((ST_Distance(location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) / 1000.0)::numeric, 3) AS distance_km`
    : `NULL::double precision AS distance_km`;

  const orderBy = hasGeo ? `ORDER BY distance_km ASC` : `ORDER BY hospital_name ASC`;
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const sql = `
    SELECT id, osm_id, hospital_name, hospital_name_hi, latitude, longitude,
           hospital_type, emergency_available, phone_number, address, opening_hours,
           source, source_url, verification_status, last_verified_at, ${distExpr}
    FROM hospitals
    ${whereSql}
    ${orderBy}
    LIMIT $${limitIdx}
  `;
  const res = await pool.query(sql, params);
  return res.rows;
}

export async function queryTransitStopsPostGIS(
  pool: Pool,
  opts: {
    lat?: number;
    lng?: number;
    radiusMeters?: number;
    category?: string;
    q?: string;
    limit?: number;
  }
) {
  const hasGeo = Number.isFinite(opts.lat) && Number.isFinite(opts.lng);
  const limit = Math.min(opts.limit ?? 100, 200);
  const params: unknown[] = [];
  const where: string[] = [];

  if (hasGeo) {
    params.push(opts.lng, opts.lat);
    if (opts.radiusMeters && opts.radiusMeters > 0) {
      params.push(opts.radiusMeters);
      where.push(
        `ST_DWithin(location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $${params.length})`
      );
    }
  }

  if (opts.category && opts.category !== 'all') {
    params.push(opts.category);
    where.push(`stop_category = $${params.length}`);
  }

  if (opts.q) {
    params.push(`%${opts.q}%`);
    where.push(`(stop_name ILIKE $${params.length} OR COALESCE(nearby_landmarks, '') ILIKE $${params.length})`);
  }

  params.push(limit);
  const limitIdx = params.length;

  const distExpr = hasGeo
    ? `ROUND((ST_Distance(location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) / 1000.0)::numeric, 3) AS distance_km`
    : `NULL::double precision AS distance_km`;

  const orderBy = hasGeo ? `ORDER BY distance_km ASC` : `ORDER BY stop_name ASC`;
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const sql = `
    SELECT id, osm_id, stop_name, hindi_name, latitude, longitude,
           stop_category, transport_operators, nearby_landmarks, connected_destinations,
           estimated_fare_note, accessibility, source, source_url, verification_status,
           last_verified_at, ${distExpr}
    FROM transit_stops
    ${whereSql}
    ${orderBy}
    LIMIT $${limitIdx}
  `;
  const res = await pool.query(sql, params);
  return res.rows;
}

export async function queryVectorTilePostGIS(pool: Pool, z: number, x: number, y: number): Promise<Buffer> {
  const res = await pool.query<{ mvt: Buffer }>(
    `SELECT get_zerobar_mvt_tile($1, $2, $3) AS mvt`,
    [z, x, y]
  );
  return res.rows[0]?.mvt ?? Buffer.alloc(0);
}
