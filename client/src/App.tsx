import {
  Bus,
  Download,
  HeartHandshake,
  Home,
  Hospital,
  Map as MapIcon,
  MessageSquareQuote,
  Plane,
  ShieldAlert,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { FlashcardModal } from './components/FlashcardModal';
import { TopBar } from './components/TopBar';
import { DEFAULT_PREFS, DEFAULT_SOS_PROFILE, db } from './database/offlineDb';
import { JAMMU_CORE_TRANSIT_FALLBACK } from './data/seedBundle';
import { useGnss } from './gps/useGnss';
import { ChecklistPage } from './pages/ChecklistPage';
import { ConnectivityPage } from './pages/ConnectivityPage';
import { HomeConnectPage } from './pages/HomeConnectPage';
import { HomePage } from './pages/HomePage';
import { HospitalsPage } from './pages/HospitalsPage';
import { MapsPage } from './pages/MapsPage';
import { OfflineDownloadsPage } from './pages/OfflineDownloadsPage';
import { SosPage } from './pages/SosPage';
import { TransitPage } from './pages/TransitPage';
import { VoicePage } from './pages/VoicePage';
import { listMessageOutbox, listTrustedContacts } from './services/homeConnectService';
import {
  ensureClientDefaultsSeeded,
  flushOfflineOutbox,
  submitOrQueueCrowdReport,
  syncBootstrapFromServer,
} from './services/syncService';
import type {
  ChecklistItem,
  ConnectivityHub,
  FlashcardData,
  Helpline,
  HomeConnectMessage,
  HospitalRecord,
  LanguageCode,
  OfflineRegion,
  PoiRecord,
  SosProfile,
  StreetRecord,
  SurvivalPhrase,
  TabId,
  TransitRouteRecord,
  TransitStopRecord,
  TrustedContact,
  UserPreferences,
} from './types';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [pois, setPois] = useState<PoiRecord[]>([]);
  const [hospitals, setHospitals] = useState<HospitalRecord[]>([]);
  const [transitStops, setTransitStops] = useState<TransitStopRecord[]>([]);
  const [streets, setStreets] = useState<StreetRecord[]>([]);
  const [transitRoutes, setTransitRoutes] = useState<TransitRouteRecord[]>(
    JAMMU_CORE_TRANSIT_FALLBACK
  );
  const [hubs, setHubs] = useState<ConnectivityHub[]>([]);
  const [phrases, setPhrases] = useState<SurvivalPhrase[]>([]);
  const [helplines, setHelplines] = useState<Helpline[]>([]);
  const [checklists, setChecklists] = useState<ChecklistItem[]>([]);
  const [offlineRegions, setOfflineRegions] = useState<OfflineRegion[]>([]);
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFS);
  const [sosProfile, setSosProfile] = useState<SosProfile>(DEFAULT_SOS_PROFILE);
  const [trustedContacts, setTrustedContacts] = useState<TrustedContact[]>([]);
  const [messageOutbox, setMessageOutbox] = useState<HomeConnectMessage[]>([]);
  const [pendingOutboxCount, setPendingOutboxCount] = useState<number>(0);
  const [routingValidated, setRoutingValidated] = useState<boolean>(false);

  const [isBrowserOffline, setIsBrowserOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [simulatedOffline, setSimulatedOffline] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'offline' } | null>(null);
  const [flashcard, setFlashcard] = useState<FlashcardData | null>(null);
  const [transitMapRouteShown, setTransitMapRouteShown] = useState<boolean>(false);
  const [pendingNavTarget, setPendingNavTarget] = useState<{
    name: string;
    lat: number;
    lng: number;
    origin?: { name: string; lat: number; lng: number };
    fromTransit?: boolean;
  } | null>(null);

  const isEffectiveOffline = isBrowserOffline || simulatedOffline;
  const hasDownloadedMap = offlineRegions.some((r) => Boolean(r.downloaded && r.validated));
  const packValidated = hasDownloadedMap && routingValidated && pois.length > 0;

  const gnss = useGnss(prefs.save_gps_history, isEffectiveOffline);

  const showToast = useCallback((message: string, tone: 'success' | 'offline' = 'success') => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  }, []);

  const loadFromDexie = useCallback(async () => {
    const [
      dPois,
      dHosp,
      dStops,
      dStreets,
      dRoutes,
      dHubs,
      dPhrases,
      dHelplines,
      dChecklists,
      dRegions,
      dRoutingMeta,
      dPrefs,
      dSos,
      outboxCnt,
      dContacts,
      dMsgOutbox,
    ] = await Promise.all([
      db.poi.toArray(),
      db.hospitals.toArray(),
      db.transit_stops.toArray(),
      db.streets.toArray(),
      db.transit_routes.toArray(),
      db.connectivity_hubs.toArray(),
      db.survival_phrases.toArray(),
      db.helplines.toArray(),
      db.checklists.toArray(),
      db.offline_regions.toArray(),
      db.routing_metadata.get('active_graph'),
      db.user_preferences.get('prefs'),
      db.sos_profile.get('me'),
      db.offline_outbox.where('synced').equals(0).count(),
      listTrustedContacts(),
      listMessageOutbox(),
    ]);

    setPois(dPois);
    setHospitals(dHosp);
    setTransitStops(dStops);
    setStreets(dStreets);
    setTransitRoutes(dRoutes.length > 0 ? dRoutes : JAMMU_CORE_TRANSIT_FALLBACK);
    setHubs(dHubs);
    setPhrases(dPhrases);
    setHelplines(dHelplines);
    setChecklists(dChecklists);
    setOfflineRegions(dRegions);
    setRoutingValidated(Boolean(dRoutingMeta?.validated));
    if (dPrefs) setPrefs(dPrefs);
    if (dSos) setSosProfile(dSos);
    setPendingOutboxCount(outboxCnt);
    setTrustedContacts(dContacts);
    setMessageOutbox(dMsgOutbox);
  }, []);

  const runSync = useCallback(
    async (simOffline: boolean, notifyFlush = true) => {
      if (!navigator.onLine || simOffline) return;
      setSyncing(true);
      try {
        const flushed = await flushOfflineOutbox(simOffline);
        await syncBootstrapFromServer();
        await loadFromDexie();
        if (flushed > 0 && notifyFlush) {
          showToast(
            `Back Online! ${flushed} offline report${flushed > 1 ? 's' : ''} synced.`,
            'success'
          );
        }
        const waitingMsgs = (await listMessageOutbox()).filter(
          (m) => m.status === 'waiting_for_network'
        );
        if (waitingMsgs.length > 0 && notifyFlush) {
          showToast(
            `Network returned! ${waitingMsgs.length} Home Connect message(s) ready to send.`,
            'success'
          );
        }
      } finally {
        setSyncing(false);
      }
    },
    [loadFromDexie, showToast]
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      await ensureClientDefaultsSeeded();
      if (!mounted) return;
      await loadFromDexie();
      if (navigator.onLine) {
        await runSync(false, false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [loadFromDexie, runSync]);

  useEffect(() => {
    const onOnline = () => {
      setIsBrowserOffline(false);
      runSync(simulatedOffline, true);
    };
    const onOffline = () => {
      setIsBrowserOffline(true);
      showToast('Offline detected — using saved J&K data.', 'offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [runSync, simulatedOffline, showToast]);

  async function handleChangeLanguage(language: LanguageCode) {
    const next = { ...prefs, language };
    setPrefs(next);
    await db.user_preferences.put(next);
  }

  async function handleToggleEasyMode() {
    const next = { ...prefs, easy_mode: !prefs.easy_mode };
    setPrefs(next);
    await db.user_preferences.put(next);
  }

  async function handleToggleSaveGpsHistory() {
    const next = { ...prefs, save_gps_history: !prefs.save_gps_history };
    setPrefs(next);
    await db.user_preferences.put(next);
  }

  async function handleToggleChecklist(id: string) {
    const exists = prefs.completed_checklists.includes(id);
    const completed_checklists = exists
      ? prefs.completed_checklists.filter((x) => x !== id)
      : [...prefs.completed_checklists, id];
    const next = { ...prefs, completed_checklists };
    setPrefs(next);
    await db.user_preferences.put(next);
  }

  async function handleSaveSosProfile(profile: SosProfile) {
    setSosProfile(profile);
    await db.sos_profile.put(profile);
  }

  async function handleDeleteSosProfile() {
    setSosProfile(DEFAULT_SOS_PROFILE);
    await db.sos_profile.put(DEFAULT_SOS_PROFILE);
    showToast('Emergency profile deleted from device storage.', 'success');
  }

  async function handleReportOvercharge(route: TransitRouteRecord, askedAmount: string) {
    const res = await submitOrQueueCrowdReport(
      {
        report_type: 'fare_alert',
        target_id: route.id,
        status_value: 'overcharge',
        note: `Asked ₹${askedAmount} on ${route.route_label}`,
      },
      simulatedOffline
    );
    await loadFromDexie();
    showToast(
      res.status === 'synced'
        ? 'Fare report synced to server!'
        : 'Saved offline in Outbox — will auto-sync when internet returns.',
      res.status === 'synced' ? 'success' : 'offline'
    );
  }

  async function handleConfirmHub(hub: ConnectivityHub) {
    const res = await submitOrQueueCrowdReport(
      {
        report_type: hub.hub_type === 'free_wifi' ? 'wifi_status' : 'sim_store_status',
        target_id: hub.id,
        status_value: 'working',
        note: `Confirmed working at ${hub.name}`,
      },
      simulatedOffline
    );
    await loadFromDexie();
    showToast(
      res.status === 'synced'
        ? `Confirmation synced for ${hub.carrier}!`
        : 'Saved offline in Outbox — will auto-sync when back online.',
      res.status === 'synced' ? 'success' : 'offline'
    );
  }

  function handleNavigateToCoord(target: {
    name: string;
    lat: number;
    lng: number;
    origin?: { name: string; lat: number; lng: number };
    fromTransit?: boolean;
  }) {
    setTransitMapRouteShown(Boolean(target.fromTransit));
    setPendingNavTarget(target);
    setActiveTab('maps');
  }

  function handleClearTransitMapRoute() {
    setTransitMapRouteShown(false);
    setPendingNavTarget((prev) => (prev?.fromTransit ? null : prev));
  }

  function handleUpdateTransitMapRoute(target: {
    name: string;
    lat: number;
    lng: number;
    origin: { name: string; lat: number; lng: number };
    fromTransit: boolean;
  }) {
    setTransitMapRouteShown(true);
    setPendingNavTarget(target);
  }

  // Section 13: Five primary navigation tabs (HOME | MAP | TRANSIT | CONNECT | SOS)
  const navTabs: Array<{ id: TabId; testId: string; label: string; Icon: typeof Home }> = [
    { id: 'home', testId: 'nav-home', label: prefs.language === 'en' ? 'Home' : 'होम', Icon: Home },
    { id: 'maps', testId: 'nav-maps', label: prefs.language === 'en' ? 'Map' : 'मैप', Icon: MapIcon },
    {
      id: 'transit',
      testId: 'nav-transit',
      label: prefs.language === 'en' ? 'Transit' : 'यात्रा',
      Icon: Bus,
    },
    {
      id: 'home_connect',
      testId: 'nav-connect',
      label: prefs.language === 'en' ? 'Connect' : 'कनेक्ट',
      Icon: HeartHandshake,
    },
    { id: 'sos', testId: 'nav-sos', label: 'SOS', Icon: ShieldAlert },
  ];

  const isMapView = activeTab === 'maps';

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FA] text-[#17212B]">
      <TopBar
        isEffectiveOffline={isEffectiveOffline}
        packValidated={packValidated}
        gnssStatus={gnss.status}
        gnssAccuracy={gnss.fix?.accuracy ?? null}
        language={prefs.language}
        easyMode={prefs.easy_mode}
        pendingOutboxCount={pendingOutboxCount}
        syncedReportsTotal={prefs.synced_reports_total}
        syncing={syncing}
        onChangeLanguage={handleChangeLanguage}
        onToggleEasyMode={handleToggleEasyMode}
        onManualSync={() => runSync(simulatedOffline, true)}
        onNavigate={setActiveTab}
      />

      {/* Unified Responsive Nav: Sticky horizontal sub-bar on desktop, Fixed 5-tab bar at bottom on mobile */}
      <nav
        aria-label="Primary Navigation"
        className="fixed bottom-0 inset-x-0 z-40 md:static md:z-30 bg-white/95 backdrop-blur-sm border-t md:border-t-0 md:border-b border-slate-200 shadow-[0_-2px_12px_rgba(23,33,43,0.06)] md:shadow-none"
      >
        <div className="max-w-7xl mx-auto px-1.5 sm:px-5 py-1 md:py-1.5 flex items-center justify-between gap-2">
          <div className="grid grid-cols-5 md:flex md:items-center gap-1 w-full md:w-auto">
            {navTabs.map(({ id, testId, label, Icon }) => {
              const active = activeTab === id;
              const isSos = id === 'sos';
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  data-testid={testId}
                  className={`flex flex-col md:flex-row items-center justify-center gap-0.5 md:gap-2 rounded-xl py-1.5 px-2 md:px-3.5 transition-colors ${
                    prefs.easy_mode ? 'min-h-[56px] md:min-h-[40px]' : 'min-h-[50px] md:min-h-[36px]'
                  } ${
                    active
                      ? isSos
                        ? 'bg-[#DC4545] text-white'
                        : 'bg-[#142A43] text-white'
                      : isSos
                        ? 'text-[#DC4545] hover:bg-red-50'
                        : 'text-[#64748B] hover:text-[#17212B] hover:bg-slate-100'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active && !isSos ? 'text-[#D97706]' : ''
                    }`}
                  />
                  <span className="text-[11px] md:text-xs font-semibold leading-none">{label}</span>
                </button>
              );
            })}
          </div>

          {/* Desktop Quick Shortcuts to Secondary Screens */}
          <div className="hidden lg:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('hospitals')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'hospitals'
                  ? 'bg-slate-100 text-[#142A43] font-semibold'
                  : 'text-[#64748B] hover:text-[#17212B] hover:bg-slate-50'
              }`}
            >
              <Hospital className="w-3.5 h-3.5" />
              <span>Hospitals</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('voice')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'voice'
                  ? 'bg-slate-100 text-[#142A43] font-semibold'
                  : 'text-[#64748B] hover:text-[#17212B] hover:bg-slate-50'
              }`}
            >
              <MessageSquareQuote className="w-3.5 h-3.5" />
              <span>Voice Helper</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('downloads')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'downloads'
                  ? 'bg-slate-100 text-[#142A43] font-semibold'
                  : 'text-[#64748B] hover:text-[#17212B] hover:bg-slate-50'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Offline Maps</span>
            </button>
          </div>
        </div>
      </nav>

      {toast && (
        <div
          role="status"
          data-testid="sync-toast"
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 w-[90%] max-w-md rounded-xl px-4 py-2.5 text-xs sm:text-sm font-semibold shadow-lg border text-center ${
            toast.tone === 'success'
              ? 'bg-[#16845B] text-white border-emerald-700'
              : 'bg-[#142A43] text-amber-200 border-[#D97706]'
          }`}
        >
          {toast.message}
        </div>
      )}

      <main
        className={`flex-1 w-full mx-auto px-3.5 sm:px-5 pt-4 pb-24 md:pb-8 ${
          isMapView ? 'max-w-7xl' : 'max-w-5xl'
        }`}
      >
        {activeTab === 'home' && (
          <HomePage
            language={prefs.language}
            easyMode={prefs.easy_mode}
            isEffectiveOffline={isEffectiveOffline}
            packValidated={packValidated}
            poisCount={pois.length}
            hospitalsCount={hospitals.length}
            stopsCount={transitStops.length}
            gnssFix={gnss.fix}
            gnssStatus={gnss.status}
            gnssStatusLabel={gnss.statusLabel}
            gnssAccuracyTier={gnss.accuracyTier}
            gnssError={gnss.errorMessage}
            onRequestGnss={gnss.requestSingleFix}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'maps' && (
          <MapsPage
            pois={pois}
            hospitals={hospitals}
            transitStops={transitStops}
            streets={streets}
            offlineRegions={offlineRegions}
            packValidated={packValidated}
            isEffectiveOffline={isEffectiveOffline}
            gnssFix={gnss.fix}
            gnssStatus={gnss.status}
            gnssStatusLabel={gnss.statusLabel}
            gnssAccuracyTier={gnss.accuracyTier}
            gnssError={gnss.errorMessage}
            language={prefs.language}
            easyMode={prefs.easy_mode}
            pendingNavTarget={pendingNavTarget}
            onClearPendingNavTarget={() => setPendingNavTarget(null)}
            onRequestGnss={gnss.requestSingleFix}
            onStartGnssWatch={gnss.startWatching}
            onGoToDownloads={() => setActiveTab('downloads')}
          />
        )}

        {activeTab === 'transit' && (
          <TransitPage
            routes={transitRoutes}
            stops={transitStops}
            language={prefs.language}
            easyMode={prefs.easy_mode}
            onShowFlashcard={setFlashcard}
            onReportOvercharge={handleReportOvercharge}
            onNavigateToCoord={handleNavigateToCoord}
            onClearMapRoute={handleClearTransitMapRoute}
            hasActiveTransitMapRoute={transitMapRouteShown}
            onUpdateTransitMapRoute={handleUpdateTransitMapRoute}
          />
        )}

        {activeTab === 'voice' && (
          <VoicePage
            phrases={phrases}
            language={prefs.language}
            easyMode={prefs.easy_mode}
            onShowFlashcard={setFlashcard}
          />
        )}

        {activeTab === 'sos' && (
          <SosPage
            helplines={helplines}
            sosProfile={sosProfile}
            saveGpsHistory={prefs.save_gps_history}
            language={prefs.language}
            easyMode={prefs.easy_mode}
            onSaveSosProfile={handleSaveSosProfile}
            onDeleteSosProfile={handleDeleteSosProfile}
            onToggleSaveGpsHistory={handleToggleSaveGpsHistory}
            onOpenHomeConnect={() => setActiveTab('home_connect')}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'home_connect' && (
          <HomeConnectPage
            contacts={trustedContacts}
            outbox={messageOutbox}
            sosProfile={sosProfile}
            pois={pois}
            streets={streets}
            hospitals={hospitals}
            transitStops={transitStops}
            gnssFix={gnss.fix}
            gnssStatus={gnss.status}
            gnssStatusLabel={gnss.statusLabel}
            gnssAccuracyTier={gnss.accuracyTier}
            gnssError={gnss.errorMessage}
            isEffectiveOffline={isEffectiveOffline}
            language={prefs.language}
            easyMode={prefs.easy_mode}
            onRefreshContactsAndOutbox={loadFromDexie}
            onRequestGnss={gnss.requestSingleFix}
          />
        )}

        {activeTab === 'hospitals' && (
          <HospitalsPage
            hospitals={hospitals}
            pois={pois}
            gnssFix={gnss.fix}
            gnssStatus={gnss.status}
            gnssStatusLabel={gnss.statusLabel}
            gnssAccuracyTier={gnss.accuracyTier}
            gnssError={gnss.errorMessage}
            language={prefs.language}
            easyMode={prefs.easy_mode}
            onRequestGnss={gnss.requestSingleFix}
            onNavigateToCoord={handleNavigateToCoord}
          />
        )}

        {activeTab === 'connectivity' && (
          <ConnectivityPage
            hubs={hubs}
            language={prefs.language}
            easyMode={prefs.easy_mode}
            onConfirmWorking={handleConfirmHub}
            onNavigateToCoord={handleNavigateToCoord}
          />
        )}

        {activeTab === 'downloads' && (
          <OfflineDownloadsPage
            regions={offlineRegions}
            language={prefs.language}
            easyMode={prefs.easy_mode}
            isEffectiveOffline={isEffectiveOffline}
            onRegionsChanged={loadFromDexie}
          />
        )}

        {activeTab === 'checklist' && (
          <ChecklistPage
            checklists={checklists}
            completedIds={prefs.completed_checklists}
            language={prefs.language}
            easyMode={prefs.easy_mode}
            onToggleItem={handleToggleChecklist}
            onBackHome={() => setActiveTab('home')}
          />
        )}

        {/* Restrained Footer with OSM Attribution & Test Offline Mode Switch */}
        <footer className="mt-8 pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#64748B]">
          <p className="font-medium text-center sm:text-left">
            Map &amp; POI data © OpenStreetMap contributors (ODbL) • ZeroBar J&amp;K — Navigate Without Internet
          </p>
          <button
            type="button"
            role="switch"
            aria-checked={simulatedOffline}
            onClick={async () => {
              const next = !simulatedOffline;
              setSimulatedOffline(next);
              if (!next && navigator.onLine) {
                await runSync(false, true);
              } else if (next) {
                showToast('Test Offline Mode ON — network calls blocked.', 'offline');
              }
            }}
            data-testid="test-offline-toggle"
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
              simulatedOffline
                ? 'bg-[#142A43] text-amber-300 border-[#142A43]'
                : 'bg-white text-[#17212B] border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Plane className="w-3.5 h-3.5" />
            <span>Test Offline Mode: {simulatedOffline ? 'ON' : 'OFF'}</span>
          </button>
        </footer>
      </main>

      <FlashcardModal
        data={flashcard}
        uiLang={prefs.language}
        onClose={() => setFlashcard(null)}
      />
    </div>
  );
}

export default App;
