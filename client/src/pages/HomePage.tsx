import {
  ArrowRight,
  Bus,
  CheckCircle2,
  ClipboardCheck,
  Download,
  HeartHandshake,
  HelpCircle,
  Hospital,
  LocateFixed,
  Loader2,
  Map as MapIcon,
  MessageSquareQuote,
  Search,
  Send,
  ShieldAlert,
  Wifi,
} from 'lucide-react';
import { useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import type { AccuracyTierLabel, GnssStatus } from '../gps/locationService';
import type { GnssFix, LanguageCode, TabId } from '../types';
import { localOfflineAssistant } from '../utils/i18n';

interface HomePageProps {
  language: LanguageCode;
  easyMode: boolean;
  isEffectiveOffline: boolean;
  packValidated: boolean;
  poisCount: number;
  hospitalsCount: number;
  stopsCount: number;
  gnssFix: GnssFix | null;
  gnssStatus: GnssStatus;
  gnssStatusLabel?: string;
  gnssAccuracyTier?: AccuracyTierLabel | null;
  gnssError?: string | null;
  onRequestGnss: () => void;
  onNavigate: (tab: TabId) => void;
}

export function HomePage({
  language,
  easyMode,
  isEffectiveOffline,
  packValidated,
  poisCount,
  hospitalsCount,
  stopsCount,
  gnssFix,
  gnssStatus,
  gnssStatusLabel,
  gnssAccuracyTier,
  gnssError,
  onRequestGnss,
  onNavigate,
}: HomePageProps) {
  const [query, setQuery] = useState('');
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<{
    answer_en: string;
    answer_hi: string;
    source: string;
  } | null>(null);

  async function handleAsk(custom?: string) {
    const q = (custom ?? query).trim();
    if (!q) return;
    setQuery(q);
    setAsking(true);

    if (!isEffectiveOffline) {
      try {
        const res = await fetch('/api/ai-assist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q }),
        });
        if (res.ok) {
          setAnswer(await res.json());
          setAsking(false);
          return;
        }
      } catch {
        // Fallback below
      }
    }
    setAnswer(localOfflineAssistant(q));
    setAsking(false);
  }

  return (
    <div className="space-y-6">
      {/* Welcoming Hero + Compact Current Location & Offline Pack Card */}
      <section className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#17212B]">
              {language === 'en'
                ? 'Explore Jammu & Kashmir'
                : language === 'dogri'
                  ? 'जम्मू ते कश्मीर दी सुरक्षित यात्रा'
                  : 'जम्मू और कश्मीर में सुरक्षित यात्रा'}
            </h1>
            <SpeakButton
              id="home-guide"
              text="नमस्ते। सबसे पहले ऑफलाइन मैप डाउनलोड करें। इसके बाद बिना इंटरनेट जम्मू और कश्मीर का नक्शा, रास्ता, नजदीकी अस्पताल, बस किराया और आपातकालीन मदद सब काम करेगा।"
              uiLang={language}
              easyMode={easyMode}
              variant="subtle"
            />
          </div>
          <p className="text-sm sm:text-base text-[#64748B]">
            {language === 'en'
              ? 'Your maps, local services and travel assistance in one place.'
              : 'नक्शे, नजदीकी सेवाएं, किराया जानकारी और यात्री सहायता एक जगह।'}
          </p>
        </div>

        {/* Compact Current Location + Offline Pack Status Card */}
        <div className="rounded-2xl bg-white border border-slate-200 px-4 py-3 shadow-[0_1px_3px_rgba(23,33,43,0.05)] flex flex-wrap items-center justify-between gap-3 lg:min-w-[360px]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-[#142A43] flex items-center justify-center shrink-0">
              <LocateFixed className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#64748B]">
                {gnssFix
                  ? `GNSS • ±${Math.round(gnssFix.accuracy)}m${gnssAccuracyTier ? ` (${gnssAccuracyTier})` : ''}`
                  : gnssStatusLabel || 'Current GNSS Location'}
              </p>
              <p className="text-xs sm:text-sm font-semibold text-[#17212B] tabular-nums truncate">
                {gnssFix
                  ? `${gnssFix.lat.toFixed(5)}° N, ${gnssFix.lng.toFixed(5)}° E`
                  : gnssStatus === 'searching' || gnssStatus === 'initialising'
                    ? 'Waiting for device GNSS fix...'
                    : gnssError || 'Tap Locate to get device coordinates'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRequestGnss}
              disabled={gnssStatus === 'searching' || gnssStatus === 'initialising'}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-[#F7F8FA] hover:bg-slate-100 disabled:opacity-60 px-2.5 py-1.5 text-xs font-semibold text-[#142A43] transition-colors"
            >
              {(gnssStatus === 'searching' || gnssStatus === 'initialising') && (
                <Loader2 className="w-3 h-3 animate-spin" />
              )}
              <span>
                {gnssStatus === 'searching' || gnssStatus === 'initialising'
                  ? 'Searching...'
                  : gnssFix
                    ? 'Refresh'
                    : 'Locate'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('downloads')}
              data-testid="home-download-maps-btn"
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                packValidated
                  ? 'bg-emerald-50 text-[#16845B] border border-emerald-200 hover:bg-emerald-100'
                  : 'bg-[#142A43] text-white hover:bg-[#1c395b]'
              }`}
            >
              {packValidated ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{language === 'en' ? 'Offline Ready' : 'मैप तैयार'}</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5 text-amber-300" />
                  <span>{language === 'en' ? 'Download Maps' : 'मैप डाउनलोड'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Primary Asymmetric Dashboard Grid: Explore Maps prioritized + 4 Core Cards */}
      <section aria-label="Primary Features" className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 1. EXPLORE MAPS — Visually Prioritized Feature Card */}
        <button
          type="button"
          onClick={() => onNavigate('maps')}
          data-testid="home-tile-maps"
          className={`group lg:col-span-5 text-left rounded-2xl bg-white border border-slate-200 hover:border-[#142A43]/30 p-5 shadow-[0_1px_3px_rgba(23,33,43,0.06)] hover:shadow-md transition-all flex flex-col justify-between gap-5 ${
            easyMode ? 'min-h-[190px]' : 'min-h-[168px]'
          }`}
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#142A43] text-white flex items-center justify-center shrink-0">
                <MapIcon className="w-6 h-6" />
              </div>
              <span className="inline-flex items-center rounded-full bg-slate-100 text-[#142A43] px-2.5 py-1 text-xs font-semibold tabular-nums">
                {poisCount.toLocaleString()} Places
              </span>
            </div>

            <div>
              <h2 className={`font-bold text-[#17212B] ${easyMode ? 'text-xl' : 'text-lg sm:text-xl'}`}>
                {language === 'en'
                  ? 'Explore Maps'
                  : language === 'dogri'
                    ? 'जम्मू-कश्मीर नक्शा देखो'
                    : 'मैप और रास्ता देखें'}
              </h2>
              <p className="text-sm text-[#64748B] mt-1">
                {language === 'en'
                  ? 'Street-level Jammu & Kashmir maps, live GNSS & local routing.'
                  : 'बिना इंटरनेट गली-मोहल्लों के नक्शे, लोकेशन और रास्ता खोजें।'}
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-sm font-semibold text-[#142A43]">
            <span>{language === 'en' ? 'Open interactive map' : 'नक्शा खोलें'}</span>
            <ArrowRight className="w-4 h-4 text-[#D97706] group-hover:translate-x-0.5 transition-transform" />
          </div>
        </button>

        {/* Right 2x2 Grid for Remaining 4 Primary Cards */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* 2. NEARBY HOSPITALS */}
          <button
            type="button"
            onClick={() => onNavigate('hospitals')}
            data-testid="home-tile-hospitals"
            className={`group text-left rounded-2xl bg-white border border-slate-200 hover:border-slate-300 p-4 sm:p-5 shadow-[0_1px_3px_rgba(23,33,43,0.06)] hover:shadow-md transition-all flex flex-col justify-between gap-3 ${
              easyMode ? 'min-h-[124px]' : 'min-h-[108px]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="w-10 h-10 rounded-xl bg-red-50 text-[#DC4545] flex items-center justify-center shrink-0">
                <Hospital className="w-5 h-5" />
              </div>
              <span className="text-xs font-medium text-[#64748B] tabular-nums">
                {hospitalsCount} Medical
              </span>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div>
                <h2 className={`font-semibold text-[#17212B] ${easyMode ? 'text-lg' : 'text-base'}`}>
                  {language === 'en' ? 'Nearby Hospitals' : 'नजदीकी अस्पताल'}
                </h2>
                <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
                  {language === 'en'
                    ? 'Distance-sorted hospitals & pharmacies'
                    : 'दूरी के अनुसार अस्पताल व मेडिकल स्टोर'}
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-[#64748B] shrink-0 group-hover:text-[#17212B]" />
            </div>
          </button>

          {/* 3. BUS & TAXI */}
          <button
            type="button"
            onClick={() => onNavigate('transit')}
            data-testid="home-tile-transit"
            className={`group text-left rounded-2xl bg-white border border-slate-200 hover:border-slate-300 p-4 sm:p-5 shadow-[0_1px_3px_rgba(23,33,43,0.06)] hover:shadow-md transition-all flex flex-col justify-between gap-3 ${
              easyMode ? 'min-h-[124px]' : 'min-h-[108px]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center shrink-0">
                <Bus className="w-5 h-5" />
              </div>
              <span className="text-xs font-medium text-[#64748B] tabular-nums">
                {stopsCount} Stops
              </span>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div>
                <h2 className={`font-semibold text-[#17212B] ${easyMode ? 'text-lg' : 'text-base'}`}>
                  {language === 'en' ? 'Bus & Taxi' : 'बस और टैक्सी'}
                </h2>
                <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
                  {language === 'en'
                    ? 'E-Bus, Matador stands & fair fares'
                    : 'ई-बस, मेटाडोर स्टॉप और सही किराया'}
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-[#64748B] shrink-0 group-hover:text-[#17212B]" />
            </div>
          </button>

          {/* 4. HOME CONNECT */}
          <button
            type="button"
            onClick={() => onNavigate('home_connect')}
            data-testid="home-tile-home-connect"
            className={`group text-left rounded-2xl bg-white border border-slate-200 hover:border-slate-300 p-4 sm:p-5 shadow-[0_1px_3px_rgba(23,33,43,0.06)] hover:shadow-md transition-all flex flex-col justify-between gap-3 ${
              easyMode ? 'min-h-[124px]' : 'min-h-[108px]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#16845B] flex items-center justify-center shrink-0">
                <HeartHandshake className="w-5 h-5" />
              </div>
              <span className="text-xs font-medium text-[#16845B]">Family Safety</span>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div>
                <h2 className={`font-semibold text-[#17212B] ${easyMode ? 'text-lg' : 'text-base'}`}>
                  {language === 'en' ? 'Home Connect' : 'होम कनेक्ट'}
                </h2>
                <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
                  {language === 'en'
                    ? 'Call Home, Share Location & Check-In'
                    : 'परिवार को कॉल व लोकेशन साझा करें'}
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-[#64748B] shrink-0 group-hover:text-[#17212B]" />
            </div>
          </button>

          {/* 5. EMERGENCY SOS */}
          <button
            type="button"
            onClick={() => onNavigate('sos')}
            data-testid="home-tile-sos"
            className={`group text-left rounded-2xl bg-white border border-red-200 hover:border-[#DC4545] p-4 sm:p-5 shadow-[0_1px_3px_rgba(23,33,43,0.06)] hover:shadow-md transition-all flex flex-col justify-between gap-3 ${
              easyMode ? 'min-h-[124px]' : 'min-h-[108px]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="w-10 h-10 rounded-xl bg-[#DC4545] text-white flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <span className="text-xs font-semibold text-[#DC4545]">ERSS 112</span>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div>
                <h2 className={`font-semibold text-[#17212B] ${easyMode ? 'text-lg' : 'text-base'}`}>
                  {language === 'en' ? 'Emergency SOS' : 'आपातकालीन SOS'}
                </h2>
                <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
                  {language === 'en'
                    ? '112 emergency dial, helplines & QR card'
                    : '112 कॉल, हेल्पलाइन व ऑफलाइन QR कार्ड'}
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-[#DC4545] shrink-0" />
            </div>
          </button>
        </div>
      </section>

      {/* Secondary Travel Utilities Row */}
      <section aria-label="Travel Toolkit" className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
          {language === 'en' ? 'Offline Survival Toolkit' : 'ऑफलाइन यात्रा टूलकिट'}
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('downloads')}
            className="rounded-2xl bg-white border border-slate-200 hover:border-slate-300 p-3.5 text-left shadow-[0_1px_2px_rgba(23,33,43,0.04)] flex items-center gap-3 transition-colors"
          >
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-[#142A43] flex items-center justify-center shrink-0">
              <Download className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#17212B] truncate">
                {language === 'en' ? 'Offline Maps' : 'ऑफलाइन मैप्स'}
              </p>
              <p className="text-xs text-[#64748B] truncate">J&amp;K &amp; Districts</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('voice')}
            data-testid="home-tile-voice"
            className="rounded-2xl bg-white border border-slate-200 hover:border-slate-300 p-3.5 text-left shadow-[0_1px_2px_rgba(23,33,43,0.04)] flex items-center gap-3 transition-colors"
          >
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-[#142A43] flex items-center justify-center shrink-0">
              <MessageSquareQuote className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#17212B] truncate">
                {language === 'en' ? 'Hindi & Dogri' : 'हिंदी / डोगरी'}
              </p>
              <p className="text-xs text-[#64748B] truncate">Voice &amp; Driver Cards</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('connectivity')}
            data-testid="home-tile-connectivity"
            className="rounded-2xl bg-white border border-slate-200 hover:border-slate-300 p-3.5 text-left shadow-[0_1px_2px_rgba(23,33,43,0.04)] flex items-center gap-3 transition-colors"
          >
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-[#142A43] flex items-center justify-center shrink-0">
              <Wifi className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#17212B] truncate">
                {language === 'en' ? 'SIM & Wi-Fi Hubs' : 'सिम और Wi-Fi'}
              </p>
              <p className="text-xs text-[#64748B] truncate">Jio, Airtel, RailWire</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('checklist')}
            data-testid="home-tile-checklist"
            className="rounded-2xl bg-white border border-slate-200 hover:border-slate-300 p-3.5 text-left shadow-[0_1px_2px_rgba(23,33,43,0.04)] flex items-center gap-3 transition-colors"
          >
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-[#142A43] flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#17212B] truncate">
                {language === 'en' ? 'Travel Checklist' : 'यात्रा चेकलिस्ट'}
              </p>
              <p className="text-xs text-[#64748B] truncate">Katra, SIM &amp; Cash</p>
            </div>
          </button>
        </div>
      </section>

      {/* Clean Travel Assistance Card */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-[0_1px_3px_rgba(23,33,43,0.05)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-[#D97706]" />
            <h2 className="text-sm sm:text-base font-semibold text-[#17212B]">
              {language === 'en' ? 'Quick Travel Guidance' : 'त्वरित यात्रा सहायता'}
            </h2>
          </div>
          <span className="text-xs font-medium text-[#64748B]">
            {isEffectiveOffline ? 'Offline Rule Matcher' : 'Instant Travel Help'}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { q: 'How to find nearest hospital offline?', label: 'Nearest Hospital' },
            { q: 'Katra E-Bus fare?', label: 'Katra Bus Fare' },
            { q: 'Prepaid SIM dead — Jio/Airtel store?', label: 'Prepaid SIM Dead?' },
          ].map((c) => (
            <button
              key={c.q}
              type="button"
              onClick={() => handleAsk(c.q)}
              className="rounded-full bg-[#F7F8FA] hover:bg-slate-100 border border-slate-200 px-3 py-1.5 text-xs font-medium text-[#17212B] transition-colors"
            >
              {c.label}
            </button>
          ))}
        </div>

        {!easyMode && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAsk();
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ask about hospitals, Katra bus, SIM store, or offline maps..."
                className="w-full rounded-xl border border-slate-200 bg-[#F7F8FA] focus:bg-white pl-9 pr-3 py-2 text-sm text-[#17212B] placeholder:text-[#64748B] focus:border-[#142A43] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={asking}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#142A43] hover:bg-[#1e3a5f] text-white px-4 py-2 text-sm font-semibold transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{asking ? '...' : 'Ask'}</span>
            </button>
          </form>
        )}

        {answer && (
          <div className="rounded-xl bg-[#F7F8FA] border border-slate-200 p-3.5 space-y-2.5">
            <p className="text-sm font-medium text-[#17212B]">{answer.answer_hi}</p>
            {!easyMode && <p className="text-xs text-[#64748B]">{answer.answer_en}</p>}
            <SpeakButton
              id="home-ai-ans"
              text={language === 'en' ? answer.answer_en : answer.answer_hi}
              speechLang={language === 'en' ? 'en-IN' : 'hi-IN'}
              uiLang={language}
              easyMode={easyMode}
              variant="subtle"
            />
          </div>
        )}
      </section>
    </div>
  );
}
