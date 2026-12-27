import {
  Car,
  Compass,
  Footprints,
  Layers,
  List,
  LocateFixed,
  Map as MapIcon,
  Minus,
  Navigation,
  PhoneCall,
  Plus,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import type { GnssStatus } from '../gps/useGnss';
import { buildMapStyleForRegion, registerOfflinePmtilesProtocol } from '../maps/localPmtilesProtocol';
import { haversineMeters } from '../navigation/astarEngine';
import { calculateOfflineRoute } from '../navigation/routeClient';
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
  gnssError: string | null;
  language: LanguageCode;
  easyMode: boolean;
  pendingNavTarget: { name: string; lat: number; lng: number } | null;
  onClearPendingNavTarget: () => void;
  onRequestGnss: () => void;
  onStartGnssWatch: () => void;
  onGoToDownloads: () => void;
}

const FILTER_OPTIONS = [
  { id: 'all', label: 'All', emoji: '📍' },
  { id: 'hospital', label: 'Hospitals', emoji: '🏥' },
  { id: 'pharmacy', label: 'Pharmacy', emoji: '💊' },
  { id: 'transport', label: 'Transport', emoji: '🚌' },
  { id: 'taxi_stand', label: 'Taxi', emoji: '🚕' },
  { id: 'bus_stand', label: 'Bus Stand', emoji: '🚏' },
  { id: 'ebus_stop', label: 'E-Bus', emoji: '⚡' },
  { id: 'matador_stop', label: 'Matador', emoji: '🚐' },
  { id: 'railway', label: 'Railway', emoji: '🚆' },
  { id: 'airport', label: 'Airport', emoji: '✈️' },
  { id: 'parking', label: 'Parking', emoji: '🅿️' },
  { id: 'police', label: 'Police', emoji: '🚓' },
  { id: 'fire_station', label: 'Fire', emoji: '🚒' },
  { id: 'govt_office', label: 'Govt Office', emoji: '🏛️' },
  { id: 'post_office', label: 'Post Office', emoji: '📮' },
  { id: 'atm_bank', label: 'Banks/ATMs', emoji: '🏧' },
  { id: 'toilets', label: 'Toilets', emoji: '🚻' },
  { id: 'fuel', label: 'Petrol', emoji: '⛽' },
  { id: 'restaurant', label: 'Food', emoji: '🍽️' },
  { id: 'hotel', label: 'Hotels', emoji: '🏨' },
  { id: 'shop', label: 'Shops/Market', emoji: '🛍️' },
  { id: 'education', label: 'Schools/Colleges', emoji: '🎓' },
  { id: 'religious', label: 'Religious', emoji: '🛕' },
  { id: 'tourist_info', label: 'Tourist', emoji: 'ℹ️' },
] as const;

const JAMMU_DEFAULT_CENTER: [number, number] = [74.857, 32.7266];

const JK_QUICK_JUMPS = [
  { id: 'all-jk', label: 'All J&K', center: [75.15, 33.55] as [number, number], zoom: 7.2 },
  { id: 'jammu', label: 'Jammu', center: [74.857, 32.7266] as [number, number], zoom: 14 },
  { id: 'srinagar', label: 'Srinagar', center: [74.7973, 34.0837] as [number, number], zoom: 14 },
  { id: 'katra', label: 'Katra', center: [74.9319, 32.9915] as [number, number], zoom: 14.5 },
  { id: 'samba', label: 'Samba', center: [75.118, 32.562] as [number, number], zoom: 14 },
  { id: 'baramulla', label: 'Baramulla', center: [74.3436, 34.209] as [number, number], zoom: 14 },
  { id: 'udhampur', label: 'Udhampur', center: [75.1416, 32.916] as [number, number], zoom: 14 },
  { id: 'anantnag', label: 'Anantnag', center: [75.1489, 33.7311] as [number, number], zoom: 14 },
] as const;

const NEAREST_QUICK_TARGETS = [
  { filter: 'hospital', label: 'Nearest Hospital', emoji: '🏥' },
  { filter: 'pharmacy', label: 'Nearest Pharmacy', emoji: '💊' },
  { filter: 'police', label: 'Nearest Police', emoji: '🚓' },
  { filter: 'bus_stand', label: 'Nearest Bus Stop', emoji: '🚏' },
  { filter: 'taxi_stand', label: 'Nearest Taxi Stand', emoji: '🚕' },
  { filter: 'fuel', label: 'Nearest Petrol', emoji: '⛽' },
  { filter: 'railway', label: 'Nearest Railway', emoji: '🚆' },
] as const;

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
  const [searchTerm, setSearchTerm] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [followUser, setFollowUser] = useState(false);
  const [mapReady, setMapReady] = useState(false);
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
  const [showLayerMenu, setShowLayerMenu] = useState(false);

  const [navMode, setNavMode] = useState<'vehicle' | 'pedestrian'>('vehicle');
  const [activeRoute, setActiveRoute] = useState<NavigationRouteResult | null>(null);
  const [navTarget, setNavTarget] = useState<{ name: string; lat: number; lng: number } | null>(null);
  const [navError, setNavError] = useState<string | null>(null);
  const [routingBusy, setRoutingBusy] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);

  const searchCandidates = useMemo(
    () => buildSearchCandidates({ streets, pois, hospitals, transitStops }),
    [streets, pois, hospitals, transitStops]
  );

  const fuzzyResults = useMemo(() => {
    if (!searchTerm.trim()) return [];
    return fuzzySearchOffline(searchCandidates, searchTerm, 15);
  }, [searchCandidates, searchTerm]);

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
              ? '#DC2626'
              : m.category === 'transport' || m.category === 'railway' || m.category === 'airport'
                ? '#D97706'
                : m.category === 'police' || m.category === 'fire_station' || m.category === 'govt_office'
                  ? '#1D4ED8'
                  : m.category === 'restaurant' || m.category === 'hotel' || m.category === 'shop'
                    ? '#7C3AED'
                    : '#059669',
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
            'circle-color': '#0F172A',
            'circle-radius': ['step', ['get', 'point_count'], 16, 15, 22, 50, 28],
            'circle-stroke-width': 3,
            'circle-stroke-color': '#D97706',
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
            'text-size': 12,
          },
          paint: {
            'text-color': '#FDE047',
          },
        });

        map.addLayer({
          id: 'poi-unclustered',
          type: 'circle',
          source: 'zerobar-pois',
          filter: ['!', ['has', 'point_count']],
          paint: {
            'circle-color': ['get', 'color'],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 6, 16, 9],
            'circle-stroke-width': 2.5,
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
            'text-color': '#0F172A',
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
          paint: { 'fill-color': '#2563EB', 'fill-opacity': 0.16 },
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
          paint: { 'line-color': '#0F172A', 'line-width': 8 },
        });
        map.addLayer({
          id: 'active-route-line',
          type: 'line',
          source: 'active-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#059669', 'line-width': 4.5 },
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
          setSelectedFeature({
            id: props.id,
            name: props.name,
            name_hi: props.name_hi,
            category: props.category,
            subcategory: props.subcategory,
            lat: Number(props.lat),
            lng: Number(props.lng),
            address: props.address,
            phone: props.phone,
            opening_hours: props.opening_hours,
            source: props.source,
            verification_status: props.verification_status,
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
    if (!map || !mapReady || !gnssFix) return;

    const accSrc = map.getSource('gnss-accuracy') as maplibregl.GeoJSONSource | undefined;
    accSrc?.setData(buildAccuracyCircleGeoJson(gnssFix.lat, gnssFix.lng, Math.max(15, gnssFix.accuracy)));

    if (!userMarkerRef.current) {
      const el = document.createElement('div');
      el.className =
        'w-5 h-5 rounded-full bg-blue-600 border-4 border-white shadow-lg ring-4 ring-blue-500/30';
      userMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([gnssFix.lng, gnssFix.lat])
        .addTo(map);
    } else {
      userMarkerRef.current.setLngLat([gnssFix.lng, gnssFix.lat]);
    }

    if (followUser) {
      map.easeTo({ center: [gnssFix.lng, gnssFix.lat], zoom: Math.max(map.getZoom(), 15) });
    }
  }, [gnssFix, mapReady, followUser]);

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
    async (target: { name: string; lat: number; lng: number }, mode: 'vehicle' | 'pedestrian') => {
      setNavTarget(target);
      setNavError(null);
      setRoutingBusy(true);

      const startLat = gnssFix?.lat ?? 32.7069;
      const startLng = gnssFix?.lng ?? 74.8808;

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
    [gnssFix, isEffectiveOffline]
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

  function handleSelectSearchCandidate(item: SearchCandidate) {
    setSearchFocused(false);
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
    });
    setViewMode('map');
    mapRef.current?.easeTo({ center: [item.lng, item.lat], zoom: 16.5 });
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
    const refLat = gnssFix?.lat ?? JAMMU_DEFAULT_CENTER[1];
    const refLng = gnssFix?.lng ?? JAMMU_DEFAULT_CENTER[0];

    const matching = unifiedMarkers.filter((m) => {
      if (categoryFilter === 'bus_stand') {
        return m.subcategory === 'bus_stand' || m.subcategory === 'ebus_stop' || m.category === 'transport';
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
    setSelectedFeature({ ...best, distance_m: bestDist });
    setViewMode('map');
    mapRef.current?.easeTo({ center: [best.lng, best.lat], zoom: 15.5 });
  }

  return (
    <div className="space-y-3">
      {/* Top Map Search & Filters Bar */}
      <div className="rounded-3xl bg-white border-2 border-slate-200 p-3 shadow-sm space-y-2.5 relative">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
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
              placeholder="Search streets, localities, hospitals, bus/taxi stands..."
              className="w-full rounded-2xl border-2 border-slate-300 pl-9 pr-8 py-2 text-sm font-medium focus:border-[#D97706] focus:outline-none"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="inline-flex rounded-2xl bg-slate-100 p-1 border border-slate-300">
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-black ${
                viewMode === 'map' ? 'bg-[#0F172A] text-amber-300' : 'text-slate-700'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Map</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              data-testid="map-list-toggle"
              className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-black ${
                viewMode === 'list' ? 'bg-[#0F172A] text-amber-300' : 'text-slate-700'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>List ({filteredMarkers.length})</span>
            </button>
          </div>
        </div>

        {/* Offline Fuzzy Street & POI Geocoding Results Dropdown */}
        {searchFocused && fuzzyResults.length > 0 && (
          <div
            data-testid="fuzzy-search-results"
            className="absolute left-3 right-3 top-14 z-30 rounded-2xl bg-white border-2 border-[#0F172A] shadow-2xl max-h-64 overflow-y-auto divide-y divide-slate-100"
          >
            {fuzzyResults.map((res) => (
              <button
                key={`${res.kind}-${res.id}`}
                type="button"
                onMouseDown={() => handleSelectSearchCandidate(res)}
                className="w-full text-left px-3.5 py-2.5 hover:bg-amber-50 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-black text-[#0F172A] truncate">
                    {res.kind === 'street' ? '🛣️ ' : res.kind === 'hospital' ? '🏥 ' : res.kind === 'transit_stop' ? '🚏 ' : '📍 '}
                    {res.name}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-600 truncate">
                    {res.subtitle}
                  </p>
                </div>
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 shrink-0">
                  {res.kind}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Icon-based Category Filters */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {FILTER_OPTIONS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setActiveFilter(f.id)}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-black whitespace-nowrap ${
                activeFilter === f.id
                  ? 'bg-[#0F172A] text-amber-300 border-[#D97706]'
                  : 'bg-[#FAF9F6] text-slate-800 border-slate-300'
              }`}
            >
              <span>{f.emoji}</span>
              <span>{f.label}</span>
            </button>
          ))}
        </div>

        {!packValidated && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-50 border border-amber-300 px-3 py-2 text-xs font-bold text-amber-950">
            <span>
              Complete J&amp;K Street Pack not downloaded yet.{' '}
              {isEffectiveOffline
                ? 'Using bundled J&K UT Overview (z5–9) offline.'
                : 'Using online tiles — download Complete J&K Pack for street-level Airplane Mode navigation.'}
            </span>
            <button
              type="button"
              onClick={onGoToDownloads}
              className="rounded-xl bg-[#D97706] text-white px-3 py-1 font-black"
            >
              Download Complete J&amp;K
            </button>
          </div>
        )}

        {/* Quick Division & City Jump Pills + Nearest Emergency Shortcuts */}
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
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
              className="rounded-xl bg-slate-100 hover:bg-amber-100 border border-slate-300 px-2.5 py-1 text-[11px] font-black text-[#0F172A] whitespace-nowrap"
            >
              📍 {j.label}
            </button>
          ))}
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {NEAREST_QUICK_TARGETS.map((n) => (
            <button
              key={n.filter}
              type="button"
              data-testid={`nearest-${n.filter}`}
              onClick={() => handleFindNearest(n.filter)}
              className="rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 px-2.5 py-1 text-[11px] font-black text-[#065F46] whitespace-nowrap"
            >
              {n.emoji} {n.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Map or List View */}
      {viewMode === 'map' ? (
        <div className="relative rounded-3xl overflow-hidden border-2 border-[#0F172A] shadow-lg bg-[#F3EFE6] h-[56vh] min-h-[390px]">
          <div ref={mapContainerRef} data-testid="maplibre-container" className="w-full h-full" />

          {/* Floating Map Controls */}
          <div className="absolute right-3 top-3 flex flex-col gap-2 z-10">
            <button
              type="button"
              onClick={() => {
                onRequestGnss();
                setFollowUser(true);
                if (gnssFix && mapRef.current) {
                  mapRef.current.easeTo({ center: [gnssFix.lng, gnssFix.lat], zoom: 16 });
                }
              }}
              title="Current GNSS Location"
              data-testid="gnss-locate-btn"
              className={`w-11 h-11 rounded-2xl border-2 shadow-md flex items-center justify-center ${
                followUser
                  ? 'bg-blue-600 text-white border-white'
                  : 'bg-white text-[#0F172A] border-slate-300'
              }`}
            >
              <LocateFixed className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => mapRef.current?.resetNorth()}
              title="Reset Compass North"
              className="w-11 h-11 rounded-2xl bg-white text-[#0F172A] border-2 border-slate-300 shadow-md flex items-center justify-center"
            >
              <Compass className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn()}
              title="Zoom In"
              className="w-11 h-11 rounded-2xl bg-white text-[#0F172A] border-2 border-slate-300 shadow-md flex items-center justify-center"
            >
              <Plus className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut()}
              title="Zoom Out"
              className="w-11 h-11 rounded-2xl bg-white text-[#0F172A] border-2 border-slate-300 shadow-md flex items-center justify-center"
            >
              <Minus className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setShowLayerMenu(!showLayerMenu)}
              title="Select Offline Region Layer"
              className="w-11 h-11 rounded-2xl bg-white text-[#0F172A] border-2 border-slate-300 shadow-md flex items-center justify-center"
            >
              <Layers className="w-5 h-5" />
            </button>
          </div>

          {showLayerMenu && (
            <div className="absolute right-16 top-3 z-20 w-64 rounded-2xl bg-white border-2 border-[#0F172A] p-3 shadow-xl space-y-2">
              <p className="text-xs font-black text-[#0F172A]">PMTiles Vector Source</p>
              <select
                value={activeRegionId}
                onChange={(e) => {
                  setActiveRegionId(e.target.value);
                  setShowLayerMenu(false);
                }}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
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
          )}

          {/* GNSS Telemetry Pill */}
          <div className="absolute left-3 right-16 bottom-3 z-10 max-w-md rounded-2xl bg-[#0F172A]/90 text-white px-3 py-1.5 text-[11px] font-bold backdrop-blur space-y-0.5">
            {gnssFix ? (
              <>
                <div className="flex flex-wrap items-center gap-x-2">
                  <span>
                    GNSS ({gnssStatus === 'active' ? 'Foreground Live' : 'Single Fix'}):{' '}
                    {gnssFix.lat.toFixed(5)}, {gnssFix.lng.toFixed(5)} • ±{Math.round(gnssFix.accuracy)}m
                    {gnssFix.heading !== null ? ` • ${Math.round(gnssFix.heading)}°` : ''}
                  </span>
                  <span className="text-slate-300">
                    • {new Date(gnssFix.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                {gnssFix.accuracy > 50 && (
                  <p className="text-amber-300 text-[10px] font-extrabold">
                    Approximate location (±{Math.round(gnssFix.accuracy)}m) — road match not forced.
                  </p>
                )}
              </>
            ) : (
              <span>
                {gnssStatus === 'denied' || gnssStatus === 'unavailable'
                  ? gnssError || 'GPS LOCATION UNAVAILABLE'
                  : 'Tap 📍 for live GNSS location (foreground PWA tracking) • © OpenStreetMap'}
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[56vh] overflow-y-auto pr-1">
          {filteredMarkers.slice(0, 100).map((m) => (
            <div
              key={m.id}
              className="rounded-2xl bg-white border-2 border-slate-200 p-3.5 flex items-center justify-between gap-3 shadow-sm"
            >
              <div className="min-w-0">
                <p className="text-[11px] font-black uppercase text-[#D97706]">
                  {m.subcategory?.replace(/_/g, ' ') || m.category}
                </p>
                <p className="font-black text-sm text-[#0F172A] truncate">{m.name}</p>
                <p className="text-xs text-slate-600 truncate">
                  {m.address || `${m.lat.toFixed(4)}, ${m.lng.toFixed(4)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => computeRouteTo({ name: m.name, lat: m.lat, lng: m.lng }, navMode)}
                className="rounded-xl bg-[#0F172A] text-amber-300 px-3 py-2 text-xs font-black shrink-0"
              >
                Navigate
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Selected POI / Street Sheet */}
      {selectedFeature && (
        <section
          data-testid="selected-poi-sheet"
          className="rounded-3xl bg-white border-2 border-[#0F172A] p-4 shadow-lg space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[11px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900">
                {(selectedFeature.subcategory || selectedFeature.category).replace(/_/g, ' ')} •{' '}
                {selectedFeature.source}
              </span>
              <h2 className="text-lg font-black text-[#0F172A] mt-1">{selectedFeature.name}</h2>
              {typeof selectedFeature.distance_m === 'number' && (
                <p className="text-xs font-black text-[#059669]">
                  ~{(selectedFeature.distance_m / 1000).toFixed(2)} km from{' '}
                  {gnssFix ? 'current GNSS fix' : 'Jammu city reference'}
                </p>
              )}
              <p className="text-xs text-slate-600 font-medium">
                {selectedFeature.address || `${selectedFeature.lat.toFixed(5)}, ${selectedFeature.lng.toFixed(5)}`}
              </p>
              {selectedFeature.opening_hours && (
                <p className="text-xs font-bold text-[#059669] mt-0.5">
                  Hours: {selectedFeature.opening_hours}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedFeature(null)}
              className="rounded-xl bg-slate-100 p-1.5"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={routingBusy}
              onClick={() =>
                computeRouteTo(
                  { name: selectedFeature.name, lat: selectedFeature.lat, lng: selectedFeature.lng },
                  'vehicle'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-2xl bg-[#0F172A] text-amber-300 px-4 py-2.5 text-xs sm:text-sm font-black"
            >
              <Car className="w-4 h-4" />
              <span>Drive Route</span>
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
              className="inline-flex items-center gap-1.5 rounded-2xl bg-[#059669] text-white px-4 py-2.5 text-xs sm:text-sm font-black"
            >
              <Footprints className="w-4 h-4" />
              <span>Walk Route</span>
            </button>
            {selectedFeature.phone && (
              <a
                href={`tel:${selectedFeature.phone.replace(/[^+\d]/g, '')}`}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-emerald-50 border border-emerald-400 text-[#059669] px-3.5 py-2 text-xs font-black"
              >
                <PhoneCall className="w-4 h-4" />
                <span>{selectedFeature.phone}</span>
              </a>
            )}
            <SpeakButton
              id={`poi-spk-${selectedFeature.id}`}
              text={`${selectedFeature.name}। ${selectedFeature.address || ''}`}
              uiLang={language}
              easyMode={easyMode}
            />
          </div>
        </section>
      )}

      {navError && (
        <div className="rounded-2xl bg-red-50 border-2 border-red-300 p-3.5 text-xs font-bold text-[#DC2626] flex items-center justify-between gap-2">
          <span>{navError}</span>
          <button type="button" onClick={onGoToDownloads} className="underline font-black">
            Download Map Pack
          </button>
        </div>
      )}

      {activeRoute && navTarget && (
        <section
          data-testid="navigation-panel"
          className="rounded-3xl bg-[#0F172A] text-white border-2 border-[#059669] p-4 shadow-xl space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <span className="text-[11px] font-black uppercase text-emerald-400">
                Offline A* Route ({activeRoute.mode}) • No Traffic Data Offline
              </span>
              <h2 className="text-lg font-black text-amber-300">{navTarget.name}</h2>
              <p className="text-sm font-extrabold">
                {(activeRoute.total_distance_m / 1000).toFixed(2)} km • ~
                {activeRoute.estimated_duration_mins} mins
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const nextMode = navMode === 'vehicle' ? 'pedestrian' : 'vehicle';
                  setNavMode(nextMode);
                  computeRouteTo(navTarget, nextMode);
                }}
                className="rounded-xl bg-slate-800 border border-slate-600 px-3 py-1.5 text-xs font-bold"
              >
                Switch to {navMode === 'vehicle' ? 'Walk' : 'Drive'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveRoute(null);
                  setIsNavigating(false);
                }}
                className="rounded-xl bg-slate-800 p-1.5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleStartNavigation}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#059669] text-white px-4 py-2.5 text-sm font-black"
            >
              <Navigation className="w-4 h-4" />
              <span>{isNavigating ? 'Live GNSS Tracking ON' : 'Start Turn-by-Turn'}</span>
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
                className="inline-flex items-center gap-1.5 rounded-2xl bg-amber-500 text-[#0F172A] px-4 py-2.5 text-sm font-black"
              >
                <Volume2 className="w-4 h-4" />
                <span>Speak Turn</span>
              </button>
            )}
          </div>

          <ol className="space-y-1.5 max-h-48 overflow-y-auto pr-1 text-xs">
            {activeRoute.instructions.map((step) => (
              <li
                key={step.index}
                className="rounded-xl bg-slate-800/80 border border-slate-700 px-3 py-2 flex items-center justify-between gap-2"
              >
                <div>
                  <p className="font-black text-white">
                    {language === 'en'
                      ? step.instruction_en
                      : language === 'dogri'
                        ? step.instruction_dogri
                        : step.instruction_hi}
                  </p>
                  {language !== 'en' && (
                    <p className="text-[11px] text-slate-400">{step.instruction_en}</p>
                  )}
                </div>
                {step.distance_m > 0 && (
                  <span className="font-black text-amber-300 shrink-0">{step.distance_m}m</span>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
