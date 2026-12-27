import { BadgeCheck, CheckCircle, Clock, FileCheck, MapPin, Navigation, Wifi } from 'lucide-react';
import { useMemo, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import type { ConnectivityHub, LanguageCode } from '../types';

interface ConnectivityPageProps {
  hubs: ConnectivityHub[];
  language: LanguageCode;
  easyMode: boolean;
  onConfirmWorking: (hub: ConnectivityHub) => Promise<void>;
  onNavigateToCoord: (target: { name: string; lat: number; lng: number }) => void;
}

const HUB_FILTERS = [
  { id: 'all', label: 'All Hubs' },
  { id: 'free_wifi', label: 'Free Wi-Fi' },
  { id: 'postpaid_sim', label: 'Postpaid SIM' },
  { id: 'local_sim_kyc', label: 'Local SIM KYC' },
  { id: 'tourist_center', label: 'Tourist TRC' },
  { id: 'cyber_cafe', label: 'Cyber Cafés' },
] as const;

export function ConnectivityPage({
  hubs,
  language,
  easyMode,
  onConfirmWorking,
  onNavigateToCoord,
}: ConnectivityPageProps) {
  const [filter, setFilter] = useState<string>('all');
  const [confirmedIds, setConfirmedIds] = useState<Record<string, boolean>>({});

  const filtered = useMemo(() => {
    const list = filter === 'all' ? hubs : hubs.filter((h) => h.hub_type === filter);
    return [...list].sort((a, b) => b.verified_count - a.verified_count);
  }, [hubs, filter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#0F172A]">
            {language === 'en' ? '📶 Postpaid SIM & Free Wi-Fi' : '📶 पोस्टपेड सिम और फ्री वाई-फाई'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 font-medium">
            Locations, KYC docs &amp; offline directions. Confirmations queue offline and sync automatically.
          </p>
        </div>
        <SpeakButton
          id="conn-intro"
          text="बाहर का प्रीपेड सिम जम्मू में काम नहीं करता। नजदीकी जियो, एयरटेल, बीएसएनएल स्टोर और रेलवे वाई-फाई की जानकारी यहाँ है।"
          uiLang={language}
          easyMode={easyMode}
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {HUB_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`rounded-2xl border-2 px-3 py-1.5 text-xs font-black ${
              filter === f.id
                ? 'bg-[#0F172A] text-amber-300 border-[#D97706]'
                : 'bg-white text-[#0F172A] border-slate-300'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="space-y-3.5">
        {filtered.map((hub) => {
          const isConfirmed = Boolean(confirmedIds[hub.id]);
          return (
            <article
              key={hub.id}
              data-testid={`hub-card-${hub.id}`}
              className="rounded-3xl bg-white border-2 border-slate-300 p-4 shadow-sm space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 border border-amber-300 px-3 py-1 text-xs font-black text-amber-950">
                  <Wifi className="w-3.5 h-3.5" />
                  <span>{hub.carrier}</span>
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-500">
                    {hub.verification_status.replace(/_/g, ' ')}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-[#059669] px-2.5 py-0.5 text-xs font-black">
                    <BadgeCheck className="w-3.5 h-3.5" />
                    <span>{hub.verified_count}</span>
                  </span>
                </div>
              </div>

              <div>
                <h2 className="text-lg font-black text-[#0F172A]">
                  {language === 'en' ? hub.name : hub.name_hi}
                </h2>
                <p className="text-xs font-bold text-slate-500">{hub.area}</p>
              </div>

              <div className="rounded-2xl bg-[#FAF9F6] border border-slate-200 p-3 space-y-1 text-xs">
                <p className="flex items-start gap-2 font-extrabold text-[#0F172A]">
                  <MapPin className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  <span>{language === 'en' ? hub.landmark : hub.landmark_hi}</span>
                </p>
                {hub.open_hours && (
                  <p className="flex items-center gap-2 font-bold text-slate-600">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>{hub.open_hours}</span>
                  </p>
                )}
              </div>

              {!easyMode && (
                <p className="flex items-start gap-2 rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs font-medium text-slate-800">
                  <FileCheck className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  <span>{hub.requirements_note}</span>
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <SpeakButton
                  id={`hub-spk-${hub.id}`}
                  text={`${hub.name_hi}। स्थान: ${hub.landmark_hi}।`}
                  uiLang={language}
                  easyMode={easyMode}
                />
                <button
                  type="button"
                  onClick={() =>
                    onNavigateToCoord({
                      name: hub.name,
                      lat: hub.latitude,
                      lng: hub.longitude,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-[#0F172A] text-amber-300 px-3.5 py-2 text-xs font-black"
                >
                  <Navigation className="w-4 h-4" />
                  <span>Navigate</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setConfirmedIds((p) => ({ ...p, [hub.id]: true }));
                    await onConfirmWorking(hub);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-2xl border-2 px-3.5 py-2 text-xs font-black ${
                    isConfirmed
                      ? 'bg-[#059669] text-white border-emerald-900'
                      : 'bg-emerald-50 text-[#059669] border-emerald-400'
                  }`}
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>{isConfirmed ? 'Confirmed!' : 'Confirm Working'}</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
