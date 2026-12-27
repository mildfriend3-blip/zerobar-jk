import { AlertTriangle, CheckCircle2, Download, LocateFixed, Plane, RefreshCw, SignalZero, Volume2, Wifi } from 'lucide-react';
import type { GnssStatus } from '../gps/useGnss';
import type { LanguageCode, TabId } from '../types';

interface TopBarProps {
  isEffectiveOffline: boolean;
  packValidated: boolean;
  gnssStatus: GnssStatus;
  gnssAccuracy?: number | null;
  language: LanguageCode;
  easyMode: boolean;
  pendingOutboxCount: number;
  syncedReportsTotal: number;
  syncing: boolean;
  onChangeLanguage: (lang: LanguageCode) => void;
  onToggleEasyMode: () => void;
  onManualSync: () => void;
  onNavigate: (tab: TabId) => void;
}

export function TopBar({
  isEffectiveOffline,
  packValidated,
  gnssStatus,
  gnssAccuracy,
  language,
  easyMode,
  pendingOutboxCount,
  syncedReportsTotal,
  syncing,
  onChangeLanguage,
  onToggleEasyMode,
  onManualSync,
  onNavigate,
}: TopBarProps) {
  let bannerText = 'ONLINE — OFFLINE PACK NOT DOWNLOADED';
  let bannerClass = 'bg-amber-600 text-white border-b-2 border-amber-800';
  let BannerIcon = AlertTriangle;

  if (isEffectiveOffline && packValidated) {
    bannerText = 'OFFLINE — USING SAVED JAMMU DATA';
    bannerClass = 'bg-[#0F172A] text-amber-300 border-b-4 border-[#D97706]';
    BannerIcon = Plane;
  } else if (isEffectiveOffline && !packValidated) {
    bannerText = 'OFFLINE — OFFLINE PACK NOT DOWNLOADED';
    bannerClass = 'bg-[#DC2626] text-white border-b-4 border-red-950';
    BannerIcon = AlertTriangle;
  } else if (!isEffectiveOffline && packValidated) {
    bannerText = 'ONLINE — JAMMU OFFLINE PACK READY';
    bannerClass = 'bg-[#059669] text-white border-b-2 border-emerald-800';
    BannerIcon = CheckCircle2;
  }

  return (
    <header className="sticky top-0 z-40 shadow-md">
      {/* Exact Offline Pack & Network Status Banner */}
      <div data-testid="status-banner" className={`${bannerClass} px-3 py-2`}>
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-black text-xs sm:text-sm tracking-wide">
            <BannerIcon className="w-4 h-4 shrink-0" />
            <span>{bannerText}</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap text-[11px] font-extrabold">
            {gnssStatus === 'active' && gnssAccuracy !== null && gnssAccuracy !== undefined ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-black/25 px-2.5 py-0.5">
                <LocateFixed className="w-3 h-3" />
                GNSS ±{gnssAccuracy}m
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-black/25 px-2.5 py-0.5">
                <LocateFixed className="w-3 h-3" />
                GPS LOCATION UNAVAILABLE
              </span>
            )}

            {!packValidated && (
              <button
                type="button"
                onClick={() => onNavigate('downloads')}
                data-testid="banner-download-btn"
                className="inline-flex items-center gap-1 rounded-full bg-white text-[#0F172A] px-2.5 py-0.5 font-black shadow-sm hover:bg-amber-50"
              >
                <Download className="w-3 h-3" />
                <span>Download Pack</span>
              </button>
            )}

            {pendingOutboxCount > 0 ? (
              <span className="rounded-full bg-amber-300 text-[#0F172A] px-2.5 py-0.5 font-black">
                {pendingOutboxCount} Queued
              </span>
            ) : (
              <span className="rounded-full bg-black/20 px-2.5 py-0.5">
                {syncedReportsTotal} synced
              </span>
            )}

            {!isEffectiveOffline && (
              <button
                type="button"
                onClick={onManualSync}
                disabled={syncing}
                aria-label="Sync now"
                className="inline-flex items-center gap-1 rounded-full bg-white/20 hover:bg-white/30 px-2 py-0.5"
              >
                {syncing ? (
                  <RefreshCw className="w-3 h-3 animate-spin" />
                ) : (
                  <Wifi className="w-3 h-3" />
                )}
                <span>Sync</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Sticky Language & Easy Mode Bar */}
      <div className="bg-[#FAF9F6]/95 backdrop-blur border-b-2 border-slate-200 px-3 py-2">
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="flex items-center gap-2 text-left"
          >
            <div className="w-9 h-9 rounded-xl bg-[#0F172A] text-[#D97706] flex items-center justify-center border-2 border-[#D97706] shrink-0">
              <SignalZero className="w-5 h-5" />
            </div>
            <div>
              <span className="font-black text-base sm:text-lg tracking-tight text-[#0F172A] block leading-none">
                ZeroBar J&amp;K
              </span>
              <span className="text-[11px] font-bold text-slate-600">
                {language === 'en'
                  ? 'Offline Jammu Navigation & Survival'
                  : language === 'dogri'
                    ? 'बिना नेट जम्मू मैप ते मदद'
                    : 'बिना इंटरनेट जम्मू मैप और मदद'}
              </span>
            </div>
          </button>

          <div className="flex items-center gap-2 flex-wrap">
            <div
              role="group"
              aria-label="Language selection"
              className="inline-flex rounded-xl bg-slate-200 p-1 border border-slate-300"
            >
              {(
                [
                  { code: 'hi', label: 'हिन्दी' },
                  { code: 'dogri', label: 'डोगरी' },
                  { code: 'en', label: 'EN' },
                ] as const
              ).map((item) => (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => onChangeLanguage(item.code)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-extrabold transition ${
                    language === item.code
                      ? 'bg-[#0F172A] text-white shadow-sm'
                      : 'text-slate-700 hover:text-slate-950'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onToggleEasyMode}
              aria-pressed={easyMode}
              data-testid="easy-mode-toggle"
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black border-2 transition active:scale-95 ${
                easyMode
                  ? 'bg-[#D97706] text-white border-amber-800 shadow-md'
                  : 'bg-white text-[#0F172A] border-slate-300 hover:border-amber-500'
              }`}
            >
              <Volume2 className="w-4 h-4 shrink-0" />
              <span>{easyMode ? 'आसान मोड ON' : '🔊 आसान मोड'}</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
