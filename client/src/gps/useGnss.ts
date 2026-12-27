import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from '../database/offlineDb';
import type { GnssFix } from '../types';

export type GnssStatus = 'idle' | 'requesting' | 'active' | 'denied' | 'unavailable';

export function useGnss(saveHistory: boolean) {
  const [fix, setFix] = useState<GnssFix | null>(null);
  const [status, setStatus] = useState<GnssStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [watching, setWatching] = useState<boolean>(false);
  const watchIdRef = useRef<number | null>(null);

  const handleSuccess = useCallback(
    (pos: GeolocationPosition) => {
      const nextFix: GnssFix = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: Math.round(pos.coords.accuracy),
        heading:
          typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading)
            ? Math.round(pos.coords.heading)
            : null,
        speed:
          typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed)
            ? pos.coords.speed
            : null,
        timestamp: pos.timestamp || Date.now(),
      };
      setFix(nextFix);
      setStatus('active');
      setErrorMessage(null);

      if (saveHistory) {
        db.gps_history
          .add({
            lat: nextFix.lat,
            lng: nextFix.lng,
            accuracy: nextFix.accuracy,
            timestamp: nextFix.timestamp,
          })
          .catch(() => {});
      }
    },
    [saveHistory]
  );

  const handleError = useCallback((err: GeolocationPositionError) => {
    if (err.code === err.PERMISSION_DENIED) {
      setStatus('denied');
      setErrorMessage('Location permission denied. Enable location access to use GNSS navigation.');
    } else if (err.code === err.POSITION_UNAVAILABLE) {
      setStatus('unavailable');
      setErrorMessage('GNSS signal unavailable. Move outdoors / enable device Location Services.');
    } else {
      setStatus('unavailable');
      setErrorMessage('Location fix timed out. Retrying GNSS acquisition...');
    }
  }, []);

  const requestSingleFix = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setStatus('unavailable');
      setErrorMessage('Geolocation API is not supported by this browser.');
      return;
    }
    setStatus('requesting');
    navigator.geolocation.getCurrentPosition(handleSuccess, handleError, {
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 15000,
    });
  }, [handleSuccess, handleError]);

  const startWatching = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setStatus('unavailable');
      return;
    }
    if (watchIdRef.current !== null) return;
    setStatus((prev) => (prev === 'active' ? prev : 'requesting'));
    watchIdRef.current = navigator.geolocation.watchPosition(handleSuccess, handleError, {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 5000,
    });
    setWatching(true);
  }, [handleSuccess, handleError]);

  const stopWatching = useCallback(() => {
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setWatching(false);
  }, []);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  return {
    fix,
    status,
    errorMessage,
    watching,
    requestSingleFix,
    startWatching,
    stopWatching,
  };
}
