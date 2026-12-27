import type { FlashcardData, LanguageCode, TransitRouteRecord } from '../types';

export function matchesTransportFilter(
  transportType: TransitRouteRecord['transport_type'],
  modeFilter: string
): boolean {
  if (!modeFilter || modeFilter === 'all') return true;
  if (modeFilter === 'shared') {
    return transportType === 'shared_auto' || transportType === 'shared_cab';
  }
  return transportType === modeFilter;
}

/**
 * Projects a verified bidirectional route into the opposite direction without
 * inventing fares or stops when no separate reverse record exists.
 */
function projectReverseBidirectionalRoute(route: TransitRouteRecord): TransitRouteRecord {
  const reversedStops = [...(route.intermediate_stops ?? [])].reverse();
  const arrowReversed = route.route_label.includes('->')
    ? route.route_label
        .split('->')
        .map((part) => part.trim())
        .reverse()
        .join(' -> ')
    : `${route.dest_name} -> ${route.origin_name}`;

  return {
    ...route,
    origin_id: route.dest_id,
    origin_name: route.dest_name,
    origin_hi: route.dest_hi,
    dest_id: route.origin_id,
    dest_name: route.origin_name,
    dest_hi: route.origin_hi,
    intermediate_stops: reversedStops,
    route_label: arrowReversed,
    boarding_location: `Designated stop near ${route.dest_name}`,
    boarding_location_hi: `${route.dest_hi} के पास निर्धारित स्टॉप`,
    audio_script_hi: `${route.dest_hi} से ${route.origin_hi} का अनुमानित किराया जांचें।`,
  };
}

/**
 * Single deterministic lookup for matching routes between selectedOrigin and selectedDestination.
 * Never falls back to unrelated routes or unverified reverse routes.
 */
export function findAvailableRoutes(
  routes: TransitRouteRecord[],
  selectedOrigin: string,
  selectedDestination: string,
  modeFilter: string = 'all'
): TransitRouteRecord[] {
  if (!selectedOrigin || !selectedDestination || selectedOrigin === selectedDestination) {
    return [];
  }

  const direct = routes.filter(
    (r) => r.origin_id === selectedOrigin && r.dest_id === selectedDestination
  );

  // Only consider reverse direction when the dataset explicitly marks a route bidirectional
  const explicitReverse = routes
    .filter(
      (r) =>
        r.bidirectional === true &&
        r.origin_id === selectedDestination &&
        r.dest_id === selectedOrigin &&
        !direct.some((d) => d.transport_type === r.transport_type)
    )
    .map(projectReverseBidirectionalRoute);

  return [...direct, ...explicitReverse].filter((r) =>
    matchesTransportFilter(r.transport_type, modeFilter)
  );
}

export function formatEstimatedFare(route: TransitRouteRecord): string {
  if (
    route.fare_status === 'not_verified' ||
    route.estimated_fare_min === null ||
    route.estimated_fare_max === null
  ) {
    return 'Fare not verified';
  }
  return `₹${route.estimated_fare_min} – ₹${route.estimated_fare_max}`;
}

export function formatDriverFlashcard(
  route: TransitRouteRecord,
  language: LanguageCode
): FlashcardData {
  const fareDisplay = formatEstimatedFare(route);
  const fareText =
    fareDisplay === 'Fare not verified'
      ? fareDisplay
      : `Estimated Fair Fare: ${fareDisplay}`;
  const boarding =
    language === 'en' ? route.boarding_location : route.boarding_location_hi;

  return {
    badge: 'SHOW TO DRIVER',
    title_hi: `कृपया मुझे ${route.dest_hi} ले चलें`,
    title_dogri: `किरपा करके मिगी ${route.dest_hi} लेई चलो`,
    title_en: `Please take me from ${route.origin_name} to ${route.dest_name}`,
    fareText,
    subtitle: `${route.route_label} • Boarding: ${boarding}`,
    audioText: route.audio_script_hi,
    audioLang: 'hi-IN',
  };
}
