import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  Bus,
  CarTaxiFront,
  Clock,
  Flag,
  GraduationCap,
  Landmark,
  MapPin,
  Mountain,
  Navigation,
  Plane,
  ShoppingBag,
  TrainFront,
  Users,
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

const MODE_LABELS: Record<
  TransitRouteRecord['transport_type'],
  { label: string; Icon: typeof Bus; pillClass: string }
> = {
  ebus: {
    label: 'Smart City E-Bus',
    Icon: Zap,
    pillClass: 'bg-emerald-50 text-[#16845B] border-emerald-200',
  },
  matador: {
    label: 'City Matador',
    Icon: Bus,
    pillClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  auto: {
    label: 'Auto Rickshaw',
    Icon: CarTaxiFront,
    pillClass: 'bg-slate-100 text-[#142A43] border-slate-200',
  },
  shared_auto: {
    label: 'Shared Auto',
    Icon: Users,
    pillClass: 'bg-slate-100 text-[#142A43] border-slate-200',
  },
  shared_cab: {
    label: 'Shared Transport',
    Icon: Users,
    pillClass: 'bg-slate-100 text-[#142A43] border-slate-200',
  },
  taxi: {
    label: 'Taxi',
    Icon: CarTaxiFront,
    pillClass: 'bg-slate-100 text-[#142A43] border-slate-200',
  },
  train: {
    label: 'Railway / DMU',
    Icon: TrainFront,
    pillClass: 'bg-slate-100 text-[#142A43] border-slate-200',
  },
};

const QUICK_CATEGORIES = [
  { id: 'bus_stand', mode: 'stops' as const, label: 'Bus Stops', Icon: Bus },
  { id: 'taxi_stand', mode: 'stops' as const, label: 'Taxi Stands', Icon: CarTaxiFront },
  { id: 'auto_stand', mode: 'stops' as const, label: 'Auto Stands', Icon: MapPin },
  { id: 'ebus', mode: 'routes' as const, label: 'E-Bus', Icon: Zap },
  { id: 'matador', mode: 'routes' as const, label: 'Matador', Icon: Bus },
  { id: 'shared', mode: 'routes' as const, label: 'Shared Transport', Icon: Users },
] as const;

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

function LocationIcon({ id }: { id: string }) {
  switch (id) {
    case 'jammu_tawi':
      return <TrainFront className="w-4 h-4 shrink-0" />;
    case 'jammu_airport':
      return <Plane className="w-4 h-4 shrink-0" />;
    case 'katra':
    case 'nagrota_jagti':
      return <Mountain className="w-4 h-4 shrink-0" />;
    case 'raghunath_bazaar':
      return <ShoppingBag className="w-4 h-4 shrink-0" />;
    case 'gandhi_nagar':
    case 'bari_brahmana':
      return <Building2 className="w-4 h-4 shrink-0" />;
    case 'cu_jammu':
      return <GraduationCap className="w-4 h-4 shrink-0" />;
    case 'bus_stand':
    case 'bikram_chowk':
      return <Bus className="w-4 h-4 shrink-0" />;
    default:
      return <Landmark className="w-4 h-4 shrink-0" />;
  }
}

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
  const [routeModeFilter, setRouteModeFilter] = useState<string>('all');
  const [stopCat, setStopCat] = useState<string>('all');
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [askedFare, setAskedFare] = useState('');

  const originTile = JAMMU_LOCATIONS.find((l) => l.id === originId) ?? JAMMU_LOCATIONS[0];
  const destTile = JAMMU_LOCATIONS.find((l) => l.id === destId) ?? JAMMU_LOCATIONS[2];

  const { matched, isReverse } = useMemo(() => {
    const applyMode = (arr: TransitRouteRecord[]) => {
      if (routeModeFilter === 'all') return arr;
      if (routeModeFilter === 'shared') {
        return arr.filter(
          (r) => r.transport_type === 'shared_auto' || r.transport_type === 'shared_cab'
        );
      }
      return arr.filter((r) => r.transport_type === routeModeFilter);
    };

    const direct = applyMode(routes.filter((r) => r.origin_id === originId && r.dest_id === destId));
    if (direct.length > 0) return { matched: direct, isReverse: false };

    const rev = applyMode(routes.filter((r) => r.origin_id === destId && r.dest_id === originId));
    if (rev.length > 0) return { matched: rev, isReverse: true };

    const fallback = applyMode([
      ...routes.filter((r) => r.origin_id === originId),
      ...routes.filter((r) => r.dest_id === destId),
    ]);
    const unique = Array.from(new Map(fallback.map((r) => [r.id, r])).values()).slice(0, 4);
    return { matched: unique.length > 0 ? unique : applyMode(routes).slice(0, 4), isReverse: false };
  }, [routes, originId, destId, routeModeFilter]);

  const filteredStops = useMemo(() => {
    if (stopCat === 'all') return stops;
    if (stopCat === 'auto_stand') {
      return stops.filter((s) => s.stop_category === 'taxi_stand' || s.stop_category === 'bus_stop');
    }
    return stops.filter((s) => s.stop_category === stopCat);
  }, [stops, stopCat]);

  function openDriverCard(r: TransitRouteRecord) {
    const fareStr =
      r.estimated_fare_min !== null && r.estimated_fare_max !== null
        ? `Estimated Fair Fare: ₹${r.estimated_fare_min} – ₹${r.estimated_fare_max}`
        : 'Fare not verified';
    onShowFlashcard({
      badge: 'SHOW TO DRIVER',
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
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#17212B]">
            {language === 'en' ? 'Bus & Taxi Guide' : 'बस, ऑटो और टैक्सी सेवाएं'}
          </h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            Estimated fair fares, boarding points &amp; verified OpenStreetMap transit stops.
          </p>
        </div>
        <SpeakButton
          id="transit-guide"
          text="सही किराया देखने के लिए जगह चुनें, या स्टॉप टैब में जाकर नजदीकी बस, टैक्सी और रेलवे स्टेशन देखें।"
          uiLang={language}
          easyMode={easyMode}
        />
      </div>

      {/* Category Tiles: Bus Stops | Taxi Stands | Auto Stands | E-Bus | Matador | Shared Transport */}
      <section aria-label="Transport Categories" className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
        {QUICK_CATEGORIES.map(({ id, mode, label, Icon }) => {
          const isActive =
            mode === 'stops'
              ? subTab === 'stops' && stopCat === id
              : subTab === 'routes' && routeModeFilter === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (mode === 'stops') {
                  setSubTab('stops');
                  setStopCat(id);
                } else {
                  setSubTab('routes');
                  setRouteModeFilter(routeModeFilter === id ? 'all' : id);
                }
              }}
              className={`rounded-2xl border p-3 text-left flex flex-col gap-2 transition-colors shadow-[0_1px_2px_rgba(23,33,43,0.04)] ${
                isActive
                  ? 'bg-[#142A43] text-white border-[#142A43]'
                  : 'bg-white text-[#17212B] border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-[#D97706]' : 'text-[#64748B]'}`} />
              <span className="text-xs font-semibold leading-tight">{label}</span>
            </button>
          );
        })}
      </section>

      {/* Mode Switcher */}
      <div className="inline-flex rounded-xl bg-white p-1 border border-slate-200 shadow-xs">
        <button
          type="button"
          onClick={() => {
            setSubTab('routes');
            setRouteModeFilter('all');
          }}
          className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold transition-colors ${
            subTab === 'routes' ? 'bg-[#142A43] text-white' : 'text-[#64748B] hover:text-[#17212B]'
          }`}
        >
          Routes &amp; Fair Fares ({routes.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('stops')}
          data-testid="transit-stops-tab"
          className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold transition-colors ${
            subTab === 'stops' ? 'bg-[#142A43] text-white' : 'text-[#64748B] hover:text-[#17212B]'
          }`}
        >
          Verified Stops ({stops.length})
        </button>
      </div>

      {subTab === 'routes' ? (
        <div className="space-y-4">
          {/* Origin & Destination Selector Card */}
          <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-[0_1px_3px_rgba(23,33,43,0.05)] space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                  1. {language === 'en' ? 'Origin' : 'कहाँ से (Origin)'}
                </h2>
                <span className="text-xs font-semibold text-[#142A43]">{originTile.name}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {JAMMU_LOCATIONS.map((loc) => {
                  const active = originId === loc.id;
                  return (
                    <button
                      key={`o-${loc.id}`}
                      type="button"
                      onClick={() => setOriginId(loc.id)}
                      data-testid={`origin-tile-${loc.id}`}
                      className={`rounded-xl border px-3 py-2 text-left flex items-center gap-2 transition-colors ${
                        active
                          ? 'bg-[#142A43] text-white border-[#142A43]'
                          : 'bg-[#F7F8FA] text-[#17212B] border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span className={active ? 'text-[#D97706]' : 'text-[#64748B]'}>
                        <LocationIcon id={loc.id} />
                      </span>
                      <span className="text-xs font-medium truncate">
                        {language === 'en' ? loc.short_en : loc.short_hi}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex-1 border-t border-slate-200" />
              <button
                type="button"
                onClick={() => {
                  setOriginId(destId);
                  setDestId(originId);
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-white border border-slate-200 hover:bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-[#142A43] shadow-xs"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#D97706]" />
                <span>Swap Origin &amp; Destination</span>
              </button>
              <div className="flex-1 border-t border-slate-200" />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                  2. {language === 'en' ? 'Destination' : 'कहाँ जाना है (Destination)'}
                </h2>
                <span className="text-xs font-semibold text-[#16845B]">{destTile.name}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {JAMMU_LOCATIONS.map((loc) => {
                  const active = destId === loc.id;
                  return (
                    <button
                      key={`d-${loc.id}`}
                      type="button"
                      onClick={() => setDestId(loc.id)}
                      data-testid={`dest-tile-${loc.id}`}
                      className={`rounded-xl border px-3 py-2 text-left flex items-center gap-2 transition-colors ${
                        active
                          ? 'bg-[#16845B] text-white border-[#16845B]'
                          : 'bg-[#F7F8FA] text-[#17212B] border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span className={active ? 'text-white' : 'text-[#64748B]'}>
                        <LocationIcon id={loc.id} />
                      </span>
                      <span className="text-xs font-medium truncate">
                        {language === 'en' ? loc.short_en : loc.short_hi}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {isReverse && (
            <div className="rounded-xl bg-slate-100 border border-slate-200 px-3.5 py-2 text-xs font-medium text-[#142A43]">
              Showing reverse-direction Estimated Fair Fare reference.
            </div>
          )}

          {/* Clean Route Cards */}
          <div className="space-y-3">
            {matched.map((r) => {
              const meta = MODE_LABELS[r.transport_type] ?? MODE_LABELS.ebus;
              const Icon = meta.Icon;
              return (
                <article
                  key={r.id}
                  data-testid={`route-card-${r.id}`}
                  className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-[0_1px_3px_rgba(23,33,43,0.05)] space-y-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.pillClass}`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{meta.label}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#64748B] tabular-nums">
                      <Clock className="w-3.5 h-3.5" />~{r.estimated_duration_mins} mins
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-[#64748B]">
                        {r.origin_name} → {r.dest_name}
                      </p>
                      <h3 className="text-base sm:text-lg font-semibold text-[#17212B] mt-0.5">
                        {r.route_label}
                      </h3>
                    </div>

                    <div className="sm:text-right">
                      <p className="text-[11px] font-medium text-[#64748B]">
                        Estimated Fair Fare
                      </p>
                      <p className="text-xl sm:text-2xl font-bold text-[#16845B] tabular-nums">
                        {r.estimated_fare_min !== null && r.estimated_fare_max !== null
                          ? `₹${r.estimated_fare_min} – ₹${r.estimated_fare_max}`
                          : 'Not verified'}
                      </p>
                      {r.overcharge_warning_above && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#DC4545] mt-0.5">
                          <AlertTriangle className="w-3 h-3" />
                          Alert above ₹{r.overcharge_warning_above}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#F7F8FA] border border-slate-200 px-3 py-2.5 space-y-1 text-xs">
                    <p className="flex items-start gap-2 font-medium text-[#17212B]">
                      <MapPin className="w-3.5 h-3.5 text-[#D97706] shrink-0 mt-0.5" />
                      <span>{language === 'en' ? r.boarding_location : r.boarding_location_hi}</span>
                    </p>
                    {r.intermediate_stops?.length > 0 && !easyMode && (
                      <p className="text-[#64748B] pl-5.5">
                        Via: {r.intermediate_stops.join(' → ')}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openDriverCard(r)}
                      className={`inline-flex items-center justify-center gap-2 rounded-xl bg-[#142A43] hover:bg-[#1e3a5f] text-white font-semibold px-4 transition-colors ${
                        easyMode ? 'min-h-[52px] text-base' : 'min-h-[38px] text-xs sm:text-sm'
                      }`}
                    >
                      <span>{language === 'en' ? 'Show Driver' : 'ड्राइवर को दिखाएं'}</span>
                    </button>

                    <SpeakButton
                      id={`rt-spk-${r.id}`}
                      text={r.audio_script_hi}
                      uiLang={language}
                      easyMode={easyMode}
                    />

                    <button
                      type="button"
                      onClick={() => setReportingId(reportingId === r.id ? null : r.id)}
                      className="inline-flex items-center gap-1 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[#DC4545] px-3 py-1.5 text-xs font-medium"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>Report Overcharge</span>
                    </button>
                  </div>

                  {reportingId === r.id && (
                    <div className="flex gap-2 pt-1">
                      <input
                        type="number"
                        value={askedFare}
                        onChange={(e) => setAskedFare(e.target.value)}
                        placeholder="Asked fare ₹"
                        className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await onReportOvercharge(r, askedFare || 'overcharge');
                          setReportingId(null);
                          setAskedFare('');
                        }}
                        className="rounded-xl bg-[#DC4545] text-white px-4 py-1.5 text-xs font-semibold"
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
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  stopCat === sc.id
                    ? 'bg-[#142A43] text-white border-[#142A43]'
                    : 'bg-white text-[#17212B] border-slate-200 hover:bg-slate-50'
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredStops.map((s) => (
              <article
                key={s.id}
                className="rounded-2xl bg-white border border-slate-200 p-4 shadow-[0_1px_2px_rgba(23,33,43,0.04)] flex items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="rounded-md bg-slate-100 text-[#142A43] px-2 py-0.5 text-[11px] font-semibold capitalize">
                      {s.stop_category.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[11px] text-[#64748B]">
                      {s.source} ({s.verification_status.replace(/_/g, ' ')})
                    </span>
                  </div>
                  <h3 className="font-semibold text-sm sm:text-base text-[#17212B] truncate">
                    {s.stop_name}
                  </h3>
                  <p className="text-xs text-[#64748B] truncate">
                    {s.nearby_landmarks || `${s.latitude.toFixed(4)}, ${s.longitude.toFixed(4)}`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onNavigateToCoord({ name: s.stop_name, lat: s.latitude, lng: s.longitude })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#142A43] hover:bg-[#1e3a5f] text-white px-3.5 py-2 text-xs font-semibold shrink-0"
                >
                  <Navigation className="w-3.5 h-3.5 text-[#D97706]" />
                  <span>Navigate</span>
                </button>
              </article>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
