export type LanguageCode = 'hi' | 'dogri' | 'en';

export type TabId =
  | 'home'
  | 'maps'
  | 'transit'
  | 'voice'
  | 'sos'
  | 'hospitals'
  | 'connectivity'
  | 'downloads'
  | 'checklist'
  | 'home_connect';

export type VerificationStatus =
  | 'officially_verified'
  | 'osm_sourced'
  | 'community_reported'
  | 'unverified';

export interface PoiRecord {
  id: string;
  osm_id?: number | null;
  osm_type?: string | null;
  name: string;
  name_hi?: string | null;
  name_dogri?: string | null;
  category: string;
  subcategory?: string | null;
  description?: string | null;
  latitude: number;
  longitude: number;
  address?: string | null;
  phone?: string | null;
  opening_hours?: string | null;
  source: string;
  source_url?: string | null;
  verification_status: VerificationStatus;
  last_verified_at?: string | null;
  distance_km?: number | null;
}

export interface HospitalRecord {
  id: string;
  osm_id?: number | null;
  hospital_name: string;
  hospital_name_hi?: string | null;
  latitude: number;
  longitude: number;
  hospital_type:
    | 'government_hospital'
    | 'private_hospital'
    | 'medical_college'
    | 'clinic'
    | 'emergency_facility'
    | 'pharmacy'
    | 'hospital';
  emergency_available: boolean | null;
  phone_number?: string | null;
  address?: string | null;
  opening_hours?: string | null;
  source: string;
  source_url?: string | null;
  verification_status: VerificationStatus;
  last_verified_at?: string | null;
  distance_km?: number | null;
}

export interface TransitStopRecord {
  id: string;
  osm_id?: number | null;
  stop_name: string;
  hindi_name?: string | null;
  latitude: number;
  longitude: number;
  stop_category:
    | 'taxi_stand'
    | 'auto_stand'
    | 'shared_taxi_stand'
    | 'bus_stand'
    | 'bus_stop'
    | 'ebus_stop'
    | 'matador_stop'
    | 'railway_station'
    | 'airport_terminal';
  transport_operators?: string | null;
  nearby_landmarks?: string | null;
  connected_destinations?: string | null;
  estimated_fare_note?: string | null;
  accessibility?: string | null;
  source: string;
  source_url?: string | null;
  verification_status: VerificationStatus;
  last_verified_at?: string | null;
  distance_km?: number | null;
}

export interface TransitRouteRecord {
  id: string;
  origin_id: string;
  origin_name: string;
  origin_hi: string;
  dest_id: string;
  dest_name: string;
  dest_hi: string;
  intermediate_stops: string[];
  transport_type: 'matador' | 'ebus' | 'auto' | 'shared_auto' | 'shared_cab' | 'taxi' | 'train';
  route_label: string;
  estimated_fare_min: number | null;
  estimated_fare_max: number | null;
  fare_status: 'estimated' | 'official' | 'not_verified';
  overcharge_warning_above: number | null;
  estimated_duration_mins: number;
  boarding_location: string;
  boarding_location_hi: string;
  audio_script_hi: string;
  transfer_note: string;
  bidirectional?: boolean;
  source: string;
  verification_status: VerificationStatus;
}

export interface ConnectivityHub {
  id: string;
  name: string;
  name_hi: string;
  area: string;
  hub_type: 'free_wifi' | 'postpaid_sim' | 'local_sim_kyc' | 'cyber_cafe' | 'tourist_center';
  carrier: string;
  landmark: string;
  landmark_hi: string;
  open_hours?: string | null;
  requirements_note: string;
  phone?: string | null;
  verified_count: number;
  latitude: number;
  longitude: number;
  source: string;
  verification_status: VerificationStatus;
}

export interface SurvivalPhrase {
  id: string;
  category: 'transport' | 'money' | 'help' | 'directions' | 'food';
  english: string;
  hindi: string;
  dogri_roman: string;
  dogri_devanagari: string;
  phonetic_guide: string;
  audio_text_hi: string;
}

export interface Helpline {
  id: string;
  title: string;
  title_hi: string;
  number: string;
  category: 'emergency' | 'police' | 'traffic' | 'pilgrim' | 'railway' | 'medical';
  description_hi: string;
  source: string;
  verification_status: VerificationStatus;
}

export interface ChecklistItem {
  id: string;
  category: 'sim_survival' | 'katra_yatra' | 'cash_atm';
  title: string;
  title_hi: string;
  detail_en: string;
  detail_hi: string;
  icon_name: string;
}

export interface OfflineRegion {
  region_id: string;
  region_name: string;
  region_name_hi?: string;
  description?: string;
  group?: 'master' | 'division' | 'district' | 'optional_ut';
  division?: 'jammu' | 'kashmir' | 'ut' | 'ladakh';
  shards?: string[];
  bbox: [number, number, number, number];
  min_zoom?: number;
  max_zoom?: number;
  pmtiles_url: string;
  routing_graph_url: string;
  dataset_version: string;
  pmtiles_size_bytes: number;
  routing_size_bytes: number;
  download_size_bytes: number;
  sha256_checksum: string;
  routing_sha256: string;
  poi_count: number;
  road_segment_count: number;
  routing_node_count?: number;
  routing_edge_count?: number;
  last_updated: string;
  // Local state stored in Dexie
  downloaded?: boolean;
  validated?: boolean;
  storage_backend?: 'opfs' | 'indexeddb';
  local_version?: string;
  downloaded_at?: string;
}

export interface RoadsMetadataRecord {
  id: string;
  version: string;
  node_count: number;
  edge_count: number;
  sha256: string;
  downloaded: boolean;
  validated: boolean;
  updated_at: string;
}

export interface RoutingMetadataRecord {
  id: 'active_graph';
  version: string;
  node_count: number;
  edge_count: number;
  sha256: string;
  storage_backend: 'opfs' | 'indexeddb';
  validated: boolean;
  updated_at: string;
}

export interface CrowdReport {
  id: string;
  report_type:
    | 'bus_stop_availability'
    | 'transport_disruption'
    | 'fare_alert'
    | 'hospital_info'
    | 'wifi_status'
    | 'sim_store_status'
    | 'map_correction';
  target_id: string;
  status_value: string;
  note: string;
  latitude?: number | null;
  longitude?: number | null;
  created_at: string;
}

export interface SosProfile {
  id: 'me';
  name: string;
  home_city: string;
  emergency_phone: string;
  blood_group: string;
  destination: string;
  medical_note: string;
  updated_at: string;
}

export interface OfflineOutboxItem {
  autoId?: number;
  id: string;
  payload: CrowdReport;
  created_at: string;
  synced: number;
}

export interface UserPreferences {
  id: 'prefs';
  language: LanguageCode;
  easy_mode: boolean;
  save_gps_history: boolean;
  last_synced_at: string | null;
  dataset_version: string;
  completed_checklists: string[];
  synced_reports_total: number;
}

export interface GnssFix {
  lat: number;
  lng: number;
  accuracy: number;
  altitude?: number | null;
  heading: number | null;
  speed: number | null;
  timestamp: number;
}

export interface TurnInstruction {
  index: number;
  instruction_en: string;
  instruction_hi: string;
  instruction_dogri: string;
  distance_m: number;
  road_name: string;
  lat: number;
  lng: number;
  maneuver: 'depart' | 'straight' | 'left' | 'right' | 'slight_left' | 'slight_right' | 'arrive';
}

export interface StreetRecord {
  id: string;
  name: string;
  name_hi?: string | null;
  road_category: string;
  latitude: number;
  longitude: number;
  segment_count: number;
  source: string;
}

export interface MapQualityReport {
  generated_at: string;
  source: string;
  roads_summary: {
    total_segments: number;
    named_segments: number;
    unnamed_segments: number;
    missing_street_names_pct: number;
    unique_named_streets: number;
    pedestrian_and_footpath_segments: number;
    bridge_segments: number;
    tunnel_segments: number;
  };
  buildings_and_landuse: {
    building_footprints: number;
    parks_and_landuse_polygons: number;
    waterways_and_water_bodies: number;
    railway_lines: number;
  };
  pois_summary: {
    total_pois: number;
    hospitals_and_pharmacies: number;
    transit_stops: number;
  };
  routing_graph_connectivity?: {
    total_nodes: number;
    total_directed_edges: number;
    connected_components: number;
    largest_component_pct: number;
  };
  divisions?: {
    jammu_division_pois?: number;
    kashmir_division_pois?: number;
    ladakh_ut_optional_pois?: number;
  };
  district_coverage?: Record<
    string,
    {
      division: string;
      road_segments: number;
      pois: number;
    }
  >;
  priority_locality_hits?: Record<string, number>;
  known_gaps: string[];
}

export interface TrustedContact {
  id: string;
  name: string;
  phone: string;
  relationship: string;
  is_primary: boolean;
  created_at: string;
}

export type SafetyMessageType = 'im_safe' | 'need_help' | 'share_location';

export type SafetyMessageStatus =
  | 'waiting_for_network'
  | 'opened_external_app'
  | 'user_confirmed_sent';

export interface HomeConnectMessage {
  id: string;
  message_type: SafetyMessageType;
  recipient_name: string;
  recipient_phone: string;
  body: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  nearest_landmark: string;
  created_at: string;
  status: SafetyMessageStatus;
  sent_confirmed_at?: string | null;
}

export interface QrPrivacySettings {
  include_coordinates: boolean;
  include_destination: boolean;
  include_medical_note: boolean;
}

export interface NavigationRouteResult {
  mode: 'vehicle' | 'pedestrian';
  total_distance_m: number;
  estimated_duration_mins: number;
  coordinates: Array<[number, number]>; // [lng, lat]
  instructions: TurnInstruction[];
  source: 'local_astar_osm_graph';
}

export interface FlashcardData {
  badge: string;
  title_hi: string;
  title_dogri?: string;
  title_en: string;
  subtitle?: string;
  fareText?: string;
  audioText: string;
  audioLang?: 'hi-IN' | 'en-IN';
}
