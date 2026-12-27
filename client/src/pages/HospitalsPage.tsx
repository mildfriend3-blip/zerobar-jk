import {
  AlertCircle,
  Hospital,
  Loader2,
  LocateFixed,
  Navigation,
  PhoneCall,
  Search,
  Shield,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import type { AccuracyTierLabel, GnssStatus } from '../gps/locationService';
import { haversineMeters } from '../navigation/astarEngine';
import type { GnssFix, HospitalRecord, LanguageCode, PoiRecord } from '../types';

interface HospitalsPageProps {
  hospitals: HospitalRecord[];
  pois: PoiRecord[];
  gnssFix: GnssFix | null;
  gnssStatus?: GnssStatus;
  gnssStatusLabel?: string;
  gnssAccuracyTier?: AccuracyTierLabel | null;
  gnssError?: string | null;
  language: LanguageCode;
  easyMode: boolean;
  onRequestGnss: () => void;
  onNavigateToCoord: (target: { name: string; lat: number; lng: number }) => void;
}

const TYPE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'government_hospital', label: 'Government' },
  { id: 'private_hospital', label: 'Private' },
  { id: 'emergency_facility', label: 'Emergency' },
  { id: 'pharmacy', label: 'Pharmacy' },
  { id: 'clinic', label: 'Clinics' },
  { id: 'medical_college', label: 'Medical Colleges' },
] as const;

const DIST_FILTERS = [
  { km: 1, label: 'Within 1 km' },
  { km: 3, label: 'Within 3 km' },
  { km: 5, label: 'Within 5 km' },
  { km: 10, label: 'Within 10 km' },
  { km: 0, label: 'All' },
] as const;

const JAMMU_CENTER_REF = { lat: 32.7266, lng: 74.857 };

export function HospitalsPage({
  hospitals,
  pois,
  gnssFix,
  gnssStatus,
  gnssStatusLabel,
  gnssAccuracyTier,
  gnssError,
  language,
  easyMode,
  onRequestGnss,
  onNavigateToCoord,
}: HospitalsPageProps) {
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [radiusKm, setRadiusKm] = useState<number>(10);
  const [search, setSearch] = useState('');
  const [showEmergencyServices, setShowEmergencyServices] = useState(false);

  const refLat = gnssFix?.lat ?? JAMMU_CENTER_REF.lat;
  const refLng = gnssFix?.lng ?? JAMMU_CENTER_REF.lng;

  const sortedHospitals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hospitals
      .filter((h) => {
        if (typeFilter === 'emergency_facility') {
          if (!h.emergency_available && h.hospital_type !== 'emergency_facility') return false;
        } else if (typeFilter !== 'all' && h.hospital_type !== typeFilter) {
          return false;
        }
        if (q) {
          const hay = `${h.hospital_name} ${h.address || ''} ${h.hospital_type}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((h) => ({
        ...h,
        distKm: haversineMeters(refLat, refLng, h.latitude, h.longitude) / 1000,
      }))
      .filter((h) => (radiusKm > 0 ? h.distKm <= radiusKm : true))
      .sort((a, b) => a.distKm - b.distKm);
  }, [hospitals, typeFilter, radiusKm, search, refLat, refLng]);

  const emergencyServices = useMemo(() => {
    return pois
      .filter((p) => p.category === 'police' || p.category === 'fire_station')
      .map((p) => ({
        ...p,
        distKm: haversineMeters(refLat, refLng, p.latitude, p.longitude) / 1000,
      }))
      .sort((a, b) => a.distKm - b.distKm)
      .slice(0, 12);
  }, [pois, refLat, refLng]);

  function handleFindNearest() {
    if (!gnssFix) onRequestGnss();
    const first = sortedHospitals[0];
    if (first) {
      onNavigateToCoord({
        name: first.hospital_name,
        lat: first.latitude,
        lng: first.longitude,
      });
    }
  }

  return (
    <div className="space-y-5">
      {/* Page Heading & Audio Assist */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#17212B]">
            {language === 'en' ? 'Healthcare Near You' : 'आपके पास स्वास्थ्य सेवाएं'}
          </h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            {gnssFix
              ? `${gnssStatus === 'stale' ? 'Last known (STALE)' : 'GNSS position'}: ${gnssFix.lat.toFixed(5)}, ${gnssFix.lng.toFixed(5)} (±${Math.round(gnssFix.accuracy)}m${gnssAccuracyTier ? ` • ${gnssAccuracyTier}` : ''})`
              : gnssError ||
                gnssStatusLabel ||
                'Sorted from central Jammu reference. Tap Locate Me for device distance.'}
          </p>
        </div>
        <SpeakButton
          id="hosp-intro"
          text="आपातकाल में सबसे नजदीकी अस्पताल जाने के लिए फाइंड नियरेस्ट हॉस्पिटल दबाएं। सभी अस्पताल बिना इंटरनेट दूरी के अनुसार दिख रहे हैं।"
          uiLang={language}
          easyMode={easyMode}
        />
      </div>

      {/* Location & Emergency Dispatch Header Bar */}
      <section className="rounded-2xl bg-white border border-slate-200 p-4 shadow-[0_1px_3px_rgba(23,33,43,0.05)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-50 text-[#DC4545] flex items-center justify-center shrink-0">
            <Hospital className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-[#64748B]">
              {sortedHospitals.length} facilities within {radiusKm > 0 ? `${radiusKm} km` : 'J&K'}
            </p>
            <p className="text-sm font-semibold text-[#17212B]">
              {sortedHospitals[0]
                ? `Nearest: ${sortedHospitals[0].hospital_name} (${sortedHospitals[0].distKm.toFixed(2)} km)`
                : 'Adjust radius to discover nearby hospitals'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRequestGnss}
            disabled={gnssStatus === 'searching' || gnssStatus === 'initialising'}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F7F8FA] hover:bg-slate-100 disabled:opacity-60 border border-slate-200 px-3 py-2 text-xs font-semibold text-[#142A43]"
          >
            {gnssStatus === 'searching' || gnssStatus === 'initialising' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <LocateFixed className="w-3.5 h-3.5" />
            )}
            <span>
              {gnssStatus === 'searching' || gnssStatus === 'initialising'
                ? 'Searching...'
                : gnssFix
                  ? 'Refresh GNSS'
                  : 'Locate Me'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleFindNearest}
            data-testid="find-nearest-hospital-btn"
            className={`inline-flex items-center justify-center gap-2 rounded-xl bg-[#DC4545] hover:bg-red-600 text-white font-semibold px-4 shadow-sm transition-colors ${
              easyMode ? 'min-h-[54px] text-base' : 'min-h-[40px] text-xs sm:text-sm'
            }`}
          >
            <Navigation className="w-4 h-4" />
            <span>Find Nearest Hospital</span>
          </button>
        </div>
      </section>

      {/* Search, Police/Fire Drawer & Clean Filter Chips */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search hospital, clinic, pharmacy..."
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm text-[#17212B] placeholder:text-[#64748B] focus:border-[#142A43] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowEmergencyServices(!showEmergencyServices)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
              showEmergencyServices
                ? 'bg-[#142A43] text-white border-[#142A43]'
                : 'bg-white text-[#17212B] border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Police / Fire ({emergencyServices.length})</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex flex-wrap gap-1.5">
            {TYPE_FILTERS.map((tf) => (
              <button
                key={tf.id}
                type="button"
                onClick={() => setTypeFilter(tf.id)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  typeFilter === tf.id
                    ? 'bg-[#142A43] text-white border-[#142A43]'
                    : 'bg-white text-[#17212B] border-slate-200 hover:bg-slate-50'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {DIST_FILTERS.map((df) => (
              <button
                key={df.km}
                type="button"
                onClick={() => setRadiusKm(df.km)}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                  radiusKm === df.km
                    ? 'bg-[#16845B] text-white border-[#16845B]'
                    : 'bg-white text-[#64748B] border-slate-200 hover:text-[#17212B]'
                }`}
              >
                {df.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Police & Fire Services Drawer */}
      {showEmergencyServices && (
        <section className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3 shadow-sm">
          <h2 className="font-semibold text-sm text-[#17212B]">
            Nearby Police &amp; Fire Stations (OpenStreetMap)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {emergencyServices.map((es) => (
              <div
                key={es.id}
                className="rounded-xl bg-[#F7F8FA] border border-slate-200 p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#17212B] truncate">{es.name}</p>
                  <p className="text-[11px] text-[#64748B] tabular-nums">
                    {es.subcategory?.replace(/_/g, ' ')} • {es.distKm.toFixed(2)} km
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onNavigateToCoord({ name: es.name, lat: es.latitude, lng: es.longitude })
                  }
                  className="rounded-lg bg-[#142A43] text-white px-2.5 py-1 text-xs font-semibold shrink-0"
                >
                  Navigate
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Hospital Cards */}
      {sortedHospitals.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-2">
          <AlertCircle className="w-6 h-6 text-[#D97706] mx-auto" />
          <p className="font-semibold text-sm text-[#17212B]">
            No facilities found within {radiusKm} km for this filter. Try expanding to &quot;All&quot;.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {sortedHospitals.slice(0, 50).map((h, idx) => {
            const isNearest = idx === 0;
            return (
              <article
                key={h.id}
                data-testid={`hospital-card-${h.id}`}
                className={`rounded-2xl bg-white border p-4 shadow-[0_1px_3px_rgba(23,33,43,0.05)] flex flex-col justify-between gap-3.5 ${
                  isNearest ? 'border-[#16845B] ring-1 ring-[#16845B]/20' : 'border-slate-200'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {isNearest && (
                        <span className="rounded-md bg-emerald-50 text-[#16845B] border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold">
                          Nearest
                        </span>
                      )}
                      <span className="rounded-md bg-slate-100 text-[#142A43] px-2 py-0.5 text-[11px] font-medium capitalize">
                        {h.hospital_type.replace(/_/g, ' ')}
                      </span>
                      {h.emergency_available === true && (
                        <span className="rounded-md bg-red-50 text-[#DC4545] border border-red-200 px-2 py-0.5 text-[11px] font-semibold">
                          Emergency
                        </span>
                      )}
                    </div>

                    <span className="text-sm font-bold text-[#16845B] tabular-nums shrink-0">
                      {h.distKm.toFixed(2)} km
                    </span>
                  </div>

                  <h2 className="text-base font-semibold text-[#17212B] leading-snug">
                    {h.hospital_name}
                  </h2>

                  <div className="text-xs text-[#64748B] space-y-0.5">
                    <p>{h.address || 'Address not recorded in OSM'}</p>
                    {h.opening_hours && <p>Hours: {h.opening_hours}</p>}
                    <p>
                      Phone:{' '}
                      <span className="font-medium text-[#17212B] tabular-nums">
                        {h.phone_number || 'Not verified in OSM'}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onNavigateToCoord({
                        name: h.hospital_name,
                        lat: h.latitude,
                        lng: h.longitude,
                      })
                    }
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl ${
                      isNearest
                        ? 'bg-[#DC4545] hover:bg-red-600 text-white'
                        : 'bg-[#142A43] hover:bg-[#1e3a5f] text-white'
                    } font-semibold px-3.5 transition-colors ${
                      easyMode ? 'min-h-[52px] text-sm' : 'min-h-[38px] text-xs'
                    }`}
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Navigate</span>
                  </button>

                  {h.phone_number ? (
                    <a
                      href={`tel:${h.phone_number.replace(/[^+\d]/g, '')}`}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#16845B] hover:bg-[#126b4a] text-white font-semibold px-3.5 ${
                        easyMode ? 'min-h-[52px] text-sm' : 'min-h-[38px] text-xs'
                      }`}
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      <span>Call</span>
                    </a>
                  ) : (
                    <a
                      href="tel:108"
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[#DC4545] font-semibold px-3.5 ${
                        easyMode ? 'min-h-[52px] text-sm' : 'min-h-[38px] text-xs'
                      }`}
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      <span>108</span>
                    </a>
                  )}

                  <SpeakButton
                    id={`hosp-spk-${h.id}`}
                    text={`${h.hospital_name}। दूरी ${h.distKm.toFixed(1)} किलोमीटर।`}
                    uiLang={language}
                    easyMode={easyMode}
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
