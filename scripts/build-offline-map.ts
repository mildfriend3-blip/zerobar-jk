import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import geojsonvt from 'geojson-vt';
import vtpbf from 'vt-pbf';
import { TileEntryInput, writePmTilesV3 } from '../maps/scripts/pmtilesWriter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OSM_DIR = path.resolve(__dirname, '../maps/osm');
const PMTILES_DIR = path.resolve(__dirname, '../maps/pmtiles');
const CLIENT_MAPS_DIR = path.resolve(__dirname, '../client/public/maps');

fs.mkdirSync(PMTILES_DIR, { recursive: true });
fs.mkdirSync(CLIENT_MAPS_DIR, { recursive: true });

export interface RegionDefinition {
  region_id: string;
  region_name: string;
  region_name_hi: string;
  group: 'master' | 'division' | 'district' | 'optional_ut';
  division?: 'jammu' | 'kashmir' | 'ut' | 'ladakh';
  description: string;
  bbox: [number, number, number, number]; // [west, south, east, north]
  minZoom: number;
  maxZoom: number;
  shards?: string[];
}

export const OFFLINE_REGIONS: RegionDefinition[] = [
  {
    region_id: 'jk-overview',
    region_name: 'Jammu & Kashmir UT Base & Highways',
    region_name_hi: 'जम्मू-कश्मीर मुख्य हाईवे व सीमाएं',
    group: 'master',
    division: 'ut',
    description:
      'Complete Jammu & Kashmir UT boundaries, all 20 districts, highways, rivers, lakes, peaks & towns (z5–11).',
    bbox: [73.72, 32.24, 76.82, 34.82],
    minZoom: 5,
    maxZoom: 11,
  },
  {
    region_id: 'jammu-division',
    region_name: 'Jammu Division (All 10 Districts)',
    region_name_hi: 'जम्मू संभाग (सभी 10 जिले)',
    group: 'division',
    division: 'jammu',
    description:
      'Jammu, Samba, Kathua, Udhampur, Reasi (Katra), Rajouri, Poonch, Ramban, Doda & Kishtwar streets, lanes, buildings & POIs.',
    bbox: [73.72, 32.24, 76.82, 33.75],
    minZoom: 10,
    maxZoom: 14,
  },
  {
    region_id: 'kashmir-division',
    region_name: 'Kashmir Division (All 10 Districts)',
    region_name_hi: 'कश्मीर संभाग (सभी 10 जिले)',
    group: 'division',
    division: 'kashmir',
    description:
      'Srinagar, Budgam, Anantnag, Pulwama, Shopian, Kulgam, Baramulla, Bandipora, Ganderbal & Kupwara streets, lanes, buildings & POIs.',
    bbox: [73.72, 33.25, 75.85, 34.82],
    minZoom: 10,
    maxZoom: 14,
  },
  // Jammu Division Districts (z12-16)
  {
    region_id: 'jammu-district',
    region_name: 'Jammu District (City, Station, Airport, Nagrota, Jagti)',
    region_name_hi: 'जम्मू जिला (शहर, स्टेशन, एयरपोर्ट, नगरोटा)',
    group: 'district',
    division: 'jammu',
    description: 'High-detail z16 streets, narrow lanes, buildings & POIs across Jammu District.',
    bbox: [74.50, 32.55, 75.05, 32.92],
    minZoom: 11,
    maxZoom: 15,
  },
  {
    region_id: 'samba-district',
    region_name: 'Samba District (Bari Brahmana, Vijaypur, CU Jammu)',
    region_name_hi: 'सांबा जिला (बड़ी ब्राह्मणा, विजयपुर, CU जम्मू)',
    group: 'district',
    division: 'jammu',
    description: 'Detailed streets & POIs for Samba, Bari Brahmana, Vijaypur AIIMS & CU Jammu.',
    bbox: [74.86, 32.46, 75.28, 32.72],
    minZoom: 11,
    maxZoom: 15,
  },
  {
    region_id: 'reasi-katra',
    region_name: 'Reasi & Katra (Vaishno Devi)',
    region_name_hi: 'रियासी और कटरा (वैष्णो देवी)',
    group: 'district',
    division: 'jammu',
    description: 'Katra, Vaishno Devi Bhawan paths, Reasi & Chenab corridor.',
    bbox: [74.65, 32.88, 75.15, 33.32],
    minZoom: 11,
    maxZoom: 15,
  },
  {
    region_id: 'udhampur-district',
    region_name: 'Udhampur District',
    region_name_hi: 'उधमपुर जिला',
    group: 'district',
    division: 'jammu',
    description: 'Udhampur town, Patnitop & NH-44 corridor.',
    bbox: [74.95, 32.72, 75.60, 33.15],
    minZoom: 11,
    maxZoom: 15,
  },
  {
    region_id: 'kathua-district',
    region_name: 'Kathua District (Lakhanpur Gateway)',
    region_name_hi: 'कठुआ जिला (लखनपुर बॉर्डर)',
    group: 'district',
    division: 'jammu',
    description: 'Lakhanpur entry corridor, Kathua, Hiranagar & Basohli.',
    bbox: [75.15, 32.24, 75.95, 32.78],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'rajouri-district',
    region_name: 'Rajouri District',
    region_name_hi: 'राजौरी जिला',
    group: 'district',
    division: 'jammu',
    description: 'Rajouri, Nowshera & Sunderbani roads & POIs.',
    bbox: [74.00, 32.98, 74.75, 33.58],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'poonch-district',
    region_name: 'Poonch District',
    region_name_hi: 'पुंछ जिला',
    group: 'district',
    division: 'jammu',
    description: 'Poonch, Surankote & Mughal Road western approach.',
    bbox: [73.92, 33.42, 74.58, 33.92],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'ramban-district',
    region_name: 'Ramban District (Banihal Corridor)',
    region_name_hi: 'रामबन जिला (बनिहाल)',
    group: 'district',
    division: 'jammu',
    description: 'Ramban, Batote & Banihal NH-44 corridor.',
    bbox: [75.05, 33.05, 75.50, 33.56],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'doda-district',
    region_name: 'Doda District (Bhaderwah)',
    region_name_hi: 'डोडा जिला (भद्रवाह)',
    group: 'district',
    division: 'jammu',
    description: 'Doda, Thathri & Bhaderwah roads & POIs.',
    bbox: [75.35, 32.85, 76.05, 33.35],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'kishtwar-district',
    region_name: 'Kishtwar District',
    region_name_hi: 'किश्तवाड़ जिला',
    group: 'district',
    division: 'jammu',
    description: 'Kishtwar & Marwah/Paddar roads & POIs.',
    bbox: [75.60, 33.10, 76.60, 33.85],
    minZoom: 11,
    maxZoom: 14,
  },
  // Kashmir Division Districts
  {
    region_id: 'srinagar-district',
    region_name: 'Srinagar District (City, Dal Lake, Airport)',
    region_name_hi: 'श्रीनगर जिला (शहर, डल झील, एयरपोर्ट)',
    group: 'district',
    division: 'kashmir',
    description: 'Detailed street-level map for Srinagar, Lal Chowk, Dal Lake, Hazratbal & SXR Airport.',
    bbox: [74.68, 33.96, 75.08, 34.25],
    minZoom: 11,
    maxZoom: 15,
  },
  {
    region_id: 'baramulla-district',
    region_name: 'Baramulla District (Gulmarg, Sopore, Uri)',
    region_name_hi: 'बारामूला जिला (गुलमर्ग, सोपोर)',
    group: 'district',
    division: 'kashmir',
    description: 'Baramulla, Sopore, Tangmarg, Gulmarg & Uri roads & POIs.',
    bbox: [73.95, 33.95, 74.70, 34.48],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'anantnag-district',
    region_name: 'Anantnag District (Pahalgam)',
    region_name_hi: 'अनंतनाग जिला (पहलगाम)',
    group: 'district',
    division: 'kashmir',
    description: 'Anantnag, Pahalgam, Bijbehara & Kokernag roads & POIs.',
    bbox: [75.00, 33.42, 75.65, 34.15],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'budgam-district',
    region_name: 'Budgam District',
    region_name_hi: 'बडगाम जिला',
    group: 'district',
    division: 'kashmir',
    description: 'Budgam, Chadoora, Beerwah & airport perimeter.',
    bbox: [74.40, 33.75, 74.88, 34.12],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'pulwama-district',
    region_name: 'Pulwama District (Awantipora / Pampore)',
    region_name_hi: 'पुलवामा जिला',
    group: 'district',
    division: 'kashmir',
    description: 'Pulwama, Pampore, Awantipora & Tral roads & POIs.',
    bbox: [74.78, 33.75, 75.25, 34.04],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'kupwara-district',
    region_name: 'Kupwara District (Handwara)',
    region_name_hi: 'कुपवाड़ा जिला',
    group: 'district',
    division: 'kashmir',
    description: 'Kupwara, Handwara & Lolab Valley roads & POIs.',
    bbox: [73.80, 34.25, 74.60, 34.78],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'bandipora-district',
    region_name: 'Bandipora District (Wular, Gurez)',
    region_name_hi: 'बांदीपोरा जिला',
    group: 'district',
    division: 'kashmir',
    description: 'Bandipora, Sumbal, Wular Lake & Gurez road.',
    bbox: [74.45, 34.15, 75.15, 34.72],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'ganderbal-district',
    region_name: 'Ganderbal District (Sonamarg)',
    region_name_hi: 'गांदरबल जिला (सोनमर्ग)',
    group: 'district',
    division: 'kashmir',
    description: 'Ganderbal, Kangan & Sonamarg NH-1 corridor.',
    bbox: [74.68, 34.16, 75.58, 34.55],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'kulgam-district',
    region_name: 'Kulgam District (Qazigund)',
    region_name_hi: 'कुलगाम जिला',
    group: 'district',
    division: 'kashmir',
    description: 'Kulgam, Qazigund & Aharbal roads & POIs.',
    bbox: [74.68, 33.48, 75.25, 33.80],
    minZoom: 11,
    maxZoom: 14,
  },
  {
    region_id: 'shopian-district',
    region_name: 'Shopian District',
    region_name_hi: 'शोपियां जिला',
    group: 'district',
    division: 'kashmir',
    description: 'Shopian & Mughal Road eastern approach.',
    bbox: [74.55, 33.56, 75.00, 33.84],
    minZoom: 11,
    maxZoom: 14,
  },
  // Optional Separate UT: Ladakh
  {
    region_id: 'ladakh-ut',
    region_name: 'Ladakh UT — Leh & Kargil (Optional Separate UT)',
    region_name_hi: 'लद्दाख केंद्र शासित प्रदेश (वैकल्पिक)',
    group: 'optional_ut',
    division: 'ladakh',
    description:
      'Optional additional region for Ladakh UT (Leh & Kargil). Separate from Jammu & Kashmir UT.',
    bbox: [75.55, 32.55, 79.45, 35.60],
    minZoom: 6,
    maxZoom: 12,
  },
];

function lonToTileX(lon: number, z: number): number {
  return Math.floor(((lon + 180) / 360) * Math.pow(2, z));
}
function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, z)
  );
}

function featureIntersectsBbox(feature: any, bbox: [number, number, number, number]): boolean {
  const [w, s, e, n] = bbox;
  const geom = feature.geometry;
  if (!geom) return false;
  if (geom.type === 'Point') {
    const [lon, lat] = geom.coordinates;
    return lon >= w && lon <= e && lat >= s && lat <= n;
  }
  const coords =
    geom.type === 'LineString'
      ? geom.coordinates
      : geom.type === 'Polygon'
        ? geom.coordinates.flat()
        : geom.type === 'MultiPolygon'
          ? geom.coordinates.flat(2)
          : [];
  for (let i = 0; i < coords.length; i++) {
    const pt = coords[i];
    if (pt[0] >= w && pt[0] <= e && pt[1] >= s && pt[1] <= n) return true;
  }
  return false;
}

function toPointFeatureCollection(items: any[], bbox: [number, number, number, number]) {
  const [w, s, e, n] = bbox;
  return {
    type: 'FeatureCollection',
    features: items
      .filter((it) => it.longitude >= w && it.longitude <= e && it.latitude >= s && it.latitude <= n)
      .map((it) => ({
        type: 'Feature',
        properties: { ...it },
        geometry: { type: 'Point', coordinates: [it.longitude, it.latitude] },
      })),
  };
}

function buildArchiveFromLayers(
  outPath: string,
  region: {
    name: string;
    bbox: [number, number, number, number];
    minZoom: number;
    maxZoom: number;
  },
  layerIndexes: Array<{ name: string; idx: any; minZoom?: number }>
) {
  const tiles: TileEntryInput[] = [];
  for (let z = region.minZoom; z <= region.maxZoom; z++) {
    const xMin = lonToTileX(region.bbox[0], z);
    const xMax = lonToTileX(region.bbox[2], z);
    const yMin = latToTileY(region.bbox[3], z);
    const yMax = latToTileY(region.bbox[1], z);

    for (let x = xMin; x <= xMax; x++) {
      for (let y = yMin; y <= yMax; y++) {
        const layers: Record<string, any> = {};
        for (const li of layerIndexes) {
          if (li.minZoom !== undefined && z < li.minZoom) continue;
          const tile = li.idx.getTile(z, x, y);
          if (tile) layers[li.name] = tile;
        }
        if (Object.keys(layers).length > 0) {
          const pbf = Buffer.from(vtpbf.fromGeojsonVt(layers, { version: 2 }));
          tiles.push({ z, x, y, data: zlib.gzipSync(pbf) });
        }
      }
    }
  }

  const centerLon = (region.bbox[0] + region.bbox[2]) / 2;
  const centerLat = (region.bbox[1] + region.bbox[3]) / 2;

  return writePmTilesV3(outPath, tiles, {
    name: region.name,
    attribution: '© OpenStreetMap contributors (ODbL)',
    bounds: region.bbox,
    center: [centerLon, centerLat, Math.min(12, region.maxZoom)],
    minZoom: region.minZoom,
    maxZoom: region.maxZoom,
    vectorLayers: layerIndexes.map((l) => ({
      id: l.name,
      minzoom: l.minZoom ?? region.minZoom,
      maxzoom: region.maxZoom,
    })),
  });
}

function main() {
  const GeoJsonVtCtor = (geojsonvt as any).default ?? (geojsonvt as any);

  console.log('[PMTiles Builder] Loading complete J&K GeoJSON datasets...');
  const boundariesGeo = JSON.parse(
    fs.readFileSync(path.join(OSM_DIR, 'validated-boundaries.geojson'), 'utf-8')
  );
  const roadsGeo = JSON.parse(fs.readFileSync(path.join(OSM_DIR, 'validated-roads.geojson'), 'utf-8'));
  const buildingsGeo = JSON.parse(
    fs.readFileSync(path.join(OSM_DIR, 'validated-buildings.geojson'), 'utf-8')
  );
  const landuseGeo = JSON.parse(
    fs.readFileSync(path.join(OSM_DIR, 'validated-landuse.geojson'), 'utf-8')
  );
  const waterGeo = JSON.parse(fs.readFileSync(path.join(OSM_DIR, 'validated-water.geojson'), 'utf-8'));
  const railGeo = JSON.parse(fs.readFileSync(path.join(OSM_DIR, 'validated-railways.geojson'), 'utf-8'));
  const pois = JSON.parse(fs.readFileSync(path.join(OSM_DIR, 'validated-pois.json'), 'utf-8'));
  const hospitals = JSON.parse(
    fs.readFileSync(path.join(OSM_DIR, 'validated-hospitals.json'), 'utf-8')
  );
  const transitStops = JSON.parse(
    fs.readFileSync(path.join(OSM_DIR, 'validated-transit-stops.json'), 'utf-8')
  );
  const placesOnly = pois.filter((p: any) => p.category === 'place' || p.category === 'peak');

  const majorHighwaysGeo = {
    type: 'FeatureCollection',
    features: roadsGeo.features.filter((f: any) =>
      ['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary'].includes(
        f.properties.road_category
      )
    ),
  };

  const majorPlaces = placesOnly.filter((p: any) =>
    ['city', 'town', 'mountain_peak'].includes(p.subcategory)
  );

  // 1. Build lightweight built-in base overview (z5..9) bundled inside client PWA
  const baseOverviewOpts = { maxZoom: 9, indexMaxZoom: 9, tolerance: 3, extent: 4096, buffer: 64 };
  const idxBaseBounds = new GeoJsonVtCtor(boundariesGeo, baseOverviewOpts);
  const idxBaseRoads = new GeoJsonVtCtor(majorHighwaysGeo, baseOverviewOpts);
  const idxBaseWater = new GeoJsonVtCtor(waterGeo, baseOverviewOpts);
  const idxBaseRail = new GeoJsonVtCtor(railGeo, baseOverviewOpts);
  const idxBasePlaces = new GeoJsonVtCtor(
    toPointFeatureCollection(majorPlaces, [73.72, 32.24, 76.82, 34.82]),
    baseOverviewOpts
  );

  const baseOverviewRes = buildArchiveFromLayers(
    path.join(CLIENT_MAPS_DIR, 'jk-base-overview.pmtiles'),
    {
      name: 'Jammu & Kashmir UT Built-In Overview',
      bbox: [73.72, 32.24, 76.82, 34.82],
      minZoom: 5,
      maxZoom: 9,
    },
    [
      { name: 'boundaries', idx: idxBaseBounds },
      { name: 'water', idx: idxBaseWater },
      { name: 'roads', idx: idxBaseRoads },
      { name: 'railways', idx: idxBaseRail },
      { name: 'places', idx: idxBasePlaces },
    ]
  );
  fs.copyFileSync(
    path.join(CLIENT_MAPS_DIR, 'jk-base-overview.pmtiles'),
    path.join(PMTILES_DIR, 'jk-base-overview.pmtiles')
  );
  console.log(
    `[PMTiles] Built built-in jk-base-overview.pmtiles (z5-9): ${baseOverviewRes.tileCount} tiles, ${(baseOverviewRes.sizeBytes / 1024).toFixed(1)} KB`
  );

  // 2. Build all selectable regions (J&K UT overview, Divisions, 20 Districts, optional Ladakh)
  const ladakhPois = fs.existsSync(path.join(OSM_DIR, 'ladakh-optional-pois.json'))
    ? JSON.parse(fs.readFileSync(path.join(OSM_DIR, 'ladakh-optional-pois.json'), 'utf-8'))
    : [];
  const ladakhRoads = fs.existsSync(path.join(OSM_DIR, 'ladakh-optional-roads.geojson'))
    ? JSON.parse(fs.readFileSync(path.join(OSM_DIR, 'ladakh-optional-roads.geojson'), 'utf-8'))
    : { type: 'FeatureCollection', features: [] };

  for (const region of OFFLINE_REGIONS) {
    if (region.region_id === 'ladakh-ut') {
      const opts = { maxZoom: region.maxZoom, indexMaxZoom: region.maxZoom, tolerance: 2, extent: 4096, buffer: 64 };
      const res = buildArchiveFromLayers(
        path.join(PMTILES_DIR, `${region.region_id}.pmtiles`),
        { name: region.region_name, bbox: region.bbox, minZoom: region.minZoom, maxZoom: region.maxZoom },
        [
          { name: 'roads', idx: new GeoJsonVtCtor(ladakhRoads, opts) },
          {
            name: 'places',
            idx: new GeoJsonVtCtor(
              toPointFeatureCollection(
                ladakhPois.filter((p: any) => p.category === 'place'),
                region.bbox
              ),
              opts
            ),
          },
          { name: 'pois', idx: new GeoJsonVtCtor(toPointFeatureCollection(ladakhPois, region.bbox), opts) },
        ]
      );
      console.log(
        `[PMTiles] Built ${region.region_id}.pmtiles: ${res.tileCount} tiles, ${(res.sizeBytes / 1024).toFixed(1)} KB`
      );
      continue;
    }

    if (region.region_id === 'jk-overview') {
      const opts = { maxZoom: 11, indexMaxZoom: 11, tolerance: 3, extent: 4096, buffer: 64 };
      const res = buildArchiveFromLayers(
        path.join(PMTILES_DIR, `${region.region_id}.pmtiles`),
        { name: region.region_name, bbox: region.bbox, minZoom: region.minZoom, maxZoom: region.maxZoom },
        [
          { name: 'boundaries', idx: new GeoJsonVtCtor(boundariesGeo, opts) },
          { name: 'water', idx: new GeoJsonVtCtor(waterGeo, opts) },
          {
            name: 'roads',
            idx: new GeoJsonVtCtor(
              {
                type: 'FeatureCollection',
                features: roadsGeo.features.filter((f: any) =>
                  ['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary'].includes(
                    f.properties.road_category
                  )
                ),
              },
              opts
            ),
          },
          { name: 'railways', idx: new GeoJsonVtCtor(railGeo, opts) },
          { name: 'places', idx: new GeoJsonVtCtor(toPointFeatureCollection(placesOnly, region.bbox), opts) },
        ]
      );
      console.log(
        `[PMTiles] Built ${region.region_id}.pmtiles (z5-11): ${res.tileCount} tiles, ${(res.sizeBytes / 1024).toFixed(1)} KB`
      );
      continue;
    }

    const rRoads = {
      type: 'FeatureCollection',
      features: roadsGeo.features.filter((f: any) => featureIntersectsBbox(f, region.bbox)),
    };
    const rBuildings = {
      type: 'FeatureCollection',
      features: buildingsGeo.features.filter((f: any) => featureIntersectsBbox(f, region.bbox)),
    };
    const rLanduse = {
      type: 'FeatureCollection',
      features: landuseGeo.features.filter((f: any) => featureIntersectsBbox(f, region.bbox)),
    };
    const rWater = {
      type: 'FeatureCollection',
      features: waterGeo.features.filter((f: any) => featureIntersectsBbox(f, region.bbox)),
    };
    const rRail = {
      type: 'FeatureCollection',
      features: railGeo.features.filter((f: any) => featureIntersectsBbox(f, region.bbox)),
    };

    const opts = {
      maxZoom: region.maxZoom,
      indexMaxZoom: region.maxZoom,
      tolerance: region.group === 'district' ? 0 : 1,
      extent: 4096,
      buffer: 64,
    };

    const res = buildArchiveFromLayers(
      path.join(PMTILES_DIR, `${region.region_id}.pmtiles`),
      { name: region.region_name, bbox: region.bbox, minZoom: region.minZoom, maxZoom: region.maxZoom },
      [
        { name: 'boundaries', idx: new GeoJsonVtCtor(boundariesGeo, opts) },
        { name: 'landuse', idx: new GeoJsonVtCtor(rLanduse, opts) },
        { name: 'water', idx: new GeoJsonVtCtor(rWater, opts) },
        { name: 'buildings', idx: new GeoJsonVtCtor(rBuildings, opts), minZoom: 13 },
        { name: 'roads', idx: new GeoJsonVtCtor(rRoads, opts) },
        { name: 'railways', idx: new GeoJsonVtCtor(rRail, opts) },
        { name: 'places', idx: new GeoJsonVtCtor(toPointFeatureCollection(placesOnly, region.bbox), opts) },
        { name: 'pois', idx: new GeoJsonVtCtor(toPointFeatureCollection(pois, region.bbox), opts) },
        { name: 'hospitals', idx: new GeoJsonVtCtor(toPointFeatureCollection(hospitals, region.bbox), opts) },
        { name: 'transit_stops', idx: new GeoJsonVtCtor(toPointFeatureCollection(transitStops, region.bbox), opts) },
      ]
    );

    console.log(
      `[PMTiles] Built ${region.region_id}.pmtiles (z${region.minZoom}-${region.maxZoom}): ${res.tileCount} tiles, ${(res.sizeBytes / 1024).toFixed(1)} KB`
    );
  }
}

if (process.argv[1]?.endsWith('build-offline-map.ts')) {
  main();
}
