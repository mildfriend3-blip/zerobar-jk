import { Maximize2, VolumeX } from 'lucide-react';
import { useMemo, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import type { FlashcardData, LanguageCode, SurvivalPhrase } from '../types';
import { useSpeech } from '../utils/tts';

interface VoicePageProps {
  phrases: SurvivalPhrase[];
  language: LanguageCode;
  easyMode: boolean;
  onShowFlashcard: (card: FlashcardData) => void;
}

const CATEGORIES = [
  { id: 'all', emoji: '💬', label: 'All' },
  { id: 'help', emoji: '🆘', label: 'Call / Help' },
  { id: 'transport', emoji: '🛺', label: 'Auto / Bus' },
  { id: 'money', emoji: '💵', label: 'Cash / UPI' },
  { id: 'directions', emoji: '🧭', label: 'Directions' },
  { id: 'food', emoji: '🍛', label: 'Food / Water' },
] as const;

export function VoicePage({ phrases, language, easyMode, onShowFlashcard }: VoicePageProps) {
  const [cat, setCat] = useState<string>('all');
  const { supported, hasHindiVoice } = useSpeech();

  const filtered = useMemo(
    () => (cat === 'all' ? phrases : phrases.filter((p) => p.category === cat)),
    [phrases, cat]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#0F172A]">
            {language === 'en' ? '🗣️ Hindi & Dogri Voice Helper' : '🗣️ हिंदी और डोगरी आवाज़ कार्ड'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 font-medium">
            Read-aloud phrases with Dogri text &amp; phonetic pronunciation.
          </p>
        </div>
        <SpeakButton
          id="voice-intro"
          text="किसी भी कार्ड पर सुनें दबाएं या बड़ा कार्ड दिखाएं।"
          uiLang={language}
          easyMode={easyMode}
        />
      </div>

      {/* Honest voice engine status check */}
      {(!supported || !hasHindiVoice) && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 text-xs font-bold text-amber-950 flex items-center gap-2">
          <VolumeX className="w-4 h-4 shrink-0 text-[#D97706]" />
          <span>
            {!supported
              ? 'Speech synthesis unavailable on this browser — use Fullscreen Flashcard text to communicate.'
              : 'No dedicated offline Hindi voice pack detected; browser default voice or Fullscreen Flashcard text is ready.'}
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCat(c.id)}
            className={`inline-flex items-center gap-1 rounded-2xl border-2 px-3 py-1.5 text-xs font-black ${
              cat === c.id
                ? 'bg-[#0F172A] text-amber-300 border-[#D97706]'
                : 'bg-white text-[#0F172A] border-slate-300'
            }`}
          >
            <span>{c.emoji}</span>
            <span>{c.label}</span>
          </button>
        ))}
      </div>

      <div className="space-y-3.5">
        {filtered.map((p) => (
          <article
            key={p.id}
            data-testid={`phrase-card-${p.id}`}
            className="rounded-3xl bg-white border-2 border-slate-300 p-4 shadow-sm space-y-3"
          >
            <p className="text-lg sm:text-xl font-black text-[#0F172A]">{p.hindi}</p>

            <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3 space-y-0.5">
              <p className="text-[11px] font-black uppercase text-amber-800">डोगरी (Dogri)</p>
              <p className="text-base font-extrabold text-[#0F172A]">{p.dogri_devanagari}</p>
              <p className="text-xs font-bold text-amber-900">“{p.dogri_roman}”</p>
              {!easyMode && <p className="text-xs text-slate-600 italic">Pronounce: {p.phonetic_guide}</p>}
            </div>

            <p className="text-sm font-bold text-slate-700">{p.english}</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <SpeakButton
                id={`phr-spk-${p.id}`}
                text={p.audio_text_hi}
                uiLang={language}
                easyMode={easyMode}
                labelHi="ज़ोर से बोलें"
                labelEn="Play Audio"
              />
              <button
                type="button"
                onClick={() =>
                  onShowFlashcard({
                    badge: 'SHOW TO HELPER',
                    title_hi: p.hindi,
                    title_dogri: `${p.dogri_devanagari} (${p.dogri_roman})`,
                    title_en: p.english,
                    audioText: p.audio_text_hi,
                    audioLang: 'hi-IN',
                  })
                }
                className={`inline-flex items-center justify-center gap-2 rounded-2xl bg-[#0F172A] text-white font-black border-b-4 border-slate-950 px-4 ${
                  easyMode ? 'min-h-[68px] text-lg' : 'min-h-[46px] text-sm'
                }`}
              >
                <Maximize2 className="w-4 h-4" />
                <span>📱 Fullscreen Flashcard</span>
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
