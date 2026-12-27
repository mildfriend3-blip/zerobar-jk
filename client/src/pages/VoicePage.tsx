import { Bus, Compass, IndianRupee, Maximize2, MessageCircle, PhoneCall, Utensils, VolumeX } from 'lucide-react';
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
  { id: 'all', label: 'All', Icon: MessageCircle },
  { id: 'help', label: 'Call / Help', Icon: PhoneCall },
  { id: 'transport', label: 'Auto / Bus', Icon: Bus },
  { id: 'money', label: 'Cash / UPI', Icon: IndianRupee },
  { id: 'directions', label: 'Directions', Icon: Compass },
  { id: 'food', label: 'Food / Water', Icon: Utensils },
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
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#17212B]">
            {language === 'en' ? 'Hindi & Dogri Voice Helper' : 'हिंदी और डोगरी बोलचाल कार्ड'}
          </h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            Offline speech synthesis &amp; high-contrast fullscreen flashcards for drivers and helpers.
          </p>
        </div>
        <SpeakButton
          id="voice-intro"
          text="किसी भी कार्ड पर सुनें दबाएं या बड़ा कार्ड दिखाएं।"
          uiLang={language}
          easyMode={easyMode}
        />
      </div>

      {(!supported || !hasHindiVoice) && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-medium text-amber-950 flex items-center gap-2">
          <VolumeX className="w-4 h-4 shrink-0 text-[#D97706]" />
          <span>
            {!supported
              ? 'Speech synthesis unavailable on this browser — use Fullscreen Flashcard text to communicate.'
              : 'No dedicated offline Hindi voice pack detected; browser default voice and Fullscreen Flashcard text are ready.'}
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {CATEGORIES.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setCat(id)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              cat === id
                ? 'bg-[#142A43] text-white border-[#142A43]'
                : 'bg-white text-[#17212B] border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Icon className={`w-3.5 h-3.5 ${cat === id ? 'text-[#D97706]' : 'text-[#64748B]'}`} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {filtered.map((p) => (
          <article
            key={p.id}
            data-testid={`phrase-card-${p.id}`}
            className="rounded-2xl bg-white border border-slate-200 p-4 shadow-[0_1px_3px_rgba(23,33,43,0.05)] flex flex-col justify-between gap-3.5"
          >
            <div className="space-y-2.5">
              <p className="text-base sm:text-lg font-semibold text-[#17212B] leading-snug">
                {p.hindi}
              </p>

              <div className="rounded-xl bg-[#F7F8FA] border border-slate-200 p-3 space-y-1">
                <p className="text-[11px] font-semibold uppercase text-[#D97706]">डोगरी (Dogri)</p>
                <p className="text-sm sm:text-base font-medium text-[#17212B]">{p.dogri_devanagari}</p>
                <p className="text-xs font-medium text-[#64748B]">“{p.dogri_roman}”</p>
                {!easyMode && (
                  <p className="text-[11px] text-[#64748B] italic">Pronounce: {p.phonetic_guide}</p>
                )}
              </div>

              <p className="text-sm text-[#64748B]">{p.english}</p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <SpeakButton
                id={`phr-spk-${p.id}`}
                text={p.audio_text_hi}
                uiLang={language}
                easyMode={easyMode}
                labelHi="ज़ोर से सुनें"
                labelEn="Listen"
                variant="amber"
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
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#142A43] hover:bg-[#1e3a5f] text-white font-semibold px-3 transition-colors ${
                  easyMode ? 'min-h-[52px] text-sm' : 'min-h-[38px] text-xs sm:text-sm'
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Flashcard</span>
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
