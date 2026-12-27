import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy, Download, Search } from "lucide-react";
import { AnalyticsBundle } from "../types";

interface Props {
  data: AnalyticsBundle;
}

export default function QuestionsView({ data }: Props) {
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<number | null>(1);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const filtered = data.questions_15.filter((q) => {
    const t = search.trim().toLowerCase();
    if (!t) return true;
    return (
      q.question.toLowerCase().includes(t) ||
      q.answer_text.toLowerCase().includes(t) ||
      q.formatted_value.toLowerCase().includes(t)
    );
  });

  const handleCopy = (id: number, sql: string) => {
    navigator.clipboard.writeText(sql);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">15 Business Questions Answer Table</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            All answers verified directly against clean star-schema SQLite warehouse (811,935 deduplicated orders, 804,876 clicks).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter questions..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg w-48 focus:outline-none focus:ring-2 focus:ring-[#DC2626]/30"
            />
          </div>
          <a
            href="/api/export/questions.csv"
            download="tomato_ads_15_answers.csv"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </a>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
        {filtered.map((q) => {
          const isOpen = expandedId === q.id;
          return (
            <div key={q.id} className="transition-colors hover:bg-slate-50/60">
              <button
                onClick={() => setExpandedId(isOpen ? null : q.id)}
                className="w-full text-left px-5 py-4 flex items-start justify-between gap-4 cursor-pointer"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="text-xs font-mono text-slate-400 pt-0.5 shrink-0 w-6">
                    Q{String(q.id).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900">{q.question}</div>
                    <div className="text-xs text-slate-500 mt-0.5 line-clamp-2">{q.answer_text}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs font-mono font-semibold tabular-nums text-slate-900 text-right max-w-[200px] hidden md:block">
                    {q.formatted_value}
                  </span>
                  {isOpen ? (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                </div>
              </button>

              {isOpen && (
                <div className="px-5 pb-5 pt-1 pl-14 space-y-3 bg-slate-50/70 border-t border-slate-100">
                  <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-xs">
                    <div>
                      <span className="text-slate-500">Headline value: </span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">{String(q.headline_value)} ({q.unit})</span>
                    </div>
                    <div className="text-slate-600">{q.spec_note}</div>
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed">{q.answer_text}</p>
                  <div className="relative bg-slate-900 text-slate-100 rounded-lg p-3.5 pr-12 font-mono text-[11px] leading-relaxed overflow-x-auto">
                    <button
                      onClick={() => handleCopy(q.id, q.sql)}
                      className="absolute top-2.5 right-2.5 p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      title="Copy SQL"
                    >
                      {copiedId === q.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                    <code>{q.sql}</code>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="p-8 text-center text-sm text-slate-500">
            No questions match "{search}".
          </div>
        )}
      </div>
    </div>
  );
}
