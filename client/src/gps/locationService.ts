import type { GnssFix } from '../types';

export const LOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 0,
  timeout: 60000,
};

export const STALE_FIX_AGE_MS = 60_000;
export const LOW_ACCURACY_THRESHOLD_METERS = 100;
export const GOOD_ACCURACY_THRESHOLD_METERS = 25;

export type GnssStatus =
  | 'initialising'
  | 'searching'
  | 'live'
  | 'low_accuracy'
  | 'stale'
  | 'permission_denied'
  | 'location_services_off'
  | 'gps_unavailable'
  | 'offline_gps_active';

export type AccuracyTierLabel = 'Good accuracy' | 'Moderate accuracy' | 'Low accuracy';

export const GNSS_STATUS_LABELS: Record<GnssStatus, string> = {
  initialising: 'INITIALISING — CHECKING DEVICE LOCATION',
  searching: 'SEARCHING — WAITING FOR GPS FIX',
  live: 'LIVE — DEVICE LOCATION UPDATED',
  low_accuracy: 'LOW ACCURACY — POSITION APPROXIMATE',
  stale: 'STALE — LAST KNOWN POSITION',
  permission_denied: 'PERMISSION DENIED — ENABLE LOCATION ACCESS',
  location_services_off: 'LOCATION SERVICES OFF — ENABLE DEVICE LOCATION',
  gps_unavailable: 'GPS UNAVAILABLE — NO CURRENT POSITION',
  offline_gps_active: 'OFFLINE GPS ACTIVE — LOCATION AVAILABLE WITHOUT INTERNET',
};

export interface ValidatedFixResult {
  valid: boolean;
  fix: GnssFix | null;
  isStale: boolean;
  ageMs: number;
  reason?: string;
}

export function getAccuracyTier(accuracyMeters: number): AccuracyTierLabel {
  if (accuracyMeters < GOOD_ACCURACY_THRESHOLD_METERS) return 'Good accuracy';
  if (accuracyMeters <= LOW_ACCURACY_THRESHOLD_METERS) return 'Moderate accuracy';
  return 'Low accuracy';
}

export function isFixStale(timestamp: number, now: number = Date.now()): boolean {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return true;
  return now - timestamp > STALE_FIX_AGE_MS;
}

export function hasFixChanged(prev: GnssFix | null, next: GnssFix): boolean {
  if (!prev) return true;
  return (
    prev.lat !== next.lat ||
    prev.lng !== next.lng ||
    prev.accuracy !== next.accuracy ||
    prev.timestamp !== next.timestamp ||
    (prev.altitude ?? null) !== (next.altitude ?? null) ||
    prev.heading !== next.heading ||
    prev.speed !== next.speed
  );
}

/**
 * Validates raw browser GeolocationPosition values without fabricating or altering
 * accuracy measurements or falling back to hardcoded coordinates.
 */
export function validateGeolocationPosition(
  pos: GeolocationPosition,
  now: number = Date.now()
): ValidatedFixResult {
  const { latitude, longitude, accuracy, altitude, heading, speed } = pos.coords;
  const timestamp = pos.timestamp;

  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return { valid: false, fix: null, isStale: true, ageMs: Infinity, reason: 'Invalid coordinate range.' };
  }

  // Reject null-island (0, 0) uninitialized GPS coordinates
  if (latitude === 0 && longitude === 0) {
    return { valid: false, fix: null, isStale: true, ageMs: Infinity, reason: 'Uninitialized (0, 0) coordinate rejected.' };
  }

  if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy < 0) {
    return { valid: false, fix: null, isStale: true, ageMs: Infinity, reason: 'Invalid accuracy reading.' };
  }

  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
    return { valid: false, fix: null, isStale: true, ageMs: Infinity, reason: 'Missing position timestamp.' };
  }

  const ageMs = Math.max(0, now - timestamp);
  const stale = ageMs > STALE_FIX_AGE_MS;

  const fix: GnssFix = {
    lat: latitude,
    lng: longitude,
    accuracy,
    altitude: typeof altitude === 'number' && Number.isFinite(altitude) ? altitude : null,
    heading: typeof heading === 'number' && Number.isFinite(heading) ? Math.round(heading) : null,
    speed: typeof speed === 'number' && Number.isFinite(speed) ? speed : null,
    timestamp,
  };

  return {
    valid: true,
    fix,
    isStale: stale,
    ageMs,
  };
}

/**
 * Derives honest operational GNSS state from current fix, offline state, and any active error state.
 */
export function deriveGnssStatus(params: {
  baseStatus: GnssStatus;
  fix: GnssFix | null;
  isOffline: boolean;
  now?: number;
}): GnssStatus {
  const { baseStatus, fix, isOffline, now = Date.now() } = params;

  if (
    baseStatus === 'initialising' ||
    baseStatus === 'searching' ||
    baseStatus === 'permission_denied' ||
    baseStatus === 'location_services_off' ||
    baseStatus === 'gps_unavailable'
  ) {
    return baseStatus;
  }

  if (!fix) {
    return 'gps_unavailable';
  }

  if (isFixStale(fix.timestamp, now)) {
    return 'stale';
  }

  if (fix.accuracy > LOW_ACCURACY_THRESHOLD_METERS) {
    return 'low_accuracy';
  }

  if (isOffline) {
    return 'offline_gps_active';
  }

  return 'live';
}

export function mapGeolocationError(err: GeolocationPositionError): {
  status: GnssStatus;
  message: string;
} {
  if (err.code === 1) {
    return {
      status: 'permission_denied',
      message:
        'Location permission denied. Allow precise location permission in browser/device settings to obtain your real coordinates.',
    };
  }
  if (err.code === 2) {
    return {
      status: 'location_services_off',
      message:
        'Device location services are off or GNSS provider is unreachable. Turn on Device Location and move outdoors with clear sky view.',
    };
  }
  return {
    status: 'gps_unavailable',
    message:
      'Timed out (60s) waiting for a fresh GNSS fix. Move outdoors away from thick roofs and tap Locate again.',
  };
}
