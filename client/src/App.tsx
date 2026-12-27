import { Bus, Home, Map as MapIcon, MessageSquareQuote, Plane, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { FlashcardModal } from './components/FlashcardModal';
import { TopBar } from './components/TopBar';
import { DEFAULT_PREFS, DEFAULT_SOS_PROFILE, db } from './database/offlineDb';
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
  const [transitRoutes, setTransitRoutes] = useState<TransitRouteRecord[]>([]);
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
  const [pendingNavTarget, setPendingNavTarget] = useState<{
    name: string;
    lat: number;
    lng: number;
  } | null>(null);

  const isEffectiveOffline = isBrowserOffline || simulatedOffline;
  const hasDownloadedMap = offlineRegions.some((r) => Boolean(r.downloaded && r.validated));
  const packValidated = hasDownloadedMap && routingValidated && pois.length > 0;

  const gnss = useGnss(prefs.save_gps_history);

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
    setTransitRoutes(dRoutes);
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
      showToast('Offline detected — operating from local Dexie & OPFS storage.', 'offline');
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

  function handleNavigateToCoord(target: { name: string; lat: number; lng: number }) {
    setPendingNavTarget(target);
    setActiveTab('maps');
  }

  // Section 14: Five-tab bottom navigation (Home, Maps, Transit, Voice, SOS)
  const navTabs: Array<{ id: TabId; label: string; Icon: typeof Home }> = [
    { id: 'home', label: prefs.language === 'en' ? 'Home' : 'होम', Icon: Home },
    { id: 'maps', label: prefs.language === 'en' ? 'Maps' : 'मैप्स', Icon: MapIcon },
    { id: 'transit', label: prefs.language === 'en' ? 'Transit' : 'बस/ऑटो', Icon: Bus },
    { id: 'voice', label: prefs.language === 'en' ? 'Voice' : 'आवाज़', Icon: MessageSquareQuote },
    { id: 'sos', label: 'SOS', Icon: ShieldAlert },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-[#0F172A]">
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

      {toast && (
        <div
          role="status"
          data-testid="sync-toast"
          className={`fixed top-28 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md rounded-2xl px-4 py-3 text-xs sm:text-sm font-black shadow-2xl border-2 text-center ${
            toast.tone === 'success'
              ? 'bg-[#059669] text-white border-emerald-200'
              : 'bg-[#0F172A] text-amber-300 border-[#D97706]'
          }`}
        >
          {toast.message}
        </div>
      )}

      <main className="flex-1 max-w-4xl w-full mx-auto px-3.5 sm:px-5 pt-4 pb-28">
        {activeTab === 'home' && (
          <HomePage
            language={prefs.language}
            easyMode={prefs.easy_mode}
            isEffectiveOffline={isEffectiveOffline}
            packValidated={packValidated}
            poisCount={pois.length}
            hospitalsCount={hospitals.length}
            stopsCount={transitStops.length}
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
          />
        )}

        {activeTab === 'home_connect' && (
          <HomeConnectPage
            contacts={trustedContacts}
            outbox={messageOutbox}
            sosProfile={sosProfile}
            pois={pois}
            streets={streets}
            gnssFix={gnss.fix}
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

        {/* Footer with OSM Attribution & Test Offline Mode Toggle */}
        <footer className="mt-8 pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
          <p className="font-semibold text-center sm:text-left">
            Map &amp; POI data © OpenStreetMap contributors (ODbL) • ZeroBar J&amp;K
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
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 font-extrabold ${
              simulatedOffline
                ? 'bg-[#0F172A] text-amber-300 border-[#D97706]'
                : 'bg-white text-slate-700 border-slate-300'
            }`}
          >
            <Plane className="w-3.5 h-3.5" />
            <span>Test Offline Mode: {simulatedOffline ? 'ON' : 'OFF'}</span>
          </button>
        </footer>
      </main>

      {/* 5-Tab Bottom Navigation */}
      <nav
        aria-label="Bottom Navigation"
        className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t-2 border-slate-300 shadow-[0_-4px_20px_rgba(15,23,42,0.08)]"
      >
        <div className="max-w-4xl mx-auto grid grid-cols-5 gap-1 px-1.5 py-1.5">
          {navTabs.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            const isSos = id === 'sos';
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                data-testid={`nav-${id}`}
                className={`flex flex-col items-center justify-center rounded-2xl py-2 px-1 transition active:scale-95 ${
                  prefs.easy_mode ? 'min-h-[68px]' : 'min-h-[56px]'
                } ${
                  active
                    ? isSos
                      ? 'bg-[#DC2626] text-white'
                      : 'bg-[#0F172A] text-amber-300'
                    : isSos
                      ? 'text-[#DC2626] hover:bg-red-50'
                      : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className={prefs.easy_mode ? 'w-6 h-6' : 'w-5 h-5'} />
                <span className="text-[11px] sm:text-xs font-black mt-1 leading-none">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <FlashcardModal
        data={flashcard}
        uiLang={prefs.language}
        onClose={() => setFlashcard(null)}
      />
    </div>
  );
}

export default App;
