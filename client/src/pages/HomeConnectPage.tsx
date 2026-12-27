import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  EyeOff,
  Loader2,
  LocateFixed,
  MapPin,
  MessageSquare,
  PhoneCall,
  Plus,
  QrCode,
  Send,
  Share2,
  Star,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useMemo, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import {
  GNSS_STATUS_LABELS,
  type AccuracyTierLabel,
  type GnssStatus,
} from '../gps/locationService';
import {
  MAX_TRUSTED_CONTACTS,
  buildHomeConnectQrPayload,
  buildSafetyMessageText,
  buildSmsHref,
  buildWhatsAppHref,
  deleteOutboxMessage,
  deleteTrustedContact,
  findNearestLandmarkDetails,
  findNearestLandmarkName,
  saveMessageToOutbox,
  saveTrustedContact,
  setPrimaryTrustedContact,
  updateOutboxMessageStatus,
} from '../services/homeConnectService';
import type {
  GnssFix,
  HomeConnectMessage,
  HospitalRecord,
  LanguageCode,
  PoiRecord,
  QrPrivacySettings,
  SafetyMessageType,
  SosProfile,
  StreetRecord,
  TransitStopRecord,
  TrustedContact,
} from '../types';

interface HomeConnectPageProps {
  contacts: TrustedContact[];
  outbox: HomeConnectMessage[];
  sosProfile: SosProfile;
  pois: PoiRecord[];
  streets: StreetRecord[];
  hospitals?: HospitalRecord[];
  transitStops?: TransitStopRecord[];
  gnssFix: GnssFix | null;
  gnssStatus?: GnssStatus;
  gnssStatusLabel?: string;
  gnssAccuracyTier?: AccuracyTierLabel | null;
  gnssError?: string | null;
  isEffectiveOffline: boolean;
  language: LanguageCode;
  easyMode: boolean;
  onRefreshContactsAndOutbox: () => Promise<void>;
  onRequestGnss: () => void;
}

export function HomeConnectPage({
  contacts,
  outbox,
  sosProfile,
  pois,
  streets,
  hospitals = [],
  transitStops = [],
  gnssFix,
  gnssStatus = 'gps_unavailable',
  gnssStatusLabel,
  gnssAccuracyTier,
  gnssError,
  isEffectiveOffline,
  language,
  easyMode,
  onRefreshContactsAndOutbox,
  onRequestGnss,
}: HomeConnectPageProps) {
  const [nameInput, setNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [relInput, setRelInput] = useState('Family');
  const [isPrimaryInput, setIsPrimaryInput] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);

  const [activeComposer, setActiveComposer] = useState<{
    type: SafetyMessageType;
    body: string;
    recipient: TrustedContact | null;
  } | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);
  const [confirm112Modal, setConfirm112Modal] = useState(false);
  const [confirmCallHomeModal, setConfirmCallHomeModal] = useState(false);

  const [qrPrivacy, setQrPrivacy] = useState<QrPrivacySettings>({
    include_coordinates: true,
    include_destination: true,
    include_medical_note: false,
  });

  const primaryContact = useMemo(
    () => contacts.find((c) => c.is_primary) ?? contacts[0] ?? null,
    [contacts]
  );

  const nearestLandmarkInfo = useMemo(
    () => findNearestLandmarkDetails(gnssFix, pois, streets, hospitals, transitStops),
    [gnssFix, pois, streets, hospitals, transitStops]
  );

  const nearestLandmark = useMemo(
    () => findNearestLandmarkName(gnssFix, pois, streets, hospitals, transitStops),
    [gnssFix, pois, streets, hospitals, transitStops]
  );

  const effectiveStatusLabel = gnssStatusLabel ?? GNSS_STATUS_LABELS[gnssStatus];
  const isLocating = gnssStatus === 'searching' || gnssStatus === 'initialising';
  const showFixCoords =
    Boolean(gnssFix) &&
    gnssStatus !== 'permission_denied' &&
    gnssStatus !== 'location_services_off';

  const statusPillClass =
    gnssStatus === 'live' || gnssStatus === 'offline_gps_active'
      ? 'bg-emerald-50 text-[#16845B] border-emerald-200'
      : gnssStatus === 'permission_denied' || gnssStatus === 'location_services_off'
        ? 'bg-red-50 text-[#DC4545] border-red-200'
        : gnssStatus === 'low_accuracy' || gnssStatus === 'stale' || gnssStatus === 'searching'
          ? 'bg-amber-50 text-amber-900 border-amber-200'
          : 'bg-slate-100 text-[#64748B] border-slate-200';

  const waitingMessages = useMemo(
    () => outbox.filter((m) => m.status === 'waiting_for_network'),
    [outbox]
  );
  const unconfirmedOpened = useMemo(
    () => outbox.filter((m) => m.status === 'opened_external_app'),
    [outbox]
  );
  const confirmedSent = useMemo(
    () => outbox.filter((m) => m.status === 'user_confirmed_sent'),
    [outbox]
  );

  const qrPayload = useMemo(
    () =>
      buildHomeConnectQrPayload({
        profile: sosProfile,
        primaryContact,
        fix: gnssFix,
        nearestLandmark,
        privacy: qrPrivacy,
      }),
    [sosProfile, primaryContact, gnssFix, nearestLandmark, qrPrivacy]
  );

  async function handleAddContact(e: React.FormEvent) {
    e.preventDefault();
    setContactError(null);
    try {
      await saveTrustedContact({
        name: nameInput,
        phone: phoneInput,
        relationship: relInput,
        is_primary: isPrimaryInput,
      });
      setNameInput('');
      setPhoneInput('');
      setRelInput('Family');
      setIsPrimaryInput(false);
      await onRefreshContactsAndOutbox();
      setActionNotice('Trusted contact saved locally in IndexedDB.');
    } catch (err) {
      setContactError((err as Error).message);
    }
  }

  async function handlePrepareSafetyAction(type: SafetyMessageType) {
    const body = buildSafetyMessageText({
      type,
      travelerName: sosProfile.name || 'Traveler',
      fix: gnssFix,
      nearestLandmark,
      destination: sosProfile.destination,
    });

    const recipient = primaryContact;

    if (isEffectiveOffline) {
      await saveMessageToOutbox({
        message_type: type,
        recipient_name: recipient?.name ?? 'Trusted Contact',
        recipient_phone: recipient?.phone ?? sosProfile.emergency_phone ?? '',
        body,
        fix: gnssFix,
        nearest_landmark: nearestLandmark,
        status: 'waiting_for_network',
      });
      await onRefreshContactsAndOutbox();
      setActiveComposer({ type, body, recipient });
      setActionNotice('MESSAGE NOT SENT — WAITING FOR NETWORK. Saved in Offline Outbox.');
    } else {
      setActiveComposer({ type, body, recipient });
      setActionNotice(
        'Message prepared. Choose SMS, WhatsApp, or Native Share below and confirm once sent.'
      );
    }
  }

  async function handleOpenChannel(
    channel: 'sms' | 'whatsapp' | 'native' | 'copy',
    body: string,
    phone: string,
    recipientName: string,
    type: SafetyMessageType,
    existingOutboxId?: string
  ) {
    if (channel === 'copy') {
      await navigator.clipboard?.writeText(body);
      setActionNotice('Message copied to clipboard (not marked sent).');
      return;
    }

    if (channel === 'native' && typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'ZeroBar J&K Home Connect',
          text: body,
        });
      } catch {
        return;
      }
    } else if (channel === 'sms') {
      window.open(buildSmsHref(phone, body), '_self');
    } else if (channel === 'whatsapp') {
      window.open(buildWhatsAppHref(phone, body), '_blank', 'noopener,noreferrer');
    }

    if (existingOutboxId) {
      await updateOutboxMessageStatus(existingOutboxId, 'opened_external_app');
    } else {
      await saveMessageToOutbox({
        message_type: type,
        recipient_name: recipientName || 'Trusted Contact',
        recipient_phone: phone,
        body,
        fix: gnssFix,
        nearest_landmark: nearestLandmark,
        status: 'opened_external_app',
      });
    }
    await onRefreshContactsAndOutbox();
    setActionNotice(
      'External app opened. Tap "Confirm Sent" after you finish sending the message.'
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#17212B]">
            {language === 'en' ? 'Stay Connected With Home' : 'परिवार से जुड़े रहें'}
          </h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            One-tap family calls, location check-ins, offline message preparation &amp; emergency QR. Contacts remain local on device.
          </p>
        </div>
        <SpeakButton
          id="hc-intro"
          text="यहाँ से आप अपने परिवार को कॉल कर सकते हैं, लोकेशन भेज सकते हैं, आई एम सेफ संदेश तैयार कर सकते हैं या आपात मदद ले सकते हैं।"
          uiLang={language}
          easyMode={easyMode}
        />
      </div>

      {/* Location & Honest Delivery Status Bar */}
      <section
        data-testid="safety-telemetry-card"
        className="rounded-2xl bg-white border border-slate-200 p-4 shadow-[0_1px_3px_rgba(23,33,43,0.05)] grid grid-cols-1 md:grid-cols-2 gap-4"
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Current GNSS Location
            </span>
            <button
              type="button"
              onClick={onRequestGnss}
              disabled={isLocating}
              data-testid="hc-locate-btn"
              className="inline-flex items-center gap-1 rounded-lg bg-[#F7F8FA] hover:bg-slate-100 disabled:opacity-60 border border-slate-200 px-2.5 py-1 text-xs font-semibold text-[#142A43]"
            >
              {isLocating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <LocateFixed className="w-3.5 h-3.5" />
              )}
              <span>{isLocating ? 'Searching...' : 'Locate'}</span>
            </button>
          </div>

          <div
            data-testid="gnss-status-badge"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${statusPillClass}`}
          >
            <span>Status: {effectiveStatusLabel}</span>
          </div>

          {showFixCoords && gnssFix ? (
            <div className="space-y-0.5 pt-0.5" data-testid="gnss-coordinates-readout">
              <p className="text-sm font-semibold text-[#17212B] tabular-nums">
                {gnssFix.lat.toFixed(6)}, {gnssFix.lng.toFixed(6)}
              </p>
              <p className="text-xs font-medium text-[#17212B] tabular-nums">
                Accuracy: ±{Number(gnssFix.accuracy.toFixed(1))} metres
                {gnssAccuracyTier ? ` • ${gnssAccuracyTier}` : ''}
                {gnssFix.altitude !== null && gnssFix.altitude !== undefined
                  ? ` • Alt ${Math.round(gnssFix.altitude)}m`
                  : ''}
                {gnssFix.heading !== null ? ` • Hdg ${gnssFix.heading}°` : ''}
              </p>
              <p className="text-xs text-[#64748B]">
                Nearest known landmark:{' '}
                <strong className="font-semibold text-[#17212B]">
                  {nearestLandmarkInfo.name ?? 'No local POI downloaded'}
                </strong>
              </p>
              <p className="text-xs text-[#64748B]">
                Distance:{' '}
                <strong className="font-semibold text-[#17212B] tabular-nums">
                  {nearestLandmarkInfo.formattedDistance
                    ? `${nearestLandmarkInfo.formattedDistance}${nearestLandmarkInfo.outsideLocalDataset ? ' (outside Jammu dataset)' : ''}`
                    : 'Not calculated'}
                </strong>{' '}
                • Updated {new Date(gnssFix.timestamp).toLocaleTimeString()}
              </p>
            </div>
          ) : (
            <p className="text-xs sm:text-sm font-medium text-[#64748B] pt-0.5" data-testid="gnss-error-readout">
              {isLocating
                ? 'SEARCHING — Waiting for fresh GNSS / OS location fix (up to 60s)...'
                : gnssError ||
                  'No fresh device position available. Enable Location Services and tap Locate outdoors.'}
            </p>
          )}
        </div>

        <div className="space-y-1.5 md:border-l md:border-slate-100 md:pl-4">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B] block">
            Connectivity &amp; Delivery Status
          </span>
          {waitingMessages.length > 0 ? (
            <div
              data-testid="delivery-state-badge"
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                isEffectiveOffline
                  ? 'bg-slate-100 text-[#64748B] border-slate-300'
                  : 'bg-amber-50 text-amber-900 border-amber-200'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isEffectiveOffline ? 'bg-[#64748B]' : 'bg-[#D97706]'
                }`}
              />
              <span>
                MESSAGE NOT SENT — WAITING FOR NETWORK ({waitingMessages.length} queued)
              </span>
            </div>
          ) : unconfirmedOpened.length > 0 ? (
            <div
              data-testid="delivery-state-badge"
              className="inline-flex items-center gap-2 rounded-xl border bg-amber-50 text-amber-900 border-amber-200 px-3 py-1.5 text-xs font-semibold"
            >
              <span className="w-2 h-2 rounded-full bg-[#D97706]" />
              <span>{unconfirmedOpened.length} message(s) pending confirmation</span>
            </div>
          ) : confirmedSent.length > 0 ? (
            <div
              data-testid="delivery-state-badge"
              className="inline-flex items-center gap-2 rounded-xl border bg-emerald-50 text-[#16845B] border-emerald-200 px-3 py-1.5 text-xs font-semibold"
            >
              <span className="w-2 h-2 rounded-full bg-[#16845B]" />
              <span>{confirmedSent.length} check-in(s) confirmed delivered</span>
            </div>
          ) : (
            <div
              data-testid="delivery-state-badge"
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                isEffectiveOffline
                  ? 'bg-slate-100 text-[#64748B] border-slate-300'
                  : 'bg-emerald-50 text-[#16845B] border-emerald-200'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isEffectiveOffline ? 'bg-[#64748B]' : 'bg-[#16845B]'
                }`}
              />
              <span>
                {isEffectiveOffline
                  ? 'Communication unavailable offline — messages queue locally'
                  : 'Ready to send via SMS, WhatsApp, or Native Share'}
              </span>
            </div>
          )}
        </div>
      </section>

      {!isEffectiveOffline && waitingMessages.length > 0 && (
        <div
          data-testid="network-returned-send-prompt"
          className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="text-xs sm:text-sm font-semibold text-[#17212B]">
            Connectivity restored — {waitingMessages.length} prepared message(s) are waiting in your outbox to send.
          </span>
          <a
            href="#home-connect-outbox"
            className="rounded-xl bg-[#142A43] text-white px-3.5 py-1.5 text-xs font-semibold"
          >
            Review &amp; Send
          </a>
        </div>
      )}

      {actionNotice && (
        <div
          data-testid="hc-action-notice"
          className="rounded-2xl bg-slate-100 border border-slate-200 px-4 py-2.5 text-xs sm:text-sm font-medium text-[#17212B] flex items-center justify-between gap-2"
        >
          <span>{actionNotice}</span>
          <button type="button" onClick={() => setActionNotice(null)} aria-label="Dismiss notice">
            <X className="w-4 h-4 text-[#64748B]" />
          </button>
        </div>
      )}

      {/* FOUR LARGE INVITING SAFETY ACTIONS */}
      <section aria-label="Home Connect Primary Actions" className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <button
          type="button"
          onClick={() => {
            if (!primaryContact && !sosProfile.emergency_phone) {
              setActionNotice('Please add a Trusted Contact below first to enable Call Family.');
              return;
            }
            setConfirmCallHomeModal(true);
          }}
          data-testid="hc-btn-call-home"
          className={`rounded-2xl bg-[#142A43] hover:bg-[#1c395b] text-white p-5 text-left flex items-center justify-between gap-4 shadow-sm transition-colors ${
            easyMode ? 'min-h-[100px]' : 'min-h-[86px]'
          }`}
        >
          <div>
            <span className="text-xs font-medium text-amber-300">
              {primaryContact
                ? `${primaryContact.name} (${primaryContact.relationship})`
                : 'Add Primary Contact'}
            </span>
            <h2 className="text-lg sm:text-xl font-bold mt-0.5">Call Family</h2>
            <p className="text-xs text-slate-300 tabular-nums mt-0.5">
              {primaryContact?.phone || sosProfile.emergency_phone || 'No primary phone saved'}
            </p>
          </div>
          <span className="w-12 h-12 rounded-xl bg-white/10 text-amber-300 flex items-center justify-center shrink-0">
            <PhoneCall className="w-6 h-6" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => handlePrepareSafetyAction('share_location')}
          data-testid="hc-btn-share-location"
          className={`rounded-2xl bg-white hover:bg-slate-50 border border-slate-200 p-5 text-left flex items-center justify-between gap-4 shadow-[0_1px_3px_rgba(23,33,43,0.05)] transition-colors ${
            easyMode ? 'min-h-[100px]' : 'min-h-[86px]'
          }`}
        >
          <div>
            <span className="text-xs font-medium text-[#64748B]">GNSS + OpenStreetMap Link</span>
            <h2 className="text-lg sm:text-xl font-bold text-[#17212B] mt-0.5">
              Share My Location
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Send via SMS, WhatsApp or queue offline
            </p>
          </div>
          <span className="w-12 h-12 rounded-xl bg-slate-100 text-[#142A43] flex items-center justify-center shrink-0">
            <MapPin className="w-6 h-6" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => handlePrepareSafetyAction('im_safe')}
          data-testid="hc-btn-im-safe"
          className={`rounded-2xl bg-[#16845B] hover:bg-[#126b4a] text-white p-5 text-left flex items-center justify-between gap-4 shadow-sm transition-colors ${
            easyMode ? 'min-h-[100px]' : 'min-h-[86px]'
          }`}
        >
          <div>
            <span className="text-xs font-medium text-emerald-100">Arrival Check-In</span>
            <h2 className="text-lg sm:text-xl font-bold mt-0.5">I&apos;m Safe</h2>
            <p className="text-xs text-emerald-100 mt-0.5">
              Reassure family with timestamp &amp; place
            </p>
          </div>
          <span className="w-12 h-12 rounded-xl bg-white/15 text-white flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </span>
        </button>

        <button
          type="button"
          onClick={async () => {
            await handlePrepareSafetyAction('need_help');
            setConfirm112Modal(true);
          }}
          data-testid="hc-btn-emergency-sos"
          className={`rounded-2xl bg-[#DC4545] hover:bg-red-600 text-white p-5 text-left flex items-center justify-between gap-4 shadow-sm transition-colors ${
            easyMode ? 'min-h-[100px]' : 'min-h-[86px]'
          }`}
        >
          <div>
            <span className="text-xs font-medium text-red-100">112 ERSS + Family Alert</span>
            <h2 className="text-lg sm:text-xl font-bold mt-0.5">I Need Help</h2>
            <p className="text-xs text-red-100 mt-0.5">
              Dial 112 &amp; prepare emergency message
            </p>
          </div>
          <span className="w-12 h-12 rounded-xl bg-white/15 text-white flex items-center justify-center shrink-0">
            <AlertTriangle className="w-6 h-6" />
          </span>
        </button>
      </section>

      {/* Prepared Message Composer */}
      {activeComposer && (
        <section
          data-testid="message-composer-card"
          className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-md space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <span
                className={`text-[11px] font-semibold uppercase px-2.5 py-0.5 rounded-full ${
                  isEffectiveOffline
                    ? 'bg-slate-100 text-[#64748B]'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                {activeComposer.type === 'im_safe'
                  ? "I'm Safe Check-In"
                  : activeComposer.type === 'need_help'
                    ? 'I Need Help Alert'
                    : 'Share My Location'}
              </span>
              <h3 className="text-base font-semibold text-[#17212B] mt-1">
                {isEffectiveOffline
                  ? 'MESSAGE NOT SENT — WAITING FOR NETWORK'
                  : 'Prepared Message Ready to Send'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveComposer(null)}
              className="rounded-lg bg-slate-100 p-1.5 text-[#64748B]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <textarea
            readOnly
            rows={5}
            value={activeComposer.body}
            className="w-full rounded-xl bg-[#F7F8FA] border border-slate-200 p-3 text-xs font-mono text-[#17212B]"
          />

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isEffectiveOffline}
              onClick={() =>
                handleOpenChannel(
                  'sms',
                  activeComposer.body,
                  activeComposer.recipient?.phone ?? sosProfile.emergency_phone ?? '',
                  activeComposer.recipient?.name ?? 'Trusted Contact',
                  activeComposer.type
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#142A43] text-white px-4 py-2 text-xs font-semibold disabled:opacity-40"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Send SMS</span>
            </button>

            <button
              type="button"
              disabled={isEffectiveOffline}
              onClick={() =>
                handleOpenChannel(
                  'whatsapp',
                  activeComposer.body,
                  activeComposer.recipient?.phone ?? sosProfile.emergency_phone ?? '',
                  activeComposer.recipient?.name ?? 'Trusted Contact',
                  activeComposer.type
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#16845B] text-white px-4 py-2 text-xs font-semibold disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Open WhatsApp</span>
            </button>

            <button
              type="button"
              disabled={isEffectiveOffline}
              onClick={() =>
                handleOpenChannel(
                  'native',
                  activeComposer.body,
                  activeComposer.recipient?.phone ?? '',
                  activeComposer.recipient?.name ?? 'Trusted Contact',
                  activeComposer.type
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-200 text-[#17212B] px-3.5 py-2 text-xs font-semibold disabled:opacity-40"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>

            <button
              type="button"
              onClick={() =>
                handleOpenChannel('copy', activeComposer.body, '', '', activeComposer.type)
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F7F8FA] border border-slate-200 text-[#17212B] px-3.5 py-2 text-xs font-medium"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </button>
          </div>
        </section>
      )}

      {/* Trusted Contacts Cards */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-[0_1px_3px_rgba(23,33,43,0.05)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-[#17212B] flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#D97706]" />
              <span>
                Trusted Contacts ({contacts.length} / {MAX_TRUSTED_CONTACTS})
              </span>
            </h2>
            <p className="text-xs text-[#64748B]">
              Saved locally in IndexedDB only — never uploaded to remote servers.
            </p>
          </div>
        </div>

        {contacts.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {contacts.map((c) => (
              <div
                key={c.id}
                data-testid={`trusted-contact-${c.id}`}
                className={`rounded-xl border p-3.5 flex items-center justify-between gap-2 ${
                  c.is_primary ? 'bg-amber-50/50 border-amber-300' : 'bg-[#F7F8FA] border-slate-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold text-sm text-[#17212B] truncate">{c.name}</span>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[#64748B]">
                      {c.relationship}
                    </span>
                    {c.is_primary && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#D97706] text-white">
                        <Star className="w-2.5 h-2.5 fill-current" /> Primary
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-medium text-[#64748B] tabular-nums mt-0.5">{c.phone}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}
                    className="rounded-lg bg-[#142A43] text-white px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <PhoneCall className="w-3 h-3" /> Call
                  </a>
                  {!c.is_primary && (
                    <button
                      type="button"
                      onClick={async () => {
                        await setPrimaryTrustedContact(c.id);
                        await onRefreshContactsAndOutbox();
                      }}
                      className="rounded-lg bg-white border border-slate-200 text-[#17212B] px-2 py-1.5 text-xs font-medium"
                    >
                      Primary
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteTrustedContact(c.id);
                      await onRefreshContactsAndOutbox();
                    }}
                    aria-label={`Remove ${c.name}`}
                    className="rounded-lg bg-white border border-slate-200 text-[#DC4545] p-1.5 hover:bg-red-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {contacts.length < MAX_TRUSTED_CONTACTS ? (
          <form onSubmit={handleAddContact} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Contact Name"
              data-testid="hc-contact-name"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="Phone Number"
              data-testid="hc-contact-phone"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <select
              value={relInput}
              onChange={(e) => setRelInput(e.target.value)}
              data-testid="hc-contact-rel"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
            >
              {['Mother', 'Father', 'Spouse', 'Sibling', 'Friend', 'Guardian', 'Family'].map(
                (r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                )
              )}
            </select>
            <button
              type="submit"
              data-testid="hc-add-contact-btn"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#16845B] hover:bg-[#126b4a] text-white font-semibold px-3 py-2 text-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Save Contact</span>
            </button>
            <label className="sm:col-span-4 inline-flex items-center gap-2 text-xs font-medium text-[#64748B]">
              <input
                type="checkbox"
                checked={isPrimaryInput}
                onChange={(e) => setIsPrimaryInput(e.target.checked)}
                className="rounded"
              />
              <span>Set as Primary Emergency Contact</span>
            </label>
          </form>
        ) : (
          <p className="text-xs text-[#64748B]">
            Maximum 5 trusted contacts saved. Remove a contact to add another.
          </p>
        )}

        {contactError && <p className="text-xs font-medium text-[#DC4545]">{contactError}</p>}
      </section>

      {/* Outbox & Prepared Messages */}
      <section
        id="home-connect-outbox"
        className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-[0_1px_3px_rgba(23,33,43,0.05)] space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[#17212B]">
            Message Outbox ({outbox.length})
          </h2>
          {waitingMessages.length > 0 && (
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-[#64748B] border border-slate-200">
              {waitingMessages.length} Waiting for Network
            </span>
          )}
        </div>

        {outbox.length === 0 ? (
          <p className="text-xs text-[#64748B]">
            Prepared offline messages are saved here with timestamps until network connectivity returns.
          </p>
        ) : (
          <div className="space-y-2.5">
            {outbox.map((msg) => (
              <article
                key={msg.id}
                data-testid={`outbox-msg-${msg.id}`}
                className={`rounded-xl border p-3.5 space-y-2 ${
                  msg.status === 'waiting_for_network'
                    ? 'bg-[#F7F8FA] border-slate-300'
                    : msg.status === 'opened_external_app'
                      ? 'bg-amber-50/50 border-amber-200'
                      : 'bg-emerald-50/50 border-emerald-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#17212B] capitalize">
                    {msg.message_type.replace(/_/g, ' ')} → {msg.recipient_name}
                  </span>
                  <span
                    className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                      msg.status === 'waiting_for_network'
                        ? 'bg-slate-200 text-[#17212B]'
                        : msg.status === 'opened_external_app'
                          ? 'bg-[#D97706] text-white'
                          : 'bg-[#16845B] text-white'
                    }`}
                  >
                    {msg.status === 'waiting_for_network'
                      ? 'MESSAGE NOT SENT — WAITING FOR NETWORK'
                      : msg.status === 'opened_external_app'
                        ? 'PENDING CONFIRMATION'
                        : 'CONFIRMED SENT'}
                  </span>
                </div>

                <p className="text-xs text-[#17212B] whitespace-pre-line font-mono bg-white rounded-lg p-2.5 border border-slate-200">
                  {msg.body}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                  <span className="tabular-nums">
                    Prepared: {new Date(msg.created_at).toLocaleString()}
                  </span>

                  <div className="flex flex-wrap gap-1.5">
                    {!isEffectiveOffline && msg.status !== 'user_confirmed_sent' && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenChannel(
                              'sms',
                              msg.body,
                              msg.recipient_phone,
                              msg.recipient_name,
                              msg.message_type,
                              msg.id
                            )
                          }
                          className="rounded-lg bg-[#142A43] text-white px-2.5 py-1 font-semibold"
                        >
                          Send SMS
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenChannel(
                              'whatsapp',
                              msg.body,
                              msg.recipient_phone,
                              msg.recipient_name,
                              msg.message_type,
                              msg.id
                            )
                          }
                          className="rounded-lg bg-[#16845B] text-white px-2.5 py-1 font-semibold"
                        >
                          WhatsApp
                        </button>
                      </>
                    )}

                    {msg.status !== 'user_confirmed_sent' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await updateOutboxMessageStatus(msg.id, 'user_confirmed_sent');
                          await onRefreshContactsAndOutbox();
                        }}
                        data-testid={`confirm-sent-${msg.id}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[#16845B] px-2.5 py-1 font-semibold"
                      >
                        <Check className="w-3 h-3" />
                        <span>Confirm Sent</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={async () => {
                        await deleteOutboxMessage(msg.id);
                        await onRefreshContactsAndOutbox();
                      }}
                      className="rounded-lg bg-white border border-slate-200 text-[#64748B] px-2 py-1"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Privacy-Configurable Emergency QR */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-[0_1px_3px_rgba(23,33,43,0.05)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#17212B] flex items-center gap-2">
              <QrCode className="w-4 h-4 text-[#D97706]" />
              <span>Offline Home Connect QR Card</span>
            </h2>
            <p className="text-xs text-[#64748B]">
              Scannable offline by nearby helpers. Choose which fields to share.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#64748B]">
            <EyeOff className="w-3.5 h-3.5" /> Local Privacy Controls
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
          <div className="space-y-2 text-xs">
            <label className="flex items-center gap-2 font-medium text-[#17212B] bg-[#F7F8FA] p-2.5 rounded-xl border border-slate-200">
              <input
                type="checkbox"
                checked={qrPrivacy.include_coordinates}
                onChange={(e) =>
                  setQrPrivacy((p) => ({ ...p, include_coordinates: e.target.checked }))
                }
                data-testid="qr-privacy-coords"
              />
              <span>Include Current Coordinates &amp; Landmark</span>
            </label>
            <label className="flex items-center gap-2 font-medium text-[#17212B] bg-[#F7F8FA] p-2.5 rounded-xl border border-slate-200">
              <input
                type="checkbox"
                checked={qrPrivacy.include_destination}
                onChange={(e) =>
                  setQrPrivacy((p) => ({ ...p, include_destination: e.target.checked }))
                }
              />
              <span>Include Destination ({sosProfile.destination || 'Not set'})</span>
            </label>
            <label className="flex items-center gap-2 font-medium text-[#17212B] bg-[#F7F8FA] p-2.5 rounded-xl border border-slate-200">
              <input
                type="checkbox"
                checked={qrPrivacy.include_medical_note}
                onChange={(e) =>
                  setQrPrivacy((p) => ({ ...p, include_medical_note: e.target.checked }))
                }
              />
              <span>Include Medical Note</span>
            </label>

            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              data-testid="hc-show-qr-btn"
              className="w-full rounded-xl bg-[#142A43] hover:bg-[#1e3a5f] text-white font-semibold py-2.5 text-sm transition-colors"
            >
              Show QR to Helper (Fullscreen)
            </button>
          </div>

          <div className="flex flex-col items-center justify-center bg-[#F7F8FA] rounded-xl border border-slate-200 p-4 gap-2">
            <div data-testid="hc-qr-svg" className="bg-white p-3 rounded-xl border border-slate-200">
              <QRCodeSVG value={qrPayload} size={160} level="M" />
            </div>
            <p className="text-[11px] font-medium text-[#64748B] text-center">
              {primaryContact
                ? `Primary: ${primaryContact.name} (${primaryContact.phone})`
                : 'Add a trusted contact above to include in QR'}
            </p>
          </div>
        </div>
      </section>

      {/* Honest Disclaimer Footer Note */}
      <p className="text-xs text-[#64748B] bg-white border border-slate-200 rounded-xl p-3">
        Live location tracking requires active connectivity. Official Jammu &amp; Kashmir 112 ERSS requires compatible carrier/cellular tower access. ZeroBar stores contacts strictly locally on this device.
      </p>

      {/* Modals */}
      {confirmCallHomeModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-5 space-y-4 text-center shadow-xl">
            <h3 className="text-base font-bold text-[#17212B]">Call Primary Contact</h3>
            <p className="text-sm text-[#64748B]">
              Dial{' '}
              <strong className="text-[#17212B]">
                {primaryContact?.name || 'Emergency Contact'}
              </strong>{' '}
              ({primaryContact?.phone || sosProfile.emergency_phone})?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmCallHomeModal(false)}
                className="flex-1 rounded-xl border border-slate-200 py-2 text-sm font-semibold text-[#17212B]"
              >
                Cancel
              </button>
              <a
                href={`tel:${(primaryContact?.phone || sosProfile.emergency_phone || '').replace(/[^\d+]/g, '')}`}
                onClick={() => setConfirmCallHomeModal(false)}
                className="flex-1 rounded-xl bg-[#142A43] text-white py-2 text-sm font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <PhoneCall className="w-4 h-4" />
                <span>Call Now</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {confirm112Modal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-red-200 max-w-sm w-full p-5 space-y-4 text-center shadow-xl">
            <AlertTriangle className="w-9 h-9 text-[#DC4545] mx-auto" />
            <h3 className="text-base font-bold text-[#17212B]">Official J&amp;K ERSS 112</h3>
            <p className="text-xs text-[#64748B]">
              An &ldquo;I Need Help&rdquo; message has been prepared. ZeroBar cannot transmit alerts without cellular or internet coverage and does not replace official 112 emergency infrastructure.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirm112Modal(false)}
                className="flex-1 rounded-xl border border-slate-200 py-2 text-sm font-semibold"
              >
                Close
              </button>
              <a
                href="tel:112"
                onClick={() => setConfirm112Modal(false)}
                className="flex-1 rounded-xl bg-[#DC4545] text-white py-2 text-sm font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <PhoneCall className="w-4 h-4" />
                <span>Dial 112</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {showQrModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-[#142A43] text-white p-5 flex flex-col justify-between overflow-y-auto">
          <div className="flex items-center justify-between max-w-md w-full mx-auto">
            <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-amber-300">
              HOME CONNECT OFFLINE QR
            </span>
            <button
              type="button"
              onClick={() => setShowQrModal(false)}
              className="rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2 text-sm font-semibold"
            >
              Close
            </button>
          </div>
          <div className="my-auto py-4 flex flex-col items-center text-center gap-4 max-w-md w-full mx-auto">
            <p className="text-lg font-bold text-white">
              Please scan this QR to help contact my family
            </p>
            <div className="bg-white p-4 rounded-2xl">
              <QRCodeSVG value={qrPayload} size={220} level="M" />
            </div>
            <div className="w-full rounded-xl bg-white/10 border border-white/15 p-3 text-left text-xs font-mono whitespace-pre-line text-slate-200">
              {qrPayload}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
