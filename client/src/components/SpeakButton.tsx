import { Square, Volume2 } from 'lucide-react';
import type { LanguageCode } from '../types';
import { UI_LABELS, pickText } from '../utils/i18n';
import { useSpeech } from '../utils/tts';

interface SpeakButtonProps {
  id: string;
  text: string;
  speechLang?: 'hi-IN' | 'en-IN';
  uiLang: LanguageCode;
  easyMode: boolean;
  labelHi?: string;
  labelEn?: string;
  variant?: 'primary' | 'amber' | 'dark' | 'sos';
  className?: string;
}

export function SpeakButton({
  id,
  text,
  speechLang = 'hi-IN',
  uiLang,
  easyMode,
  labelHi,
  labelEn,
  variant = 'amber',
  className = '',
}: SpeakButtonProps) {
  const { speakingId, speak } = useSpeech();
  const isPlaying = speakingId === id;

  const listenLabel =
    uiLang === 'en'
      ? labelEn || UI_LABELS.listen.en
      : labelHi || pickText(uiLang, UI_LABELS.listen);
  const stopLabel = pickText(uiLang, UI_LABELS.stop);

  const colorMap: Record<NonNullable<SpeakButtonProps['variant']>, string> = {
    primary: 'bg-[#059669] hover:bg-emerald-700 text-white border-emerald-800',
    amber: 'bg-[#D97706] hover:bg-amber-700 text-white border-amber-800',
    dark: 'bg-[#0F172A] hover:bg-slate-800 text-white border-slate-950',
    sos: 'bg-[#DC2626] hover:bg-red-700 text-white border-red-900',
  };

  return (
    <button
      type="button"
      onClick={() => speak(id, text, speechLang)}
      aria-label={isPlaying ? stopLabel : listenLabel}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl border-b-4 font-bold transition-transform active:scale-95 ${
        isPlaying
          ? 'bg-[#0F172A] text-amber-300 border-amber-500 ring-2 ring-amber-400'
          : colorMap[variant]
      } ${
        easyMode
          ? 'min-h-[68px] px-5 py-3 text-lg shadow-lg'
          : 'min-h-[46px] px-4 py-2 text-sm shadow-sm'
      } ${className}`}
    >
      {isPlaying ? (
        <>
          <span className="flex items-end gap-0.5 h-5" aria-hidden="true">
            <span className="w-1 h-4 bg-amber-300 rounded-full audio-bar-1" />
            <span className="w-1 h-5 bg-amber-300 rounded-full audio-bar-2" />
            <span className="w-1 h-3.5 bg-amber-300 rounded-full audio-bar-3" />
          </span>
          <Square className="w-4 h-4 fill-current" />
          <span>{stopLabel}</span>
        </>
      ) : (
        <>
          <Volume2 className={easyMode ? 'w-6 h-6 shrink-0' : 'w-5 h-5 shrink-0'} />
          <span>🔊 {listenLabel}</span>
        </>
      )}
    </button>
  );
}
