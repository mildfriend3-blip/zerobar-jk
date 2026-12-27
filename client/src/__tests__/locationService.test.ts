import { describe, expect, it } from 'vitest';
import {
  GNSS_STATUS_LABELS,
  LOCATION_OPTIONS,
  deriveGnssStatus,
  getAccuracyTier,
  hasFixChanged,
  isFixStale,
  mapGeolocationError,
  validateGeolocationPosition,
} from '../gps/locationService';
import { findNearestLandmarkDetails } from '../services/homeConnectService';
import type { GnssFix, PoiRecord, StreetRecord } from '../types';

function makePosition(
  coordsPartial: Partial<GeolocationCoordinates>,
  timestamp: number
): GeolocationPosition {
  return {
    coords: {
      latitude: 32.7069,
      longitude: 74.8808,
      accuracy: 18,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
      toJSON: () => ({}),
      ...coordsPartial,
    } as GeolocationCoordinates,
    timestamp,
    toJSON: () => ({}),
  };
}

describe('Real-Time Offline GNSS Location Service', () => {
  it('enforces high accuracy, maximumAge: 0, and 60s timeout options', () => {
    expect(LOCATION_OPTIONS).toEqual({
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 60000,
    });
  });

  it('validates coordinates, preserves raw accuracy & nullable fields, and detects stale fixes (> 60s)', () => {
    const now = 1_800_000_000_000;

    // Fresh high-accuracy fix with nullable altitude/heading/speed
    const freshPos = makePosition(
      {
        latitude: 32.712345,
        longitude: 74.865432,
        accuracy: 449,
        altitude: 312.5,
        heading: null,
        speed: null,
      },
      now - 5_000
    );
    const freshResult = validateGeolocationPosition(freshPos, now);
    expect(freshResult.valid).toBe(true);
    expect(freshResult.isStale).toBe(false);
    expect(freshResult.fix?.lat).toBe(32.712345);
    expect(freshResult.fix?.lng).toBe(74.865432);
    // Exact reported accuracy must never be reduced or fabricated
    expect(freshResult.fix?.accuracy).toBe(449);
    expect(freshResult.fix?.altitude).toBe(312.5);
    expect(freshResult.fix?.heading).toBeNull();
    expect(freshResult.fix?.speed).toBeNull();

    // >60s position is flagged STALE
    const stalePos = makePosition({ accuracy: 12 }, now - 61_000);
    const staleResult = validateGeolocationPosition(stalePos, now);
    expect(staleResult.valid).toBe(true);
    expect(staleResult.isStale).toBe(true);
    expect(isFixStale(now - 61_000, now)).toBe(true);
    expect(isFixStale(now - 59_000, now)).toBe(false);

    // Invalid coordinates & null island rejected
    expect(validateGeolocationPosition(makePosition({ latitude: 95 }, now), now).valid).toBe(false);
    expect(validateGeolocationPosition(makePosition({ latitude: 0, longitude: 0 }, now), now).valid).toBe(false);
    expect(validateGeolocationPosition(makePosition({ accuracy: -1 }, now), now).valid).toBe(false);
  });

  it('classifies accuracy tiers honestly without changing reported metres', () => {
    expect(getAccuracyTier(12)).toBe('Good accuracy');
    expect(getAccuracyTier(24.9)).toBe('Good accuracy');
    expect(getAccuracyTier(25)).toBe('Moderate accuracy');
    expect(getAccuracyTier(100)).toBe('Moderate accuracy');
    expect(getAccuracyTier(101)).toBe('Low accuracy');
    expect(getAccuracyTier(449)).toBe('Low accuracy');
  });

  it('derives all required operational GNSS status states accurately including Offline & Stale', () => {
    const now = 1_800_000_000_000;
    const goodFix: GnssFix = {
      lat: 32.7266,
      lng: 74.857,
      accuracy: 16,
      altitude: null,
      heading: null,
      speed: null,
      timestamp: now - 3_000,
    };

    expect(GNSS_STATUS_LABELS[deriveGnssStatus({ baseStatus: 'initialising', fix: null, isOffline: false, now })]).toBe(
      'INITIALISING — CHECKING DEVICE LOCATION'
    );
    expect(GNSS_STATUS_LABELS[deriveGnssStatus({ baseStatus: 'searching', fix: null, isOffline: true, now })]).toBe(
      'SEARCHING — WAITING FOR GPS FIX'
    );
    expect(GNSS_STATUS_LABELS[deriveGnssStatus({ baseStatus: 'live', fix: goodFix, isOffline: false, now })]).toBe(
      'LIVE — DEVICE LOCATION UPDATED'
    );
    expect(GNSS_STATUS_LABELS[deriveGnssStatus({ baseStatus: 'live', fix: goodFix, isOffline: true, now })]).toBe(
      'OFFLINE GPS ACTIVE — LOCATION AVAILABLE WITHOUT INTERNET'
    );

    const lowAccFix: GnssFix = { ...goodFix, accuracy: 449 };
    expect(GNSS_STATUS_LABELS[deriveGnssStatus({ baseStatus: 'live', fix: lowAccFix, isOffline: true, now })]).toBe(
      'LOW ACCURACY — POSITION APPROXIMATE'
    );

    const staleFix: GnssFix = { ...goodFix, timestamp: now - 65_000 };
    expect(GNSS_STATUS_LABELS[deriveGnssStatus({ baseStatus: 'live', fix: staleFix, isOffline: true, now })]).toBe(
      'STALE — LAST KNOWN POSITION'
    );

    expect(GNSS_STATUS_LABELS[deriveGnssStatus({ baseStatus: 'live', fix: null, isOffline: false, now })]).toBe(
      'GPS UNAVAILABLE — NO CURRENT POSITION'
    );

    // Browser geolocation error mapping
    expect(mapGeolocationError({ code: 1 } as GeolocationPositionError).status).toBe('permission_denied');
    expect(GNSS_STATUS_LABELS['permission_denied']).toBe('PERMISSION DENIED — ENABLE LOCATION ACCESS');
    expect(mapGeolocationError({ code: 2 } as GeolocationPositionError).status).toBe('location_services_off');
    expect(GNSS_STATUS_LABELS['location_services_off']).toBe('LOCATION SERVICES OFF — ENABLE DEVICE LOCATION');
    expect(mapGeolocationError({ code: 3 } as GeolocationPositionError).status).toBe('gps_unavailable');
    expect(hasFixChanged(goodFix, { ...goodFix })).toBe(false);
    expect(hasFixChanged(goodFix, { ...goodFix, lat: 32.727 })).toBe(true);
  });

  it('computes nearest local landmark strictly via Haversine without hardcoded defaults', () => {
    const localPois: PoiRecord[] = [
      {
        id: 'poi-jtw',
        name: 'Jammu Tawi Railway Station',
        category: 'transport',
        latitude: 32.705922,
        longitude: 74.880181,
        source: 'OpenStreetMap',
        verification_status: 'osm_sourced',
      },
      {
        id: 'poi-cuj',
        name: 'Central university jammu',
        category: 'education',
        latitude: 32.634987,
        longitude: 75.008719,
        source: 'OpenStreetMap',
        verification_status: 'osm_sourced',
      },
    ];
    const localStreets: StreetRecord[] = [
      {
        id: 'st-res',
        name: 'Residency Road',
        road_category: 'primary',
        latitude: 32.731,
        longitude: 74.859,
        segment_count: 5,
        source: 'OpenStreetMap',
      },
    ];

    // User standing near Residency Road / Jewel Chowk -> picks Residency Road, NOT Central University Jammu
    const nearResidency = findNearestLandmarkDetails(
      {
        lat: 32.7312,
        lng: 74.8592,
        accuracy: 15,
        altitude: null,
        heading: null,
        speed: null,
        timestamp: Date.now(),
      },
      localPois,
      localStreets
    );
    expect(nearResidency.name).toBe('Residency Road');
    expect(nearResidency.distanceMeters).toBeLessThan(100);
    expect(nearResidency.formattedDistance).toMatch(/m away/);

    // Empty local POI database -> returns null rather than fabricating a landmark
    const emptyDbRes = findNearestLandmarkDetails(
      {
        lat: 32.7312,
        lng: 74.8592,
        accuracy: 15,
        altitude: null,
        heading: null,
        speed: null,
        timestamp: Date.now(),
      },
      [],
      []
    );
    expect(emptyDbRes.name).toBeNull();
    expect(emptyDbRes.formattedDistance).toBeNull();
  });
});
