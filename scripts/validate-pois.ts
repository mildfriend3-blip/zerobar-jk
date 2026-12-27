import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OSM_DIR = path.resolve(__dirname, '../maps/osm');

interface RawOsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  nodes?: number[];
  geometry?: Array<{ lat: number; lon: number }>;
  tags?: Record<string, string>;
}

const VALID_LAT_MIN = 32.5;
const VALID_LAT_MAX = 33.05;
const VALID_LON_MIN = 74.7;
const VALID_LON_MAX = 75.18;

const PRIORITY_LOCALITIES = [
  'Jammu',
  'Gandhi Nagar',
  'Trikuta Nagar',
  'Channi Himmat',
  'Bahu',
  'Jewel',
  'Bikram',
  'Raghunath',
  'BC Road',
  'Tawi',
  'Satwari',
  'Nagrota',
  'Jagti',
  'Bari Brahmana',
  'Vijaypur',
  'Samba',
  'Katra',
];

function isValidCoord(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= VALID_LAT_MIN &&
    lat <= VALID_LAT_MAX &&
    lon >= VALID_LON_MIN &&
    lon <= VALID_LON_MAX
  );
}

function getCoords(el: RawOsmElement): { lat: number; lon: number } | null {
  if (typeof el.lat === 'number' && typeof el.lon === 'number') {
    return isValidCoord(el.lat, el.lon) ? { lat: el.lat, lon: el.lon } : null;
  }
  if (el.center && typeof el.center.lat === 'number' && typeof el.center.lon === 'number') {
    return isValidCoord(el.center.lat, el.center.lon)
      ? { lat: el.center.lat, lon: el.center.lon }
      : null;
  }
  return null;
}

function buildAddress(tags: Record<string, string>): string | null {
  const parts = [
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:suburb'] || tags['addr:locality'],
    tags['addr:city'] || tags['addr:district'],
    tags['addr:postcode'],
  ].filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  return tags['addr:full'] ?? null;
}

function classifyHospitalType(
  tags: Record<string, string>
):
  | 'government_hospital'
  | 'private_hospital'
  | 'medical_college'
  | 'clinic'
  | 'emergency_facility'
  | 'pharmacy'
  | 'hospital' {
  const amenity = tags.amenity || tags.healthcare || '';
  const nameLower = (tags.name || '').toLowerCase();
  const opType = (tags['operator:type'] || tags.operator || '').toLowerCase();

  if (amenity === 'pharmacy' || tags.shop === 'chemist') return 'pharmacy';
  if (amenity === 'clinic' || amenity === 'doctors' || amenity === 'doctor') return 'clinic';
  if (nameLower.includes('medical college') || nameLower.includes('gmc') || nameLower.includes('aiims')) {
    return 'medical_college';
  }
  if (tags.emergency === 'yes' || amenity === 'ambulance_station') return 'emergency_facility';
  if (
    opType.includes('government') ||
    opType.includes('public') ||
    nameLower.includes('govt') ||
    nameLower.includes('government') ||
    nameLower.includes('district hospital')
  ) {
    return 'government_hospital';
  }
  if (opType.includes('private')) return 'private_hospital';
  return 'hospital';
}

function classifyPoiCategory(tags: Record<string, string>): { category: string; subcategory: string } {
  if (tags.aeroway === 'aerodrome') return { category: 'airport', subcategory: 'airport_terminal' };
  if (tags.railway === 'station' || tags.railway === 'halt') return { category: 'railway', subcategory: 'railway_station' };
  if (tags.railway === 'level_crossing') return { category: 'transport', subcategory: 'railway_crossing' };
  if (tags.amenity === 'bus_station') return { category: 'transport', subcategory: 'bus_stand' };
  if (tags.highway === 'bus_stop' || tags.public_transport === 'platform' || tags.public_transport === 'stop_position') {
    const nameLower = (tags.name || '').toLowerCase();
    if (nameLower.includes('matador')) return { category: 'transport', subcategory: 'matador_stop' };
    if (nameLower.includes('e-bus') || nameLower.includes('ebus') || nameLower.includes('smart city')) {
      return { category: 'transport', subcategory: 'ebus_stop' };
    }
    return { category: 'transport', subcategory: 'bus_stop' };
  }
  if (tags.amenity === 'taxi') return { category: 'transport', subcategory: 'taxi_stand' };
  if (tags.amenity === 'parking') return { category: 'parking', subcategory: 'parking' };

  if (tags.amenity === 'hospital' || tags.healthcare === 'hospital' || tags.amenity === 'ambulance_station') {
    return { category: 'hospital', subcategory: classifyHospitalType(tags) };
  }
  if (tags.amenity === 'clinic' || tags.amenity === 'doctors' || tags.healthcare === 'clinic' || tags.healthcare === 'doctor') {
    return { category: 'hospital', subcategory: 'clinic' };
  }
  if (tags.amenity === 'pharmacy' || tags.healthcare === 'pharmacy' || tags.shop === 'chemist') {
    return { category: 'pharmacy', subcategory: 'pharmacy' };
  }

  if (tags.amenity === 'police') return { category: 'police', subcategory: 'police_station' };
  if (tags.amenity === 'fire_station') return { category: 'fire_station', subcategory: 'fire_station' };
  if (tags.amenity === 'townhall' || tags.amenity === 'courthouse' || tags.office === 'government') {
    return { category: 'govt_office', subcategory: tags.amenity || 'government_office' };
  }
  if (tags.amenity === 'post_office') return { category: 'post_office', subcategory: 'post_office' };
  if (tags.amenity === 'atm' || tags.amenity === 'bank') return { category: 'atm_bank', subcategory: tags.amenity };
  if (tags.amenity === 'toilets') return { category: 'toilets', subcategory: 'public_toilet' };

  if (tags.amenity === 'fuel') return { category: 'fuel', subcategory: 'petrol_pump' };
  if (tags.amenity === 'restaurant' || tags.amenity === 'cafe' || tags.amenity === 'fast_food') {
    return { category: 'restaurant', subcategory: tags.amenity };
  }
  if (tags.tourism === 'hotel' || tags.tourism === 'guest_house' || tags.tourism === 'hostel') {
    return { category: 'hotel', subcategory: tags.tourism };
  }
  if (tags.shop || tags.amenity === 'marketplace') {
    return { category: 'shop', subcategory: tags.shop || 'marketplace' };
  }
  if (tags.amenity === 'university' || tags.amenity === 'college' || tags.amenity === 'school') {
    return { category: 'education', subcategory: tags.amenity };
  }
  if (tags.amenity === 'place_of_worship') return { category: 'religious', subcategory: tags.religion || 'place_of_worship' };
  if (tags.tourism === 'information') return { category: 'tourist_info', subcategory: 'tourist_information' };
  if (tags.tourism === 'attraction') return { category: 'landmark', subcategory: 'attraction' };
  if (tags.place) return { category: 'place', subcategory: tags.place };
  if (tags['addr:housenumber']) return { category: 'address', subcategory: 'housenumber' };
  if (tags.highway && tags.name) return { category: 'landmark', subcategory: 'road_junction' };
  return { category: 'other', subcategory: 'poi' };
}

function classifyBuildingKind(tags: Record<string, string>): string {
  const b = (tags.building || '').toLowerCase();
  if (tags.amenity === 'hospital' || b === 'hospital') return 'hospital';
  if (tags.amenity === 'school' || tags.amenity === 'college' || tags.amenity === 'university' || b === 'school' || b === 'university') {
    return 'education';
  }
  if (tags.railway === 'station' || b === 'train_station') return 'station';
  if (tags.amenity === 'bus_station' || b === 'transportation') return 'terminal';
  if (tags.office === 'government' || tags.amenity === 'townhall' || b === 'government' || b === 'public') {
    return 'government';
  }
  if (tags.shop || b === 'commercial' || b === 'retail') return 'commercial';
  if (b === 'apartments' || b === 'house' || b === 'residential') return 'residential';
  return 'building';
}

function main() {
  const rawPoisPath = path.join(OSM_DIR, 'raw-pois.json');
  const rawRoadsPath = path.join(OSM_DIR, 'raw-roads.json');
  const rawBuildingsPath = path.join(OSM_DIR, 'raw-buildings-landuse.json');
  const rawWaterRailPath = path.join(OSM_DIR, 'raw-water-rail.json');

  if (!fs.existsSync(rawPoisPath) || !fs.existsSync(rawRoadsPath)) {
    throw new Error('Missing raw OSM files. Run `npm run osm:ingest` first.');
  }

  const rawPois = JSON.parse(fs.readFileSync(rawPoisPath, 'utf-8')) as { elements: RawOsmElement[] };
  const validatedPois: any[] = [];
  const validatedHospitals: any[] = [];
  const validatedTransitStops: any[] = [];
  const seenIds = new Set<string>();
  const nowIso = new Date().toISOString();

  for (const el of rawPois.elements) {
    const tags = el.tags ?? {};
    const coords = getCoords(el);
    if (!coords) continue;

    const id = `osm-${el.type}-${el.id}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const { category, subcategory } = classifyPoiCategory(tags);
    const address = buildAddress(tags);
    const name =
      tags.name ||
      tags['name:en'] ||
      (address ? `${address}` : null) ||
      tags.operator ||
      `${subcategory.replace(/_/g, ' ')} (${el.id})`;
    const name_hi = tags['name:hi'] ?? null;
    const source_url = `https://www.openstreetmap.org/${el.type}/${el.id}`;
    const phone = tags.phone || tags['contact:phone'] || null;
    const opening_hours = tags.opening_hours ?? null;

    const poiRecord = {
      id,
      osm_id: el.id,
      osm_type: el.type,
      name,
      name_hi,
      name_dogri: null,
      category,
      subcategory,
      description: tags.description || null,
      latitude: Number(coords.lat.toFixed(6)),
      longitude: Number(coords.lon.toFixed(6)),
      address,
      phone,
      opening_hours,
      source: 'OpenStreetMap',
      source_url,
      verification_status: 'osm_sourced',
      last_verified_at: nowIso,
      updated_at: nowIso,
    };

    validatedPois.push(poiRecord);

    if (category === 'hospital' || category === 'pharmacy') {
      validatedHospitals.push({
        id,
        osm_id: el.id,
        hospital_name: name,
        hospital_name_hi: name_hi,
        latitude: poiRecord.latitude,
        longitude: poiRecord.longitude,
        hospital_type: classifyHospitalType(tags),
        emergency_available: tags.emergency === 'yes' ? true : tags.emergency === 'no' ? false : null,
        phone_number: phone,
        address,
        opening_hours,
        source: 'OpenStreetMap',
        source_url,
        verification_status: 'osm_sourced',
        last_verified_at: nowIso,
      });
    }

    if (
      (category === 'transport' && subcategory !== 'railway_crossing') ||
      category === 'railway' ||
      category === 'airport'
    ) {
      const stopCategory =
        subcategory === 'railway_station'
          ? 'railway_station'
          : subcategory === 'airport_terminal'
            ? 'airport_terminal'
            : subcategory === 'bus_stand'
              ? 'bus_stand'
              : subcategory === 'taxi_stand'
                ? 'taxi_stand'
                : subcategory === 'matador_stop'
                  ? 'matador_stop'
                  : subcategory === 'ebus_stop'
                    ? 'ebus_stop'
                    : 'bus_stop';

      validatedTransitStops.push({
        id,
        osm_id: el.id,
        stop_name: name,
        hindi_name: name_hi,
        latitude: poiRecord.latitude,
        longitude: poiRecord.longitude,
        stop_category: stopCategory,
        transport_operators: tags.operator || tags.network || null,
        nearby_landmarks: address,
        connected_destinations: null,
        estimated_fare_note: 'Fare not verified on OSM stop tag — check Transit Fare Decoder',
        accessibility: tags.wheelchair ?? null,
        source: 'OpenStreetMap',
        source_url,
        verification_status: 'osm_sourced',
        last_verified_at: nowIso,
      });
    }
  }

  // Validate Roads & Build Offline Street Geocoding Index
  const rawRoads = JSON.parse(fs.readFileSync(rawRoadsPath, 'utf-8')) as { elements: RawOsmElement[] };
  const nodeMap = new Map<number, [number, number]>();
  for (const el of rawRoads.elements) {
    if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
      nodeMap.set(el.id, [Number(el.lon.toFixed(6)), Number(el.lat.toFixed(6))]);
    }
  }

  const roadFeatures: any[] = [];
  const streetMap = new Map<
    string,
    {
      id: string;
      name: string;
      name_hi: string | null;
      road_category: string;
      latSum: number;
      lonSum: number;
      count: number;
    }
  >();

  let unnamedRoadCount = 0;
  let bridgeCount = 0;
  let tunnelCount = 0;
  let pedestrianCount = 0;

  for (const el of rawRoads.elements) {
    if (el.type !== 'way' || !el.nodes || el.nodes.length < 2) continue;
    const tags = el.tags ?? {};
    const highway = tags.highway;
    if (!highway) continue;

    const coords: Array<[number, number]> = [];
    for (const nid of el.nodes) {
      const pt = nodeMap.get(nid);
      if (pt) coords.push(pt);
    }
    if (coords.length < 2) continue;

    const onewayTag = tags.oneway;
    const isOneWay =
      onewayTag === 'yes' || onewayTag === '1' || onewayTag === '-1' || tags.junction === 'roundabout';
    const reverseOnly = onewayTag === '-1';
    const footOnly = ['footway', 'path', 'pedestrian', 'steps', 'cycleway'].includes(highway);
    const vehicleAccess = !footOnly && tags.motor_vehicle !== 'no' && tags.access !== 'no';
    const pedestrianAccess = highway !== 'motorway' && highway !== 'motorway_link' && tags.foot !== 'no';

    if (footOnly) pedestrianCount++;
    if (tags.bridge && tags.bridge !== 'no') bridgeCount++;
    if (tags.tunnel && tags.tunnel !== 'no') tunnelCount++;

    const roadName = tags.name || tags.ref || null;
    if (!roadName) unnamedRoadCount++;

    const parsedMaxSpeed = tags.maxspeed ? parseInt(tags.maxspeed, 10) : NaN;
    const defaultSpeed =
      highway.startsWith('motorway') || highway.startsWith('trunk')
        ? 60
        : highway.startsWith('primary')
          ? 45
          : highway.startsWith('secondary')
            ? 35
            : highway.startsWith('tertiary')
              ? 30
              : footOnly
                ? 5
                : 22;

    roadFeatures.push({
      type: 'Feature',
      properties: {
        id: `osm-way-${el.id}`,
        osm_id: el.id,
        road_name: roadName,
        road_name_hi: tags['name:hi'] ?? null,
        road_category: highway,
        service_type: tags.service ?? null,
        bridge: Boolean(tags.bridge && tags.bridge !== 'no'),
        tunnel: Boolean(tags.tunnel && tags.tunnel !== 'no'),
        one_way: isOneWay,
        road_direction: reverseOnly ? 'reverse' : isOneWay ? 'forward' : 'both',
        surface: tags.surface ?? null,
        access_restrictions: tags.access ?? null,
        pedestrian_accessible: pedestrianAccess,
        vehicle_accessible: vehicleAccess,
        max_speed_kmh: Number.isFinite(parsedMaxSpeed) ? parsedMaxSpeed : defaultSpeed,
      },
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
    });

    if (roadName) {
      const mid = coords[Math.floor(coords.length / 2)];
      const key = `${roadName.toLowerCase()}::${highway}`;
      const existing = streetMap.get(key);
      if (existing) {
        existing.latSum += mid[1];
        existing.lonSum += mid[0];
        existing.count += 1;
      } else {
        streetMap.set(key, {
          id: `st-${streetMap.size + 1}`,
          name: roadName,
          name_hi: tags['name:hi'] ?? null,
          road_category: highway,
          latSum: mid[1],
          lonSum: mid[0],
          count: 1,
        });
      }
    }
  }

  const validatedStreets = Array.from(streetMap.values()).map((s) => ({
    id: s.id,
    name: s.name,
    name_hi: s.name_hi,
    road_category: s.road_category,
    latitude: Number((s.latSum / s.count).toFixed(6)),
    longitude: Number((s.lonSum / s.count).toFixed(6)),
    segment_count: s.count,
    source: 'OpenStreetMap',
  }));

  // Validate Buildings, Parks & Landuse
  const buildingFeatures: any[] = [];
  const landuseFeatures: any[] = [];
  if (fs.existsSync(rawBuildingsPath)) {
    const rawBL = JSON.parse(fs.readFileSync(rawBuildingsPath, 'utf-8')) as {
      elements: RawOsmElement[];
    };
    for (const el of rawBL.elements) {
      if (el.type !== 'way' || !el.geometry || el.geometry.length < 3) continue;
      const coords = el.geometry.map((g) => [Number(g.lon.toFixed(6)), Number(g.lat.toFixed(6))]);
      const first = coords[0];
      const last = coords[coords.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) coords.push(first);
      if (coords.length < 4) continue;

      const tags = el.tags ?? {};
      if (tags.building) {
        buildingFeatures.push({
          type: 'Feature',
          properties: {
            id: `osm-bld-${el.id}`,
            name: tags.name ?? null,
            building_kind: classifyBuildingKind(tags),
            levels: tags['building:levels'] ? Number(tags['building:levels']) : null,
          },
          geometry: { type: 'Polygon', coordinates: [coords] },
        });
      } else {
        const luKind = tags.leisure
          ? 'park'
          : tags.amenity === 'parking'
            ? 'parking'
            : tags.landuse || 'open_space';
        landuseFeatures.push({
          type: 'Feature',
          properties: {
            id: `osm-lu-${el.id}`,
            name: tags.name ?? null,
            kind: luKind,
          },
          geometry: { type: 'Polygon', coordinates: [coords] },
        });
      }
    }
  }

  // Validate Water & Railways
  const waterFeatures: any[] = [];
  const railFeatures: any[] = [];
  if (fs.existsSync(rawWaterRailPath)) {
    const rawWR = JSON.parse(fs.readFileSync(rawWaterRailPath, 'utf-8')) as {
      elements: RawOsmElement[];
    };
    for (const el of rawWR.elements) {
      if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue;
      const coords = el.geometry.map((g) => [Number(g.lon.toFixed(6)), Number(g.lat.toFixed(6))]);
      const tags = el.tags ?? {};
      if (tags.railway === 'rail') {
        railFeatures.push({
          type: 'Feature',
          properties: { id: `osm-way-${el.id}`, name: tags.name ?? null },
          geometry: { type: 'LineString', coordinates: coords },
        });
      } else {
        const isClosed =
          coords.length >= 4 &&
          coords[0][0] === coords[coords.length - 1][0] &&
          coords[0][1] === coords[coords.length - 1][1] &&
          tags.natural === 'water';
        waterFeatures.push({
          type: 'Feature',
          properties: { id: `osm-way-${el.id}`, name: tags.name ?? null },
          geometry: {
            type: isClosed ? 'Polygon' : 'LineString',
            coordinates: isClosed ? [coords] : coords,
          },
        });
      }
    }
  }

  // Build Map-Quality & Coverage Report
  const poiCountsByCategory: Record<string, number> = {};
  for (const p of validatedPois) {
    poiCountsByCategory[p.category] = (poiCountsByCategory[p.category] || 0) + 1;
  }
  const roadCountsByCategory: Record<string, number> = {};
  for (const r of roadFeatures) {
    const cat = r.properties.road_category;
    roadCountsByCategory[cat] = (roadCountsByCategory[cat] || 0) + 1;
  }
  const localityHits: Record<string, number> = {};
  for (const loc of PRIORITY_LOCALITIES) {
    const lLower = loc.toLowerCase();
    const hits =
      validatedPois.filter((p) => (p.name || '').toLowerCase().includes(lLower)).length +
      validatedStreets.filter((s) => s.name.toLowerCase().includes(lLower)).length;
    localityHits[loc] = hits;
  }

  const qualityReport = {
    generated_at: nowIso,
    source: 'OpenStreetMap (ODbL)',
    bbox: [VALID_LON_MIN, VALID_LAT_MIN, VALID_LON_MAX, VALID_LAT_MAX],
    roads_summary: {
      total_segments: roadFeatures.length,
      named_segments: roadFeatures.length - unnamedRoadCount,
      unnamed_segments: unnamedRoadCount,
      missing_street_names_pct: Number(((unnamedRoadCount / Math.max(1, roadFeatures.length)) * 100).toFixed(1)),
      unique_named_streets: validatedStreets.length,
      pedestrian_and_footpath_segments: pedestrianCount,
      bridge_segments: bridgeCount,
      tunnel_segments: tunnelCount,
      by_category: roadCountsByCategory,
    },
    buildings_and_landuse: {
      building_footprints: buildingFeatures.length,
      parks_and_landuse_polygons: landuseFeatures.length,
      waterways_and_water_bodies: waterFeatures.length,
      railway_lines: railFeatures.length,
    },
    pois_summary: {
      total_pois: validatedPois.length,
      hospitals_and_pharmacies: validatedHospitals.length,
      transit_stops: validatedTransitStops.length,
      by_category: poiCountsByCategory,
    },
    priority_locality_hits: localityHits,
    known_gaps: [
      'Unnamed residential lanes in outer colonies lack OSM name=* tags.',
      'Building footprints are sparse outside central Jammu, Katra & university campuses in OSM.',
      'Many OSM medical/shop POIs lack verified phone=* and opening_hours=* tags (marked unverified rather than invented).',
    ],
  };

  fs.writeFileSync(path.join(OSM_DIR, 'validated-pois.json'), JSON.stringify(validatedPois, null, 2));
  fs.writeFileSync(
    path.join(OSM_DIR, 'validated-hospitals.json'),
    JSON.stringify(validatedHospitals, null, 2)
  );
  fs.writeFileSync(
    path.join(OSM_DIR, 'validated-transit-stops.json'),
    JSON.stringify(validatedTransitStops, null, 2)
  );
  fs.writeFileSync(
    path.join(OSM_DIR, 'validated-streets.json'),
    JSON.stringify(validatedStreets, null, 2)
  );
  fs.writeFileSync(
    path.join(OSM_DIR, 'validated-roads.geojson'),
    JSON.stringify({ type: 'FeatureCollection', features: roadFeatures })
  );
  fs.writeFileSync(
    path.join(OSM_DIR, 'validated-buildings.geojson'),
    JSON.stringify({ type: 'FeatureCollection', features: buildingFeatures })
  );
  fs.writeFileSync(
    path.join(OSM_DIR, 'validated-landuse.geojson'),
    JSON.stringify({ type: 'FeatureCollection', features: landuseFeatures })
  );
  fs.writeFileSync(
    path.join(OSM_DIR, 'validated-water.geojson'),
    JSON.stringify({ type: 'FeatureCollection', features: waterFeatures })
  );
  fs.writeFileSync(
    path.join(OSM_DIR, 'validated-railways.geojson'),
    JSON.stringify({ type: 'FeatureCollection', features: railFeatures })
  );
  fs.writeFileSync(
    path.join(OSM_DIR, 'map-quality-report.json'),
    JSON.stringify(qualityReport, null, 2)
  );

  console.log(
    `[OSM Validate] POIs=${validatedPois.length}, Streets=${validatedStreets.length}, Roads=${roadFeatures.length} (unnamed=${qualityReport.roads_summary.missing_street_names_pct}%), Buildings=${buildingFeatures.length}, Landuse=${landuseFeatures.length}`
  );
}

main();
