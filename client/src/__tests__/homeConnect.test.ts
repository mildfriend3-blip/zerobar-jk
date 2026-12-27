import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, DEFAULT_SOS_PROFILE } from '../database/offlineDb';
import {
  buildHomeConnectQrPayload,
  buildSafetyMessageText,
  deleteTrustedContact,
  listMessageOutbox,
  listTrustedContacts,
  saveMessageToOutbox,
  saveTrustedContact,
  setPrimaryTrustedContact,
  updateOutboxMessageStatus,
} from '../services/homeConnectService';

beforeEach(async () => {
  await db.trusted_contacts.clear();
  await db.message_outbox.clear();
});

describe('Home Connect & Traveler Safety', () => {
  it('allows up to 5 local trusted contacts and enforces primary contact switching', async () => {
    for (let i = 1; i <= 5; i++) {
      await saveTrustedContact({
        name: `Contact ${i}`,
        phone: `980000000${i}`,
        relationship: 'Family',
        is_primary: i === 1,
      });
    }

    const list = await listTrustedContacts();
    expect(list.length).toBe(5);
    expect(list.find((c) => c.is_primary)?.name).toBe('Contact 1');

    // Reject 6th contact
    await expect(
      saveTrustedContact({
        name: 'Contact 6',
        phone: '9800000006',
        relationship: 'Friend',
        is_primary: false,
      })
    ).rejects.toThrow(/Maximum 5 trusted contacts/);

    // Switch primary contact
    const target = list.find((c) => c.name === 'Contact 3')!;
    const updated = await setPrimaryTrustedContact(target.id);
    expect(updated.filter((c) => c.is_primary).length).toBe(1);
    expect(updated.find((c) => c.is_primary)?.name).toBe('Contact 3');

    // Deleting primary promotes remaining contact cleanly
    const afterDelete = await deleteTrustedContact(target.id);
    expect(afterDelete.length).toBe(4);
    expect(afterDelete.some((c) => c.is_primary)).toBe(true);
  });

  it('builds Share My Location message with OpenStreetMap URL and tracks offline outbox honestly', async () => {
    const fix = {
      lat: 32.706912,
      lng: 74.880834,
      accuracy: 18,
      heading: null,
      speed: null,
      timestamp: 1798355000000,
    };

    const body = buildSafetyMessageText({
      type: 'share_location',
      travelerName: 'Aarav',
      fix,
      nearestLandmark: 'Jammu Tawi Railway Station (45m away)',
      destination: 'Katra',
    });

    expect(body).toContain('Latitude: 32.706912');
    expect(body).toContain('Longitude: 74.880834');
    expect(body).toContain('Nearest Landmark: Jammu Tawi Railway Station (45m away)');
    expect(body).toContain('GPS/GNSS Accuracy: ±18m');
    expect(body).toContain('https://www.openstreetmap.org/?mlat=32.706912&mlon=74.880834');

    const saved = await saveMessageToOutbox({
      message_type: 'im_safe',
      recipient_name: 'Mother',
      recipient_phone: '9876543210',
      body,
      fix,
      nearest_landmark: 'Jammu Tawi Railway Station',
      status: 'waiting_for_network',
    });

    expect(saved.status).toBe('waiting_for_network');
    expect(saved.sent_confirmed_at).toBeNull();

    await updateOutboxMessageStatus(saved.id, 'user_confirmed_sent');
    const outbox = await listMessageOutbox();
    expect(outbox[0].status).toBe('user_confirmed_sent');
    expect(outbox[0].sent_confirmed_at).toBeTruthy();
  });

  it('respects QR privacy toggles to hide coordinates and medical notes', () => {
    const qrHidden = buildHomeConnectQrPayload({
      profile: { ...DEFAULT_SOS_PROFILE, name: 'Meera', destination: 'Katra', medical_note: 'Asthma' },
      primaryContact: {
        id: 'tc-1',
        name: 'Ramesh',
        phone: '9811112222',
        relationship: 'Father',
        is_primary: true,
        created_at: new Date().toISOString(),
      },
      fix: {
        lat: 32.7266,
        lng: 74.857,
        accuracy: 25,
        heading: null,
        speed: null,
        timestamp: Date.now(),
      },
      nearestLandmark: 'Jewel Chowk',
      privacy: {
        include_coordinates: false,
        include_destination: false,
        include_medical_note: false,
      },
    });

    expect(qrHidden).toContain('NAME: Meera');
    expect(qrHidden).toContain('Ramesh (Father) — 9811112222');
    expect(qrHidden).toContain('COORDINATES: Hidden by user privacy setting');
    expect(qrHidden).not.toContain('32.7266');
    expect(qrHidden).not.toContain('Asthma');
  });
});
