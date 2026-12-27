-- ZeroBar J&K — PostgreSQL + PostGIS Geographical Schema
-- Source of truth for Jammu & surrounding areas (OSM ODbL + verified official sources)

CREATE EXTENSION IF NOT EXISTS postgis;

-- A. Points of Interest (POIs)
CREATE TABLE IF NOT EXISTS poi (
  id TEXT PRIMARY KEY,
  osm_id BIGINT,
  osm_type TEXT,
  name TEXT NOT NULL,
  name_hi TEXT,
  name_dogri TEXT,
  category TEXT NOT NULL,
  subcategory TEXT,
  description TEXT,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN 32.0 AND 34.0),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN 74.0 AND 76.0),
  geom GEOGRAPHY(Point, 4326) GENERATED ALWAYS AS (
    ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
  ) STORED,
  geom_3857 GEOMETRY(Point, 3857) GENERATED ALWAYS AS (
    ST_Transform(ST_SetSRID(ST_MakePoint(longitude, latitude), 4326), 3857)
  ) STORED,
  address TEXT,
  phone TEXT,
  opening_hours TEXT,
  source TEXT NOT NULL DEFAULT 'OpenStreetMap',
  source_url TEXT,
  verification_status TEXT NOT NULL DEFAULT 'osm_sourced'
    CHECK (verification_status IN ('officially_verified', 'osm_sourced', 'community_reported', 'unverified')),
  last_verified_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_poi_geom ON poi USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_poi_geom_3857 ON poi USING GIST (geom_3857);
CREATE INDEX IF NOT EXISTS idx_poi_category ON poi (category, subcategory);

-- B. Roads (Routable OpenStreetMap Road Network)
CREATE TABLE IF NOT EXISTS roads (
  id TEXT PRIMARY KEY,
  osm_id BIGINT,
  road_name TEXT,
  road_category TEXT NOT NULL,
  geom GEOMETRY(LineString, 4326) NOT NULL,
  geom_3857 GEOMETRY(LineString, 3857) GENERATED ALWAYS AS (
    ST_Transform(geom, 3857)
  ) STORED,
  road_direction TEXT DEFAULT 'both',
  one_way BOOLEAN NOT NULL DEFAULT FALSE,
  surface TEXT,
  access_restrictions TEXT,
  pedestrian_accessible BOOLEAN NOT NULL DEFAULT TRUE,
  vehicle_accessible BOOLEAN NOT NULL DEFAULT TRUE,
  max_speed_kmh INTEGER,
  source TEXT NOT NULL DEFAULT 'OpenStreetMap',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_roads_geom ON roads USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_roads_geom_3857 ON roads USING GIST (geom_3857);
CREATE INDEX IF NOT EXISTS idx_roads_category ON roads (road_category);

-- C. Transit Stops (Taxi, Auto, Shared Cab, Bus, E-Bus, Matador, Railway, Airport)
CREATE TABLE IF NOT EXISTS transit_stops (
  id TEXT PRIMARY KEY,
  osm_id BIGINT,
  stop_name TEXT NOT NULL,
  hindi_name TEXT,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN 32.0 AND 34.0),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN 74.0 AND 76.0),
  location GEOGRAPHY(Point, 4326) GENERATED ALWAYS AS (
    ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
  ) STORED,
  geom_3857 GEOMETRY(Point, 3857) GENERATED ALWAYS AS (
    ST_Transform(ST_SetSRID(ST_MakePoint(longitude, latitude), 4326), 3857)
  ) STORED,
  stop_category TEXT NOT NULL CHECK (
    stop_category IN (
      'taxi_stand', 'auto_stand', 'shared_taxi_stand',
      'bus_stand', 'bus_stop', 'ebus_stop', 'matador_stop',
      'railway_station', 'airport_terminal'
    )
  ),
  transport_operators TEXT,
  nearby_landmarks TEXT,
  connected_destinations TEXT,
  estimated_fare_note TEXT,
  accessibility TEXT,
  source TEXT NOT NULL DEFAULT 'OpenStreetMap',
  source_url TEXT,
  verification_status TEXT NOT NULL DEFAULT 'osm_sourced'
    CHECK (verification_status IN ('officially_verified', 'osm_sourced', 'community_reported', 'unverified')),
  last_verified_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transit_stops_loc ON transit_stops USING GIST (location);
CREATE INDEX IF NOT EXISTS idx_transit_stops_3857 ON transit_stops USING GIST (geom_3857);
CREATE INDEX IF NOT EXISTS idx_transit_stops_cat ON transit_stops (stop_category);

-- D. Transit Routes
CREATE TABLE IF NOT EXISTS transit_routes (
  id TEXT PRIMARY KEY,
  origin_id TEXT NOT NULL,
  origin_name TEXT NOT NULL,
  origin_hi TEXT NOT NULL,
  dest_id TEXT NOT NULL,
  dest_name TEXT NOT NULL,
  dest_hi TEXT NOT NULL,
  route_geom GEOMETRY(LineString, 4326),
  intermediate_stops JSONB NOT NULL DEFAULT '[]'::jsonb,
  transport_type TEXT NOT NULL CHECK (
    transport_type IN ('matador', 'ebus', 'auto', 'shared_auto', 'shared_cab', 'taxi', 'train')
  ),
  route_label TEXT NOT NULL,
  estimated_fare_min INTEGER,
  estimated_fare_max INTEGER,
  fare_status TEXT NOT NULL DEFAULT 'estimated' CHECK (fare_status IN ('estimated', 'official', 'not_verified')),
  overcharge_warning_above INTEGER,
  estimated_duration_mins INTEGER,
  boarding_location TEXT NOT NULL,
  boarding_location_hi TEXT NOT NULL,
  audio_script_hi TEXT NOT NULL,
  transfer_note TEXT,
  source TEXT NOT NULL DEFAULT 'ZeroBar Jammu Field Survey & JKSRTC Reference',
  verification_status TEXT NOT NULL DEFAULT 'community_reported'
    CHECK (verification_status IN ('officially_verified', 'osm_sourced', 'community_reported', 'unverified')),
  last_verified_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transit_routes_geom ON transit_routes USING GIST (route_geom);
CREATE INDEX IF NOT EXISTS idx_transit_routes_od ON transit_routes (origin_id, dest_id);

-- E. Hospitals & Emergency Medical Facilities
CREATE TABLE IF NOT EXISTS hospitals (
  id TEXT PRIMARY KEY,
  osm_id BIGINT,
  hospital_name TEXT NOT NULL,
  hospital_name_hi TEXT,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN 32.0 AND 34.0),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN 74.0 AND 76.0),
  location GEOGRAPHY(Point, 4326) GENERATED ALWAYS AS (
    ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
  ) STORED,
  geom_3857 GEOMETRY(Point, 3857) GENERATED ALWAYS AS (
    ST_Transform(ST_SetSRID(ST_MakePoint(longitude, latitude), 4326), 3857)
  ) STORED,
  hospital_type TEXT NOT NULL CHECK (
    hospital_type IN ('government_hospital', 'private_hospital', 'medical_college', 'clinic', 'emergency_facility', 'pharmacy', 'hospital')
  ),
  emergency_available BOOLEAN,
  phone_number TEXT,
  address TEXT,
  opening_hours TEXT,
  source TEXT NOT NULL DEFAULT 'OpenStreetMap',
  source_url TEXT,
  verification_status TEXT NOT NULL DEFAULT 'osm_sourced'
    CHECK (verification_status IN ('officially_verified', 'osm_sourced', 'community_reported', 'unverified')),
  last_verified_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hospitals_loc ON hospitals USING GIST (location);
CREATE INDEX IF NOT EXISTS idx_hospitals_3857 ON hospitals USING GIST (geom_3857);
CREATE INDEX IF NOT EXISTS idx_hospitals_type ON hospitals (hospital_type);

-- F. Offline Regions (PMTiles Archives + Routing Graph Metadata)
CREATE TABLE IF NOT EXISTS offline_regions (
  region_id TEXT PRIMARY KEY,
  region_name TEXT NOT NULL,
  region_name_hi TEXT,
  description TEXT,
  bbox_west DOUBLE PRECISION NOT NULL,
  bbox_south DOUBLE PRECISION NOT NULL,
  bbox_east DOUBLE PRECISION NOT NULL,
  bbox_north DOUBLE PRECISION NOT NULL,
  bounds GEOMETRY(Polygon, 4326) GENERATED ALWAYS AS (
    ST_MakeEnvelope(bbox_west, bbox_south, bbox_east, bbox_north, 4326)
  ) STORED,
  pmtiles_path TEXT NOT NULL,
  routing_graph_path TEXT NOT NULL,
  dataset_version TEXT NOT NULL,
  pmtiles_size_bytes BIGINT NOT NULL,
  routing_size_bytes BIGINT NOT NULL,
  download_size_bytes BIGINT NOT NULL,
  sha256_checksum TEXT NOT NULL,
  routing_sha256 TEXT NOT NULL,
  poi_count INTEGER NOT NULL DEFAULT 0,
  road_segment_count INTEGER NOT NULL DEFAULT 0,
  last_updated TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_offline_regions_bounds ON offline_regions USING GIST (bounds);

-- G. Crowd Reports (Deduplicated Offline Sync)
CREATE TABLE IF NOT EXISTS crowd_reports (
  id TEXT PRIMARY KEY,
  report_type TEXT NOT NULL CHECK (
    report_type IN (
      'bus_stop_availability', 'transport_disruption', 'fare_alert',
      'hospital_info', 'wifi_status', 'sim_store_status', 'map_correction'
    )
  ),
  target_id TEXT NOT NULL,
  status_value TEXT NOT NULL,
  note TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crowd_reports_target ON crowd_reports (target_id, created_at DESC);

-- H. Connectivity Hubs & Survival Metadata
CREATE TABLE IF NOT EXISTS connectivity_hubs (
  id TEXT PRIMARY KEY,
  osm_id BIGINT,
  name TEXT NOT NULL,
  name_hi TEXT NOT NULL,
  area TEXT NOT NULL,
  hub_type TEXT NOT NULL CHECK (hub_type IN ('free_wifi', 'postpaid_sim', 'local_sim_kyc', 'cyber_cafe', 'tourist_center')),
  carrier TEXT NOT NULL,
  landmark TEXT NOT NULL,
  landmark_hi TEXT NOT NULL,
  open_hours TEXT,
  requirements_note TEXT NOT NULL,
  phone TEXT,
  verified_count INTEGER NOT NULL DEFAULT 0,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  location GEOGRAPHY(Point, 4326) GENERATED ALWAYS AS (
    ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
  ) STORED,
  source TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'community_reported',
  last_verified_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_connectivity_loc ON connectivity_hubs USING GIST (location);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- I. Buildings & Landuse Footprints
CREATE TABLE IF NOT EXISTS buildings (
  id TEXT PRIMARY KEY,
  name TEXT,
  building_kind TEXT NOT NULL DEFAULT 'building',
  levels INTEGER,
  geom GEOMETRY(Polygon, 4326) NOT NULL,
  geom_3857 GEOMETRY(Polygon, 3857) GENERATED ALWAYS AS (
    ST_Transform(geom, 3857)
  ) STORED,
  source TEXT NOT NULL DEFAULT 'OpenStreetMap'
);

CREATE INDEX IF NOT EXISTS idx_buildings_geom ON buildings USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_buildings_3857 ON buildings USING GIST (geom_3857);

-- J. Named Street Geocoding Index
CREATE TABLE IF NOT EXISTS streets_index (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_hi TEXT,
  road_category TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  segment_count INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL DEFAULT 'OpenStreetMap'
);
