import { Check, Accessibility, Download, RefreshCw } from 'lucide-react';
import type { GnssStatus } from '../gps/useGnss';
import type { LanguageCode, TabId } from '../types';
import { ZeroBarLogo } from './ZeroBarLogo';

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
  language,
  easyMode,
  pendingOutboxCount,
  syncing,
  onChangeLanguage,
  onToggleEasyMode,
  onManualSync,
  onNavigate,
}: TopBarProps) {
  let dotColor = 'bg-[#D97706]';
  let pillStyle = 'bg-amber-50 text-amber-900 border-amber-200';
  let statusText = 'ONLINE — OFFLINE PACK NOT DOWNLOADED';

  if (isEffectiveOffline && packValidated) {
    dotColor = 'bg-[#D97706]';
    pillStyle = 'bg-amber-50 text-[#142A43] border-amber-300';
    statusText = 'OFFLINE — USING SAVED JAMMU DATA';
  } else if (isEffectiveOffline && !packValidated) {
    dotColor = 'bg-[#DC4545]';
    pillStyle = 'bg-red-50 text-[#DC4545] border-red-200';
    statusText = 'OFFLINE — OFFLINE PACK NOT DOWNLOADED';
  } else if (!isEffectiveOffline && packValidated) {
    dotColor = 'bg-[#16845B]';
    pillStyle = 'bg-emerald-50 text-[#16845B] border-emerald-200';
    statusText = 'ONLINE — MAP DOWNLOADED';
  }

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        {/* Left: Brand Logo + Name + Clean Tagline */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex items-center gap-2.5 text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
        >
          <ZeroBarLogo size={36} className="shrink-0" />
          <div className="min-w-0">
            <span className="font-bold text-base sm:text-lg tracking-tight text-[#142A43] block leading-tight">
              ZeroBar J&amp;K
            </span>
            <span className="text-[11px] font-medium text-[#64748B] block leading-tight truncate">
              {language === 'en'
                ? 'Offline Maps & Travel Assistance'
                : language === 'dogri'
                  ? 'ऑफलाइन नक्शे ते यात्री मदद'
                  : 'ऑफलाइन मैप्स और यात्री सहायता'}
            </span>
          </div>
        </button>

        {/* Right: Compact Connectivity Pill + Language Selector + Easy Mode */}
        <div className="flex items-center gap-2 flex-wrap">
          <div
            data-testid="status-banner"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${pillStyle}`}
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} aria-hidden="true" />
            <span className="whitespace-nowrap">{statusText}</span>

            {!packValidated && (
              <button
                type="button"
                onClick={() => onNavigate('downloads')}
                data-testid="banner-download-btn"
                className="ml-1 inline-flex items-center gap-1 rounded-full bg-[#142A43] text-white px-2 py-0.5 text-[10px] font-semibold hover:bg-[#1e3a5f]"
              >
                <Download className="w-2.5 h-2.5" />
                <span>Get Pack</span>
              </button>
            )}

            {pendingOutboxCount > 0 && (
              <span className="ml-1 rounded-full bg-[#D97706] text-white px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                {pendingOutboxCount}
              </span>
            )}
          </div>

          {!isEffectiveOffline && (
            <button
              type="button"
              onClick={onManualSync}
              disabled={syncing}
              title="Sync updates"
              aria-label="Sync dataset"
              className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-xl border border-slate-200 bg-white text-[#64748B] hover:text-[#142A43] hover:bg-slate-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            </button>
          )}

          {/* Language Segmented Control */}
          <div
            role="group"
            aria-label="Language selection"
            className="inline-flex rounded-xl bg-[#F7F8FA] p-0.5 border border-slate-200"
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
                className={`px-2 sm:px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  language === item.code
                    ? 'bg-[#142A43] text-white'
                    : 'text-[#64748B] hover:text-[#17212B]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Easy Mode Toggle */}
          <button
            type="button"
            onClick={onToggleEasyMode}
            aria-pressed={easyMode}
            data-testid="easy-mode-toggle"
            className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 sm:px-3 py-1.5 text-xs font-semibold border transition-colors ${
              easyMode
                ? 'bg-[#D97706] text-white border-[#D97706]'
                : 'bg-white text-[#17212B] border-slate-200 hover:bg-slate-50'
            }`}
          >
            {easyMode ? (
              <Check className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Accessibility className="w-3.5 h-3.5 shrink-0 text-[#D97706]" />
            )}
            <span>
              {language === 'en'
                ? easyMode
                  ? 'Easy Mode ON'
                  : 'Easy Mode'
                : easyMode
                  ? 'आसान मोड ON'
                  : 'आसान मोड'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
