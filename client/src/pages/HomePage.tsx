import { ArrowRight, CheckCircle2, Download, HelpCircle, Send, ShieldCheck, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import type { LanguageCode, TabId } from '../types';
import { localOfflineAssistant } from '../utils/i18n';

interface HomePageProps {
  language: LanguageCode;
  easyMode: boolean;
  isEffectiveOffline: boolean;
  packValidated: boolean;
  poisCount: number;
  hospitalsCount: number;
  stopsCount: number;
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
  onNavigate,
}: HomePageProps) {
  const [query, setQuery] = useState('');
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<{
    answer_en: string;
    answer_hi: string;
    source: string;
  } | null>(null);

  // Section 13: Five primary actions on Home Dashboard
  const primaryActions: Array<{
    tab: TabId;
    emoji: string;
    titleHi: string;
    titleDogri: string;
    titleEn: string;
    subHi: string;
    subEn: string;
    badge: string;
    color: string;
  }> = [
    {
      tab: 'transit',
      emoji: '🚌',
      titleHi: 'बस, टैक्सी और सही किराया',
      titleDogri: 'बस, टैक्सी ते सही किराया',
      titleEn: 'Bus & Taxi',
      subHi: 'ई-बस, मेटाडोर, ऑटो और कटरा किराया गाइड',
      subEn: 'Matadors, Smart City E-Bus, Auto & Taxi fares',
      badge: `${stopsCount} Stops`,
      color: 'bg-amber-50 border-amber-500 hover:bg-amber-100',
    },
    {
      tab: 'maps',
      emoji: '🗺️',
      titleHi: 'ऑफलाइन जम्मू मैप और रास्ता',
      titleDogri: 'ऑफलाइन जम्मू नक्शा ते रास्ता',
      titleEn: 'Offline Jammu Map',
      subHi: 'बिना इंटरनेट लाइव GNSS लोकेशन और A* नेविगेशन',
      subEn: 'PMTiles vector map, GNSS fix & turn-by-turn routing',
      badge: `${poisCount} OSM POIs`,
      color: 'bg-emerald-50 border-emerald-600 hover:bg-emerald-100',
    },
    {
      tab: 'hospitals',
      emoji: '🏥',
      titleHi: 'नजदीकी अस्पताल और दवाखाना',
      titleDogri: 'नेड़े दा हस्पताल ते दवाई',
      titleEn: 'Nearby Hospitals',
      subHi: '1 से 10 किमी के अस्पताल, क्लिनिक और मेडिकल स्टोर',
      subEn: 'Distance-sorted hospitals, clinics & pharmacies offline',
      badge: `${hospitalsCount} Medical`,
      color: 'bg-rose-50 border-rose-500 hover:bg-rose-100',
    },
    {
      tab: 'voice',
      emoji: '🗣️',
      titleHi: 'हिंदी और डोगरी आवाज़ कार्ड',
      titleDogri: 'हिंदी ते डोगरी बोलचाल कार्ड',
      titleEn: 'Hindi & Dogri Voice Helper',
      subHi: 'बोलकर बात करें या ड्राइवर को बड़ा कार्ड दिखाएं',
      subEn: 'Speak aloud & show fullscreen flashcards',
      badge: 'Voice Cards',
      color: 'bg-sky-50 border-sky-600 hover:bg-sky-100',
    },
    {
      tab: 'sos',
      emoji: '🆘',
      titleHi: 'SOS, हेल्पलाइन और QR कार्ड',
      titleDogri: 'SOS, हेल्पलाइन ते QR कार्ड',
      titleEn: 'SOS & Emergency',
      subHi: '112, 108, कटरा हेल्पलाइन और ऑफलाइन परिवार QR कार्ड',
      subEn: 'Emergency numbers & local scannable QR card',
      badge: 'Emergency',
      color: 'bg-red-50 border-[#DC2626] hover:bg-red-100',
    },
  ];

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
    const local = localOfflineAssistant(q);
    setAnswer(local);
    setAsking(false);
  }

  return (
    <div className="space-y-5">
      {/* Offline Pack Callout */}
      <section
        className={`rounded-3xl p-5 border-2 shadow-lg ${
          packValidated
            ? 'bg-[#0F172A] text-white border-[#059669]'
            : 'bg-[#0F172A] text-white border-[#D97706]'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5 flex-1 min-w-[220px]">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-black ${
                packValidated ? 'bg-[#059669] text-white' : 'bg-[#D97706] text-[#0F172A]'
              }`}
            >
              {packValidated ? <CheckCircle2 className="w-4 h-4" /> : <Download className="w-4 h-4" />}
              <span>
                {packValidated
                  ? 'Jammu Offline Map & Routing Graph Validated'
                  : 'Download Jammu Offline Pack Before Leaving Wi-Fi'}
              </span>
            </span>
            <h1 className="text-xl sm:text-2xl font-black text-amber-300 leading-snug">
              {language === 'en'
                ? 'ZeroBar J&K — Offline Navigation & Survival'
                : 'बिना सिम और बिना इंटरनेट जम्मू नेविगेशन व मदद'}
            </h1>
            {!easyMode && (
              <p className="text-xs sm:text-sm text-slate-300">
                Real OpenStreetMap Jammu vector maps (PMTiles), local A* turn-by-turn routing,
                GNSS location, nearby hospitals, transit fares &amp; emergency QR.
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <SpeakButton
              id="home-guide"
              text="नमस्ते। सबसे पहले ऑफलाइन मैप डाउनलोड करें। इसके बाद बिना इंटरनेट जम्मू का नक्शा, रास्ता, नजदीकी अस्पताल, बस किराया और आपातकालीन मदद सब काम करेगा।"
              uiLang={language}
              easyMode={easyMode}
              variant="amber"
            />
            <button
              type="button"
              onClick={() => onNavigate('downloads')}
              data-testid="home-download-maps-btn"
              className={`inline-flex items-center gap-2 rounded-2xl bg-white text-[#0F172A] font-black border-b-4 border-slate-300 px-4 active:scale-95 ${
                easyMode ? 'min-h-[68px] text-base' : 'min-h-[46px] text-sm'
              }`}
            >
              <Download className="w-4 h-4" />
              <span>{language === 'en' ? 'Download Maps' : 'ऑफलाइन मैप डाउनलोड'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 5 Primary Actions */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {primaryActions.map((act, idx) => (
          <button
            key={act.tab}
            type="button"
            onClick={() => onNavigate(act.tab)}
            data-testid={`home-tile-${act.tab}`}
            className={`group text-left rounded-3xl border-2 border-b-[6px] p-4 sm:p-5 transition active:scale-[0.98] shadow-sm flex items-center justify-between gap-3 ${
              act.color
            } ${idx === 0 ? 'sm:col-span-2' : ''} ${easyMode ? 'min-h-[96px]' : 'min-h-[80px]'}`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span
                className={`flex items-center justify-center rounded-2xl bg-white border border-slate-200 shadow-sm shrink-0 ${
                  easyMode ? 'w-16 h-16 text-4xl' : 'w-14 h-14 text-3xl'
                }`}
              >
                {act.emoji}
              </span>
              <div className="min-w-0">
                <span className="inline-block text-[11px] font-black uppercase px-2 py-0.5 rounded-full bg-white border border-slate-300 text-[#0F172A]">
                  {act.badge}
                </span>
                <h2 className={`font-black text-[#0F172A] mt-1 leading-tight ${easyMode ? 'text-xl' : 'text-lg'}`}>
                  {language === 'en' ? act.titleEn : language === 'dogri' ? act.titleDogri : act.titleHi}
                </h2>
                {!easyMode && (
                  <p className="text-xs sm:text-sm text-slate-700 font-medium mt-0.5">
                    {language === 'en' ? act.subEn : act.subHi}
                  </p>
                )}
              </div>
            </div>
            <ArrowRight className="w-6 h-6 text-[#0F172A] shrink-0 group-hover:translate-x-1 transition-transform" />
          </button>
        ))}
      </section>

      {/* Secondary Survival Tools: Home Connect, Connectivity & Katra Checklist */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('home_connect')}
          data-testid="home-tile-home-connect"
          className="rounded-3xl bg-amber-50 border-2 border-[#D97706] hover:bg-amber-100 p-4 flex items-center justify-between gap-3 shadow-sm active:scale-[0.98]"
        >
          <div className="flex items-center gap-3 text-left">
            <span className="w-12 h-12 rounded-2xl bg-white border border-amber-300 flex items-center justify-center text-2xl">
              👨‍👩‍👧
            </span>
            <div>
              <h3 className="font-black text-base text-[#0F172A]">
                {language === 'en' ? 'Home Connect Safety' : 'होम कनेक्ट (परिवार मदद)'}
              </h3>
              <p className="text-xs font-semibold text-slate-700">
                Call Home, I&apos;m Safe &amp; 5 Trusted Contacts
              </p>
            </div>
          </div>
          <ArrowRight className="w-5 h-5 text-[#0F172A] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('connectivity')}
          data-testid="home-tile-connectivity"
          className="rounded-3xl bg-white border-2 border-slate-300 hover:border-[#D97706] p-4 flex items-center justify-between gap-3 shadow-sm active:scale-[0.98]"
        >
          <div className="flex items-center gap-3 text-left">
            <span className="w-12 h-12 rounded-2xl bg-amber-100 flex items-center justify-center text-2xl">
              📶
            </span>
            <div>
              <h3 className="font-black text-base text-[#0F172A]">
                {language === 'en' ? 'Postpaid SIM & Free Wi-Fi' : 'पोस्टपेड सिम और फ्री Wi-Fi'}
              </h3>
              <p className="text-xs font-semibold text-slate-600">
                Jio, Airtel, BSNL, RailWire &amp; JKTDC TRC
              </p>
            </div>
          </div>
          <ArrowRight className="w-5 h-5 text-slate-600 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('checklist')}
          data-testid="home-tile-checklist"
          className="rounded-3xl bg-white border-2 border-slate-300 hover:border-[#059669] p-4 flex items-center justify-between gap-3 shadow-sm active:scale-[0.98]"
        >
          <div className="flex items-center gap-3 text-left">
            <span className="w-12 h-12 rounded-2xl bg-purple-100 flex items-center justify-center text-2xl">
              🎒
            </span>
            <div>
              <h3 className="font-black text-base text-[#0F172A]">
                {language === 'en' ? 'Katra & Travel Checklist' : 'कटरा यात्रा और कैश चेकलिस्ट'}
              </h3>
              <p className="text-xs font-semibold text-slate-600">
                SIM rules, RFID Parchi &amp; Cash tips
              </p>
            </div>
          </div>
          <ArrowRight className="w-5 h-5 text-slate-600 shrink-0" />
        </button>
      </section>

      {/* Quick Helper */}
      <section className="rounded-3xl bg-white border-2 border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-black text-base text-[#0F172A]">
            <Sparkles className="w-5 h-5 text-[#D97706]" />
            <span>{language === 'en' ? 'Offline & Online Travel Assist' : 'त्वरित मदद (Offline / Online)'}</span>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-bold rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">
            <ShieldCheck className="w-3.5 h-3.5 text-[#059669]" />
            {isEffectiveOffline ? 'Local Offline Matcher' : 'Hybrid Assist'}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { q: 'How to find nearest hospital offline?', label: '🏥 Nearest Hospital' },
            { q: 'Katra E-Bus fare?', label: '🛕 Katra Fare' },
            { q: 'Prepaid SIM dead — Jio/Airtel store?', label: '📶 SIM Store' },
          ].map((c) => (
            <button
              key={c.q}
              type="button"
              onClick={() => handleAsk(c.q)}
              className="rounded-full bg-amber-50 hover:bg-amber-100 border border-amber-300 px-3 py-1.5 text-xs font-extrabold text-[#0F172A]"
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
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask about hospitals, Katra bus, SIM store, or offline maps..."
              className="flex-1 rounded-2xl border-2 border-slate-300 px-3.5 py-2 text-sm font-medium focus:border-[#D97706] focus:outline-none"
            />
            <button
              type="submit"
              disabled={asking}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-[#0F172A] text-white px-4 py-2 text-sm font-black"
            >
              <Send className="w-4 h-4" />
              <span>{asking ? '...' : 'Ask'}</span>
            </button>
          </form>
        )}

        {answer && (
          <div className="rounded-2xl bg-slate-50 border-2 border-amber-300 p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-extrabold text-[#0F172A]">{answer.answer_hi}</p>
                {!easyMode && <p className="text-xs text-slate-700 mt-1">{answer.answer_en}</p>}
              </div>
              <HelpCircle className="w-5 h-5 text-[#D97706] shrink-0" />
            </div>
            <SpeakButton
              id="home-ai-ans"
              text={language === 'en' ? answer.answer_en : answer.answer_hi}
              speechLang={language === 'en' ? 'en-IN' : 'hi-IN'}
              uiLang={language}
              easyMode={easyMode}
              variant="dark"
            />
          </div>
        )}
      </section>
    </div>
  );
}
