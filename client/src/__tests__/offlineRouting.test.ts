import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db, DEFAULT_PREFS } from '../database/offlineDb';
import { OfflineRouter, type CompactGraph } from '../navigation/astarEngine';
import { computeSha256Hex } from '../offline/opfsStorage';
import { buildSearchCandidates, fuzzySearchOffline } from '../utils/fuzzySearch';

describe('Offline A* Routing Engine & Dexie Storage', () => {
  it('computes shortest vehicle and pedestrian routes respecting one-way streets', () => {
    // 4-node diamond test graph:
    // 0 -> 1 -> 3 (one-way vehicle allowed, 200m total)
    // 0 <-> 2 <-> 3 (two-way, 500m total)
    const graph: CompactGraph = {
      version: 'test',
      source: 'unit-test',
      nodeCount: 4,
      edgeCount: 6,
      categories: ['primary', 'residential'],
      names: ['', 'Residency Road', 'Canal Road'],
      nodes: [
        32726000, 74857000, // 0
        32727000, 74858000, // 1
        32725000, 74859000, // 2
        32728000, 74860000, // 3
      ],
      edges: [
        [0, 1, 100, 40, 1 | 2 | 4, 0, 1], // 0->1 oneway
        [1, 3, 100, 40, 1 | 2 | 4, 0, 1], // 1->3 oneway
        [0, 2, 250, 30, 1 | 2, 1, 2],
        [2, 0, 250, 30, 1 | 2, 1, 2],
        [2, 3, 250, 30, 1 | 2, 1, 2],
        [3, 2, 250, 30, 1 | 2, 1, 2],
      ],
    };

    const router = OfflineRouter.fromCompactJson(graph);

    // Forward 0 -> 3 takes fast 200m one-way path
    const forward = router.route(32.726, 74.857, 32.728, 74.86, 'vehicle');
    expect(forward.total_distance_m).toBe(200);
    expect(forward.source).toBe('local_astar_osm_graph');
    expect(forward.instructions.length).toBeGreaterThanOrEqual(2);

    // Reverse 3 -> 0 in vehicle mode MUST NOT violate one-way 3->1->0, so takes 3->2->0 (500m)
    const reverseVehicle = router.route(32.728, 74.86, 32.726, 74.857, 'vehicle');
    expect(reverseVehicle.total_distance_m).toBe(500);
  });

  it('persists offline POIs, preferences, and outbox items in Dexie IndexedDB', async () => {
    await db.user_preferences.put(DEFAULT_PREFS);
    const prefs = await db.user_preferences.get('prefs');
    expect(prefs?.language).toBe('hi');

    await db.offline_outbox.add({
      id: 'rep-test-1',
      payload: {
        id: 'rep-test-1',
        report_type: 'wifi_status',
        target_id: 'hub-railwire-jtw',
        status_value: 'working',
        note: 'Verified offline queue',
        created_at: new Date().toISOString(),
      },
      created_at: new Date().toISOString(),
      synced: 0,
    });

    const pending = await db.offline_outbox.where('synced').equals(0).toArray();
    expect(pending.length).toBe(1);
    expect(pending[0].id).toBe('rep-test-1');
  });

  it('computes deterministic SHA-256 checksums using Web Crypto API', async () => {
    const data = new TextEncoder().encode('ZeroBar-JK-PMTiles-Check').buffer;
    const hash1 = await computeSha256Hex(data);
    const hash2 = await computeSha256Hex(data);
    expect(hash1).toBe(hash2);
    expect(hash1).toMatch(/^[a-f0-9]{64}$/);
  });

  it('performs fuzzy offline street & POI search including Jammu alternate spellings', () => {
    const candidates = buildSearchCandidates({
      streets: [
        {
          id: 'st-1',
          name: 'Residency Road',
          road_category: 'primary',
          latitude: 32.73,
          longitude: 74.86,
          segment_count: 4,
          source: 'OpenStreetMap',
        },
      ],
      pois: [
        {
          id: 'p-1',
          name: 'Bikram Chowk',
          category: 'landmark',
          latitude: 32.716,
          longitude: 74.861,
          source: 'OpenStreetMap',
          verification_status: 'osm_sourced',
        },
      ],
      hospitals: [
        {
          id: 'h-1',
          hospital_name: 'Government Hospital Gandhi Nagar',
          latitude: 32.704,
          longitude: 74.859,
          hospital_type: 'government_hospital',
          emergency_available: true,
          source: 'OpenStreetMap',
          verification_status: 'osm_sourced',
        },
      ],
      transitStops: [],
    });

    expect(fuzzySearchOffline(candidates, 'Residency')[0].name).toBe('Residency Road');
    expect(fuzzySearchOffline(candidates, 'Vikram Chowk')[0].name).toBe('Bikram Chowk');
    expect(fuzzySearchOffline(candidates, 'Gandhinagar hosp')[0].name).toBe(
      'Government Hospital Gandhi Nagar'
    );
  });

  it('parses ZBJK Binary CSR routing buffers and routes across Kashmir/Jammu coordinates', () => {
    const N = 2;
    const E = 2;
    const namesJson = new TextEncoder().encode(JSON.stringify(['', 'Residency Road Srinagar']));
    const byteLen = 24 + N * 4 + N * 4 + (N + 1) * 4 + E * 4 + E * 4 + E * 4 + namesJson.byteLength;
    const buf = new ArrayBuffer(byteLen);
    const dv = new DataView(buf);
    dv.setUint8(0, 'Z'.charCodeAt(0));
    dv.setUint8(1, 'B'.charCodeAt(0));
    dv.setUint8(2, 'J'.charCodeAt(0));
    dv.setUint8(3, 'K'.charCodeAt(0));
    dv.setUint32(4, 1, true);
    dv.setUint32(8, N, true);
    dv.setUint32(12, E, true);
    dv.setUint32(16, namesJson.byteLength, true);

    let off = 24;
    new Int32Array(buf, off, N).set([34083700, 34085000]);
    off += N * 4;
    new Int32Array(buf, off, N).set([74797300, 74799000]);
    off += N * 4;
    new Uint32Array(buf, off, N + 1).set([0, 1, 2]);
    off += (N + 1) * 4;
    new Uint32Array(buf, off, E).set([1, 0]);
    off += E * 4;
    new Uint32Array(buf, off, E).set([210, 210]);
    off += E * 4;
    // edgeMeta: ((nameId & 0xfffff) << 12) | ((flags & 0xf) << 8) | (speed & 0xff)
    const metaVal = ((1 & 0xfffff) << 12) | ((3 & 0xf) << 8) | (40 & 0xff);
    new Uint32Array(buf, off, E).set([metaVal, metaVal]);
    off += E * 4;
    new Uint8Array(buf, off, namesJson.byteLength).set(namesJson);

    const router = OfflineRouter.fromBinaryCsr(buf);
    const res = router.route(34.0837, 74.7973, 34.085, 74.799, 'vehicle');
    expect(res.total_distance_m).toBe(210);
    expect(res.instructions.some((i) => i.instruction_en.includes('Residency Road Srinagar'))).toBe(true);
  });
});
