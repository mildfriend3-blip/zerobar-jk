import {
  AlertCircle,
  Hospital,
  LocateFixed,
  Navigation,
  PhoneCall,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import { haversineMeters } from '../navigation/astarEngine';
import type { GnssFix, HospitalRecord, LanguageCode, PoiRecord } from '../types';

interface HospitalsPageProps {
  hospitals: HospitalRecord[];
  pois: PoiRecord[];
  gnssFix: GnssFix | null;
  language: LanguageCode;
  easyMode: boolean;
  onRequestGnss: () => void;
  onNavigateToCoord: (target: { name: string; lat: number; lng: number }) => void;
}

const TYPE_FILTERS = [
  { id: 'all', label: 'All Medical' },
  { id: 'hospital', label: 'Hospitals' },
  { id: 'government_hospital', label: 'Govt Hospitals' },
  { id: 'private_hospital', label: 'Private Hospitals' },
  { id: 'medical_college', label: 'Medical Colleges' },
  { id: 'clinic', label: 'Clinics' },
  { id: 'emergency_facility', label: 'Emergency' },
  { id: 'pharmacy', label: 'Pharmacies' },
] as const;

const DIST_FILTERS = [
  { km: 1, label: 'Within 1 km' },
  { km: 3, label: 'Within 3 km' },
  { km: 5, label: 'Within 5 km' },
  { km: 10, label: 'Within 10 km' },
  { km: 0, label: 'All Available' },
] as const;

// Jammu Tawi Station fallback reference ONLY for sorting when GNSS is not active, clearly labeled!
const JAMMU_CENTER_REF = { lat: 32.7266, lng: 74.857 };

export function HospitalsPage({
  hospitals,
  pois,
  gnssFix,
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
        if (typeFilter === 'hospital') {
          if (h.hospital_type === 'pharmacy' || h.hospital_type === 'clinic') return false;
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#0F172A]">
            {language === 'en' ? '🏥 Nearby Hospitals & Medical Help' : '🏥 नजदीकी अस्पताल और दवाखाना'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 font-medium">
            {gnssFix
              ? `Sorted by distance from your GNSS location (${gnssFix.lat.toFixed(4)}, ${gnssFix.lng.toFixed(4)} ±${gnssFix.accuracy}m)`
              : 'GNSS location not active yet — showing distance from central Jammu reference. Tap Locate for live distance.'}
          </p>
        </div>
        <SpeakButton
          id="hosp-intro"
          text="आपातकाल में सबसे नजदीकी अस्पताल खोजने के लिए लाल बटन दबाएं। सभी अस्पताल ओपनस्ट्रीटमैप डेटा से ऑफलाइन दिख रहे हैं।"
          uiLang={language}
          easyMode={easyMode}
        />
      </div>

      {/* Prominent FIND NEAREST HOSPITAL + GNSS Locate */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={handleFindNearest}
          data-testid="find-nearest-hospital-btn"
          className={`sm:col-span-2 inline-flex items-center justify-center gap-2.5 rounded-3xl bg-[#DC2626] hover:bg-red-700 text-white font-black border-b-4 border-red-950 shadow-lg px-5 active:scale-95 ${
            easyMode ? 'min-h-[76px] text-xl' : 'min-h-[56px] text-base'
          }`}
        >
          <Hospital className="w-6 h-6 shrink-0" />
          <span>FIND NEAREST HOSPITAL</span>
        </button>

        <button
          type="button"
          onClick={onRequestGnss}
          className="inline-flex items-center justify-center gap-2 rounded-3xl bg-[#0F172A] text-amber-300 font-black border-b-4 border-slate-950 px-4 py-3 text-sm active:scale-95"
        >
          <LocateFixed className="w-5 h-5" />
          <span>{gnssFix ? 'Refresh GNSS' : 'Get My GNSS'}</span>
        </button>
      </div>

      {/* Search & Emergency Services Toggle */}
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search hospital, clinic, pharmacy..."
            className="w-full rounded-2xl border-2 border-slate-300 bg-white pl-10 pr-3 py-2.5 text-sm font-medium focus:border-[#D97706] focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowEmergencyServices(!showEmergencyServices)}
          className={`inline-flex items-center gap-1.5 rounded-2xl border-2 px-3.5 py-2 text-xs font-black ${
            showEmergencyServices
              ? 'bg-[#0F172A] text-amber-300 border-[#D97706]'
              : 'bg-white text-[#0F172A] border-slate-300'
          }`}
        >
          <ShieldAlert className="w-4 h-4" />
          <span>Police / Fire ({emergencyServices.length})</span>
        </button>
      </div>

      {/* Facility Type Filters */}
      <div className="flex flex-wrap gap-1.5">
        {TYPE_FILTERS.map((tf) => (
          <button
            key={tf.id}
            type="button"
            onClick={() => setTypeFilter(tf.id)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-black transition ${
              typeFilter === tf.id
                ? 'bg-[#0F172A] text-white border-[#0F172A]'
                : 'bg-white text-slate-700 border-slate-300 hover:border-amber-500'
            }`}
          >
            {tf.label}
          </button>
        ))}
      </div>

      {/* Distance Filters */}
      <div className="flex flex-wrap gap-1.5">
        {DIST_FILTERS.map((df) => (
          <button
            key={df.km}
            type="button"
            onClick={() => setRadiusKm(df.km)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-black transition ${
              radiusKm === df.km
                ? 'bg-[#059669] text-white border-emerald-800'
                : 'bg-emerald-50 text-emerald-950 border-emerald-300'
            }`}
          >
            {df.label}
          </button>
        ))}
      </div>

      {/* Police & Fire Stations Drawer */}
      {showEmergencyServices && (
        <section className="rounded-3xl bg-slate-900 text-white p-4 space-y-2.5">
          <h2 className="font-black text-sm text-amber-300">
            Nearby Police &amp; Fire Stations (OpenStreetMap)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {emergencyServices.map((es) => (
              <div
                key={es.id}
                className="rounded-2xl bg-slate-800 border border-slate-700 p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-black text-white truncate">{es.name}</p>
                  <p className="text-[11px] text-slate-300">
                    {es.subcategory?.replace(/_/g, ' ')} • {es.distKm.toFixed(2)} km
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onNavigateToCoord({ name: es.name, lat: es.latitude, lng: es.longitude })
                  }
                  className="rounded-xl bg-amber-500 text-[#0F172A] px-2.5 py-1.5 text-xs font-black shrink-0"
                >
                  Navigate
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Results Count & Disclaimer */}
      <div className="flex items-center justify-between text-xs font-bold text-slate-600 px-1">
        <span>Showing {sortedHospitals.length} OpenStreetMap medical facilities</span>
        <span>Source: OpenStreetMap (ODbL)</span>
      </div>

      {/* Hospital Cards */}
      {sortedHospitals.length === 0 ? (
        <div className="rounded-3xl bg-amber-50 border-2 border-amber-300 p-5 text-center space-y-2">
          <AlertCircle className="w-7 h-7 text-[#D97706] mx-auto" />
          <p className="font-black text-sm text-[#0F172A]">
            No facilities found within {radiusKm} km for this filter. Try &quot;All Available&quot;.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sortedHospitals.slice(0, 50).map((h) => (
            <article
              key={h.id}
              data-testid={`hospital-card-${h.id}`}
              className="rounded-3xl bg-white border-2 border-slate-300 p-4 shadow-sm space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="rounded-full bg-rose-100 text-rose-900 border border-rose-300 px-2.5 py-0.5 text-[11px] font-black uppercase">
                      {h.hospital_type.replace(/_/g, ' ')}
                    </span>
                    {h.emergency_available === true && (
                      <span className="rounded-full bg-[#DC2626] text-white px-2.5 py-0.5 text-[11px] font-black">
                        Emergency Verified
                      </span>
                    )}
                    <span className="rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-[10px] font-bold">
                      {h.verification_status === 'osm_sourced' ? 'OSM Sourced' : h.verification_status}
                    </span>
                  </div>
                  <h2 className="text-base sm:text-lg font-black text-[#0F172A] mt-1">
                    {h.hospital_name}
                  </h2>
                </div>

                <span className="rounded-2xl bg-emerald-100 text-[#059669] border border-emerald-300 px-3 py-1 text-sm font-black shrink-0">
                  {h.distKm.toFixed(2)} km
                </span>
              </div>

              <div className="text-xs text-slate-700 space-y-0.5 font-medium">
                <p>Address: {h.address || 'Not recorded in OSM'}</p>
                <p>Hours: {h.opening_hours || 'Opening hours not verified'}</p>
                <p>Phone: {h.phone_number || 'Phone not verified in OSM'}</p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onNavigateToCoord({
                      name: h.hospital_name,
                      lat: h.latitude,
                      lng: h.longitude,
                    })
                  }
                  className={`flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#0F172A] hover:bg-slate-800 text-amber-300 font-black px-4 active:scale-95 ${
                    easyMode ? 'min-h-[60px] text-base' : 'min-h-[44px] text-xs sm:text-sm'
                  }`}
                >
                  <Navigation className="w-4 h-4" />
                  <span>Navigate Offline</span>
                </button>

                {h.phone_number ? (
                  <a
                    href={`tel:${h.phone_number.replace(/[^+\d]/g, '')}`}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#059669] text-white font-black px-4 ${
                      easyMode ? 'min-h-[60px] text-base' : 'min-h-[44px] text-xs sm:text-sm'
                    }`}
                  >
                    <PhoneCall className="w-4 h-4" />
                    <span>Call</span>
                  </a>
                ) : (
                  <a
                    href="tel:108"
                    className={`inline-flex items-center justify-center gap-1.5 rounded-2xl bg-red-50 border-2 border-red-300 text-[#DC2626] font-black px-4 ${
                      easyMode ? 'min-h-[60px] text-base' : 'min-h-[44px] text-xs sm:text-sm'
                    }`}
                  >
                    <PhoneCall className="w-4 h-4" />
                    <span>Call 108</span>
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
          ))}
        </div>
      )}
    </div>
  );
}
