import { ArrowLeft, CheckSquare, Square } from 'lucide-react';
import { useMemo, useState } from 'react';
import { SpeakButton } from '../components/SpeakButton';
import type { ChecklistItem, LanguageCode } from '../types';

interface ChecklistPageProps {
  checklists: ChecklistItem[];
  completedIds: string[];
  language: LanguageCode;
  easyMode: boolean;
  onToggleItem: (id: string) => Promise<void>;
  onBackHome: () => void;
}

const CATS = [
  { id: 'sim_survival', emoji: '📵', label: 'SIM Survival' },
  { id: 'katra_yatra', emoji: '🛕', label: 'Katra Yatra' },
  { id: 'cash_atm', emoji: '💵', label: 'Cash & ATM' },
] as const;

export function ChecklistPage({
  checklists,
  completedIds,
  language,
  easyMode,
  onToggleItem,
  onBackHome,
}: ChecklistPageProps) {
  const [cat, setCat] = useState<string>('sim_survival');
  const items = useMemo(() => checklists.filter((c) => c.category === cat), [checklists, cat]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1 rounded-2xl bg-white border-2 border-slate-300 px-3 py-2 text-xs font-black"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Home</span>
        </button>
        <h1 className="text-lg sm:text-xl font-black text-[#0F172A]">
          🎒 Katra &amp; Travel Checklist
        </h1>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {CATS.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCat(c.id)}
            className={`rounded-2xl border-2 p-2.5 text-xs font-black ${
              cat === c.id
                ? 'bg-[#0F172A] text-amber-300 border-[#D97706]'
                : 'bg-white text-[#0F172A] border-slate-300'
            }`}
          >
            <div className="text-lg">{c.emoji}</div>
            <div>{c.label}</div>
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {items.map((it) => {
          const done = completedIds.includes(it.id);
          return (
            <div
              key={it.id}
              className={`rounded-3xl border-2 p-4 space-y-2.5 ${
                done ? 'bg-emerald-50 border-[#059669]' : 'bg-white border-slate-300'
              }`}
            >
              <button
                type="button"
                onClick={() => onToggleItem(it.id)}
                className="w-full text-left flex items-start gap-3"
              >
                {done ? (
                  <CheckSquare className="w-6 h-6 text-[#059669] shrink-0" />
                ) : (
                  <Square className="w-6 h-6 text-slate-400 shrink-0" />
                )}
                <div>
                  <h2 className={`font-black text-base ${done ? 'line-through' : ''}`}>
                    {language === 'en' ? it.title : it.title_hi}
                  </h2>
                  <p className="text-xs text-slate-700 mt-0.5">
                    {language === 'en' ? it.detail_en : it.detail_hi}
                  </p>
                </div>
              </button>
              <SpeakButton
                id={`chk-spk-${it.id}`}
                text={`${it.title_hi}। ${it.detail_hi}`}
                uiLang={language}
                easyMode={easyMode}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
