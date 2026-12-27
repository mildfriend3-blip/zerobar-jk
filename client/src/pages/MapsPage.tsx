import {
  Bus,
  Car,
  CarTaxiFront,
  Clock,
  Compass,
  Footprints,
  Fuel,
  Hospital,
  Info,
  Layers,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Minus,
  Navigation,
  PhoneCall,
  Pill,
  Plus,
  Search,
  Shield,
  Volume2,
  X,
} from 'lucide-react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import {
  GNSS_STATUS_LABELS,
  type AccuracyTierLabel,
  type GnssStatus,
} from '../gps/locationService';
import { buildMapStyleForRegion, registerOfflinePmtilesProtocol } from '../maps/localPmtilesProtocol';
import { haversineMeters } from '../navigation/astarEngine';
import { calculateOfflineRoute } from '../navigation/routeClient';
import { findNearestLandmarkDetails } from '../services/homeConnectService';
import type {
  GnssFix,
  HospitalRecord,
  LanguageCode,
  NavigationRouteResult,
  OfflineRegion,
  PoiRecord,
  StreetRecord,
  TransitStopRecord,
} from '../types';
import { buildSearchCandidates, fuzzySearchOffline, type SearchCandidate } from '../utils/fuzzySearch';
import { speakText } from '../utils/tts';

interface MapsPageProps {
  pois: PoiRecord[];
  hospitals: HospitalRecord[];
  transitStops: TransitStopRecord[];
  streets: StreetRecord[];
  offlineRegions: OfflineRegion[];
  packValidated: boolean;
  isEffectiveOffline: boolean;
  gnssFix: GnssFix | null;
  gnssStatus: GnssStatus;
  gnssStatusLabel?: string;
  gnssAccuracyTier?: AccuracyTierLabel | null;
  gnssError: string | null;
  language: LanguageCode;
  easyMode: boolean;
  pendingNavTarget: {
    name: string;
    lat: number;
    lng: number;
    origin?: { name: string; lat: number; lng: number };
    fromTransit?: boolean;
  } | null;
  onClearPendingNavTarget: () => void;
  onRequestGnss: () => void;
  onStartGnssWatch: () => void;
  onGoToDownloads: () => void;
}

const PRIMARY_FILTERS = [
  { id: 'all', label: 'All', Icon: MapPin },
  { id: 'hospital', label: 'Hospitals', Icon: Hospital },
  { id: 'transport', label: 'Transport', Icon: Bus },
  { id: 'taxi_stand', label: 'Taxi', Icon: CarTaxiFront },
  { id: 'bus_stand', label: 'Bus', Icon: Bus },
  { id: 'pharmacy', label: 'Pharmacy', Icon: Pill },
  { id: 'police', label: 'Police', Icon: Shield },
  { id: 'fuel', label: 'Petrol', Icon: Fuel },
] as const;

const SECONDARY_FILTERS = [
  { id: 'ebus_stop', label: 'E-Bus' },
  { id: 'matador_stop', label: 'Matador' },
  { id: 'railway', label: 'Railway' },
  { id: 'airport', label: 'Airport' },
  { id: 'atm_bank', label: 'Banks / ATMs' },
  { id: 'govt_office', label: 'Govt Office' },
  { id: 'tourist_info', label: 'Tourist Info' },
] as const;

const JK_QUICK_JUMPS = [
  { id: 'all-jk', label: 'All J&K', center: [75.15, 33.55] as [number, number], zoom: 7.2 },
  { id: 'jammu', label: 'Jammu', center: [74.857, 32.7266] as [number, number], zoom: 14 },
  { id: 'srinagar', label: 'Srinagar', center: [74.7973, 34.0837] as [number, number], zoom: 14 },
  { id: 'katra', label: 'Katra', center: [74.9319, 32.9915] as [number, number], zoom: 14.5 },
  { id: 'samba', label: 'Samba', center: [75.118, 32.562] as [number, number], zoom: 14 },
  { id: 'baramulla', label: 'Baramulla', center: [74.3436, 34.209] as [number, number], zoom: 14 },
] as const;

const POPULAR_PLACES = [
  { name: 'Jammu Tawi Railway Station', category: 'Railway Station', lat: 32.7069, lng: 74.8808 },
  { name: 'Residency Road, Srinagar', category: 'City Center', lat: 34.0736, lng: 74.8058 },
  { name: 'Katra Vaishno Devi Base', category: 'Pilgrimage', lat: 32.9915, lng: 74.9319 },
  { name: 'GMC Hospital Jammu', category: 'Hospital', lat: 32.7364, lng: 74.8543 },
] as const;

const JAMMU_DEFAULT_CENTER: [number, number] = [74.857, 32.7266];
const RECENT_SEARCH_STORAGE_KEY = 'zerobar_recent_searches';

function buildAccuracyCircleGeoJson(lat: number, lng: number, radiusMeters: number) {
  const coords: Array<[number, number]> = [];
  const steps = 36;
  const latRad = (lat * Math.PI) / 180;
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * 2 * Math.PI;
    const dx = radiusMeters * Math.cos(angle);
    const dy = radiusMeters * Math.sin(angle);
    const dLat = dy / 111320;
    const dLon = dx / (111320 * Math.cos(latRad));
    coords.push([lng + dLon, lat + dLat]);
  }
  return {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        properties: {},
        geometry: { type: 'Polygon' as const, coordinates: [coords] },
      },
    ],
  };
}

function CandidateIcon({ kind, category }: { kind: SearchCandidate['kind']; category: string }) {
  if (kind === 'hospital' || category === 'pharmacy') {
    return <Hospital className="w-4 h-4 text-[#DC4545] shrink-0" />;
  }
  if (kind === 'transit_stop' || category === 'bus_stand' || category === 'taxi_stand') {
    return <Bus className="w-4 h-4 text-[#D97706] shrink-0" />;
  }
  if (category === 'police' || category === 'fire_station') {
    return <Shield className="w-4 h-4 text-[#142A43] shrink-0" />;
  }
  return <MapPin className="w-4 h-4 text-[#16845B] shrink-0" />;
}

export function MapsPage({
  pois,
  hospitals,
  transitStops,
  streets,
  offlineRegions,
  packValidated,
  isEffectiveOffline,
  gnssFix,
  gnssStatus,
  gnssStatusLabel,
  gnssAccuracyTier,
  gnssError,
  language,
  easyMode,
  pendingNavTarget,
  onClearPendingNavTarget,
  onRequestGnss,
  onStartGnssWatch,
  onGoToDownloads,
}: MapsPageProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);

  const [viewMode, setViewMode] = useState<'map' | 'list'>('map');
  const [activeFilter, setActiveFilter] = useState<string>('all');
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_SEARCH_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [followUser, setFollowUser] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [showLayerMenu, setShowLayerMenu] = useState(false);
  const [showLegend, setShowLegend] = useState(false);
  const [selectedFeature, setSelectedFeature] = useState<{
    id: string;
    name: string;
    name_hi?: string | null;
    category: string;
    subcategory?: string | null;
    lat: number;
    lng: number;
    address?: string | null;
    phone?: string | null;
    opening_hours?: string | null;
    source: string;
    verification_status: string;
    distance_m?: number;
  } | null>(null);

  const [activeRegionId, setActiveRegionId] = useState<string>('composite-jk');

  const [navMode, setNavMode] = useState<'vehicle' | 'pedestrian'>('vehicle');
  const [activeRoute, setActiveRoute] = useState<NavigationRouteResult | null>(null);
  const [navTarget, setNavTarget] = useState<{ name: string; lat: number; lng: number } | null>(null);
  const [navError, setNavError] = useState<string | null>(null);
  const [routingBusy, setRoutingBusy] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);

  const refLat = gnssFix?.lat ?? JAMMU_DEFAULT_CENTER[1];
  const refLng = gnssFix?.lng ?? JAMMU_DEFAULT_CENTER[0];

  const searchCandidates = useMemo(
    () => buildSearchCandidates({ streets, pois, hospitals, transitStops }),
    [streets, pois, hospitals, transitStops]
  );

  const fuzzyResults = useMemo(() => {
    if (!searchTerm.trim()) return [];
    return fuzzySearchOffline(searchCandidates, searchTerm, 15).map((item) => ({
      ...item,
      distKm: haversineMeters(refLat, refLng, item.lat, item.lng) / 1000,
    }));
  }, [searchCandidates, searchTerm, refLat, refLng]);

  const nearbySuggestions = useMemo(() => {
    return hospitals
      .slice(0, 60)
      .map((h) => ({
        id: h.id,
        name: h.hospital_name,
        category: 'Hospital',
        lat: h.latitude,
        lng: h.longitude,
        distKm: haversineMeters(refLat, refLng, h.latitude, h.longitude) / 1000,
      }))
      .sort((a, b) => a.distKm - b.distKm)
      .slice(0, 3);
  }, [hospitals, refLat, refLng]);

  const unifiedMarkers = useMemo(() => {
    const map = new Map<string, any>();
    for (const p of pois) {
      map.set(p.id, {
        id: p.id,
        name: p.name,
        name_hi: p.name_hi,
        category: p.category,
        subcategory: p.subcategory,
        lat: p.latitude,
        lng: p.longitude,
        address: p.address,
        phone: p.phone,
        opening_hours: p.opening_hours,
        source: p.source,
        verification_status: p.verification_status,
      });
    }
    for (const h of hospitals) {
      if (!map.has(h.id)) {
        map.set(h.id, {
          id: h.id,
          name: h.hospital_name,
          name_hi: h.hospital_name_hi,
          category: h.hospital_type === 'pharmacy' ? 'pharmacy' : 'hospital',
          subcategory: h.hospital_type,
          lat: h.latitude,
          lng: h.longitude,
          address: h.address,
          phone: h.phone_number,
          opening_hours: h.opening_hours,
          source: h.source,
          verification_status: h.verification_status,
        });
      }
    }
    for (const s of transitStops) {
      if (!map.has(s.id)) {
        map.set(s.id, {
          id: s.id,
          name: s.stop_name,
          name_hi: s.hindi_name,
          category: 'transport',
          subcategory: s.stop_category,
          lat: s.latitude,
          lng: s.longitude,
          address: s.nearby_landmarks,
          phone: null,
          opening_hours: null,
          source: s.source,
          verification_status: s.verification_status,
        });
      }
    }
    return Array.from(map.values());
  }, [pois, hospitals, transitStops]);

  const filteredMarkers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return unifiedMarkers.filter((m) => {
      if (activeFilter !== 'all') {
        if (activeFilter === 'transport') {
          if (!['transport', 'railway', 'airport'].includes(m.category)) return false;
        } else if (
          ['taxi_stand', 'bus_stand', 'ebus_stop', 'matador_stop'].includes(activeFilter)
        ) {
          if (m.subcategory !== activeFilter) return false;
        } else if (m.category !== activeFilter && m.subcategory !== activeFilter) {
          return false;
        }
      }
      if (q) {
        const hay = `${m.name} ${m.name_hi || ''} ${m.address || ''} ${m.subcategory || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unifiedMarkers, activeFilter, searchTerm]);

  const geoJsonPoints = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: filteredMarkers.map((m) => ({
        type: 'Feature' as const,
        properties: {
          ...m,
          color:
            m.category === 'hospital' || m.category === 'pharmacy'
              ? '#DC4545'
              : m.category === 'transport' || m.category === 'railway' || m.category === 'airport'
                ? '#D97706'
                : m.category === 'police' || m.category === 'fire_station' || m.category === 'govt_office'
                  ? '#142A43'
                  : '#16845B',
        },
        geometry: {
          type: 'Point' as const,
          coordinates: [m.lng, m.lat],
        },
      })),
    }),
    [filteredMarkers]
  );

  // Initialize MapLibre GL JS with local PMTiles protocol (zoom 5..19)
  useEffect(() => {
    if (!mapContainerRef.current || viewMode !== 'map') return;

    registerOfflinePmtilesProtocol();
    let cancelled = false;

    (async () => {
      const style = await buildMapStyleForRegion(activeRegionId, !isEffectiveOffline);
      if (cancelled || !mapContainerRef.current) return;

      const map = new maplibregl.Map({
        container: mapContainerRef.current,
        style,
        center: gnssFix ? [gnssFix.lng, gnssFix.lat] : JAMMU_DEFAULT_CENTER,
        zoom: 13.5,
        minZoom: 5,
        maxZoom: 19,
        attributionControl: false,
      });

      map.on('load', () => {
        if (cancelled) return;

        map.addSource('zerobar-pois', {
          type: 'geojson',
          data: geoJsonPoints,
          cluster: true,
          clusterMaxZoom: 14,
          clusterRadius: 42,
        });

        map.addLayer({
          id: 'poi-clusters',
          type: 'circle',
          source: 'zerobar-pois',
          filter: ['has', 'point_count'],
          paint: {
            'circle-color': '#142A43',
            'circle-radius': ['step', ['get', 'point_count'], 15, 15, 20, 50, 25],
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#FFFFFF',
          },
        });

        map.addLayer({
          id: 'poi-cluster-count',
          type: 'symbol',
          source: 'zerobar-pois',
          filter: ['has', 'point_count'],
          layout: {
            'text-field': ['get', 'point_count_abbreviated'],
            'text-font': ['Noto Sans Medium'],
            'text-size': 11.5,
          },
          paint: {
            'text-color': '#FFFFFF',
          },
        });

        map.addLayer({
          id: 'poi-unclustered',
          type: 'circle',
          source: 'zerobar-pois',
          filter: ['!', ['has', 'point_count']],
          paint: {
            'circle-color': ['get', 'color'],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 5.5, 16, 8.5],
            'circle-stroke-width': 2,
            'circle-stroke-color': '#FFFFFF',
          },
        });

        map.addLayer({
          id: 'poi-unclustered-label',
          type: 'symbol',
          source: 'zerobar-pois',
          minzoom: 15,
          filter: ['!', ['has', 'point_count']],
          layout: {
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 11,
            'text-offset': [0, 1.3],
            'text-anchor': 'top',
            'text-optional': true,
          },
          paint: {
            'text-color': '#17212B',
            'text-halo-color': '#FFFFFF',
            'text-halo-width': 1.5,
          },
        });

        map.addSource('gnss-accuracy', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'gnss-accuracy-fill',
          type: 'fill',
          source: 'gnss-accuracy',
          paint: { 'fill-color': '#2563EB', 'fill-opacity': 0.14 },
        });
        map.addLayer({
          id: 'gnss-accuracy-ring',
          type: 'line',
          source: 'gnss-accuracy',
          paint: { 'line-color': '#2563EB', 'line-width': 1.5 },
        });

        map.addSource('active-route', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'active-route-casing',
          type: 'line',
          source: 'active-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#142A43', 'line-width': 7.5 },
        });
        map.addLayer({
          id: 'active-route-line',
          type: 'line',
          source: 'active-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#16845B', 'line-width': 4.5 },
        });

        map.on('click', 'poi-clusters', async (e) => {
          const features = map.queryRenderedFeatures(e.point, { layers: ['poi-clusters'] });
          const clusterId = features[0]?.properties?.cluster_id;
          const src = map.getSource('zerobar-pois') as maplibregl.GeoJSONSource;
          if (src && clusterId !== undefined) {
            const zoom = await src.getClusterExpansionZoom(clusterId);
            const geom = features[0].geometry as GeoJSON.Point;
            map.easeTo({ center: geom.coordinates as [number, number], zoom });
          }
        });

        map.on('click', 'poi-unclustered', (e) => {
          const feat = e.features?.[0];
          if (!feat) return;
          const props = feat.properties as any;
          const lat = Number(props.lat);
          const lng = Number(props.lng);
          setShowDetails(false);
          setSelectedFeature({
            id: props.id,
            name: props.name,
            name_hi: props.name_hi,
            category: props.category,
            subcategory: props.subcategory,
            lat,
            lng,
            address: props.address,
            phone: props.phone,
            opening_hours: props.opening_hours,
            source: props.source,
            verification_status: props.verification_status,
            distance_m: haversineMeters(refLat, refLng, lat, lng),
          });
        });

        map.on('mouseenter', 'poi-unclustered', () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', 'poi-unclustered', () => {
          map.getCanvas().style.cursor = '';
        });

        setMapReady(true);
      });

      mapRef.current = map;
    })();

    return () => {
      cancelled = true;
      setMapReady(false);
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [viewMode, activeRegionId, isEffectiveOffline, packValidated]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('zerobar-pois') as maplibregl.GeoJSONSource | undefined;
    src?.setData(geoJsonPoints);
  }, [geoJsonPoints, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const accSrc = map.getSource('gnss-accuracy') as maplibregl.GeoJSONSource | undefined;

    if (!gnssFix) {
      accSrc?.setData({ type: 'FeatureCollection', features: [] });
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      return;
    }

    // Use actual reported device accuracy radius without inflating or shrinking it
    accSrc?.setData(buildAccuracyCircleGeoJson(gnssFix.lat, gnssFix.lng, Math.max(1, gnssFix.accuracy)));

    const isDegraded = gnssStatus === 'stale' || gnssStatus === 'low_accuracy';
    if (map.getLayer('gnss-accuracy-fill')) {
      map.setPaintProperty('gnss-accuracy-fill', 'fill-color', isDegraded ? '#D97706' : '#2563EB');
    }
    if (map.getLayer('gnss-accuracy-ring')) {
      map.setPaintProperty('gnss-accuracy-ring', 'line-color', isDegraded ? '#D97706' : '#2563EB');
    }

    const markerColorClass = isDegraded
      ? 'w-4 h-4 rounded-full bg-amber-600 border-[3px] border-white shadow-md ring-4 ring-amber-500/25'
      : 'w-4 h-4 rounded-full bg-blue-600 border-[3px] border-white shadow-md ring-4 ring-blue-500/25';

    if (!userMarkerRef.current) {
      const el = document.createElement('div');
      el.className = markerColorClass;
      userMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([gnssFix.lng, gnssFix.lat])
        .addTo(map);
    } else {
      userMarkerRef.current.getElement().className = markerColorClass;
      userMarkerRef.current.setLngLat([gnssFix.lng, gnssFix.lat]);
    }

    if (followUser) {
      map.easeTo({ center: [gnssFix.lng, gnssFix.lat], zoom: Math.max(map.getZoom(), 15) });
    }
  }, [gnssFix, gnssStatus, mapReady, followUser]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const routeSrc = map.getSource('active-route') as maplibregl.GeoJSONSource | undefined;
    if (!routeSrc) return;

    if (!activeRoute) {
      routeSrc.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    routeSrc.setData({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: activeRoute.coordinates,
          },
        },
      ],
    });
  }, [activeRoute, mapReady]);

  const computeRouteTo = useCallback(
    async (
      target: {
        name: string;
        lat: number;
        lng: number;
        origin?: { name: string; lat: number; lng: number };
      },
      mode: 'vehicle' | 'pedestrian'
    ) => {
      if (!target.origin && !gnssFix) {
        onRequestGnss();
        setActiveRoute(null);
        setNavTarget(target);
        setNavError(
          'Live device GNSS position unavailable. Enable Device Location and tap Locate to calculate route from your position.'
        );
        return;
      }

      setNavTarget(target);
      setNavError(null);
      setRoutingBusy(true);

      const startLat = target.origin?.lat ?? gnssFix!.lat;
      const startLng = target.origin?.lng ?? gnssFix!.lng;

      try {
        const result = await calculateOfflineRoute({
          startLat,
          startLon: startLng,
          endLat: target.lat,
          endLon: target.lng,
          mode,
          allowNetworkGraphFallback: !isEffectiveOffline,
        });
        setActiveRoute(result);
        setSelectedFeature(null);
        setViewMode('map');

        if (mapRef.current && result.coordinates.length >= 2) {
          const bounds = new maplibregl.LngLatBounds();
          for (const [lon, lat] of result.coordinates) bounds.extend([lon, lat]);
          mapRef.current.fitBounds(bounds, { padding: 60, maxZoom: 16 });
        }
      } catch (err) {
        setNavError((err as Error).message);
      } finally {
        setRoutingBusy(false);
      }
    },
    [gnssFix, isEffectiveOffline, onRequestGnss]
  );

  useEffect(() => {
    if (!pendingNavTarget) return;
    computeRouteTo(pendingNavTarget, navMode);
    onClearPendingNavTarget();
  }, [pendingNavTarget, computeRouteTo, navMode, onClearPendingNavTarget]);

  useEffect(() => {
    if (!isNavigating || !gnssFix || !activeRoute || !navTarget || routingBusy) return;
    let minDist = Infinity;
    for (const [lon, lat] of activeRoute.coordinates) {
      const d = haversineMeters(gnssFix.lat, gnssFix.lng, lat, lon);
      if (d < minDist) minDist = d;
    }
    if (minDist > 60) {
      computeRouteTo(navTarget, navMode);
    }
  }, [isNavigating, gnssFix, activeRoute, navTarget, navMode, routingBusy, computeRouteTo]);

  function rememberRecentSearch(term: string) {
    const clean = term.trim();
    if (!clean) return;
    const updated = [clean, ...recentSearches.filter((r) => r !== clean)].slice(0, 5);
    setRecentSearches(updated);
    try {
      localStorage.setItem(RECENT_SEARCH_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage failures
    }
  }

  function handleSelectSearchCandidate(item: SearchCandidate & { distKm?: number }) {
    rememberRecentSearch(item.name);
    setSearchFocused(false);
    setShowDetails(false);
    setSelectedFeature({
      id: item.id,
      name: item.name,
      name_hi: item.name_hi,
      category: item.kind === 'street' ? 'street' : item.category,
      subcategory: item.category,
      lat: item.lat,
      lng: item.lng,
      address: item.subtitle,
      phone: null,
      opening_hours: null,
      source: item.source,
      verification_status: item.verification_status || 'osm_sourced',
      distance_m: haversineMeters(refLat, refLng, item.lat, item.lng),
    });
    setViewMode('map');
    mapRef.current?.easeTo({ center: [item.lng, item.lat], zoom: 16 });
  }

  function handleSelectPopular(p: { name: string; category: string; lat: number; lng: number }) {
    rememberRecentSearch(p.name);
    setSearchFocused(false);
    setShowDetails(false);
    setSelectedFeature({
      id: `pop-${p.name}`,
      name: p.name,
      category: p.category,
      lat: p.lat,
      lng: p.lng,
      address: p.category,
      source: 'OpenStreetMap',
      verification_status: 'osm_sourced',
      distance_m: haversineMeters(refLat, refLng, p.lat, p.lng),
    });
    setViewMode('map');
    mapRef.current?.easeTo({ center: [p.lng, p.lat], zoom: 15 });
  }

  function handleStartNavigation() {
    onStartGnssWatch();
    setFollowUser(true);
    setIsNavigating(true);
    const firstTurn = activeRoute?.instructions[0];
    if (firstTurn) {
      speakText('nav-turn-start', firstTurn.instruction_hi, 'hi-IN');
    }
  }

  function handleFindNearest(categoryFilter: string) {
    const matching = unifiedMarkers.filter((m) => {
      if (categoryFilter === 'bus_stand') {
        return (
          m.subcategory === 'bus_stand' || m.subcategory === 'ebus_stop' || m.category === 'transport'
        );
      }
      return m.category === categoryFilter || m.subcategory === categoryFilter;
    });
    if (matching.length === 0) return;

    let best = matching[0];
    let bestDist = haversineMeters(refLat, refLng, best.lat, best.lng);
    for (let i = 1; i < matching.length; i++) {
      const m = matching[i];
      const d = haversineMeters(refLat, refLng, m.lat, m.lng);
      if (d < bestDist) {
        best = m;
        bestDist = d;
      }
    }

    setActiveFilter(categoryFilter);
    setShowDetails(false);
    setSelectedFeature({ ...best, distance_m: bestDist });
    setViewMode('map');
    mapRef.current?.easeTo({ center: [best.lng, best.lat], zoom: 15.5 });
  }

  const mapStatusLabel = packValidated
    ? 'Using Saved J&K Maps'
    : isEffectiveOffline
      ? 'Base Overview (z5–9)'
      : 'Online Map Preview';

  const selectedSheetContent = selectedFeature && (
    <section
      data-testid="selected-poi-sheet"
      className="rounded-2xl bg-white border border-slate-200 p-4 shadow-md space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-md bg-slate-100 text-[#142A43]">
              {(selectedFeature.subcategory || selectedFeature.category).replace(/_/g, ' ')}
            </span>
            {typeof selectedFeature.distance_m === 'number' && (
              <span className="text-xs font-semibold text-[#16845B] tabular-nums">
                {(selectedFeature.distance_m / 1000).toFixed(2)} km away
              </span>
            )}
          </div>
          <h2 className="text-base sm:text-lg font-bold text-[#17212B] mt-1 leading-snug">
            {selectedFeature.name}
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            {selectedFeature.address ||
              `${selectedFeature.lat.toFixed(5)}, ${selectedFeature.lng.toFixed(5)}`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSelectedFeature(null)}
          aria-label="Close place details"
          className="rounded-lg bg-slate-100 hover:bg-slate-200 p-1.5 text-[#64748B] shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={routingBusy}
          onClick={() =>
            computeRouteTo(
              { name: selectedFeature.name, lat: selectedFeature.lat, lng: selectedFeature.lng },
              navMode
            )
          }
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#142A43] hover:bg-[#1e3a5f] text-white px-4 py-2 text-xs sm:text-sm font-semibold transition-colors"
        >
          <Navigation className="w-4 h-4 text-[#D97706]" />
          <span>{routingBusy ? 'Calculating...' : 'Navigate'}</span>
        </button>

        <button
          type="button"
          disabled={routingBusy}
          onClick={() =>
            computeRouteTo(
              { name: selectedFeature.name, lat: selectedFeature.lat, lng: selectedFeature.lng },
              'pedestrian'
            )
          }
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[#16845B] px-3 py-2 text-xs font-semibold hover:bg-emerald-100"
        >
          <Footprints className="w-3.5 h-3.5" />
          <span>Walk</span>
        </button>

        {selectedFeature.phone && (
          <a
            href={`tel:${selectedFeature.phone.replace(/[^+\d]/g, '')}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-200 text-[#17212B] px-3 py-2 text-xs font-semibold hover:bg-slate-50"
          >
            <PhoneCall className="w-3.5 h-3.5 text-[#16845B]" />
            <span className="tabular-nums">{selectedFeature.phone}</span>
          </a>
        )}

        <button
          type="button"
          onClick={() => setShowDetails(!showDetails)}
          className="inline-flex items-center gap-1 rounded-xl bg-[#F7F8FA] border border-slate-200 text-[#64748B] px-3 py-2 text-xs font-medium hover:text-[#17212B]"
        >
          <Info className="w-3.5 h-3.5" />
          <span>{showDetails ? 'Hide' : 'Details'}</span>
        </button>
      </div>

      {showDetails && (
        <div className="pt-2.5 border-t border-slate-100 space-y-2 text-xs text-[#64748B]">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <span>
              <strong className="text-[#17212B]">Source:</strong> {selectedFeature.source}
            </span>
            <span>
              <strong className="text-[#17212B]">Status:</strong>{' '}
              {selectedFeature.verification_status.replace(/_/g, ' ')}
            </span>
            {selectedFeature.opening_hours && (
              <span>
                <strong className="text-[#17212B]">Hours:</strong> {selectedFeature.opening_hours}
              </span>
            )}
          </div>
          <SpeakButton
            id={`poi-spk-${selectedFeature.id}`}
            text={`${selectedFeature.name}। ${selectedFeature.address || ''}`}
            uiLang={language}
            easyMode={easyMode}
            variant="subtle"
          />
        </div>
      )}
    </section>
  );

  const navigationCardContent = activeRoute && navTarget && (
    <section
      data-testid="navigation-panel"
      className="rounded-2xl bg-white border border-slate-200 p-4 shadow-md space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase text-[#16845B]">
            Offline A* Route ({activeRoute.mode}) • No Live Traffic Offline
          </span>
          <h2 className="text-base sm:text-lg font-bold text-[#17212B] leading-snug mt-0.5">
            {navTarget.name}
          </h2>
          <p className="text-sm font-semibold text-[#142A43] tabular-nums">
            {(activeRoute.total_distance_m / 1000).toFixed(2)} km • ~
            {activeRoute.estimated_duration_mins} mins
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const nextMode = navMode === 'vehicle' ? 'pedestrian' : 'vehicle';
              setNavMode(nextMode);
              computeRouteTo(navTarget, nextMode);
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-[#F7F8FA] border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-[#142A43]"
          >
            {navMode === 'vehicle' ? <Footprints className="w-3.5 h-3.5" /> : <Car className="w-3.5 h-3.5" />}
            <span>{navMode === 'vehicle' ? 'Walk' : 'Drive'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveRoute(null);
              setIsNavigating(false);
            }}
            aria-label="Close route"
            className="rounded-xl bg-slate-100 p-1.5 text-[#64748B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleStartNavigation}
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#16845B] hover:bg-[#126b4a] text-white px-4 py-2 text-xs sm:text-sm font-semibold"
        >
          <Navigation className="w-4 h-4" />
          <span>{isNavigating ? 'Live GNSS Tracking ON' : 'Start Navigation'}</span>
        </button>
        {activeRoute.instructions[0] && (
          <button
            type="button"
            onClick={() =>
              speakText(
                'nav-step-0',
                language === 'en'
                  ? activeRoute.instructions[0].instruction_en
                  : activeRoute.instructions[0].instruction_hi,
                language === 'en' ? 'en-IN' : 'hi-IN'
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D97706] text-white px-3.5 py-2 text-xs sm:text-sm font-semibold"
          >
            <Volume2 className="w-4 h-4" />
            <span>Speak</span>
          </button>
        )}
      </div>

      <ol className="space-y-1.5 max-h-48 overflow-y-auto pr-1 text-xs">
        {activeRoute.instructions.map((step) => (
          <li
            key={step.index}
            className="rounded-xl bg-[#F7F8FA] border border-slate-200 px-3 py-2 flex items-center justify-between gap-2"
          >
            <div>
              <p className="font-semibold text-[#17212B]">
                {language === 'en'
                  ? step.instruction_en
                  : language === 'dogri'
                    ? step.instruction_dogri
                    : step.instruction_hi}
              </p>
              {language !== 'en' && <p className="text-[11px] text-[#64748B]">{step.instruction_en}</p>}
            </div>
            {step.distance_m > 0 && (
              <span className="font-semibold text-[#142A43] tabular-nums shrink-0">
                {step.distance_m}m
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );

  const searchPanelBlock = (
    <div className="space-y-2.5 relative">
      {/* Full-Width Search Bar */}
      <div className="relative w-full">
        <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchTerm}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            setSearchFocused(true);
          }}
          data-testid="map-search-input"
          placeholder="Search places, streets, hospitals..."
          className="w-full rounded-xl border border-slate-200 bg-[#F7F8FA] focus:bg-white pl-9 pr-8 py-2 text-sm text-[#17212B] placeholder:text-[#64748B] focus:border-[#142A43] focus:outline-none"
        />
        {searchTerm && (
          <button
            type="button"
            onClick={() => setSearchTerm('')}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#17212B]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* View Toggle + Filtered Place Count */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[#64748B] tabular-nums">
          {filteredMarkers.length.toLocaleString()} places in view
        </span>
        <div className="inline-flex rounded-lg bg-[#F7F8FA] p-0.5 border border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('map')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              viewMode === 'map' ? 'bg-white text-[#142A43] shadow-xs' : 'text-[#64748B]'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            <span>Map</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            data-testid="map-list-toggle"
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
              viewMode === 'list' ? 'bg-white text-[#142A43] shadow-xs' : 'text-[#64748B]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>List</span>
          </button>
        </div>
      </div>

      {/* Organized Offline Search Experience Dropdown */}
      {searchFocused && (
        <div
          data-testid={searchTerm.trim() ? 'fuzzy-search-results' : 'search-suggestions-panel'}
          className="absolute left-0 right-0 top-12 z-30 rounded-2xl bg-white border border-slate-200 shadow-xl max-h-80 overflow-y-auto divide-y divide-slate-100"
        >
          {searchTerm.trim() ? (
            fuzzyResults.length > 0 ? (
              fuzzyResults.map((res) => (
                <button
                  key={`${res.kind}-${res.id}`}
                  type="button"
                  onMouseDown={() => handleSelectSearchCandidate(res)}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CandidateIcon kind={res.kind} category={res.category} />
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-[#17212B] truncate">
                        {res.name}
                      </p>
                      <p className="text-[11px] text-[#64748B] truncate">{res.subtitle}</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-[10px] font-semibold uppercase text-[#64748B]">
                      {res.kind.replace('_', ' ')}
                    </span>
                    <span className="text-[11px] font-semibold text-[#142A43] tabular-nums">
                      {res.distKm.toFixed(1)} km
                    </span>
                  </div>
                </button>
              ))
            ) : (
              <div className="px-4 py-3 text-xs text-[#64748B]">
                No matching places or streets found offline for &ldquo;{searchTerm}&rdquo;.
              </div>
            )
          ) : (
            <div className="p-3 space-y-3 text-xs">
              {recentSearches.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-semibold text-[11px] uppercase tracking-wider text-[#64748B]">
                    Recent Searches
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {recentSearches.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onMouseDown={() => setSearchTerm(r)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#F7F8FA] border border-slate-200 px-2.5 py-1 font-medium text-[#17212B]"
                      >
                        <Clock className="w-3 h-3 text-[#64748B]" />
                        <span>{r}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {nearbySuggestions.length > 0 && (
                <div className="space-y-1">
                  <p className="font-semibold text-[11px] uppercase tracking-wider text-[#64748B]">
                    Nearby Medical Destinations
                  </p>
                  {nearbySuggestions.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onMouseDown={() => handleSelectPopular(n)}
                      className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-2"
                    >
                      <span className="flex items-center gap-2 font-medium text-[#17212B] truncate">
                        <Hospital className="w-3.5 h-3.5 text-[#DC4545] shrink-0" />
                        <span className="truncate">{n.name}</span>
                      </span>
                      <span className="text-[11px] font-semibold text-[#16845B] tabular-nums shrink-0">
                        {n.distKm.toFixed(1)} km
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-1">
                <p className="font-semibold text-[11px] uppercase tracking-wider text-[#64748B]">
                  Popular J&amp;K Places
                </p>
                {POPULAR_PLACES.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    onMouseDown={() => handleSelectPopular(p)}
                    className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-2"
                  >
                    <span className="flex items-center gap-2 font-medium text-[#17212B] truncate">
                      <MapPin className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                      <span className="truncate">{p.name}</span>
                    </span>
                    <span className="text-[11px] text-[#64748B] shrink-0">{p.category}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Horizontal Category Filter Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {PRIMARY_FILTERS.map(({ id, label, Icon }) => {
          const active = activeFilter === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveFilter(id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[#142A43] text-white border-[#142A43]'
                  : 'bg-white text-[#17212B] border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-amber-300' : 'text-[#64748B]'}`} />
              <span>{label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setShowMoreFilters(!showMoreFilters)}
          className="rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#64748B] hover:text-[#17212B] whitespace-nowrap"
        >
          {showMoreFilters ? 'Less' : '+ More'}
        </button>
      </div>

      {showMoreFilters && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {SECONDARY_FILTERS.map((sf) => (
            <button
              key={sf.id}
              type="button"
              onClick={() => setActiveFilter(sf.id)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                activeFilter === sf.id
                  ? 'bg-[#142A43] text-white border-[#142A43]'
                  : 'bg-[#F7F8FA] text-[#64748B] border-slate-200'
              }`}
            >
              {sf.label}
            </button>
          ))}
        </div>
      )}

      {/* Quick Division / City Jump Bar & Find Nearest Hospital Shortcut */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        <button
          type="button"
          data-testid="nearest-hospital"
          onClick={() => handleFindNearest('hospital')}
          className="inline-flex items-center gap-1 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-[#DC4545] whitespace-nowrap"
        >
          <Hospital className="w-3 h-3" />
          <span>Nearest Hospital</span>
        </button>
        {JK_QUICK_JUMPS.map((j) => (
          <button
            key={j.id}
            type="button"
            data-testid={`jump-${j.id}`}
            onClick={() => {
              setViewMode('map');
              setFollowUser(false);
              mapRef.current?.easeTo({ center: j.center, zoom: j.zoom });
            }}
            className="rounded-lg bg-white hover:bg-slate-50 border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-[#17212B] whitespace-nowrap"
          >
            {j.label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col lg:flex-row gap-3 lg:h-[calc(100vh-148px)] lg:min-h-[580px]">
      {/* Desktop Left Sidebar + Mobile Top Controls */}
      <div className="lg:w-[360px] xl:w-[390px] shrink-0 flex flex-col gap-2.5 lg:overflow-y-auto lg:pr-1">
        <div className="rounded-2xl bg-white border border-slate-200 p-2.5 sm:p-3 shadow-[0_1px_3px_rgba(23,33,43,0.05)] space-y-2">
          {searchPanelBlock}

          {!packValidated && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-950">
              <span className="font-medium">
                {isEffectiveOffline
                  ? 'Showing bundled J&K overview offline.'
                  : 'Download full J&K offline street pack.'}
              </span>
              <button
                type="button"
                onClick={onGoToDownloads}
                className="rounded-lg bg-[#142A43] text-white px-2.5 py-1 text-[11px] font-semibold shrink-0"
              >
                Download
              </button>
            </div>
          )}
        </div>

        {/* Desktop Sidebar Place Sheet & Active Route */}
        <div className="hidden lg:block space-y-3">
          {navError && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-[#DC4545] flex items-center justify-between gap-2">
              <span>{navError}</span>
              {!gnssFix ? (
                <button
                  type="button"
                  onClick={onRequestGnss}
                  className="underline font-semibold shrink-0"
                >
                  Locate
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onGoToDownloads}
                  className="underline font-semibold shrink-0"
                >
                  Offline Maps
                </button>
              )}
            </div>
          )}
          {selectedSheetContent}
          {navigationCardContent}
        </div>
      </div>

      {/* Main Map Canvas or List View */}
      <div className="flex-1 min-w-0 flex flex-col gap-3 min-h-0">
        {viewMode === 'map' ? (
          <div className="relative rounded-2xl overflow-hidden border border-slate-200 shadow-[0_2px_8px_rgba(23,33,43,0.08)] bg-[#F1EFE9] h-[48vh] min-h-[340px] lg:h-full">
            <div ref={mapContainerRef} data-testid="maplibre-container" className="w-full h-full" />

            {/* Restrained White Floating Controls on Right */}
            <div className="absolute right-3 top-3 flex flex-col gap-1.5 z-10">
              <button
                type="button"
                onClick={() => {
                  onRequestGnss();
                  setFollowUser(true);
                  if (gnssFix && mapRef.current) {
                    mapRef.current.easeTo({ center: [gnssFix.lng, gnssFix.lat], zoom: 16 });
                  }
                }}
                title="My Location"
                aria-label="Current GNSS location"
                data-testid="gnss-locate-btn"
                className={`w-10 h-10 rounded-xl border shadow-sm flex items-center justify-center transition-colors ${
                  followUser
                    ? 'bg-[#142A43] text-white border-[#142A43]'
                    : 'bg-white text-[#17212B] border-slate-200 hover:bg-slate-50'
                }`}
              >
                <LocateFixed className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => mapRef.current?.resetNorth()}
                title="Reset Compass"
                aria-label="Reset compass north"
                className="w-10 h-10 rounded-xl bg-white text-[#17212B] border border-slate-200 shadow-sm flex items-center justify-center hover:bg-slate-50"
              >
                <Compass className="w-4 h-4" />
              </button>

              <div className="flex flex-col rounded-xl overflow-hidden border border-slate-200 bg-white shadow-sm divide-y divide-slate-200">
                <button
                  type="button"
                  onClick={() => mapRef.current?.zoomIn()}
                  title="Zoom In"
                  aria-label="Zoom in"
                  className="w-10 h-10 flex items-center justify-center text-[#17212B] hover:bg-slate-50"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => mapRef.current?.zoomOut()}
                  title="Zoom Out"
                  aria-label="Zoom out"
                  className="w-10 h-10 flex items-center justify-center text-[#17212B] hover:bg-slate-50"
                >
                  <Minus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowLayerMenu(!showLayerMenu)}
                title="Map Layers & Legend"
                aria-label="Map layers and legend"
                className={`w-10 h-10 rounded-xl border shadow-sm flex items-center justify-center ${
                  showLayerMenu
                    ? 'bg-[#142A43] text-white border-[#142A43]'
                    : 'bg-white text-[#17212B] border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Layers className="w-4 h-4" />
              </button>
            </div>

            {/* Layers & Map Legend Popover */}
            {showLayerMenu && (
              <div className="absolute right-16 top-3 z-20 w-72 rounded-2xl bg-white border border-slate-200 p-3.5 shadow-xl space-y-3">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#17212B]">Vector Map Layer</p>
                  <select
                    value={activeRegionId}
                    onChange={(e) => {
                      setActiveRegionId(e.target.value);
                      setShowLayerMenu(false);
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-[#F7F8FA] px-2.5 py-1.5 text-xs font-medium text-[#17212B]"
                  >
                    <option value="composite-jk">
                      Complete J&amp;K (Auto Multi-Shard) {packValidated ? '✓' : ''}
                    </option>
                    {offlineRegions
                      .filter((r) => r.region_id !== 'jk-complete')
                      .map((r) => (
                        <option key={r.region_id} value={r.region_id}>
                          {r.region_name} {r.downloaded ? '✓' : ''}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="pt-2 border-t border-slate-100 space-y-1.5 text-[11px] text-[#64748B]">
                  <p className="font-semibold text-[#17212B]">Map Legend</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-1.5 rounded bg-[#EAB656]" /> Highway
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-1.5 rounded bg-white border border-slate-300" /> Street
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-2 rounded bg-[#AAD3F2]" /> Water
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-2 rounded bg-[#D4E8C0]" /> Park / Green
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#DC4545]" /> Medical
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" /> Transit
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#142A43]" /> Police / Govt
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#16845B]" /> Services
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Compact Map Legend Pill (Bottom Right) */}
            <div className="absolute right-3 bottom-3 z-10 hidden sm:flex flex-col items-end gap-1.5">
              {showLegend && (
                <div className="rounded-xl bg-white/95 backdrop-blur border border-slate-200 p-2.5 shadow-md text-[11px] text-[#17212B] grid grid-cols-2 gap-x-4 gap-y-1">
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-1.5 rounded bg-[#EAB656]" /> Major Highway
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-1.5 rounded bg-[#AAD3F2]" /> River / Lake
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#DC4545]" /> Hospital
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" /> Bus / Taxi
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={() => setShowLegend(!showLegend)}
                className="rounded-xl bg-white/95 backdrop-blur border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-[#64748B] hover:text-[#17212B] shadow-sm"
              >
                {showLegend ? 'Hide Legend' : 'Legend • © OSM'}
              </button>
            </div>

            {/* Bottom Map Status Bar (Hidden on mobile while POI/Route bottom sheet overlays the bottom edge) */}
            <div
              className={`${
                selectedFeature || activeRoute ? 'hidden lg:block' : 'block'
              } absolute left-3 bottom-3 right-14 sm:right-auto z-10 max-w-md rounded-xl bg-white/95 backdrop-blur border border-slate-200 px-3 py-2 text-[11px] text-[#17212B] shadow-sm space-y-0.5`}
            >
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                <span className="font-semibold tabular-nums" data-testid="map-gnss-readout">
                  {gnssFix
                    ? `${gnssFix.lat.toFixed(5)}, ${gnssFix.lng.toFixed(5)} • ±${Math.round(gnssFix.accuracy)}m${gnssAccuracyTier ? ` (${gnssAccuracyTier})` : ''}`
                    : gnssStatus === 'searching' || gnssStatus === 'initialising'
                      ? 'Searching for GNSS fix...'
                      : gnssError || GNSS_STATUS_LABELS[gnssStatus]}
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#16845B]">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      packValidated ? 'bg-[#16845B]' : 'bg-[#D97706]'
                    }`}
                  />
                  {mapStatusLabel}
                </span>
              </div>
              {gnssFix ? (
                <p className="text-[10px] text-[#64748B]">
                  <span className="font-semibold text-[#142A43]">
                    {gnssStatusLabel ?? GNSS_STATUS_LABELS[gnssStatus]}
                  </span>
                  {(() => {
                    const nearest = findNearestLandmarkDetails(gnssFix, pois, streets, hospitals, transitStops);
                    return nearest.name
                      ? ` • Near ${nearest.name} (${nearest.formattedDistance})`
                      : '';
                  })()}
                </p>
              ) : null}
            </div>

            {/* Mobile In-Map Compact Bottom Sheet Overlay (Visible immediately inside viewport without scrolling) */}
            {(navError || selectedFeature || activeRoute) && (
              <div className="lg:hidden absolute inset-x-2.5 bottom-2.5 z-20 max-h-[60%] overflow-y-auto rounded-2xl shadow-xl">
                {navError && (
                  <div className="rounded-2xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-[#DC4545] flex items-center justify-between gap-2 mb-2">
                    <span>{navError}</span>
                    {!gnssFix ? (
                      <button
                        type="button"
                        onClick={onRequestGnss}
                        className="underline font-semibold shrink-0"
                      >
                        Locate
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onGoToDownloads}
                        className="underline font-semibold shrink-0"
                      >
                        Download Pack
                      </button>
                    )}
                  </div>
                )}
                {navigationCardContent || selectedSheetContent}
              </div>
            )}
          </div>
        ) : (
          /* Clean Map List View */
          <div className="space-y-2.5 flex-1 overflow-y-auto pr-1">
            {filteredMarkers.slice(0, 100).map((m) => (
              <div
                key={m.id}
                className="rounded-2xl bg-white border border-slate-200 p-3.5 flex items-center justify-between gap-3 shadow-[0_1px_2px_rgba(23,33,43,0.04)]"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase text-[#D97706]">
                    {(m.subcategory || m.category).replace(/_/g, ' ')}
                  </p>
                  <p className="font-semibold text-sm text-[#17212B] truncate">{m.name}</p>
                  <p className="text-xs text-[#64748B] truncate">
                    {m.address || `${m.lat.toFixed(4)}, ${m.lng.toFixed(4)}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => computeRouteTo({ name: m.name, lat: m.lat, lng: m.lng }, navMode)}
                  className="rounded-xl bg-[#142A43] text-white px-3.5 py-2 text-xs font-semibold shrink-0 hover:bg-[#1e3a5f]"
                >
                  Navigate
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
