import Dexie, { type EntityTable } from 'dexie';
import type {
  ChecklistItem,
  ConnectivityHub,
  CrowdReport,
  Helpline,
  HomeConnectMessage,
  HospitalRecord,
  OfflineOutboxItem,
  OfflineRegion,
  PoiRecord,
  RoadsMetadataRecord,
  RoutingMetadataRecord,
  SosProfile,
  StreetRecord,
  SurvivalPhrase,
  TransitRouteRecord,
  TransitStopRecord,
  TrustedContact,
  UserPreferences,
} from '../types';

export interface OfflineBinaryFile {
  key: string;
  blob: Blob;
  size_bytes: number;
  sha256: string;
  updated_at: string;
}

export interface GpsHistoryPoint {
  autoId?: number;
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
}

class ZeroBarOfflineDatabase extends Dexie {
  poi!: EntityTable<PoiRecord, 'id'>;
  hospitals!: EntityTable<HospitalRecord, 'id'>;
  streets!: EntityTable<StreetRecord, 'id'>;
  roads_metadata!: EntityTable<RoadsMetadataRecord, 'id'>;
  transit_routes!: EntityTable<TransitRouteRecord, 'id'>;
  transit_stops!: EntityTable<TransitStopRecord, 'id'>;
  connectivity_hubs!: EntityTable<ConnectivityHub, 'id'>;
  survival_phrases!: EntityTable<SurvivalPhrase, 'id'>;
  helplines!: EntityTable<Helpline, 'id'>;
  checklists!: EntityTable<ChecklistItem, 'id'>;
  offline_regions!: EntityTable<OfflineRegion, 'region_id'>;
  routing_metadata!: EntityTable<RoutingMetadataRecord, 'id'>;
  sos_profile!: EntityTable<SosProfile, 'id'>;
  offline_outbox!: EntityTable<OfflineOutboxItem, 'autoId'>;
  user_preferences!: EntityTable<UserPreferences, 'id'>;
  crowd_reports!: EntityTable<CrowdReport, 'id'>;
  offline_files!: EntityTable<OfflineBinaryFile, 'key'>;
  gps_history!: EntityTable<GpsHistoryPoint, 'autoId'>;
  trusted_contacts!: EntityTable<TrustedContact, 'id'>;
  message_outbox!: EntityTable<HomeConnectMessage, 'id'>;

  constructor() {
    super('zerobar_jk_gis_db');
    this.version(3).stores({
      poi: 'id, category, subcategory, name, verification_status',
      hospitals: 'id, hospital_type, hospital_name, emergency_available',
      streets: 'id, name, road_category',
      roads_metadata: 'id, version, validated',
      transit_routes: 'id, origin_id, dest_id, transport_type',
      transit_stops: 'id, stop_category, stop_name',
      connectivity_hubs: 'id, hub_type, area',
      survival_phrases: 'id, category',
      helplines: 'id, category',
      checklists: 'id, category',
      offline_regions: 'region_id, downloaded, validated',
      routing_metadata: 'id, validated',
      sos_profile: 'id',
      offline_outbox: '++autoId, id, synced, created_at',
      user_preferences: 'id',
      crowd_reports: 'id, report_type, target_id, created_at',
      offline_files: 'key, updated_at',
      gps_history: '++autoId, timestamp',
      trusted_contacts: 'id, is_primary, created_at',
      message_outbox: 'id, status, message_type, created_at',
    });
  }
}

export const db = new ZeroBarOfflineDatabase();

export const DEFAULT_PREFS: UserPreferences = {
  id: 'prefs',
  language: 'hi',
  easy_mode: false,
  save_gps_history: false,
  last_synced_at: null,
  dataset_version: '2.0.0',
  completed_checklists: [],
  synced_reports_total: 0,
};

export const DEFAULT_SOS_PROFILE: SosProfile = {
  id: 'me',
  name: '',
  home_city: '',
  emergency_phone: '',
  blood_group: 'O+',
  destination: 'Katra / Vaishno Devi',
  medical_note: '',
  updated_at: '',
};
