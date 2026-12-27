import {
  Ambulance,
  Check,
  HeartHandshake,
  Hospital,
  PhoneCall,
  QrCode,
  Shield,
  ShieldAlert,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import type { Helpline, LanguageCode, SosProfile, TabId } from '../types';
import { speakText, stopSpeaking } from '../utils/tts';

interface SosPageProps {
  helplines: Helpline[];
  sosProfile: SosProfile;
  saveGpsHistory: boolean;
  language: LanguageCode;
  easyMode: boolean;
  onSaveSosProfile: (profile: SosProfile) => Promise<void>;
  onDeleteSosProfile: () => Promise<void>;
  onToggleSaveGpsHistory: () => Promise<void>;
  onOpenHomeConnect: () => void;
  onNavigate?: (tab: TabId) => void;
}

function getHelplineDescription(hl: Helpline, lang: LanguageCode): string {
  if (lang !== 'en') return hl.description_hi;
  switch (hl.category) {
    case 'emergency':
      return `Police, Fire & Medical emergency dispatch (${hl.source}). Availability depends on carrier/signal.`;
    case 'medical':
      return `24x7 medical ambulance helpline (${hl.source}).`;
    case 'police':
      return `Police & public safety helpline (${hl.source}).`;
    case 'railway':
      return `Indian Railways train & passenger enquiry (${hl.source}).`;
    case 'pilgrim':
      return `Katra / Vaishno Devi pilgrimage support (${hl.source}). Verify locally.`;
    case 'traffic':
      return `J&K Traffic Control & highway status (${hl.source}).`;
    default:
      return `${hl.source} public helpline.`;
  }
}

export function SosPage({
  helplines,
  sosProfile,
  saveGpsHistory,
  language,
  easyMode,
  onSaveSosProfile,
  onDeleteSosProfile,
  onToggleSaveGpsHistory,
  onOpenHomeConnect,
  onNavigate,
}: SosPageProps) {
  const [form, setForm] = useState<SosProfile>(sosProfile);
  const [savedToast, setSavedToast] = useState(false);
  const [fullscreenQr, setFullscreenQr] = useState(false);
  const [confirmDial, setConfirmDial] = useState<Helpline | null>(null);

  useEffect(() => {
    setForm(sosProfile);
  }, [sosProfile]);

  useEffect(() => {
    if (!fullscreenQr) return;
    speakText(
      'sos-qr-plea',
      'मेरा सिम नहीं चल रहा है। कृपया यह क्यूआर कोड स्कैन करके मेरे परिवार को फोन लगा दें।',
      'hi-IN'
    );
    return () => stopSpeaking();
  }, [fullscreenQr]);

  const qrPayload = [
    'ZEROBAR J&K - EMERGENCY CONTACT CARD',
    `NAME: ${form.name || 'Not Provided'}`,
    `FAMILY CONTACT: ${form.emergency_phone || 'Not Set'}`,
    `BLOOD GROUP: ${form.blood_group || 'Unknown'}`,
    `DESTINATION: ${form.destination || 'Jammu / Katra'}`,
    form.medical_note ? `MEDICAL NOTE: ${form.medical_note}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    await onSaveSosProfile({ ...form, id: 'me', updated_at: new Date().toISOString() });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2500);
  }

  return (
    <div className="space-y-6">
      {/* Calm, Immediate Emergency 112 Header Card */}
      <section className="rounded-2xl bg-white border border-red-200 p-5 shadow-[0_1px_4px_rgba(23,33,43,0.06)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 max-w-xl">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-red-50 border border-red-200 px-3 py-0.5 text-xs font-semibold text-[#DC4545]">
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Official ERSS 112 • J&amp;K Emergency Support</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#17212B]">
              {language === 'en' ? 'Emergency Assistance' : 'आपातकालीन सहायता (SOS)'}
            </h1>
            <p className="text-xs sm:text-sm text-[#64748B]">
              Dialing without an active SIM depends on device hardware and available tower support; network calls are not guaranteed in zero-coverage zones.
            </p>
          </div>
          <SpeakButton
            id="sos-intro"
            text="आपातकाल में 112 या एम्बुलेंस के लिए 108 पर कॉल करें। नीचे आपका ऑफलाइन क्यूआर कार्ड और हेल्पलाइन नंबर भी हैं।"
            uiLang={language}
            easyMode={easyMode}
          />
        </div>

        <button
          type="button"
          onClick={() => {
            const hl112 = helplines.find((h) => h.number === '112') ?? {
              id: 'hl-112',
              title: 'National Emergency Helpline (ERSS)',
              title_hi: 'आपातकालीन सहायता 112',
              number: '112',
              category: 'emergency',
              description_hi: 'पुलिस, फायर और मेडिकल सहायता',
              source: 'Official ERSS 112 India',
              verification_status: 'officially_verified',
            };
            setConfirmDial(hl112);
          }}
          data-testid="call-112-btn"
          className={`w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#DC4545] hover:bg-red-600 text-white font-bold shadow-sm transition-colors ${
            easyMode ? 'min-h-[72px] text-xl' : 'min-h-[56px] text-lg'
          }`}
        >
          <PhoneCall className="w-5 h-5" />
          <span>CALL 112 EMERGENCY</span>
        </button>

        {/* Four Calm Quick-Access Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate?.('hospitals')}
            className="rounded-xl bg-[#F7F8FA] hover:bg-slate-100 border border-slate-200 p-3 text-left flex flex-col gap-1.5 transition-colors"
          >
            <Hospital className="w-4 h-4 text-[#DC4545]" />
            <span className="text-xs font-semibold text-[#17212B]">Nearby Hospitals</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const policeHl = helplines.find((h) => h.category === 'police') ?? {
                id: 'hl-police',
                title: 'Police Control Room',
                title_hi: 'पुलिस सहायता',
                number: '112',
                category: 'police',
                description_hi: 'पुलिस सहायता',
                source: 'J&K Police / ERSS',
                verification_status: 'officially_verified',
              };
              setConfirmDial(policeHl);
            }}
            className="rounded-xl bg-[#F7F8FA] hover:bg-slate-100 border border-slate-200 p-3 text-left flex flex-col gap-1.5 transition-colors"
          >
            <Shield className="w-4 h-4 text-[#142A43]" />
            <span className="text-xs font-semibold text-[#17212B]">Police Assistance</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const ambHl = helplines.find((h) => h.number === '108') ?? {
                id: 'hl-108',
                title: 'Ambulance Service',
                title_hi: 'एम्बुलेंस 108',
                number: '108',
                category: 'medical',
                description_hi: 'आपातकालीन एम्बुलेंस सेवा',
                source: 'J&K National Health Mission',
                verification_status: 'officially_verified',
              };
              setConfirmDial(ambHl);
            }}
            className="rounded-xl bg-[#F7F8FA] hover:bg-slate-100 border border-slate-200 p-3 text-left flex flex-col gap-1.5 transition-colors"
          >
            <Ambulance className="w-4 h-4 text-[#16845B]" />
            <span className="text-xs font-semibold text-[#17212B]">Ambulance (108)</span>
          </button>

          <button
            type="button"
            onClick={onOpenHomeConnect}
            data-testid="sos-open-home-connect-btn"
            className="rounded-xl bg-[#F7F8FA] hover:bg-slate-100 border border-slate-200 p-3 text-left flex flex-col gap-1.5 transition-colors"
          >
            <HeartHandshake className="w-4 h-4 text-[#D97706]" />
            <span className="text-xs font-semibold text-[#17212B]">Emergency Contacts</span>
          </button>
        </div>
      </section>

      {/* Personal Offline Emergency QR Card */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-[0_1px_3px_rgba(23,33,43,0.05)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-[#17212B] flex items-center gap-2">
              <QrCode className="w-4 h-4 text-[#D97706]" />
              <span>Emergency QR Card (Stored Locally)</span>
            </h2>
            <p className="text-xs text-[#64748B]">
              Saved only in your browser IndexedDB and generated offline without sending data to any server.
            </p>
          </div>
          <button
            type="button"
            onClick={onDeleteSosProfile}
            data-testid="delete-sos-btn"
            className="inline-flex items-center gap-1 rounded-xl bg-white border border-slate-200 hover:bg-red-50 text-[#DC4545] px-3 py-1.5 text-xs font-semibold"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Profile</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <form onSubmit={handleSave} className="space-y-2.5">
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Your Name"
              data-testid="sos-name-input"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="tel"
                value={form.emergency_phone}
                onChange={(e) => setForm({ ...form, emergency_phone: e.target.value })}
                placeholder="Family Phone"
                data-testid="sos-phone-input"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums"
              />
              <select
                value={form.blood_group}
                onChange={(e) => setForm({ ...form, blood_group: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={form.destination}
              onChange={(e) => setForm({ ...form, destination: e.target.value })}
              placeholder="Destination (e.g. Katra)"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={form.medical_note}
              onChange={(e) => setForm({ ...form, medical_note: e.target.value })}
              placeholder="Optional medical / allergy note"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              data-testid="save-sos-btn"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#16845B] hover:bg-[#126b4a] text-white font-semibold py-2.5 text-sm transition-colors"
            >
              {savedToast ? <Check className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
              <span>{savedToast ? 'Saved Locally in IndexedDB' : 'Save Local Emergency Card'}</span>
            </button>
          </form>

          <div className="rounded-xl bg-[#F7F8FA] border border-slate-200 p-4 flex flex-col items-center text-center gap-3">
            <div
              data-testid="sos-qr-container"
              className="bg-white p-3 rounded-xl border border-slate-200"
            >
              <QRCodeSVG value={qrPayload} size={160} level="M" />
            </div>
            <p className="text-xs font-medium text-[#17212B]">
              {form.name || 'Traveler'} • {form.blood_group} • {form.emergency_phone || 'No phone'}
            </p>
            <button
              type="button"
              onClick={() => setFullscreenQr(true)}
              data-testid="show-helper-qr-btn"
              className="w-full rounded-xl bg-[#142A43] hover:bg-[#1e3a5f] text-white font-semibold py-2.5 text-xs sm:text-sm transition-colors"
            >
              Show Fullscreen QR to Helper
            </button>
          </div>
        </div>

        {/* Privacy Control */}
        <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-[#64748B]">
            Save local GNSS location history on device (disabled by default)
          </span>
          <button
            type="button"
            onClick={onToggleSaveGpsHistory}
            className={`rounded-full px-3 py-1 font-semibold border transition-colors ${
              saveGpsHistory
                ? 'bg-[#16845B] text-white border-[#16845B]'
                : 'bg-[#F7F8FA] text-[#64748B] border-slate-200'
            }`}
          >
            {saveGpsHistory ? 'Enabled' : 'Disabled'}
          </button>
        </div>
      </section>

      {/* Public & Verified Helplines */}
      <section className="space-y-3">
        <h2 className="text-base sm:text-lg font-semibold text-[#17212B]">
          Public &amp; Candidate Helplines
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {helplines.map((hl) => (
            <div
              key={hl.id}
              className="rounded-2xl bg-white border border-slate-200 p-4 shadow-[0_1px_2px_rgba(23,33,43,0.04)] flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold capitalize px-2 py-0.5 rounded-md bg-slate-100 text-[#142A43]">
                    {hl.category}
                  </span>
                  <span className="text-[11px] text-[#64748B]">
                    {hl.verification_status.replace(/_/g, ' ')}
                  </span>
                </div>
                <h3 className="font-semibold text-sm sm:text-base text-[#17212B] mt-1.5">
                  {language === 'en' ? hl.title : hl.title_hi}
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  {getHelplineDescription(hl, language)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDial(hl)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#16845B] hover:bg-[#126b4a] text-white font-semibold py-2 text-sm tabular-nums transition-colors"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>{hl.number}</span>
                </button>
                <SpeakButton
                  id={`hl-spk-${hl.id}`}
                  text={`${hl.title_hi}। नंबर है ${hl.number}`}
                  uiLang={language}
                  easyMode={easyMode}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Call Confirmation Modal */}
      {confirmDial && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-5 space-y-4 text-center shadow-xl">
            <h3 className="text-base font-bold text-[#17212B]">Confirm Phone Call</h3>
            <p className="text-sm text-[#64748B]">
              Dial <strong className="text-[#DC4545] tabular-nums">{confirmDial.number}</strong> ({confirmDial.title})?
            </p>
            <p className="text-xs text-[#64748B]">
              Source: {confirmDial.source}. Calling depends on cellular availability.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDial(null)}
                className="flex-1 rounded-xl border border-slate-200 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
              <a
                href={`tel:${confirmDial.number.replace(/[^+\d]/g, '')}`}
                onClick={() => setConfirmDial(null)}
                className="flex-1 rounded-xl bg-[#DC4545] text-white py-2 text-sm font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <PhoneCall className="w-4 h-4" />
                <span>Dial Now</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen QR Modal */}
      {fullscreenQr && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-[#142A43] text-white p-5 flex flex-col justify-between overflow-y-auto">
          <div className="flex items-center justify-between max-w-md w-full mx-auto">
            <span className="rounded-full bg-[#DC4545] px-3 py-1 text-xs font-semibold">
              OFFLINE EMERGENCY QR
            </span>
            <button
              type="button"
              onClick={() => setFullscreenQr(false)}
              className="inline-flex items-center gap-1 rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2 text-sm font-semibold"
            >
              <X className="w-4 h-4" />
              <span>Close</span>
            </button>
          </div>
          <div className="my-auto py-4 flex flex-col items-center text-center gap-4 max-w-md w-full mx-auto">
            <p className="text-xl font-bold text-white">
              मेरा सिम नहीं चल रहा, कृपया इस नंबर पर मेरे परिवार को कॉल कर दें
            </p>
            <div className="bg-white p-4 rounded-2xl">
              <QRCodeSVG value={qrPayload} size={220} level="M" />
            </div>
            <div className="w-full rounded-xl bg-white/10 border border-white/15 p-4">
              <p className="text-xs font-semibold uppercase text-emerald-300">Family Contact</p>
              <p className="text-2xl font-bold tabular-nums mt-0.5">
                {form.emergency_phone || 'Not Set'}
              </p>
              <p className="text-sm text-slate-300 mt-1">
                {form.name || 'Traveler'} • Blood Group: {form.blood_group}
              </p>
            </div>
          </div>
          <SpeakButton
            id="sos-qr-plea"
            text="मेरा सिम नहीं चल रहा है। कृपया यह क्यूआर कोड स्कैन करके मेरे परिवार को फोन लगा दें।"
            uiLang={language}
            easyMode={true}
            variant="amber"
            className="w-full max-w-md mx-auto"
          />
        </div>
      )}
    </div>
  );
}
