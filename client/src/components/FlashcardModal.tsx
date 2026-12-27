import { X } from 'lucide-react';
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
    // Auto-speak when opened so illiterate users immediately hear & can show screen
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
      className="fixed inset-0 z-50 flex flex-col justify-between bg-[#0F172A] text-white p-5 sm:p-8 overflow-y-auto"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 rounded-full bg-amber-500 text-[#0F172A] px-4 py-1.5 text-sm font-black uppercase tracking-wide">
          📱 {data.badge}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-2 rounded-2xl bg-slate-800 hover:bg-slate-700 border-2 border-slate-600 px-5 py-3 text-base font-bold text-white active:scale-95"
        >
          <X className="w-6 h-6" />
          <span>{uiLang === 'en' ? 'Close' : 'बंद करें'}</span>
        </button>
      </div>

      <div className="my-auto py-6 flex flex-col items-center text-center max-w-2xl mx-auto gap-5">
        <p className="text-3xl sm:text-5xl font-black leading-snug text-amber-300">
          {data.title_hi}
        </p>

        {data.title_dogri && (
          <div className="w-full rounded-2xl bg-slate-800/90 border border-slate-700 px-5 py-4">
            <p className="text-xs font-bold uppercase tracking-wider text-amber-400 mb-1">
              डोगरी (Dogri)
            </p>
            <p className="text-xl sm:text-2xl font-bold text-white leading-snug">
              {data.title_dogri}
            </p>
          </div>
        )}

        <p className="text-xl sm:text-2xl font-bold text-slate-200 leading-snug">
          {data.title_en}
        </p>

        {data.fareText && (
          <div className="rounded-2xl bg-[#059669] text-white px-6 py-4 text-2xl sm:text-3xl font-black shadow-lg border-2 border-emerald-300">
            {data.fareText}
          </div>
        )}

        {data.subtitle && (
          <p className="text-base sm:text-lg text-slate-300 bg-slate-900/90 rounded-xl px-4 py-3 border border-slate-700">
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
          className="min-h-[68px] px-6 py-3 rounded-2xl bg-white text-[#0F172A] font-black text-lg border-b-4 border-slate-300 active:scale-95"
        >
          ✓ {uiLang === 'en' ? 'Done' : 'ठीक है / बंद करें'}
        </button>
      </div>
    </div>
  );
}
