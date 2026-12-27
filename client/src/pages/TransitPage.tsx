import {
  AlertTriangle,
  ArrowLeftRight,
  Bus,
  CarTaxiFront,
  Clock,
  Flag,
  MapPin,
  Navigation,
  TrainFront,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import { JAMMU_LOCATIONS } from '../data/seedBundle';
import type {
  FlashcardData,
  LanguageCode,
  TransitRouteRecord,
  TransitStopRecord,
} from '../types';

interface TransitPageProps {
  routes: TransitRouteRecord[];
  stops: TransitStopRecord[];
  language: LanguageCode;
  easyMode: boolean;
  onShowFlashcard: (card: FlashcardData) => void;
  onReportOvercharge: (route: TransitRouteRecord, askedAmount: string) => Promise<void>;
  onNavigateToCoord: (target: { name: string; lat: number; lng: number }) => void;
}

const MODE_LABELS: Record<TransitRouteRecord['transport_type'], { label: string; Icon: typeof Bus; cls: string }> = {
  ebus: { label: 'Smart City E-Bus', Icon: Zap, cls: 'bg-emerald-100 text-emerald-900 border-emerald-400' },
  matador: { label: 'City Matador', Icon: Bus, cls: 'bg-amber-100 text-amber-900 border-amber-400' },
  auto: { label: 'Auto Rickshaw', Icon: CarTaxiFront, cls: 'bg-sky-100 text-sky-900 border-sky-400' },
  shared_auto: { label: 'Shared Auto', Icon: CarTaxiFront, cls: 'bg-sky-100 text-sky-900 border-sky-400' },
  shared_cab: { label: 'Shared Cab', Icon: CarTaxiFront, cls: 'bg-purple-100 text-purple-900 border-purple-400' },
  taxi: { label: 'Taxi', Icon: CarTaxiFront, cls: 'bg-purple-100 text-purple-900 border-purple-400' },
  train: { label: 'Railway / DMU', Icon: TrainFront, cls: 'bg-slate-200 text-slate-900 border-slate-400' },
};

const STOP_CATEGORIES = [
  { id: 'all', label: 'All Stops' },
  { id: 'bus_stand', label: 'Bus Stands' },
  { id: 'bus_stop', label: 'Bus Stops' },
  { id: 'ebus_stop', label: 'E-Bus' },
  { id: 'matador_stop', label: 'Matador' },
  { id: 'taxi_stand', label: 'Taxi Stands' },
  { id: 'railway_station', label: 'Railway' },
  { id: 'airport_terminal', label: 'Airport' },
] as const;

export function TransitPage({
  routes,
  stops,
  language,
  easyMode,
  onShowFlashcard,
  onReportOvercharge,
  onNavigateToCoord,
}: TransitPageProps) {
  const [subTab, setSubTab] = useState<'routes' | 'stops'>('routes');
  const [originId, setOriginId] = useState('jammu_tawi');
  const [destId, setDestId] = useState('katra');
  const [stopCat, setStopCat] = useState<string>('all');
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [askedFare, setAskedFare] = useState('');

  const originTile = JAMMU_LOCATIONS.find((l) => l.id === originId) ?? JAMMU_LOCATIONS[0];
  const destTile = JAMMU_LOCATIONS.find((l) => l.id === destId) ?? JAMMU_LOCATIONS[2];

  const { matched, isReverse } = useMemo(() => {
    const direct = routes.filter((r) => r.origin_id === originId && r.dest_id === destId);
    if (direct.length > 0) return { matched: direct, isReverse: false };
    const rev = routes.filter((r) => r.origin_id === destId && r.dest_id === originId);
    if (rev.length > 0) return { matched: rev, isReverse: true };
    return {
      matched: [
        ...routes.filter((r) => r.origin_id === originId).slice(0, 2),
        ...routes.filter((r) => r.dest_id === destId).slice(0, 2),
      ],
      isReverse: false,
    };
  }, [routes, originId, destId]);

  const filteredStops = useMemo(() => {
    if (stopCat === 'all') return stops;
    return stops.filter((s) => s.stop_category === stopCat);
  }, [stops, stopCat]);

  function openDriverCard(r: TransitRouteRecord) {
    const fareStr =
      r.estimated_fare_min !== null && r.estimated_fare_max !== null
        ? `Estimated Fair Fare: ₹${r.estimated_fare_min} – ₹${r.estimated_fare_max}`
        : 'Fare not verified';
    onShowFlashcard({
      badge: 'ड्राइवर को दिखाएं / SHOW DRIVER',
      title_hi: `कृपया मुझे ${destTile.name_hi} ले चलें`,
      title_dogri: `किरपा करके मिगी ${destTile.name_hi} लेई चलो`,
      title_en: `Please take me from ${originTile.name} to ${destTile.name}`,
      fareText: fareStr,
      subtitle: `${r.route_label} • Boarding: ${r.boarding_location_hi}`,
      audioText: r.audio_script_hi,
      audioLang: 'hi-IN',
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#0F172A]">
            {language === 'en' ? '🚌 Transit, Fair Fares & Stops' : '🚌 बस, ऑटो, टैक्सी और सही किराया'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 font-medium">
            Fares are clearly labeled as Estimated Fair Fare. Tap any OSM stop to navigate offline.
          </p>
        </div>
        <SpeakButton
          id="transit-guide"
          text="सही किराया देखने के लिए जगह चुनें, या स्टॉप टैब में जाकर नजदीकी बस, टैक्सी और रेलवे स्टेशन देखें।"
          uiLang={language}
          easyMode={easyMode}
        />
      </div>

      {/* Sub-navigation: Routes & Fares vs OSM Transport Stops */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setSubTab('routes')}
          className={`rounded-2xl border-2 py-2.5 px-3 text-xs sm:text-sm font-black ${
            subTab === 'routes'
              ? 'bg-[#0F172A] text-amber-300 border-[#D97706]'
              : 'bg-white text-[#0F172A] border-slate-300'
          }`}
        >
          🛣️ Routes &amp; Fair Fares ({routes.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('stops')}
          data-testid="transit-stops-tab"
          className={`rounded-2xl border-2 py-2.5 px-3 text-xs sm:text-sm font-black ${
            subTab === 'stops'
              ? 'bg-[#0F172A] text-amber-300 border-[#D97706]'
              : 'bg-white text-[#0F172A] border-slate-300'
          }`}
        >
          🚏 OSM Transport Stops ({stops.length})
        </button>
      </div>

      {subTab === 'routes' ? (
        <div className="space-y-4">
          {/* Origin Picker */}
          <section className="rounded-3xl bg-white border-2 border-slate-200 p-4 space-y-2.5">
            <h2 className="text-sm sm:text-base font-black text-[#0F172A]">
              1️⃣ {language === 'en' ? 'Origin (Where are you?)' : 'मैं यहाँ हूँ'}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {JAMMU_LOCATIONS.map((loc) => (
                <button
                  key={`o-${loc.id}`}
                  type="button"
                  onClick={() => setOriginId(loc.id)}
                  data-testid={`origin-tile-${loc.id}`}
                  className={`rounded-2xl border-2 p-2 text-center flex flex-col items-center justify-center gap-0.5 ${
                    originId === loc.id
                      ? 'bg-[#0F172A] text-white border-[#D97706]'
                      : 'bg-[#FAF9F6] text-[#0F172A] border-slate-200'
                  }`}
                >
                  <span className="text-xl">{loc.emoji}</span>
                  <span className="text-[11px] font-extrabold leading-tight">
                    {language === 'en' ? loc.short_en : loc.short_hi}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <div className="flex justify-center -my-2">
            <button
              type="button"
              onClick={() => {
                setOriginId(destId);
                setDestId(originId);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#D97706] text-white px-4 py-1.5 text-xs font-black shadow"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>Swap</span>
            </button>
          </div>

          {/* Destination Picker */}
          <section className="rounded-3xl bg-white border-2 border-slate-200 p-4 space-y-2.5">
            <h2 className="text-sm sm:text-base font-black text-[#0F172A]">
              2️⃣ {language === 'en' ? 'Destination (Where to go?)' : 'मुझे यहाँ जाना है'}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {JAMMU_LOCATIONS.map((loc) => (
                <button
                  key={`d-${loc.id}`}
                  type="button"
                  onClick={() => setDestId(loc.id)}
                  data-testid={`dest-tile-${loc.id}`}
                  className={`rounded-2xl border-2 p-2 text-center flex flex-col items-center justify-center gap-0.5 ${
                    destId === loc.id
                      ? 'bg-[#059669] text-white border-emerald-900'
                      : 'bg-[#FAF9F6] text-[#0F172A] border-slate-200'
                  }`}
                >
                  <span className="text-xl">{loc.emoji}</span>
                  <span className="text-[11px] font-extrabold leading-tight">
                    {language === 'en' ? loc.short_en : loc.short_hi}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {isReverse && (
            <div className="rounded-2xl bg-sky-50 border border-sky-300 px-3.5 py-2 text-xs font-bold text-sky-950">
              ℹ️ Showing reverse-direction Estimated Fair Fare reference.
            </div>
          )}

          <div className="space-y-3.5">
            {matched.map((r) => {
              const meta = MODE_LABELS[r.transport_type] ?? MODE_LABELS.ebus;
              const Icon = meta.Icon;
              return (
                <article
                  key={r.id}
                  data-testid={`route-card-${r.id}`}
                  className="rounded-3xl bg-white border-2 border-slate-300 p-4 shadow-sm space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-black ${meta.cls}`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{meta.label}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-600">
                      <Clock className="w-3.5 h-3.5" />~{r.estimated_duration_mins} mins
                    </span>
                  </div>

                  <div>
                    <p className="text-xs font-bold text-slate-500">
                      {r.origin_name} → {r.dest_name}
                    </p>
                    <h3 className="text-lg font-black text-[#0F172A]">{r.route_label}</h3>
                  </div>

                  <div className="rounded-2xl bg-[#FAF9F6] border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-black uppercase text-[#059669]">
                        Estimated Fair Fare (Not Official Tariff)
                      </p>
                      <p className="text-2xl font-black text-[#059669]">
                        {r.estimated_fare_min !== null && r.estimated_fare_max !== null
                          ? `₹${r.estimated_fare_min} – ₹${r.estimated_fare_max}`
                          : 'Fare not verified'}
                      </p>
                    </div>
                    {r.overcharge_warning_above && (
                      <span className="inline-flex items-center gap-1 rounded-xl bg-red-100 border border-red-400 px-2.5 py-1 text-xs font-black text-[#DC2626]">
                        <AlertTriangle className="w-4 h-4" />
                        Warn &gt; ₹{r.overcharge_warning_above}
                      </span>
                    )}
                  </div>

                  {r.intermediate_stops?.length > 0 && !easyMode && (
                    <p className="text-xs font-bold text-slate-600">
                      Stops: {r.intermediate_stops.join(' → ')}
                    </p>
                  )}

                  <div className="flex items-start gap-2 text-xs bg-amber-50/70 rounded-xl p-2.5 border border-amber-200">
                    <MapPin className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                    <span className="font-bold text-[#0F172A]">
                      {language === 'en' ? r.boarding_location : r.boarding_location_hi}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <SpeakButton
                      id={`rt-spk-${r.id}`}
                      text={r.audio_script_hi}
                      uiLang={language}
                      easyMode={easyMode}
                    />
                    <button
                      type="button"
                      onClick={() => openDriverCard(r)}
                      className="rounded-2xl bg-[#0F172A] text-amber-300 px-4 py-2 text-xs sm:text-sm font-black"
                    >
                      📱 {language === 'en' ? 'Show Driver' : 'ड्राइवर को दिखाएं'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportingId(reportingId === r.id ? null : r.id)}
                      className="inline-flex items-center gap-1 rounded-2xl bg-red-50 border border-red-300 text-[#DC2626] px-3 py-2 text-xs font-black"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>Report Fare</span>
                    </button>
                  </div>

                  {reportingId === r.id && (
                    <div className="flex gap-2 pt-1">
                      <input
                        type="number"
                        value={askedFare}
                        onChange={(e) => setAskedFare(e.target.value)}
                        placeholder="Asked fare ₹"
                        className="flex-1 rounded-xl border-2 border-red-300 px-3 py-1.5 text-sm font-bold"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await onReportOvercharge(r, askedFare || 'overcharge');
                          setReportingId(null);
                          setAskedFare('');
                        }}
                        className="rounded-xl bg-[#DC2626] text-white px-4 py-1.5 text-xs font-black"
                      >
                        Submit
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        /* Verified OpenStreetMap Transport Stops */
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {STOP_CATEGORIES.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setStopCat(sc.id)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-black ${
                  stopCat === sc.id
                    ? 'bg-[#0F172A] text-amber-300 border-[#D97706]'
                    : 'bg-white text-[#0F172A] border-slate-300'
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            {filteredStops.map((s) => (
              <article
                key={s.id}
                className="rounded-3xl bg-white border-2 border-slate-300 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-[200px] flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="rounded-full bg-amber-100 text-amber-900 px-2.5 py-0.5 text-[11px] font-black uppercase">
                      {s.stop_category.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[11px] font-bold text-slate-500">
                      {s.source} ({s.verification_status})
                    </span>
                  </div>
                  <h3 className="font-black text-base text-[#0F172A]">{s.stop_name}</h3>
                  <p className="text-xs text-slate-600">
                    {s.nearby_landmarks || `${s.latitude.toFixed(4)}, ${s.longitude.toFixed(4)}`}
                  </p>
                  {s.estimated_fare_note && (
                    <p className="text-[11px] font-bold text-slate-500">{s.estimated_fare_note}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onNavigateToCoord({ name: s.stop_name, lat: s.latitude, lng: s.longitude })
                  }
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-[#0F172A] text-amber-300 px-4 py-2.5 text-xs font-black"
                >
                  <Navigation className="w-4 h-4" />
                  <span>Navigate Offline</span>
                </button>
              </article>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
