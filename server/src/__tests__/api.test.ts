import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { geoStore } from '../database/geoStore.js';

let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  await geoStore.init();
  app = createApp();
});

describe('ZeroBar J&K GIS & Survival API', () => {
  it('GET /api/health returns ok and dataset version', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(typeof res.body.version).toBe('string');
  });

  it('GET /api/pois/nearby filters real OSM POIs around Jammu Tawi', async () => {
    const res = await request(app).get('/api/pois/nearby?lat=32.7069&lng=74.8808&radius_km=5');
    expect(res.status).toBe(200);
    expect(res.body.count).toBeGreaterThan(0);
    expect(res.body.pois[0].source).toBe('OpenStreetMap');
    expect(res.body.pois[0].distance_km).toBeLessThanOrEqual(5);
  });

  it('GET /api/hospitals sorts hospitals by distance from user', async () => {
    const res = await request(app).get('/api/hospitals?lat=32.7266&lng=74.8570&radius_km=10');
    expect(res.status).toBe(200);
    expect(res.body.count).toBeGreaterThan(0);
    for (let i = 1; i < res.body.hospitals.length; i++) {
      expect(res.body.hospitals[i].distance_km).toBeGreaterThanOrEqual(
        res.body.hospitals[i - 1].distance_km
      );
    }
  });

  it('GET /api/offline/manifest returns real SHA-256 checksums and calculated sizes for complete J&K', async () => {
    const res = await request(app).get('/api/offline/manifest');
    expect(res.status).toBe(200);
    expect(res.body.regions.length).toBeGreaterThanOrEqual(20);
    const fullPack = res.body.regions.find((r: any) => r.region_id === 'jk-complete');
    expect(fullPack).toBeDefined();
    expect(fullPack.shards).toEqual(['jk-overview', 'jammu-division', 'kashmir-division']);
    expect(fullPack.sha256_checksum).toMatch(/^([a-f0-9]{64}:){2}[a-f0-9]{64}$/);
    expect(fullPack.routing_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(fullPack.pmtiles_size_bytes).toBeGreaterThan(10000000);

    const jammuDiv = res.body.regions.find((r: any) => r.region_id === 'jammu-division');
    const kashmirDiv = res.body.regions.find((r: any) => r.region_id === 'kashmir-division');
    expect(jammuDiv?.sha256_checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(kashmirDiv?.sha256_checksum).toMatch(/^[a-f0-9]{64}$/);
  });

  it('GET /api/offline/files/pmtiles/jk-overview.pmtiles supports HTTP byte-range requests', async () => {
    const res = await request(app)
      .get('/api/offline/files/pmtiles/jk-overview.pmtiles')
      .set('Range', 'bytes=0-6')
      .buffer(true)
      .parse((response, cb) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        response.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(206);
    expect(Buffer.isBuffer(res.body)).toBe(true);
    expect(res.body.toString('ascii')).toBe('PMTiles');
  });

  it('GET /api/offline/files/routing/jk-routing-graph.bin.gz serves gzipped Binary CSR graph', async () => {
    const res = await request(app)
      .get('/api/offline/files/routing/jk-routing-graph.bin.gz')
      .set('Range', 'bytes=0-1')
      .buffer(true)
      .parse((response, cb) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        response.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(206);
    expect(Buffer.isBuffer(res.body)).toBe(true);
    expect(res.body[0]).toBe(0x1f);
    expect(res.body[1]).toBe(0x8b);
  });

  it('GET /api/streets and GET /api/quality-report return street index and coverage audit', async () => {
    const streetsRes = await request(app).get('/api/streets');
    expect(streetsRes.status).toBe(200);
    expect(streetsRes.body.count).toBeGreaterThan(50);

    const qrRes = await request(app).get('/api/quality-report');
    expect(qrRes.status).toBe(200);
    expect(qrRes.body.roads_summary.total_segments).toBeGreaterThan(10000);
    expect(qrRes.body.buildings_and_landuse.building_footprints).toBeGreaterThan(500);
  });

  it('POST /api/sync deduplicates offline crowd reports by id', async () => {
    const reportId = `test-dedup-${Date.now()}`;
    const payload = {
      reports: [
        {
          id: reportId,
          report_type: 'wifi_status',
          target_id: 'hub-railwire-jtw',
          status_value: 'working',
          note: 'Automated dedup test',
        },
      ],
    };
    const first = await request(app).post('/api/sync').send(payload);
    expect(first.status).toBe(201);
    expect(first.body.saved_count).toBe(1);

    const second = await request(app).post('/api/sync').send(payload);
    expect(second.status).toBe(201);
    expect(second.body.saved_count).toBe(0);
    expect(second.body.deduplicated_count).toBe(1);
  });

  it('GET /api/transit/routes filters strictly by origin and dest without fabricating unmapped pairs', async () => {
    const jtwKatra = await request(app).get('/api/transit/routes?origin=jammu_tawi&dest=katra');
    expect(jtwKatra.status).toBe(200);
    expect(jtwKatra.body.count).toBe(3);

    const jtwJewel = await request(app).get('/api/transit/routes?origin=jammu_tawi&dest=jewel_chowk');
    expect(jtwJewel.status).toBe(200);
    expect(jtwJewel.body.count).toBe(2);

    const airportJtw = await request(app).get('/api/transit/routes?origin=jammu_airport&dest=jammu_tawi');
    expect(airportJtw.status).toBe(200);
    expect(airportJtw.body.count).toBe(1);

    const emptyPair = await request(app).get('/api/transit/routes?origin=bari_brahmana&dest=cu_jammu');
    expect(emptyPair.status).toBe(200);
    expect(emptyPair.body.count).toBe(0);
  });
});
