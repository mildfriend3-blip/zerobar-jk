import { Volume2, Square } from 'lucide-react';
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
  variant?: 'primary' | 'amber' | 'dark' | 'sos' | 'subtle';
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
  variant = 'subtle',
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
    primary: 'bg-[#16845B] hover:bg-[#126b4a] text-white border-transparent',
    amber: 'bg-[#D97706] hover:bg-amber-700 text-white border-transparent',
    dark: 'bg-[#142A43] hover:bg-[#1d3958] text-white border-transparent',
    sos: 'bg-[#DC4545] hover:bg-red-700 text-white border-transparent',
    subtle:
      'bg-white hover:bg-slate-50 text-[#17212B] border-slate-200 hover:border-slate-300 shadow-[0_1px_2px_rgba(23,33,43,0.05)]',
  };

  return (
    <button
      type="button"
      onClick={() => speak(id, text, speechLang)}
      aria-label={isPlaying ? stopLabel : listenLabel}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border font-medium transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] ${
        isPlaying
          ? 'bg-[#142A43] text-amber-200 border-[#142A43]'
          : colorMap[variant]
      } ${
        easyMode
          ? 'min-h-[52px] px-4 py-2.5 text-base font-semibold'
          : 'min-h-[38px] px-3 py-1.5 text-xs sm:text-sm'
      } ${className}`}
    >
      {isPlaying ? (
        <>
          <Square className="w-3.5 h-3.5 fill-current shrink-0" />
          <span>{stopLabel}</span>
        </>
      ) : (
        <>
          <Volume2 className={easyMode ? 'w-5 h-5 shrink-0' : 'w-4 h-4 shrink-0'} />
          <span>{listenLabel}</span>
        </>
      )}
    </button>
  );
}
