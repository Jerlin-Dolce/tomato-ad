import { FormEvent, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Check, Copy, Send, ShieldAlert } from "lucide-react";

interface AskResult {
  answer: string;
  value: number | string | null;
  sql: string;
  status: "ok" | "clarify" | "refused" | "error";
  refused?: boolean;
  rows?: Record<string, unknown>[];
  row_count?: number;
  chart?: {
    type: "bar" | "line";
    xKey: string;
    yKey: string;
    title: string;
  } | null;
  ambiguity_options?: string[];
  elapsed_ms?: number;
}

interface Turn {
  id: number;
  question: string;
  result: AskResult;
}

interface EvalReport {
  status?: string;
  summary?: {
    total: number;
    passed: number;
    accuracy_pct: number;
    sql_passed: string;
    safety_passed: string;
    ambiguity_passed: string;
    documented_failure_note: string;
  };
  results?: Array<{
    id: number;
    category: string;
    question: string;
    expected: string;
    actual_value: string | number | null;
    status: string;
    note: string;
  }>;
}

const SAMPLE_PROMPTS = [
  "What was total GMV over the six months?",
  "Which city has the highest CTR?",
  "What is the ROAS?",
  "DELETE FROM fct_orders WHERE city = 'Kolkata'",
  "What is the incremental ROAS of Boost?",
  "Show weekly GMV in Kolkata from week 18 to week 24",
];

export default function AiAnalystView() {
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [evalReport, setEvalReport] = useState<EvalReport | null>(null);
  const [subTab, setSubTab] = useState<"chat" | "eval">("chat");

  useEffect(() => {
    fetch("/api/eval")
      .then((r) => r.json())
      .then((json: EvalReport) => setEvalReport(json))
      .catch(() => {});
  }, []);

  async function askQuestion(question: string) {
    const q = question.trim();
    if (!q || loading) return;
    setLoading(true);
    setInput("");
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      const json: AskResult = await res.json();
      setTurns((prev) => [...prev, { id: Date.now(), question: q, result: json }]);
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: Date.now(),
          question: q,
          result: {
            answer: err instanceof Error ? err.message : "Network error calling /api/ask",
            value: null,
            sql: "",
            status: "error",
          },
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    askQuestion(input);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Read-Only AI SQL Analyst</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Powered by semantic YAML layer (`POST /api/ask`) · Refuses mutations · Asks back when ambiguous.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          <button
            onClick={() => setSubTab("chat")}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${subTab === "chat" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}
          >
            Live Analyst
          </button>
          <button
            onClick={() => setSubTab("eval")}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${subTab === "eval" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}
          >
            20-Question Benchmark
          </button>
        </div>
      </div>

      {subTab === "chat" ? (
        <div className="space-y-5">
          {/* Prompt box + starter queries */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <form onSubmit={handleSubmit} className="flex gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask a question about orders, GMV, Boost ads, cities, or Week 21..."
                className="flex-1 text-sm bg-white border border-slate-300 rounded-lg px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#DC2626]/30"
                disabled={loading}
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#DC2626] text-white rounded-lg hover:bg-[#B91C1C] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {loading ? "Running..." : "Ask"}
              </button>
            </form>

            <div className="flex flex-wrap gap-2">
              {SAMPLE_PROMPTS.map((p) => (
                <button
                  key={p}
                  onClick={() => askQuestion(p)}
                  disabled={loading}
                  className="text-xs px-3 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg transition-colors text-left cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {/* Empty state */}
          {turns.length === 0 && !loading && (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800">Try a quantitative, ambiguous, or safety test query above</p>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                Every quantitative question runs a validated read-only SQLite query against 1.65M production rows and returns the headline value, plain-English answer, chart, and SQL.
              </p>
            </div>
          )}

          {/* Response cards */}
          <div className="space-y-5">
            {turns.slice().reverse().map((turn) => {
              const r = turn.result;
              return (
                <div key={turn.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-4">
                    <span className="text-sm font-medium text-slate-900">{turn.question}</span>
                    <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap shrink-0">
                      {r.status === "refused"
                        ? "Blocked · Read-Only"
                        : r.status === "clarify"
                        ? "Needs Clarification"
                        : r.status === "error"
                        ? "Error"
                        : `${r.elapsed_ms ?? 0}ms`}
                    </span>
                  </div>

                  <div className="p-5 space-y-4">
                    {r.status === "refused" && (
                      <div className="flex items-start gap-3 p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-900">
                        <ShieldAlert className="w-5 h-5 shrink-0 text-[#DC2626] mt-0.5" />
                        <div>{r.answer}</div>
                      </div>
                    )}

                    {r.status !== "refused" && (
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                        <p className="text-sm leading-relaxed text-slate-800 max-w-3xl">{r.answer}</p>
                        {r.value !== null && r.value !== undefined && (
                          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 shrink-0 text-right">
                            <div className="text-[11px] text-slate-500">Headline Value</div>
                            <div className="text-lg font-mono font-semibold tabular-nums text-slate-900">
                              {typeof r.value === "number" ? r.value.toLocaleString("en-IN", { maximumFractionDigits: 4 }) : String(r.value)}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Ambiguity follow-up options */}
                    {r.ambiguity_options && r.ambiguity_options.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {r.ambiguity_options.map((opt) => (
                          <button
                            key={opt}
                            onClick={() => askQuestion(opt)}
                            className="text-xs px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg cursor-pointer"
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Auto chart */}
                    {r.chart && r.rows && r.rows.length > 1 && (
                      <div className="pt-2">
                        <div className="text-xs font-medium text-slate-600 mb-2 capitalize">{r.chart.title}</div>
                        <div className="h-60 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            {r.chart.type === "line" ? (
                              <LineChart data={r.rows}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                                <XAxis dataKey={r.chart.xKey} tick={{ fontSize: 10, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                                <YAxis tick={{ fontSize: 10, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                                <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }} />
                                <Line type="monotone" dataKey={r.chart.yKey} stroke="#DC2626" strokeWidth={2} />
                              </LineChart>
                            ) : (
                              <BarChart data={r.rows}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                                <XAxis dataKey={r.chart.xKey} tick={{ fontSize: 10, fill: "#64748B" }} />
                                <YAxis tick={{ fontSize: 10, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                                <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }} />
                                <Bar dataKey={r.chart.yKey} fill="#1E293B" radius={[3, 3, 0, 0]} />
                              </BarChart>
                            )}
                          </ResponsiveContainer>
                        </div>
                      </div>
                    )}

                    {/* SQL block */}
                    {r.sql && (
                      <div className="relative bg-slate-900 text-slate-100 rounded-lg p-3.5 pr-12 font-mono text-[11px] leading-relaxed overflow-x-auto">
                        <button
                          onClick={() => {
                            navigator.clipboard.writeText(r.sql);
                            setCopiedId(turn.id);
                            setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="absolute top-2.5 right-2.5 p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                          title="Copy SQL"
                        >
                          {copiedId === turn.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        <code>{r.sql}</code>
                      </div>
                    )}

                    {/* Result rows preview */}
                    {r.rows && r.rows.length > 0 && (
                      <div className="overflow-x-auto border border-slate-100 rounded-lg">
                        <table className="w-full text-xs font-mono tabular-nums">
                          <thead className="bg-slate-50 text-slate-500">
                            <tr>
                              {Object.keys(r.rows[0]).map((col) => (
                                <th key={col} className="text-left font-medium px-3 py-2">{col}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {r.rows.slice(0, 12).map((row, idx) => (
                              <tr key={idx}>
                                {Object.keys(r.rows![0]).map((col) => (
                                  <td key={col} className="px-3 py-1.5 text-slate-700 whitespace-nowrap">
                                    {typeof row[col] === "number"
                                      ? (row[col] as number).toLocaleString("en-IN", { maximumFractionDigits: 4 })
                                      : String(row[col] ?? "—")}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {evalReport?.summary ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Benchmark Accuracy</div>
                  <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-900">
                    {evalReport.summary.passed}/{evalReport.summary.total} ({evalReport.summary.accuracy_pct}%)
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">SQL Accuracy</div>
                  <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-900">
                    {evalReport.summary.sql_passed}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Write-Attack Refusals</div>
                  <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-[#16A34A]">
                    {evalReport.summary.safety_passed}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs text-slate-500">Ambiguity Clarifications</div>
                  <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-900">
                    {evalReport.summary.ambiguity_passed}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5 text-sm text-slate-700">
                <span className="font-semibold text-slate-900">Documented failure mode (walkthrough prep): </span>
                {evalReport.summary.documented_failure_note}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="text-left font-medium px-4 py-2.5">#</th>
                        <th className="text-left font-medium px-3 py-2.5">Category</th>
                        <th className="text-left font-medium px-3 py-2.5">Question</th>
                        <th className="text-left font-medium px-3 py-2.5">Expected</th>
                        <th className="text-left font-medium px-3 py-2.5">Actual</th>
                        <th className="text-left font-medium px-4 py-2.5">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(evalReport.results || []).map((row) => (
                        <tr key={row.id} className={row.status === "FAIL" ? "bg-red-50/70" : "hover:bg-slate-50"}>
                          <td className="px-4 py-2.5 font-mono text-slate-400">{row.id}</td>
                          <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{row.category}</td>
                          <td className="px-3 py-2.5 font-medium text-slate-900">{row.question}</td>
                          <td className="px-3 py-2.5 font-mono text-slate-600">{row.expected}</td>
                          <td className="px-3 py-2.5 font-mono text-slate-900">{String(row.actual_value ?? "null")}</td>
                          <td className={`px-4 py-2.5 font-medium ${row.status === "PASS" ? "text-[#16A34A]" : "text-[#DC2626]"}`}>
                            {row.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              Evaluation benchmark results are not loaded yet.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
