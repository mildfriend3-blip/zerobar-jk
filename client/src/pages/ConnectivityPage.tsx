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
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#17212B]">
            {language === 'en' ? 'Postpaid SIM & Free Wi-Fi' : 'पोस्टपेड सिम और फ्री वाई-फाई'}
          </h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            Locations, KYC requirements &amp; offline directions. Confirmations sync automatically when back online.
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
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              filter === f.id
                ? 'bg-[#142A43] text-white border-[#142A43]'
                : 'bg-white text-[#17212B] border-slate-200 hover:bg-slate-50'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {filtered.map((hub) => {
          const isConfirmed = Boolean(confirmedIds[hub.id]);
          return (
            <article
              key={hub.id}
              data-testid={`hub-card-${hub.id}`}
              className="rounded-2xl bg-white border border-slate-200 p-4 shadow-[0_1px_3px_rgba(23,33,43,0.05)] flex flex-col justify-between gap-3.5"
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                    <Wifi className="w-3.5 h-3.5 text-[#D97706]" />
                    <span>{hub.carrier}</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-[#64748B]">
                      {hub.verification_status.replace(/_/g, ' ')}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 text-[#16845B] px-2 py-0.5 text-xs font-semibold tabular-nums">
                      <BadgeCheck className="w-3 h-3" />
                      <span>{hub.verified_count}</span>
                    </span>
                  </div>
                </div>

                <div>
                  <h2 className="text-base sm:text-lg font-semibold text-[#17212B]">
                    {language === 'en' ? hub.name : hub.name_hi}
                  </h2>
                  <p className="text-xs text-[#64748B]">{hub.area}</p>
                </div>

                <div className="rounded-xl bg-[#F7F8FA] border border-slate-200 p-3 space-y-1 text-xs">
                  <p className="flex items-start gap-2 font-medium text-[#17212B]">
                    <MapPin className="w-3.5 h-3.5 text-[#D97706] shrink-0 mt-0.5" />
                    <span>{language === 'en' ? hub.landmark : hub.landmark_hi}</span>
                  </p>
                  {hub.open_hours && (
                    <p className="flex items-center gap-2 text-[#64748B]">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>{hub.open_hours}</span>
                    </p>
                  )}
                </div>

                {!easyMode && (
                  <p className="flex items-start gap-2 rounded-xl bg-amber-50/50 border border-amber-200 p-2.5 text-xs text-[#17212B]">
                    <FileCheck className="w-3.5 h-3.5 text-[#D97706] shrink-0 mt-0.5" />
                    <span>{hub.requirements_note}</span>
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onNavigateToCoord({
                      name: hub.name,
                      lat: hub.latitude,
                      lng: hub.longitude,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#142A43] hover:bg-[#1e3a5f] text-white px-3.5 py-2 text-xs font-semibold"
                >
                  <Navigation className="w-3.5 h-3.5 text-[#D97706]" />
                  <span>Navigate</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    setConfirmedIds((p) => ({ ...p, [hub.id]: true }));
                    await onConfirmWorking(hub);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                    isConfirmed
                      ? 'bg-[#16845B] text-white border-[#16845B]'
                      : 'bg-emerald-50 text-[#16845B] border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  <CheckCircle className="w-3.5 h-3.5" />
                  <span>{isConfirmed ? 'Confirmed' : 'Confirm Working'}</span>
                </button>

                <SpeakButton
                  id={`hub-spk-${hub.id}`}
                  text={`${hub.name_hi}। स्थान: ${hub.landmark_hi}।`}
                  uiLang={language}
                  easyMode={easyMode}
                />
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
