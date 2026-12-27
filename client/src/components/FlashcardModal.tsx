import { Check, X } from 'lucide-react';
import { useEffect } from 'react';
import type { FlashcardData, LanguageCode } from '../types';
import { speakText, stopSpeaking } from '../utils/tts';
import { SpeakButton } from './SpeakButton';

interface FlashcardModalProps {
  data: FlashcardData | null;
  uiLang: LanguageCode;
  onClose: () => void;
}

export function FlashcardModal({ data, uiLang, onClose }: FlashcardModalProps) {
  useEffect(() => {
    if (!data) return;
    speakText('flashcard-modal', data.audioText, data.audioLang ?? 'hi-IN');
    return () => {
      stopSpeaking();
    };
  }, [data]);

  if (!data) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex flex-col justify-between bg-[#142A43] text-white p-5 sm:p-8 overflow-y-auto"
    >
      <div className="flex items-center justify-between gap-3 max-w-2xl w-full mx-auto">
        <span className="inline-flex items-center rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 px-3.5 py-1 text-xs font-semibold uppercase tracking-wide">
          {data.badge}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2 text-sm font-semibold text-white transition-colors"
        >
          <X className="w-4 h-4" />
          <span>{uiLang === 'en' ? 'Close' : 'बंद करें'}</span>
        </button>
      </div>

      <div className="my-auto py-6 flex flex-col items-center text-center max-w-2xl w-full mx-auto gap-5">
        <p className="text-3xl sm:text-5xl font-bold leading-snug text-white">
          {data.title_hi}
        </p>

        {data.title_dogri && (
          <div className="w-full rounded-2xl bg-white/10 border border-white/15 px-5 py-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
              डोगरी (Dogri)
            </p>
            <p className="text-xl sm:text-2xl font-semibold text-white leading-snug">
              {data.title_dogri}
            </p>
          </div>
        )}

        <p className="text-lg sm:text-2xl font-medium text-slate-200 leading-snug">
          {data.title_en}
        </p>

        {data.fareText && (
          <div className="rounded-2xl bg-[#16845B] text-white px-6 py-3.5 text-xl sm:text-2xl font-bold tabular-nums">
            {data.fareText}
          </div>
        )}

        {data.subtitle && (
          <p className="text-sm sm:text-base text-slate-300 bg-white/5 rounded-xl px-4 py-2.5 border border-white/10">
            {data.subtitle}
          </p>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 max-w-2xl w-full mx-auto">
        <SpeakButton
          id="flashcard-modal"
          text={data.audioText}
          speechLang={data.audioLang ?? 'hi-IN'}
          uiLang={uiLang}
          easyMode={true}
          labelHi="तेज़ आवाज़ में सुनें"
          labelEn="Play Loudly"
          variant="amber"
          className="w-full flex-1"
        />
        <button
          type="button"
          onClick={onClose}
          className="min-h-[52px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-white text-[#142A43] font-semibold text-base hover:bg-slate-100 transition-colors"
        >
          <Check className="w-4 h-4" />
          <span>{uiLang === 'en' ? 'Done' : 'ठीक है'}</span>
        </button>
      </div>
    </div>
  );
}
