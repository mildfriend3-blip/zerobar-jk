import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OFFLINE_REGIONS } from './build-offline-map.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OSM_DIR = path.resolve(__dirname, '../maps/osm');
const PMTILES_DIR = path.resolve(__dirname, '../maps/pmtiles');
const ROUTING_DIR = path.resolve(__dirname, '../maps/routing');

function sha256File(filePath: string): { sha256: string; sizeBytes: number } {
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { sha256, sizeBytes: buf.length };
}

function main() {
  const routingGraphPath = path.join(ROUTING_DIR, 'jk-routing-graph.bin.gz');
  if (!fs.existsSync(routingGraphPath)) {
    throw new Error('Missing jk-routing-graph.bin.gz. Run `npm run graph:build` first.');
  }
  const routingInfo = sha256File(routingGraphPath);
  const qualityReport = JSON.parse(
    fs.readFileSync(path.join(OSM_DIR, 'map-quality-report.json'), 'utf-8')
  );
  const pois = JSON.parse(fs.readFileSync(path.join(OSM_DIR, 'validated-pois.json'), 'utf-8')) as any[];
  const roadsGeo = JSON.parse(
    fs.readFileSync(path.join(OSM_DIR, 'validated-roads.geojson'), 'utf-8')
  ) as { features: any[] };

  const datasetVersion = `3.0.0-${new Date().toISOString().slice(0, 10)}`;
  const lastUpdated = new Date().toISOString();

  const regionsManifest = OFFLINE_REGIONS.map((region) => {
    const pmtilesPath = path.join(PMTILES_DIR, `${region.region_id}.pmtiles`);
    if (!fs.existsSync(pmtilesPath)) {
      throw new Error(`Missing PMTiles archive: ${pmtilesPath}`);
    }
    const pmInfo = sha256File(pmtilesPath);
    const [w, s, e, n] = region.bbox;
    const poiCount =
      region.region_id === 'ladakh-ut'
        ? qualityReport.divisions?.ladakh_ut_optional_pois ?? 0
        : pois.filter(
            (p) => p.longitude >= w && p.longitude <= e && p.latitude >= s && p.latitude <= n
          ).length;

    return {
      region_id: region.region_id,
      region_name: region.region_name,
      region_name_hi: region.region_name_hi,
      group: region.group,
      division: region.division,
      description: region.description,
      bbox: region.bbox,
      min_zoom: region.minZoom,
      max_zoom: region.maxZoom,
      pmtiles_url: `/api/offline/files/pmtiles/${region.region_id}.pmtiles`,
      routing_graph_url: `/api/offline/files/routing/jk-routing-graph.bin.gz`,
      dataset_version: datasetVersion,
      pmtiles_size_bytes: pmInfo.sizeBytes,
      routing_size_bytes: routingInfo.sizeBytes,
      download_size_bytes: pmInfo.sizeBytes + routingInfo.sizeBytes,
      sha256_checksum: pmInfo.sha256,
      routing_sha256: routingInfo.sha256,
      poi_count: poiCount,
      road_segment_count: roadsGeo.features.length,
      routing_node_count: qualityReport.routing_graph_connectivity?.total_nodes ?? 0,
      routing_edge_count: qualityReport.routing_graph_connectivity?.total_directed_edges ?? 0,
      last_updated: lastUpdated,
    };
  });

  // Master Complete J&K entry combining jk-overview + jammu-division + kashmir-division + routing graph
  const masterShardIds = ['jk-overview', 'jammu-division', 'kashmir-division'];
  const masterShards = regionsManifest.filter((r) => masterShardIds.includes(r.region_id));
  const masterPmBytes = masterShards.reduce((sum, s) => sum + s.pmtiles_size_bytes, 0);

  const masterPackage = {
    region_id: 'jk-complete',
    region_name: 'Complete Jammu & Kashmir UT (Both Divisions)',
    region_name_hi: 'संपूर्ण जम्मू और कश्मीर (दोनों संभाग)',
    group: 'master',
    division: 'ut',
    description:
      'Complete offline map for the entire Jammu & Kashmir Union Territory: Jammu Division (10 districts) + Kashmir Division (10 districts) + full A* road routing graph. (Ladakh UT is separate below.)',
    bbox: [73.72, 32.24, 76.82, 34.82] as [number, number, number, number],
    min_zoom: 5,
    max_zoom: 14,
    shards: masterShardIds,
    pmtiles_url: `/api/offline/files/pmtiles/jk-overview.pmtiles`,
    routing_graph_url: `/api/offline/files/routing/jk-routing-graph.bin.gz`,
    dataset_version: datasetVersion,
    pmtiles_size_bytes: masterPmBytes,
    routing_size_bytes: routingInfo.sizeBytes,
    download_size_bytes: masterPmBytes + routingInfo.sizeBytes,
    sha256_checksum: masterShards.map((s) => s.sha256_checksum).join(':'),
    routing_sha256: routingInfo.sha256,
    poi_count: pois.length,
    road_segment_count: roadsGeo.features.length,
    routing_node_count: qualityReport.routing_graph_connectivity?.total_nodes ?? 0,
    routing_edge_count: qualityReport.routing_graph_connectivity?.total_directed_edges ?? 0,
    last_updated: lastUpdated,
  };

  const manifest = {
    dataset_version: datasetVersion,
    generated_at: lastUpdated,
    attribution: 'Map data © OpenStreetMap contributors (ODbL) via Geofabrik India Northern Zone',
    master_package: masterPackage,
    regions: [masterPackage, ...regionsManifest],
  };

  const manifestPath = path.join(PMTILES_DIR, 'offline-regions-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(
    `[Offline Package] Wrote ${manifestPath}: Complete J&K = ${(masterPackage.download_size_bytes / (1024 * 1024)).toFixed(2)} MB across ${masterShardIds.length} map shards + routing graph.`
  );
}

main();
