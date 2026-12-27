import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  EyeOff,
  HeartHandshake,
  LocateFixed,
  MapPin,
  MessageSquare,
  PhoneCall,
  Plus,
  QrCode,
  Send,
  Share2,
  ShieldAlert,
  Star,
  Trash2,
  UserPlus,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useMemo, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import {
  MAX_TRUSTED_CONTACTS,
  buildHomeConnectQrPayload,
  buildSafetyMessageText,
  buildSmsHref,
  buildWhatsAppHref,
  deleteOutboxMessage,
  deleteTrustedContact,
  findNearestLandmarkName,
  saveMessageToOutbox,
  saveTrustedContact,
  setPrimaryTrustedContact,
  updateOutboxMessageStatus,
} from '../services/homeConnectService';
import type {
  GnssFix,
  HomeConnectMessage,
  LanguageCode,
  PoiRecord,
  QrPrivacySettings,
  SafetyMessageType,
  SosProfile,
  StreetRecord,
  TrustedContact,
} from '../types';

interface HomeConnectPageProps {
  contacts: TrustedContact[];
  outbox: HomeConnectMessage[];
  sosProfile: SosProfile;
  pois: PoiRecord[];
  streets: StreetRecord[];
  gnssFix: GnssFix | null;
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
  gnssFix,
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

  const nearestLandmark = useMemo(
    () => findNearestLandmarkName(gnssFix, pois, streets),
    [gnssFix, pois, streets]
  );

  const waitingMessages = useMemo(
    () => outbox.filter((m) => m.status === 'waiting_for_network'),
    [outbox]
  );
  const unconfirmedOpened = useMemo(
    () => outbox.filter((m) => m.status === 'opened_external_app'),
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
        'Message prepared. Choose SMS, WhatsApp, or Native Share below and confirm after sending.'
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
        // User cancelled native share sheet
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
      'External app opened. Please tap "Confirm Sent" once you complete sending the message.'
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#0F172A] flex items-center gap-2">
            <HeartHandshake className="w-6 h-6 text-[#D97706]" />
            <span>
              {language === 'en' ? 'Home Connect & Traveler Safety' : 'होम कनेक्ट और यात्री सुरक्षा'}
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 font-medium">
            Family check-ins, location sharing, offline message preparation &amp; privacy QR. Contacts stay 100% local.
          </p>
        </div>
        <SpeakButton
          id="hc-intro"
          text="यहाँ से आप अपने परिवार को कॉल कर सकते हैं, लोकेशन भेज सकते हैं, आई एम सेफ संदेश तैयार कर सकते हैं या 112 मदद ले सकते हैं।"
          uiLang={language}
          easyMode={easyMode}
        />
      </div>

      {/* Safety Telemetry Strip: GNSS, Last Update, Connectivity, Message Delivery State */}
      <section
        data-testid="safety-telemetry-card"
        className="rounded-3xl bg-[#0F172A] text-white border-2 border-[#D97706] p-4 shadow-md space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-2xl bg-slate-800/90 border border-slate-700 p-3 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-black uppercase text-amber-300">Current GNSS Location</span>
              <button
                type="button"
                onClick={onRequestGnss}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-700 hover:bg-slate-600 px-2 py-0.5 text-[11px] font-bold"
              >
                <LocateFixed className="w-3 h-3" />
                <span>Refresh</span>
              </button>
            </div>
            {gnssFix ? (
              <>
                <p className="font-black text-sm text-white">
                  {gnssFix.lat.toFixed(5)}, {gnssFix.lng.toFixed(5)} (±{gnssFix.accuracy}m)
                </p>
                <p className="text-slate-300">Nearest: {nearestLandmark}</p>
                <p className="text-[11px] text-slate-400">
                  Last update: {new Date(gnssFix.timestamp).toLocaleTimeString()}
                </p>
              </>
            ) : (
              <p className="text-amber-200 font-bold">
                GPS LOCATION UNAVAILABLE — Tap Refresh outdoors for GNSS fix.
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-slate-800/90 border border-slate-700 p-3 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-black uppercase text-amber-300">Connectivity &amp; Delivery</span>
              {isEffectiveOffline ? (
                <span className="inline-flex items-center gap-1 text-red-300 font-black">
                  <WifiOff className="w-3.5 h-3.5" /> OFFLINE
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-400 font-black">
                  <Wifi className="w-3.5 h-3.5" /> ONLINE
                </span>
              )}
            </div>

            {waitingMessages.length > 0 ? (
              <p
                data-testid="delivery-state-badge"
                className="rounded-xl bg-red-950/90 border border-red-500 px-2.5 py-1.5 text-xs font-black text-red-200"
              >
                MESSAGE NOT SENT — WAITING FOR NETWORK ({waitingMessages.length} queued)
              </p>
            ) : unconfirmedOpened.length > 0 ? (
              <p
                data-testid="delivery-state-badge"
                className="rounded-xl bg-amber-950/80 border border-amber-500 px-2.5 py-1.5 text-xs font-black text-amber-200"
              >
                {unconfirmedOpened.length} message(s) opened externally — awaiting your confirmation
              </p>
            ) : (
              <p
                data-testid="delivery-state-badge"
                className="rounded-xl bg-emerald-950/70 border border-emerald-600 px-2.5 py-1.5 text-xs font-bold text-emerald-200"
              >
                {isEffectiveOffline
                  ? 'Offline Ready: Messages prepared now will queue safely until network returns.'
                  : 'Ready to send via SMS, WhatsApp, or Native Share.'}
              </p>
            )}
          </div>
        </div>

        {/* Auto-Offer Send Banner when Connectivity Returns with Queued Messages */}
        {!isEffectiveOffline && waitingMessages.length > 0 && (
          <div
            data-testid="network-returned-send-prompt"
            className="rounded-2xl bg-[#059669] border-2 border-emerald-200 p-3 flex flex-wrap items-center justify-between gap-2"
          >
            <span className="text-xs sm:text-sm font-black text-white">
              📶 Connectivity detected! {waitingMessages.length} prepared message(s) waiting in your outbox to send now.
            </span>
            <a
              href="#home-connect-outbox"
              className="rounded-xl bg-white text-[#059669] px-3 py-1.5 text-xs font-black"
            >
              Review &amp; Send
            </a>
          </div>
        )}
      </section>

      {actionNotice && (
        <div
          data-testid="hc-action-notice"
          className="rounded-2xl bg-amber-50 border-2 border-[#D97706] px-4 py-2.5 text-xs sm:text-sm font-black text-[#0F172A] flex items-center justify-between gap-2"
        >
          <span>{actionNotice}</span>
          <button type="button" onClick={() => setActionNotice(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* FOUR HUGE SAFETY DASHBOARD BUTTONS */}
      <section aria-label="Safety Dashboard Primary Actions" className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {/* 1. CALL HOME */}
        <button
          type="button"
          onClick={() => {
            if (!primaryContact && !sosProfile.emergency_phone) {
              setActionNotice('Please add a Trusted Contact below first to enable Call Home.');
              return;
            }
            setConfirmCallHomeModal(true);
          }}
          data-testid="hc-btn-call-home"
          className={`rounded-3xl bg-[#0F172A] hover:bg-slate-800 text-white border-b-[6px] border-slate-950 p-5 text-left flex items-center justify-between gap-3 shadow-md active:scale-95 ${
            easyMode ? 'min-h-[104px]' : 'min-h-[88px]'
          }`}
        >
          <div>
            <span className="text-[11px] font-black uppercase text-amber-300 tracking-wider">
              {primaryContact
                ? `${primaryContact.name} (${primaryContact.relationship})`
                : 'Add Contact Below'}
            </span>
            <h2 className="text-xl sm:text-2xl font-black mt-0.5">CALL HOME</h2>
            <p className="text-xs text-slate-300 font-semibold">
              {primaryContact?.phone || sosProfile.emergency_phone || 'No primary number set'}
            </p>
          </div>
          <span className="w-14 h-14 rounded-2xl bg-[#D97706] text-[#0F172A] flex items-center justify-center shrink-0">
            <PhoneCall className="w-7 h-7" />
          </span>
        </button>

        {/* 2. SHARE MY LOCATION */}
        <button
          type="button"
          onClick={() => handlePrepareSafetyAction('share_location')}
          data-testid="hc-btn-share-location"
          className={`rounded-3xl bg-sky-700 hover:bg-sky-800 text-white border-b-[6px] border-sky-950 p-5 text-left flex items-center justify-between gap-3 shadow-md active:scale-95 ${
            easyMode ? 'min-h-[104px]' : 'min-h-[88px]'
          }`}
        >
          <div>
            <span className="text-[11px] font-black uppercase text-sky-200 tracking-wider">
              One-Time Position + OSM Link
            </span>
            <h2 className="text-xl sm:text-2xl font-black mt-0.5">SHARE MY LOCATION</h2>
            <p className="text-xs text-sky-100 font-semibold">
              SMS, WhatsApp, Native Share or Queue Offline
            </p>
          </div>
          <span className="w-14 h-14 rounded-2xl bg-white text-sky-800 flex items-center justify-center shrink-0">
            <MapPin className="w-7 h-7" />
          </span>
        </button>

        {/* 3. I'M SAFE */}
        <button
          type="button"
          onClick={() => handlePrepareSafetyAction('im_safe')}
          data-testid="hc-btn-im-safe"
          className={`rounded-3xl bg-[#059669] hover:bg-emerald-700 text-white border-b-[6px] border-emerald-950 p-5 text-left flex items-center justify-between gap-3 shadow-md active:scale-95 ${
            easyMode ? 'min-h-[104px]' : 'min-h-[88px]'
          }`}
        >
          <div>
            <span className="text-[11px] font-black uppercase text-emerald-100 tracking-wider">
              Family Check-In
            </span>
            <h2 className="text-xl sm:text-2xl font-black mt-0.5">I&apos;M SAFE</h2>
            <p className="text-xs text-emerald-100 font-semibold">
              Prepare &amp; send safe arrival check-in
            </p>
          </div>
          <span className="w-14 h-14 rounded-2xl bg-white text-[#059669] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-7 h-7" />
          </span>
        </button>

        {/* 4. EMERGENCY SOS */}
        <button
          type="button"
          onClick={async () => {
            await handlePrepareSafetyAction('need_help');
            setConfirm112Modal(true);
          }}
          data-testid="hc-btn-emergency-sos"
          className={`rounded-3xl bg-[#DC2626] hover:bg-red-700 text-white border-b-[6px] border-red-950 p-5 text-left flex items-center justify-between gap-3 shadow-md active:scale-95 ${
            easyMode ? 'min-h-[104px]' : 'min-h-[88px]'
          }`}
        >
          <div>
            <span className="text-[11px] font-black uppercase text-red-100 tracking-wider">
              112 ERSS + I Need Help Prep
            </span>
            <h2 className="text-xl sm:text-2xl font-black mt-0.5">EMERGENCY SOS</h2>
            <p className="text-xs text-red-100 font-semibold">
              Call 112 ERSS &amp; prepare Help message
            </p>
          </div>
          <span className="w-14 h-14 rounded-2xl bg-white text-[#DC2626] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-7 h-7" />
          </span>
        </button>
      </section>

      {/* Honest Live-Tracking & 112 ERSS Notice */}
      <div className="rounded-2xl bg-slate-100 border border-slate-300 p-3 text-xs text-slate-700 space-y-1">
        <p>
          <strong>Location Sharing Notice:</strong> Live continuous tracking requires an active internet connection. Location sharing sends a one-time GNSS snapshot with an OpenStreetMap link.
        </p>
        <p>
          <strong>J&amp;K Official 112 ERSS:</strong> Emergency Response Support System (112) handles Police, Fire &amp; Medical emergencies in Jammu &amp; Kashmir (112.gov.in). ZeroBar J&amp;K cannot transmit an SOS without an active communication channel and does not replace official 112 infrastructure.
        </p>
      </div>

      {/* Prepared Message Composer / Share Panel */}
      {activeComposer && (
        <section
          data-testid="message-composer-card"
          className="rounded-3xl bg-white border-2 border-[#0F172A] p-4 shadow-lg space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900">
                {activeComposer.type === 'im_safe'
                  ? "I'M SAFE CHECK-IN"
                  : activeComposer.type === 'need_help'
                    ? 'I NEED HELP ALERT'
                    : 'SHARE MY LOCATION'}
              </span>
              <h3 className="text-base font-black text-[#0F172A] mt-1">
                {isEffectiveOffline
                  ? 'MESSAGE NOT SENT — WAITING FOR NETWORK'
                  : 'Ready to Open Native App & Send'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setActiveComposer(null)}
              className="rounded-xl bg-slate-100 p-1.5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <textarea
            readOnly
            rows={6}
            value={activeComposer.body}
            className="w-full rounded-2xl bg-[#FAF9F6] border border-slate-300 p-3 text-xs font-mono text-[#0F172A]"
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
              className="inline-flex items-center gap-1.5 rounded-2xl bg-[#0F172A] text-white px-4 py-2 text-xs font-black disabled:opacity-40"
            >
              <MessageSquare className="w-4 h-4" />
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
              className="inline-flex items-center gap-1.5 rounded-2xl bg-[#059669] text-white px-4 py-2 text-xs font-black disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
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
              className="inline-flex items-center gap-1.5 rounded-2xl bg-sky-700 text-white px-4 py-2 text-xs font-black disabled:opacity-40"
            >
              <Share2 className="w-4 h-4" />
              <span>Native Share</span>
            </button>

            <button
              type="button"
              onClick={() =>
                handleOpenChannel(
                  'copy',
                  activeComposer.body,
                  '',
                  '',
                  activeComposer.type
                )
              }
              className="inline-flex items-center gap-1.5 rounded-2xl bg-slate-200 text-[#0F172A] px-3.5 py-2 text-xs font-black"
            >
              <Copy className="w-4 h-4" />
              <span>Copy</span>
            </button>
          </div>
        </section>
      )}

      {/* Offline Message Outbox */}
      <section
        id="home-connect-outbox"
        className="rounded-3xl bg-white border-2 border-slate-300 p-4 shadow-sm space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-black text-[#0F172A]">
            📤 Prepared &amp; Outbox Messages ({outbox.length})
          </h2>
          {waitingMessages.length > 0 && (
            <span className="text-[11px] font-black px-2.5 py-1 rounded-full bg-red-100 text-[#DC2626] border border-red-300">
              {waitingMessages.length} Waiting for Network
            </span>
          )}
        </div>

        {outbox.length === 0 ? (
          <p className="text-xs text-slate-600 font-medium">
            No prepared messages yet. When offline, tapping &quot;I&apos;m Safe&quot;, &quot;Share My Location&quot;, or &quot;Emergency SOS&quot; stores unsent messages here with timestamps.
          </p>
        ) : (
          <div className="space-y-2.5">
            {outbox.map((msg) => (
              <article
                key={msg.id}
                data-testid={`outbox-msg-${msg.id}`}
                className={`rounded-2xl border-2 p-3 space-y-2 ${
                  msg.status === 'waiting_for_network'
                    ? 'bg-red-50/70 border-red-300'
                    : msg.status === 'opened_external_app'
                      ? 'bg-amber-50 border-amber-300'
                      : 'bg-emerald-50 border-emerald-400'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase text-[#0F172A]">
                    {msg.message_type.replace(/_/g, ' ')} → {msg.recipient_name}{' '}
                    {msg.recipient_phone ? `(${msg.recipient_phone})` : ''}
                  </span>
                  <span
                    className={`text-[11px] font-black px-2.5 py-0.5 rounded-full ${
                      msg.status === 'waiting_for_network'
                        ? 'bg-[#DC2626] text-white'
                        : msg.status === 'opened_external_app'
                          ? 'bg-[#D97706] text-white'
                          : 'bg-[#059669] text-white'
                    }`}
                  >
                    {msg.status === 'waiting_for_network'
                      ? 'MESSAGE NOT SENT — WAITING FOR NETWORK'
                      : msg.status === 'opened_external_app'
                        ? 'OPENED APP — CONFIRM SENT'
                        : 'CONFIRMED SENT BY USER'}
                  </span>
                </div>

                <p className="text-xs text-slate-700 whitespace-pre-line font-mono bg-white/80 rounded-xl p-2 border border-slate-200">
                  {msg.body}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span>Prepared: {new Date(msg.created_at).toLocaleString()}</span>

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
                          className="rounded-xl bg-[#0F172A] text-white px-2.5 py-1 font-black"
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
                          className="rounded-xl bg-[#059669] text-white px-2.5 py-1 font-black"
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
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-100 border border-emerald-500 text-emerald-950 px-2.5 py-1 font-black"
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
                      className="rounded-xl bg-white border border-slate-300 text-slate-600 px-2 py-1 font-bold"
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

      {/* Trusted Contacts (Up to 5, Stored Locally in IndexedDB) */}
      <section className="rounded-3xl bg-white border-2 border-slate-300 p-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-black text-[#0F172A] flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-[#D97706]" />
              <span>
                Trusted Contacts ({contacts.length} / {MAX_TRUSTED_CONTACTS})
              </span>
            </h2>
            <p className="text-xs text-slate-600 font-medium">
              Stored locally in IndexedDB only — never uploaded to any server.
            </p>
          </div>
        </div>

        {/* Contact List */}
        {contacts.length > 0 && (
          <div className="space-y-2.5">
            {contacts.map((c) => (
              <div
                key={c.id}
                data-testid={`trusted-contact-${c.id}`}
                className={`rounded-2xl border-2 p-3 flex flex-wrap items-center justify-between gap-2 ${
                  c.is_primary ? 'bg-amber-50 border-[#D97706]' : 'bg-[#FAF9F6] border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-black text-sm text-[#0F172A]">{c.name}</span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-300 text-slate-700">
                      {c.relationship}
                    </span>
                    {c.is_primary && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-[#D97706] text-white">
                        <Star className="w-3 h-3 fill-current" /> Primary
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-extrabold text-slate-700 mt-0.5">{c.phone}</p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <a
                    href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}
                    className="rounded-xl bg-[#0F172A] text-white px-2.5 py-1.5 text-xs font-black inline-flex items-center gap-1"
                  >
                    <PhoneCall className="w-3.5 h-3.5" /> Call
                  </a>
                  {!c.is_primary && (
                    <button
                      type="button"
                      onClick={async () => {
                        await setPrimaryTrustedContact(c.id);
                        await onRefreshContactsAndOutbox();
                      }}
                      className="rounded-xl bg-white border border-amber-400 text-amber-900 px-2.5 py-1.5 text-xs font-black"
                    >
                      Set Primary
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteTrustedContact(c.id);
                      await onRefreshContactsAndOutbox();
                    }}
                    aria-label={`Remove ${c.name}`}
                    className="rounded-xl bg-red-50 border border-red-200 text-[#DC2626] p-1.5"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Add Contact Form */}
        {contacts.length < MAX_TRUSTED_CONTACTS ? (
          <form onSubmit={handleAddContact} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Contact Name"
              data-testid="hc-contact-name"
              className="rounded-xl border-2 border-slate-300 px-3 py-2 text-sm font-bold"
            />
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="Phone Number"
              data-testid="hc-contact-phone"
              className="rounded-xl border-2 border-slate-300 px-3 py-2 text-sm font-bold"
            />
            <select
              value={relInput}
              onChange={(e) => setRelInput(e.target.value)}
              data-testid="hc-contact-rel"
              className="rounded-xl border-2 border-slate-300 px-3 py-2 text-sm font-bold bg-white"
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
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#059669] text-white font-black px-3 py-2 text-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Save Contact</span>
            </button>
            <label className="sm:col-span-4 inline-flex items-center gap-2 text-xs font-bold text-slate-700">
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
          <p className="text-xs font-bold text-amber-800 bg-amber-50 rounded-xl px-3 py-2 border border-amber-200">
            Maximum 5 trusted contacts saved. Remove a contact to add a new one.
          </p>
        )}

        {contactError && <p className="text-xs font-bold text-[#DC2626]">{contactError}</p>}
      </section>

      {/* Privacy-Configurable Emergency QR */}
      <section className="rounded-3xl bg-white border-2 border-[#0F172A] p-4 shadow-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-black text-[#0F172A] flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#D97706]" />
              <span>Offline Home Connect Emergency QR</span>
            </h2>
            <p className="text-xs text-slate-600 font-medium">
              Scannable offline by any helper. Toggle sensitive fields before displaying.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-black px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
            <EyeOff className="w-3.5 h-3.5" /> Privacy Controls
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
          <div className="space-y-2.5 text-xs">
            <label className="flex items-center gap-2 font-bold text-slate-800 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <input
                type="checkbox"
                checked={qrPrivacy.include_coordinates}
                onChange={(e) =>
                  setQrPrivacy((p) => ({ ...p, include_coordinates: e.target.checked }))
                }
                data-testid="qr-privacy-coords"
              />
              <span>Include Current Coordinates &amp; Nearest Landmark</span>
            </label>
            <label className="flex items-center gap-2 font-bold text-slate-800 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <input
                type="checkbox"
                checked={qrPrivacy.include_destination}
                onChange={(e) =>
                  setQrPrivacy((p) => ({ ...p, include_destination: e.target.checked }))
                }
              />
              <span>Include Destination ({sosProfile.destination || 'Not set'})</span>
            </label>
            <label className="flex items-center gap-2 font-bold text-slate-800 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <input
                type="checkbox"
                checked={qrPrivacy.include_medical_note}
                onChange={(e) =>
                  setQrPrivacy((p) => ({ ...p, include_medical_note: e.target.checked }))
                }
              />
              <span>Include Sensitive Medical Note</span>
            </label>

            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              data-testid="hc-show-qr-btn"
              className="w-full rounded-2xl bg-[#0F172A] text-amber-300 font-black py-3 text-sm"
            >
              📱 Show QR to Nearby Helper (Offline)
            </button>
          </div>

          <div className="flex flex-col items-center justify-center bg-[#FAF9F6] rounded-2xl border-2 border-slate-300 p-4 gap-2">
            <div data-testid="hc-qr-svg" className="bg-white p-3 rounded-2xl border-2 border-[#0F172A]">
              <QRCodeSVG value={qrPayload} size={172} level="M" />
            </div>
            <p className="text-[11px] font-bold text-slate-600 text-center">
              {primaryContact
                ? `Primary: ${primaryContact.name} (${primaryContact.phone})`
                : 'Add a trusted contact above to include in QR'}
            </p>
          </div>
        </div>
      </section>

      {/* Call Home Confirmation Modal */}
      {confirmCallHomeModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border-2 border-[#0F172A] max-w-sm w-full p-5 space-y-4 text-center">
            <h3 className="text-lg font-black text-[#0F172A]">Call Primary Trusted Contact</h3>
            <p className="text-sm font-bold text-slate-700">
              Open phone dialer to call{' '}
              <span className="text-[#D97706] font-black">
                {primaryContact?.name || 'Emergency Contact'}
              </span>{' '}
              at <span className="font-black">{primaryContact?.phone || sosProfile.emergency_phone}</span>?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmCallHomeModal(false)}
                className="flex-1 rounded-2xl border-2 border-slate-300 py-2.5 text-sm font-black"
              >
                Cancel
              </button>
              <a
                href={`tel:${(primaryContact?.phone || sosProfile.emergency_phone || '').replace(/[^\d+]/g, '')}`}
                onClick={() => setConfirmCallHomeModal(false)}
                className="flex-1 rounded-2xl bg-[#0F172A] text-amber-300 py-2.5 text-sm font-black inline-flex items-center justify-center gap-1.5"
              >
                <PhoneCall className="w-4 h-4" />
                <span>Call Now</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* 112 ERSS Confirmation Modal */}
      {confirm112Modal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border-2 border-[#DC2626] max-w-sm w-full p-5 space-y-4 text-center">
            <AlertTriangle className="w-10 h-10 text-[#DC2626] mx-auto" />
            <h3 className="text-lg font-black text-[#0F172A]">Official J&amp;K ERSS 112</h3>
            <p className="text-xs font-bold text-slate-700">
              An &quot;I Need Help&quot; message has been prepared. ZeroBar cannot transmit SOS alerts without a cellular/internet channel and does not replace official 112 ERSS infrastructure.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirm112Modal(false)}
                className="flex-1 rounded-2xl border-2 border-slate-300 py-2.5 text-sm font-black"
              >
                Close
              </button>
              <a
                href="tel:112"
                onClick={() => setConfirm112Modal(false)}
                className="flex-1 rounded-2xl bg-[#DC2626] text-white py-2.5 text-sm font-black inline-flex items-center justify-center gap-1.5"
              >
                <PhoneCall className="w-4 h-4" />
                <span>Dial 112</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Helper QR Modal */}
      {showQrModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-[#0F172A] text-white p-5 flex flex-col justify-between overflow-y-auto">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-[#D97706] text-[#0F172A] px-3 py-1 text-xs font-black">
              HOME CONNECT OFFLINE QR
            </span>
            <button
              type="button"
              onClick={() => setShowQrModal(false)}
              className="rounded-2xl bg-slate-800 px-4 py-2 text-sm font-black"
            >
              Close
            </button>
          </div>
          <div className="my-auto py-4 flex flex-col items-center text-center gap-4 max-w-md mx-auto">
            <p className="text-xl font-black text-amber-300">
              Please scan this QR to help contact my family 🙏
            </p>
            <div className="bg-white p-4 rounded-3xl border-4 border-amber-400">
              <QRCodeSVG value={qrPayload} size={230} level="M" />
            </div>
            <div className="w-full rounded-2xl bg-slate-800 border border-slate-700 p-3 text-left text-xs font-mono whitespace-pre-line text-slate-200">
              {qrPayload}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
