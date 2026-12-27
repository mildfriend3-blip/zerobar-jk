import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db } from '../database/offlineDb';
import { JAMMU_CORE_TRANSIT_FALLBACK, JAMMU_LOCATIONS } from '../data/seedBundle';
import { ensureClientDefaultsSeeded } from '../services/syncService';
import type { TransitRouteRecord } from '../types';
import {
  findAvailableRoutes,
  formatDriverFlashcard,
  formatEstimatedFare,
} from '../utils/transitRouting';

describe('Transit Origin-Destination & Route Selection Logic', () => {
  it('hydrates full 14 verified Jammu transit routes into Dexie even if stale 1-route cache exists', async () => {
    await db.transit_routes.clear();
    await db.transit_routes.put(JAMMU_CORE_TRANSIT_FALLBACK[0]);
    expect(await db.transit_routes.count()).toBe(1);

    await ensureClientDefaultsSeeded();
    const count = await db.transit_routes.count();
    expect(count).toBe(JAMMU_CORE_TRANSIT_FALLBACK.length);
    expect(count).toBe(14);
  });

  it('Test 1: Railway Station -> Katra Base returns all verified Katra options', () => {
    const matched = findAvailableRoutes(JAMMU_CORE_TRANSIT_FALLBACK, 'jammu_tawi', 'katra');
    expect(matched.map((r) => r.id)).toEqual([
      'rt-jtw-katra-ebus',
      'rt-jtw-katra-train',
      'rt-jtw-katra-cab',
    ]);
    expect(matched.every((r) => r.origin_id === 'jammu_tawi' && r.dest_id === 'katra')).toBe(true);
  });

  it('Test 2: Railway Station -> Jewel Chowk returns Matador & Auto and removes Katra routes', () => {
    const matched = findAvailableRoutes(JAMMU_CORE_TRANSIT_FALLBACK, 'jammu_tawi', 'jewel_chowk');
    expect(matched.map((r) => r.id)).toEqual(['rt-jtw-jewel-matador', 'rt-jtw-jewel-auto']);
    expect(matched.some((r) => r.dest_id === 'katra')).toBe(false);
    expect(formatEstimatedFare(matched[0])).toBe('₹15 – ₹25');
  });

  it('Test 3: Airport -> Railway Station returns Satwari Auto route with exact details', () => {
    const matched = findAvailableRoutes(JAMMU_CORE_TRANSIT_FALLBACK, 'jammu_airport', 'jammu_tawi');
    expect(matched).toHaveLength(1);
    expect(matched[0].id).toBe('rt-air-jtw-auto');
    expect(matched[0].origin_name).toBe('Jammu Airport, Satwari');
    expect(matched[0].dest_name).toBe('Jammu Tawi Railway Station');
    expect(formatEstimatedFare(matched[0])).toBe('₹100 – ₹150');

    const card = formatDriverFlashcard(matched[0], 'en');
    expect(card.title_en).toContain('Jammu Airport, Satwari');
    expect(card.title_en).toContain('Jammu Tawi Railway Station');
    expect(card.fareText).toBe('Estimated Fair Fare: ₹100 – ₹150');
    expect(card.subtitle).toContain('Satwari Chowk Auto Stand');
  });

  it('Tests 4, 5, 6: Unmapped pairs return empty list with zero fabricated or Katra fallback routes', () => {
    // Verify location IDs exist in JAMMU_LOCATIONS
    const locIds = new Set(JAMMU_LOCATIONS.map((l) => l.id));
    expect(locIds.has('jewel_chowk')).toBe(true);
    expect(locIds.has('gandhi_nagar')).toBe(true);
    expect(locIds.has('bari_brahmana')).toBe(true);
    expect(locIds.has('cu_jammu')).toBe(true);

    // Test 4: Jewel Chowk -> Gandhi Nagar
    expect(findAvailableRoutes(JAMMU_CORE_TRANSIT_FALLBACK, 'jewel_chowk', 'gandhi_nagar')).toEqual(
      []
    );
    // Test 5: Bari Brahmana -> CU Jammu
    expect(findAvailableRoutes(JAMMU_CORE_TRANSIT_FALLBACK, 'bari_brahmana', 'cu_jammu')).toEqual(
      []
    );
    // Test 6: CU Jammu -> Railway Station
    expect(findAvailableRoutes(JAMMU_CORE_TRANSIT_FALLBACK, 'cu_jammu', 'jammu_tawi')).toEqual([]);
  });

  it('Test 7 & Bidirectional Rule: does not assume reverse routes unless explicitly bidirectional', () => {
    // Swapping Katra -> Railway Station does NOT fabricate a reverse route unless bidirectional: true
    expect(findAvailableRoutes(JAMMU_CORE_TRANSIT_FALLBACK, 'katra', 'jammu_tawi')).toEqual([]);

    // Swapping Railway Station -> Airport back to Airport -> Railway Station finds the verified Airport -> Station route
    expect(findAvailableRoutes(JAMMU_CORE_TRANSIT_FALLBACK, 'jammu_tawi', 'jammu_airport')).toEqual(
      []
    );
    const swappedToAirportOrigin = findAvailableRoutes(
      JAMMU_CORE_TRANSIT_FALLBACK,
      'jammu_airport',
      'jammu_tawi'
    );
    expect(swappedToAirportOrigin.map((r) => r.id)).toEqual(['rt-air-jtw-auto']);

    // When a route is explicitly marked bidirectional: true, reversed pair projects origin/dest & stops
    const bidirectionalSample: TransitRouteRecord = {
      ...JAMMU_CORE_TRANSIT_FALLBACK[3],
      bidirectional: true,
    };
    const explicitReverse = findAvailableRoutes([bidirectionalSample], 'jewel_chowk', 'jammu_tawi');
    expect(explicitReverse).toHaveLength(1);
    expect(explicitReverse[0].origin_id).toBe('jewel_chowk');
    expect(explicitReverse[0].dest_id).toBe('jammu_tawi');
    expect(explicitReverse[0].origin_name).toBe('Jewel Chowk');
    expect(explicitReverse[0].dest_name).toBe('Jammu Tawi Railway Station');
    expect(explicitReverse[0].intermediate_stops[0]).toBe('Jewel Chowk');
    expect(explicitReverse[0].intermediate_stops[3]).toBe('Rail Head Complex');
  });

  it('prevents same origin & destination lookup and labels unverified fares cleanly', () => {
    expect(findAvailableRoutes(JAMMU_CORE_TRANSIT_FALLBACK, 'jammu_tawi', 'jammu_tawi')).toEqual(
      []
    );

    const unverifiedFareRoute: TransitRouteRecord = {
      ...JAMMU_CORE_TRANSIT_FALLBACK[0],
      estimated_fare_min: null,
      estimated_fare_max: null,
      fare_status: 'not_verified',
    };
    expect(formatEstimatedFare(unverifiedFareRoute)).toBe('Fare not verified');
    expect(formatDriverFlashcard(unverifiedFareRoute, 'en').fareText).toBe('Fare not verified');
  });
});
