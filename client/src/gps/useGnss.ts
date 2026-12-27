import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../database/offlineDb';
import type { GnssFix } from '../types';
import {
  type AccuracyTierLabel,
  GNSS_STATUS_LABELS,
  type GnssStatus,
  LOCATION_OPTIONS,
  deriveGnssStatus,
  getAccuracyTier,
  hasFixChanged,
  isFixStale,
  mapGeolocationError,
  validateGeolocationPosition,
} from './locationService';

export type { AccuracyTierLabel, GnssStatus };
export { GNSS_STATUS_LABELS };

export function useGnss(saveHistory: boolean, isOffline: boolean = false) {
  const [fix, setFix] = useState<GnssFix | null>(null);
  const [baseStatus, setBaseStatus] = useState<GnssStatus>('initialising');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [watching, setWatching] = useState<boolean>(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const watchIdRef = useRef<number | null>(null);
  const fixRef = useRef<GnssFix | null>(null);
  const saveHistoryRef = useRef<boolean>(saveHistory);
  const manualRequestStartedAtRef = useRef<number | null>(null);
  const shouldWatchRef = useRef<boolean>(false);

  saveHistoryRef.current = saveHistory;

  const stopWatching = useCallback(() => {
    if (
      watchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setWatching(false);
  }, []);

  const persistFixIfEnabled = useCallback((nextFix: GnssFix) => {
    if (!saveHistoryRef.current) return;
    db.gps_history
      .add({
        lat: nextFix.lat,
        lng: nextFix.lng,
        accuracy: nextFix.accuracy,
        timestamp: nextFix.timestamp,
      })
      .catch(() => {});
  }, []);

  const applyWatchPosition = useCallback(
    (pos: GeolocationPosition) => {
      const now = Date.now();
      setNowTick(now);
      const checked = validateGeolocationPosition(pos, now);
      if (!checked.valid || !checked.fix) {
        return;
      }

      if (checked.isStale) {
        // Record only as stale if no fresher fix exists; never treat old cached fix as live
        if (!fixRef.current || isFixStale(fixRef.current.timestamp, now)) {
          fixRef.current = checked.fix;
          setFix(checked.fix);
          setBaseStatus('stale');
          setErrorMessage(
            'Received a cached position older than 60s. Waiting for a fresh GNSS fix...'
          );
        }
        return;
      }

      if (hasFixChanged(fixRef.current, checked.fix)) {
        fixRef.current = checked.fix;
        setFix(checked.fix);
        persistFixIfEnabled(checked.fix);
      }
      setBaseStatus('live');
      setErrorMessage(null);
    },
    [persistFixIfEnabled]
  );

  const handleGeolocationError = useCallback(
    (err: GeolocationPositionError, fromManualRequest: boolean) => {
      const mapped = mapGeolocationError(err);

      if (mapped.status === 'permission_denied' || mapped.status === 'location_services_off') {
        stopWatching();
        shouldWatchRef.current = false;
        fixRef.current = null;
        setFix(null);
        setBaseStatus(mapped.status);
        setErrorMessage(mapped.message);
        return;
      }

      // Timeout / unavailable
      if (fromManualRequest) {
        // Do not reuse an old coordinate or leave state in 'searching' when fresh Locate fails
        fixRef.current = null;
        setFix(null);
        setBaseStatus(mapped.status);
        setErrorMessage(mapped.message);
      } else if (!fixRef.current || isFixStale(fixRef.current.timestamp, Date.now())) {
        setBaseStatus(fixRef.current ? 'stale' : mapped.status);
        setErrorMessage(mapped.message);
      }
    },
    [stopWatching]
  );

  const startWatching = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setBaseStatus('gps_unavailable');
      setErrorMessage('Geolocation API is not supported on this browser.');
      return;
    }
    shouldWatchRef.current = true;
    if (watchIdRef.current !== null) return;

    setBaseStatus((prev) =>
      fixRef.current && !isFixStale(fixRef.current.timestamp, Date.now())
        ? 'live'
        : prev === 'permission_denied' || prev === 'location_services_off'
          ? 'searching'
          : prev === 'live'
            ? 'live'
            : 'searching'
    );

    watchIdRef.current = navigator.geolocation.watchPosition(
      applyWatchPosition,
      (err) => handleGeolocationError(err, false),
      LOCATION_OPTIONS
    );
    setWatching(true);
  }, [applyWatchPosition, handleGeolocationError]);

  const requestSingleFix = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setBaseStatus('gps_unavailable');
      setErrorMessage('Geolocation API is not supported by this browser.');
      return;
    }

    manualRequestStartedAtRef.current = Date.now();
    setBaseStatus('searching');
    setErrorMessage(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const now = Date.now();
        setNowTick(now);
        const checked = validateGeolocationPosition(pos, now);
        if (!checked.valid || !checked.fix) {
          setBaseStatus('gps_unavailable');
          setErrorMessage(checked.reason || 'Invalid device location response received.');
          return;
        }

        if (checked.isStale) {
          // Browser ignored maximumAge:0 and gave a >60s cached position — do NOT treat as fresh live fix
          fixRef.current = checked.fix;
          setFix(checked.fix);
          setBaseStatus('stale');
          setErrorMessage(
            'Device returned a cached position older than 60s. Keeping watch active for a fresh GNSS fix.'
          );
          startWatching();
          return;
        }

        if (hasFixChanged(fixRef.current, checked.fix)) {
          fixRef.current = checked.fix;
          setFix(checked.fix);
          persistFixIfEnabled(checked.fix);
        } else {
          fixRef.current = checked.fix;
          setFix(checked.fix);
        }

        setBaseStatus('live');
        setErrorMessage(null);
        // Automatically begin continuous live watchPosition tracking after initial fresh fix
        startWatching();
      },
      (err) => handleGeolocationError(err, true),
      LOCATION_OPTIONS
    );
  }, [handleGeolocationError, persistFixIfEnabled, startWatching]);

  // Initial permission probe & automatic start if permission is already granted
  useEffect(() => {
    let active = true;
    let permStatusObj: PermissionStatus | null = null;
    let onPermChange: (() => void) | null = null;

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setBaseStatus('gps_unavailable');
      setErrorMessage('Geolocation API is not supported by this browser.');
      return;
    }

    const init = async () => {
      try {
        if (navigator.permissions?.query) {
          const perm = await navigator.permissions.query({
            name: 'geolocation' as PermissionName,
          });
          if (!active) return;
          permStatusObj = perm;
          onPermChange = () => {
            if (!active) return;
            if (perm.state === 'denied') {
              stopWatching();
              shouldWatchRef.current = false;
              fixRef.current = null;
              setFix(null);
              setBaseStatus('permission_denied');
              setErrorMessage(
                'Location permission denied. Enable precise location access in browser/device settings.'
              );
            } else if (perm.state === 'granted') {
              requestSingleFix();
            }
          };
          perm.addEventListener?.('change', onPermChange);

          if (perm.state === 'granted') {
            requestSingleFix();
            return;
          }
          if (perm.state === 'denied') {
            setBaseStatus('permission_denied');
            setErrorMessage(
              'Location permission denied. Enable precise location access in browser/device settings.'
            );
            return;
          }
        }
      } catch {
        // Permissions API unsupported (e.g., iOS Safari / some WebViews)
      }

      if (active) {
        setBaseStatus('gps_unavailable');
      }
    };

    init();

    return () => {
      active = false;
      if (permStatusObj && onPermChange) {
        permStatusObj.removeEventListener?.('change', onPermChange);
      }
    };
  }, [requestSingleFix, stopWatching]);

  // Periodic staleness monitor (marks any fix > 60s old as STALE)
  useEffect(() => {
    const id = setInterval(() => {
      setNowTick(Date.now());
    }, 5000);
    return () => clearInterval(id);
  }, []);

  // Android Chrome / PWA foreground-background suspension & wake handling
  useEffect(() => {
    const pausedBySuspendRef = { current: false };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (watchIdRef.current !== null) {
          pausedBySuspendRef.current = true;
          stopWatching();
        }
      } else if (document.visibilityState === 'visible') {
        setNowTick(Date.now());
        if (pausedBySuspendRef.current || shouldWatchRef.current) {
          pausedBySuspendRef.current = false;
          requestSingleFix();
        }
      }
    };

    const handlePageShow = (e: PageTransitionEvent) => {
      if (e.persisted && shouldWatchRef.current) {
        requestSingleFix();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [requestSingleFix, stopWatching]);

  // Clean up watch on unmount
  useEffect(() => {
    return () => {
      if (
        watchIdRef.current !== null &&
        typeof navigator !== 'undefined' &&
        'geolocation' in navigator
      ) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []);

  const status = useMemo(
    () => deriveGnssStatus({ baseStatus, fix, isOffline, now: nowTick }),
    [baseStatus, fix, isOffline, nowTick]
  );

  const statusLabel = GNSS_STATUS_LABELS[status];
  const accuracyTier = fix ? getAccuracyTier(fix.accuracy) : null;
  const isStale = fix ? isFixStale(fix.timestamp, nowTick) : false;

  return {
    fix,
    status,
    statusLabel,
    accuracyTier,
    isStale,
    errorMessage,
    watching,
    requestSingleFix,
    startWatching,
    stopWatching,
  };
}
