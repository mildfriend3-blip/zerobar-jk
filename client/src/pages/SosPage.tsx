import { Check, PhoneCall, QrCode, ShieldAlert, Trash2, UserCheck, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import type { Helpline, LanguageCode, SosProfile } from '../types';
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
      {/* Emergency 112 Banner (Honest wording — never guarantees dialing without SIM/network) */}
      <section className="rounded-3xl bg-[#DC2626] text-white p-5 border-4 border-red-950 shadow-xl space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white text-[#DC2626] px-3 py-1 text-xs font-black">
              <ShieldAlert className="w-4 h-4" />
              ERSS 112 • Subject to Carrier &amp; Tower Availability
            </span>
            <h1 className="text-2xl sm:text-3xl font-black mt-2">
              🆘 {language === 'en' ? 'Emergency SOS & Helplines' : 'आपातकालीन मदद और हेल्पलाइन'}
            </h1>
            <p className="text-xs sm:text-sm font-bold text-red-100 mt-1">
              Note: Emergency call routing without an active SIM depends on device hardware and available tower support; dialing is not guaranteed in zero-coverage zones.
            </p>
          </div>
          <SpeakButton
            id="sos-intro"
            text="आपातकाल में 112 या एम्बुलेंस के लिए 108 पर कॉल करें। नीचे आपका ऑफलाइन क्यूआर कार्ड भी है।"
            uiLang={language}
            easyMode={easyMode}
            variant="dark"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            const hl112 = helplines.find((h) => h.number === '112');
            if (hl112) setConfirmDial(hl112);
          }}
          data-testid="call-112-btn"
          className={`w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-white text-[#DC2626] font-black border-b-4 border-red-200 shadow-lg active:scale-95 ${
            easyMode ? 'min-h-[80px] text-2xl' : 'min-h-[60px] text-xl'
          }`}
        >
          <PhoneCall className="w-7 h-7" />
          <span>CALL 112 EMERGENCY</span>
        </button>

        <button
          type="button"
          onClick={onOpenHomeConnect}
          data-testid="sos-open-home-connect-btn"
          className="w-full rounded-2xl bg-red-950/70 hover:bg-red-950 border border-red-300 text-white font-black py-2.5 text-sm"
        >
          👨‍👩‍👧 Open Home Connect (Trusted Contacts, Call Home &amp; I&apos;m Safe)
        </button>
      </section>

      {/* Personal Offline Emergency QR Card (Local Only + Clear Delete Profile) */}
      <section className="rounded-3xl bg-white border-2 border-[#0F172A] p-4 sm:p-5 shadow-md space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-black text-[#0F172A] flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#D97706]" />
              <span>Local Emergency QR Card (Never Sent to Server)</span>
            </h2>
            <p className="text-xs text-slate-600 font-medium">
              Stored privately in your browser IndexedDB only. Generated 100% client-side.
            </p>
          </div>
          <button
            type="button"
            onClick={onDeleteSosProfile}
            data-testid="delete-sos-btn"
            className="inline-flex items-center gap-1 rounded-xl bg-red-50 border border-red-300 text-[#DC2626] px-3 py-1.5 text-xs font-black"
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
              className="w-full rounded-xl border-2 border-slate-300 px-3 py-2 text-sm font-bold"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="tel"
                value={form.emergency_phone}
                onChange={(e) => setForm({ ...form, emergency_phone: e.target.value })}
                placeholder="Family Phone"
                data-testid="sos-phone-input"
                className="w-full rounded-xl border-2 border-slate-300 px-3 py-2 text-sm font-bold"
              />
              <select
                value={form.blood_group}
                onChange={(e) => setForm({ ...form, blood_group: e.target.value })}
                className="w-full rounded-xl border-2 border-slate-300 px-3 py-2 text-sm font-bold bg-white"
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
              className="w-full rounded-xl border-2 border-slate-300 px-3 py-2 text-sm font-bold"
            />
            <input
              type="text"
              value={form.medical_note}
              onChange={(e) => setForm({ ...form, medical_note: e.target.value })}
              placeholder="Optional medical / allergy note"
              className="w-full rounded-xl border-2 border-slate-300 px-3 py-2 text-sm font-bold"
            />
            <button
              type="submit"
              data-testid="save-sos-btn"
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#059669] text-white font-black py-3 text-sm"
            >
              {savedToast ? <Check className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
              <span>{savedToast ? 'Saved Locally in IndexedDB!' : 'Save Local Emergency Card'}</span>
            </button>
          </form>

          <div className="rounded-3xl bg-[#FAF9F6] border-2 border-slate-300 p-4 flex flex-col items-center text-center gap-2.5">
            <div data-testid="sos-qr-container" className="bg-white p-3 rounded-2xl border-2 border-[#0F172A]">
              <QRCodeSVG value={qrPayload} size={168} level="M" />
            </div>
            <p className="text-xs font-black text-[#0F172A]">
              {form.name || 'Traveler'} • {form.blood_group} • {form.emergency_phone || 'No phone'}
            </p>
            <button
              type="button"
              onClick={() => setFullscreenQr(true)}
              data-testid="show-helper-qr-btn"
              className="w-full rounded-2xl bg-[#0F172A] text-amber-300 font-black py-2.5 text-sm"
            >
              📱 Show to Helper (Fullscreen QR)
            </button>
          </div>
        </div>

        {/* Privacy Control for GNSS History */}
        <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-700">
            Save local GNSS location history on device (off by default):
          </span>
          <button
            type="button"
            onClick={onToggleSaveGpsHistory}
            className={`rounded-full px-3 py-1 font-black border ${
              saveGpsHistory
                ? 'bg-[#059669] text-white border-emerald-800'
                : 'bg-slate-100 text-slate-700 border-slate-300'
            }`}
          >
            {saveGpsHistory ? 'Enabled' : 'Disabled'}
          </button>
        </div>
      </section>

      {/* Candidate & Verified Helplines */}
      <section className="space-y-3">
        <h2 className="text-lg font-black text-[#0F172A]">
          📞 Public &amp; Candidate Helplines (Verify Locally)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {helplines.map((hl) => (
            <div
              key={hl.id}
              className="rounded-3xl bg-white border-2 border-slate-300 p-4 shadow-sm flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    {hl.category}
                  </span>
                  <span className="text-[10px] font-bold text-slate-500">
                    {hl.verification_status.replace(/_/g, ' ')}
                  </span>
                </div>
                <h3 className="font-black text-base text-[#0F172A] mt-1">
                  {language === 'en' ? hl.title : hl.title_hi}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">{hl.description_hi}</p>
                <p className="text-[10px] text-slate-500 mt-1">Source: {hl.source}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDial(hl)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#059669] text-white font-black py-2.5 text-sm"
                >
                  <PhoneCall className="w-4 h-4" />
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

      {/* Click-to-call visible confirmation dialog */}
      {confirmDial && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-3xl border-2 border-[#0F172A] max-w-sm w-full p-5 space-y-4 text-center">
            <h3 className="text-lg font-black text-[#0F172A]">Confirm Phone Call</h3>
            <p className="text-sm font-bold text-slate-700">
              Dial <span className="text-[#DC2626] font-black">{confirmDial.number}</span> ({confirmDial.title})?
            </p>
            <p className="text-xs text-slate-500">
              Source: {confirmDial.source}. Calling requires compatible device &amp; network availability.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDial(null)}
                className="flex-1 rounded-2xl border-2 border-slate-300 py-2.5 text-sm font-black"
              >
                Cancel
              </button>
              <a
                href={`tel:${confirmDial.number.replace(/[^+\d]/g, '')}`}
                onClick={() => setConfirmDial(null)}
                className="flex-1 rounded-2xl bg-[#DC2626] text-white py-2.5 text-sm font-black inline-flex items-center justify-center gap-1.5"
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
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#0F172A] text-white p-5 flex flex-col justify-between overflow-y-auto"
        >
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-[#DC2626] px-3 py-1 text-xs font-black">
              OFFLINE EMERGENCY QR
            </span>
            <button
              type="button"
              onClick={() => setFullscreenQr(false)}
              className="inline-flex items-center gap-1 rounded-2xl bg-slate-800 px-4 py-2 text-sm font-black"
            >
              <X className="w-4 h-4" />
              <span>Close</span>
            </button>
          </div>
          <div className="my-auto py-4 flex flex-col items-center text-center gap-4 max-w-md mx-auto">
            <p className="text-xl font-black text-amber-300">
              मेरा सिम नहीं चल रहा, कृपया इस नंबर पर मेरे परिवार को कॉल कर दें 🙏
            </p>
            <div className="bg-white p-4 rounded-3xl border-4 border-amber-400">
              <QRCodeSVG value={qrPayload} size={220} level="M" />
            </div>
            <div className="w-full rounded-2xl bg-slate-800 border-2 border-emerald-500 p-4">
              <p className="text-xs font-black uppercase text-emerald-400">Family Contact</p>
              <p className="text-3xl font-black">{form.emergency_phone || 'Not Set'}</p>
              <p className="text-sm text-slate-300">
                {form.name || 'Traveler'} • Blood: {form.blood_group}
              </p>
            </div>
          </div>
          <SpeakButton
            id="sos-qr-plea"
            text="मेरा सिम नहीं चल रहा है। कृपया यह क्यूआर कोड स्कैन करके मेरे परिवार को फोन लगा दें।"
            uiLang={language}
            easyMode={true}
            className="w-full max-w-md mx-auto"
          />
        </div>
      )}
    </div>
  );
}
