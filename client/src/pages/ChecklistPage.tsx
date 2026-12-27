import { ArrowLeft, Banknote, CheckSquare, Mountain, SignalZero, Square } from 'lucide-react';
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
  { id: 'sim_survival', label: 'SIM Survival', Icon: SignalZero },
  { id: 'katra_yatra', label: 'Katra Yatra', Icon: Mountain },
  { id: 'cash_atm', label: 'Cash & ATM', Icon: Banknote },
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-[#17212B]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#17212B]">
              {language === 'en' ? 'Katra & Travel Checklist' : 'कटरा यात्रा व कैश चेकलिस्ट'}
            </h1>
          </div>
        </div>
        <span className="text-xs font-semibold text-[#16845B] tabular-nums">
          {completedIds.length} / {checklists.length} completed
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        {CATS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setCat(id)}
            className={`rounded-2xl border p-3 text-xs font-semibold flex flex-col items-center gap-1.5 transition-colors ${
              cat === id
                ? 'bg-[#142A43] text-white border-[#142A43]'
                : 'bg-white text-[#17212B] border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Icon className={`w-4 h-4 ${cat === id ? 'text-[#D97706]' : 'text-[#64748B]'}`} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {items.map((it) => {
          const done = completedIds.includes(it.id);
          return (
            <div
              key={it.id}
              className={`rounded-2xl border p-4 space-y-3 shadow-[0_1px_2px_rgba(23,33,43,0.04)] transition-colors ${
                done ? 'bg-emerald-50/50 border-emerald-200' : 'bg-white border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => onToggleItem(it.id)}
                className="w-full text-left flex items-start gap-3"
              >
                {done ? (
                  <CheckSquare className="w-5 h-5 text-[#16845B] shrink-0 mt-0.5" />
                ) : (
                  <Square className="w-5 h-5 text-[#64748B] shrink-0 mt-0.5" />
                )}
                <div>
                  <h2
                    className={`font-semibold text-sm sm:text-base text-[#17212B] ${
                      done ? 'line-through text-[#64748B]' : ''
                    }`}
                  >
                    {language === 'en' ? it.title : it.title_hi}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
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
