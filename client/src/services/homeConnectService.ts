import { db } from '../database/offlineDb';
import { haversineMeters } from '../navigation/astarEngine';
import type {
  GnssFix,
  HomeConnectMessage,
  HospitalRecord,
  PoiRecord,
  QrPrivacySettings,
  SafetyMessageType,
  SosProfile,
  StreetRecord,
  TransitStopRecord,
  TrustedContact,
} from '../types';

export const MAX_TRUSTED_CONTACTS = 5;

export async function listTrustedContacts(): Promise<TrustedContact[]> {
  const all = await db.trusted_contacts.toArray();
  return all.sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.created_at.localeCompare(b.created_at));
}

export async function saveTrustedContact(input: {
  id?: string;
  name: string;
  phone: string;
  relationship: string;
  is_primary: boolean;
}): Promise<TrustedContact[]> {
  const existing = await listTrustedContacts();
  const isUpdate = Boolean(input.id && existing.some((c) => c.id === input.id));

  if (!isUpdate && existing.length >= MAX_TRUSTED_CONTACTS) {
    throw new Error(`Maximum ${MAX_TRUSTED_CONTACTS} trusted contacts allowed.`);
  }

  const cleanPhone = input.phone.trim();
  const cleanName = input.name.trim();
  if (!cleanName || !cleanPhone) {
    throw new Error('Contact name and phone number are required.');
  }

  const shouldBePrimary = input.is_primary || existing.length === 0;
  const record: TrustedContact = {
    id: input.id || `tc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    phone: cleanPhone,
    relationship: input.relationship.trim() || 'Family',
    is_primary: shouldBePrimary,
    created_at: new Date().toISOString(),
  };

  await db.transaction('rw', db.trusted_contacts, async () => {
    if (shouldBePrimary) {
      for (const c of existing) {
        if (c.id !== record.id && c.is_primary) {
          await db.trusted_contacts.update(c.id, { is_primary: false });
        }
      }
    }
    await db.trusted_contacts.put(record);
  });

  return listTrustedContacts();
}

export async function setPrimaryTrustedContact(contactId: string): Promise<TrustedContact[]> {
  const existing = await listTrustedContacts();
  await db.transaction('rw', db.trusted_contacts, async () => {
    for (const c of existing) {
      await db.trusted_contacts.update(c.id, { is_primary: c.id === contactId });
    }
  });
  return listTrustedContacts();
}

export async function deleteTrustedContact(contactId: string): Promise<TrustedContact[]> {
  await db.trusted_contacts.delete(contactId);
  const remaining = await listTrustedContacts();
  if (remaining.length > 0 && !remaining.some((c) => c.is_primary)) {
    await db.trusted_contacts.update(remaining[0].id, { is_primary: true });
  }
  return listTrustedContacts();
}

export interface NearestLandmarkResult {
  name: string | null;
  distanceMeters: number | null;
  formattedDistance: string | null;
  outsideLocalDataset: boolean;
}

export function findNearestLandmarkDetails(
  fix: GnssFix | null,
  pois: PoiRecord[],
  streets: StreetRecord[],
  hospitals: HospitalRecord[] = [],
  transitStops: TransitStopRecord[] = []
): NearestLandmarkResult {
  if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lng)) {
    return {
      name: null,
      distanceMeters: null,
      formattedDistance: null,
      outsideLocalDataset: false,
    };
  }

  let bestName = '';
  let bestDist = Infinity;

  const checkCandidate = (name: string | null | undefined, lat: number, lng: number) => {
    const trimmed = name?.trim();
    if (!trimmed || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const d = haversineMeters(fix.lat, fix.lng, lat, lng);
    if (d < bestDist) {
      bestDist = d;
      bestName = trimmed;
    }
  };

  for (const p of pois) {
    checkCandidate(p.name, p.latitude, p.longitude);
  }
  for (const h of hospitals) {
    checkCandidate(h.hospital_name, h.latitude, h.longitude);
  }
  for (const t of transitStops) {
    checkCandidate(t.stop_name, t.latitude, t.longitude);
  }
  for (const s of streets) {
    checkCandidate(s.name, s.latitude, s.longitude);
  }

  if (!bestName || !Number.isFinite(bestDist)) {
    return {
      name: null,
      distanceMeters: null,
      formattedDistance: null,
      outsideLocalDataset: false,
    };
  }

  const outsideLocalDataset = bestDist > 50_000;
  const formattedDistance =
    bestDist < 1000
      ? `${Math.round(bestDist)} m away`
      : `${(bestDist / 1000).toFixed(2)} km away`;

  return {
    name: bestName,
    distanceMeters: bestDist,
    formattedDistance,
    outsideLocalDataset,
  };
}

export function findNearestLandmarkName(
  fix: GnssFix | null,
  pois: PoiRecord[],
  streets: StreetRecord[],
  hospitals: HospitalRecord[] = [],
  transitStops: TransitStopRecord[] = []
): string {
  if (!fix) return 'GNSS position unavailable';
  const res = findNearestLandmarkDetails(fix, pois, streets, hospitals, transitStops);
  if (!res.name || !res.formattedDistance) {
    return 'No local POI downloaded nearby';
  }
  return `${res.name} (${res.formattedDistance})`;
}

export function buildSafetyMessageText(params: {
  type: SafetyMessageType;
  travelerName: string;
  fix: GnssFix | null;
  nearestLandmark: string;
  destination?: string;
}): string {
  const who = params.travelerName.trim() || 'Traveler';
  const timeStr = new Date(params.fix?.timestamp ?? Date.now()).toLocaleString('en-IN', {
    hour12: true,
  });

  const header =
    params.type === 'im_safe'
      ? `I AM SAFE check-in from ${who} (via ZeroBar J&K).`
      : params.type === 'need_help'
        ? `URGENT: I NEED HELP — ${who} is requesting assistance (via ZeroBar J&K).`
        : `Location update from ${who} (via ZeroBar J&K).`;

  const lines = [header];
  if (params.destination) {
    lines.push(`Destination: ${params.destination}`);
  }
  if (params.fix) {
    lines.push(`Latitude: ${params.fix.lat.toFixed(6)}`);
    lines.push(`Longitude: ${params.fix.lng.toFixed(6)}`);
    lines.push(`Nearest Landmark: ${params.nearestLandmark}`);
    lines.push(`GPS/GNSS Accuracy: ±${params.fix.accuracy}m`);
    lines.push(`Timestamp: ${timeStr}`);
    lines.push(
      `OpenStreetMap Link: https://www.openstreetmap.org/?mlat=${params.fix.lat.toFixed(6)}&mlon=${params.fix.lng.toFixed(6)}#map=17/${params.fix.lat.toFixed(6)}/${params.fix.lng.toFixed(6)}`
    );
  } else {
    lines.push(`Location: GNSS position unavailable at ${timeStr}`);
  }

  return lines.join('\n');
}

export function buildSmsHref(phone: string, body: string): string {
  const clean = phone.replace(/[^\d+]/g, '');
  return `sms:${clean}?body=${encodeURIComponent(body)}`;
}

export function buildWhatsAppHref(phone: string, body: string): string {
  let digits = phone.replace(/[^\d]/g, '');
  if (digits.length === 10) digits = `91${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(body)}`;
}

export function buildHomeConnectQrPayload(params: {
  profile: SosProfile;
  primaryContact: TrustedContact | null;
  fix: GnssFix | null;
  nearestLandmark: string;
  privacy: QrPrivacySettings;
}): string {
  const lines = ['ZEROBAR J&K — HOME CONNECT EMERGENCY QR'];
  lines.push(`NAME: ${params.profile.name || 'Traveler'}`);

  if (params.primaryContact) {
    lines.push(
      `EMERGENCY CONTACT: ${params.primaryContact.name} (${params.primaryContact.relationship}) — ${params.primaryContact.phone}`
    );
  } else if (params.profile.emergency_phone) {
    lines.push(`EMERGENCY CONTACT: ${params.profile.emergency_phone}`);
  } else {
    lines.push('EMERGENCY CONTACT: Not set');
  }

  if (params.privacy.include_coordinates) {
    if (params.fix) {
      lines.push(
        `COORDINATES: ${params.fix.lat.toFixed(5)}, ${params.fix.lng.toFixed(5)} (±${params.fix.accuracy}m)`
      );
      lines.push(`NEAREST LANDMARK: ${params.nearestLandmark}`);
    } else {
      lines.push('COORDINATES: GNSS fix unavailable');
    }
  } else {
    lines.push('COORDINATES: Hidden by user privacy setting');
  }

  if (params.privacy.include_destination && params.profile.destination) {
    lines.push(`DESTINATION: ${params.profile.destination}`);
  }
  if (params.privacy.include_medical_note && params.profile.medical_note) {
    lines.push(`MEDICAL NOTE: ${params.profile.medical_note}`);
  }

  lines.push(
    'INSTRUCTIONS: Traveler may have no working cellular/SIM signal in J&K. Please call the emergency contact above or dial 112 in an emergency.'
  );
  return lines.join('\n');
}

export async function listMessageOutbox(): Promise<HomeConnectMessage[]> {
  const all = await db.message_outbox.toArray();
  return all.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function saveMessageToOutbox(params: {
  message_type: SafetyMessageType;
  recipient_name: string;
  recipient_phone: string;
  body: string;
  fix: GnssFix | null;
  nearest_landmark: string;
  status: HomeConnectMessage['status'];
}): Promise<HomeConnectMessage> {
  const item: HomeConnectMessage = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    message_type: params.message_type,
    recipient_name: params.recipient_name,
    recipient_phone: params.recipient_phone,
    body: params.body,
    latitude: params.fix?.lat ?? null,
    longitude: params.fix?.lng ?? null,
    accuracy: params.fix?.accuracy ?? null,
    nearest_landmark: params.nearest_landmark,
    created_at: new Date().toISOString(),
    status: params.status,
    sent_confirmed_at: null,
  };
  await db.message_outbox.put(item);
  return item;
}

export async function updateOutboxMessageStatus(
  id: string,
  status: HomeConnectMessage['status']
): Promise<void> {
  await db.message_outbox.update(id, {
    status,
    sent_confirmed_at: status === 'user_confirmed_sent' ? new Date().toISOString() : null,
  });
}

export async function deleteOutboxMessage(id: string): Promise<void> {
  await db.message_outbox.delete(id);
}
