import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OSM_DIR = path.resolve(__dirname, '../maps/osm');

fs.mkdirSync(OSM_DIR, { recursive: true });

// Full Jammu, Satwari, Trikuta Nagar, Channi Himmat, Nagrota, Jagti,
// Bari Brahmana, Vijaypur, Samba, CU Jammu, and Katra coverage polygon
const BBOX = '32.52,74.73,33.03,75.15';

// Priority urban polygons for detailed building footprints & parks
const JAMMU_URBAN_BBOX = '32.64,74.78,32.78,74.94';
const KATRA_URBAN_BBOX = '32.96,74.90,33.02,74.97';
const SAMBA_BARI_BBOX = '32.53,74.88,32.67,75.14';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

async function queryOverpass(query: string, label: string): Promise<{ elements: any[] }> {
  let lastError: Error | null = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      console.log(`[OSM Ingest] Querying ${label} via ${endpoint}...`);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 90000);
      const body = new URLSearchParams({ data: query });
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'ZeroBar-JK-Offline-GIS/2.1 (OpenStreetMap ODbL ingestion)',
        },
        body: body.toString(),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) {
        throw new Error(`Overpass HTTP ${res.status}: ${await res.text()}`);
      }
      const json = (await res.json()) as { elements?: any[] };
      console.log(`[OSM Ingest] ${label}: received ${json.elements?.length ?? 0} elements.`);
      return { elements: json.elements ?? [] };
    } catch (err) {
      lastError = err as Error;
      console.warn(`[OSM Ingest] ${endpoint} failed for ${label}: ${lastError.message}`);
    }
  }
  throw lastError ?? new Error(`Failed to fetch ${label}`);
}

async function main() {
  // 1. Expanded POIs: Transport, Health, Public Services, Daily Needs, Places & Addresses
  const poiQuery = `
[out:json][timeout:80];
(
  nwr["amenity"~"^(hospital|clinic|doctors|pharmacy|ambulance_station|police|fire_station|townhall|courthouse|post_office|bank|atm|toilets|fuel|bus_station|taxi|parking|restaurant|cafe|fast_food|marketplace|college|school|university|place_of_worship)$"](${BBOX});
  nwr["healthcare"~"^(hospital|clinic|doctor|pharmacy)$"](${BBOX});
  nwr["office"="government"](${BBOX});
  nwr["shop"~"^(supermarket|convenience|mall|department_store|chemist|bakery|grocery)$"](${BBOX});
  nwr["highway"="bus_stop"](${BBOX});
  nwr["public_transport"~"^(station|platform|stop_position)$"](${BBOX});
  nwr["railway"~"^(station|halt|level_crossing)$"](${BBOX});
  nwr["aeroway"="aerodrome"](${BBOX});
  nwr["tourism"~"^(information|attraction|hotel|guest_house|hostel)$"](${BBOX});
  node["place"~"^(city|town|suburb|village|locality|neighbourhood|quarter)$"](${BBOX});
  nwr["addr:housenumber"](${JAMMU_URBAN_BBOX});
  nwr["name"~"Jewel|Bikram|Vikram|Raghunath|Bahu Plaza|Satwari|Channi Himmat|Trikuta Nagar|Gandhi Nagar|BC Road|Central University|AIIMS|SMGS|GMC",i](${BBOX});
);
out center tags;
`.trim();

  const poisData = await queryOverpass(poiQuery, 'All POIs, Services, Daily Needs & Places');
  fs.writeFileSync(path.join(OSM_DIR, 'raw-pois.json'), JSON.stringify(poisData, null, 2));

  // 2. Every Mapped Road, Lane, Alley, Service Road, Footpath, Bridge, Crossing
  const rawRoadsPath = path.join(OSM_DIR, 'raw-roads.json');
  if (!fs.existsSync(rawRoadsPath) || process.argv.includes('--refresh-roads')) {
    const roadsQuery = `
[out:json][timeout:90];
(
  way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service|pedestrian|footway|path|steps|track|cycleway|road)$"](${BBOX});
);
out body;
>;
out skel qt;
`.trim();

    const roadsData = await queryOverpass(roadsQuery, 'Complete Road & Lane Network');
    fs.writeFileSync(rawRoadsPath, JSON.stringify(roadsData, null, 2));
  } else {
    console.log('[OSM Ingest] Using cached raw-roads.json (pass --refresh-roads to re-fetch).');
  }

  // 3. Buildings, Parks, Commercial/Residential Landuse & Parking Areas
  const buildingsQuery = `
[out:json][timeout:90];
(
  way["building"](${JAMMU_URBAN_BBOX});
  way["building"](${KATRA_URBAN_BBOX});
  way["building"](${SAMBA_BARI_BBOX});
  way["leisure"~"^(park|garden|playground|pitch|sports_centre)$"](${BBOX});
  way["landuse"~"^(commercial|retail|residential|industrial|grass|forest|meadow)$"](${BBOX});
  way["amenity"="parking"](${BBOX});
);
out geom;
`.trim();

  const buildingsData = await queryOverpass(buildingsQuery, 'Buildings, Parks & Landuse');
  fs.writeFileSync(
    path.join(OSM_DIR, 'raw-buildings-landuse.json'),
    JSON.stringify(buildingsData, null, 2)
  );

  // 4. Water & Railways
  const geoQuery = `
[out:json][timeout:60];
(
  way["waterway"~"^(river|canal|stream|drain)$"](${BBOX});
  nwr["natural"="water"](${BBOX});
  way["railway"="rail"](${BBOX});
);
out geom;
`.trim();

  const geoData = await queryOverpass(geoQuery, 'Water & Railways');
  fs.writeFileSync(path.join(OSM_DIR, 'raw-water-rail.json'), JSON.stringify(geoData, null, 2));

  console.log('[OSM Ingest] Completed full street-level OpenStreetMap extraction.');
}

main().catch((err) => {
  console.error('[OSM Ingest] Fatal error:', err);
  process.exit(1);
});
