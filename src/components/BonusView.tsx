import { useState } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AnalyticsBundle, OptimizerSegment } from "../types";
import { fmtInr, fmtRoas } from "../utils/format";

interface Props {
  data: AnalyticsBundle;
}

export default function BonusView({ data }: Props) {
  const baseOpt = data.bonus.budget_optimizer;
  const [budgetL, setBudgetL] = useState<number>(Math.round(baseOpt.total_budget_inr / 1e5));
  const [alpha, setAlpha] = useState<number>(baseOpt.elasticity_alpha);
  const [maxMult, setMaxMult] = useState<number>(1.9);
  const [simResult, setSimResult] = useState<{
    budget_inr: number;
    baseline_total_inc_gmv_inr: number;
    projected_total_inc_gmv_inr: number;
    uplift_inr: number;
    segments: OptimizerSegment[];
  }>({
    budget_inr: baseOpt.total_budget_inr,
    baseline_total_inc_gmv_inr: baseOpt.baseline_total_inc_gmv_inr,
    projected_total_inc_gmv_inr: baseOpt.projected_total_inc_gmv_inr,
    uplift_inr: baseOpt.uplift_inr,
    segments: baseOpt.segments,
  });
  const [simLoading, setSimLoading] = useState(false);

  async function runSim(nextBudgetL = budgetL, nextAlpha = alpha, nextMax = maxMult) {
    setSimLoading(true);
    try {
      const res = await fetch("/api/optimizer/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          budget_inr: nextBudgetL * 1e5,
          alpha: nextAlpha,
          max_multiplier: nextMax,
        }),
      });
      const json = await res.json();
      setSimResult(json);
    } finally {
      setSimLoading(false);
    }
  }

  const optChartData = simResult.segments.map((s) => ({
    label: `${s.rating_band} (${s.objective.slice(0, 3)})`,
    current_l: Number((s.spend_inr / 1e5).toFixed(2)),
    rec_l: Number((s.recommended_spend_inr / 1e5).toFixed(2)),
  }));

  const forecastData = data.bonus.forecast_india.series.map((s) => ({
    week: `W${s.week_num}`,
    actual_cr: s.actual_gmv_inr ? Number((s.actual_gmv_inr / 1e7).toFixed(3)) : null,
    forecast_cr: s.forecast_gmv_inr ? Number((s.forecast_gmv_inr / 1e7).toFixed(3)) : null,
    band95: s.lo95 && s.hi95 ? [Number((s.lo95 / 1e7).toFixed(3)), Number((s.hi95 / 1e7).toFixed(3))] : null,
    band80: s.lo80 && s.hi80 ? [Number((s.lo80 / 1e7).toFixed(3)), Number((s.hi80 / 1e7).toFixed(3))] : null,
  }));

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Bonus Suite: Budget Optimiser, Forecast &amp; Anomaly Alerts</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          All three modules run directly on causal DiD estimates and real 26-week city time series.
        </p>
      </div>

      {/* 1. Interactive Budget Optimiser */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">01. Budget Optimiser (Diminishing-Returns Reallocation)</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Shifts spend out of negative/low-iROAS cohorts (≤4.0★) into high-performing 4.5–4.9★ restaurants with concave saturation.
            </p>
          </div>
          <div className="flex items-baseline gap-5 shrink-0 font-mono tabular-nums">
            <div>
              <div className="text-[11px] font-sans text-slate-500">Projected Inc. GMV</div>
              <div className="text-lg font-semibold text-slate-900">{fmtInr(simResult.projected_total_inc_gmv_inr, true)}</div>
            </div>
            <div>
              <div className="text-[11px] font-sans text-slate-500">Reallocation Uplift</div>
              <div className={`text-lg font-semibold ${simResult.uplift_inr >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}>
                {simResult.uplift_inr >= 0 ? "+" : ""}{fmtInr(simResult.uplift_inr, true)}
              </div>
            </div>
          </div>
        </div>

        {/* Sliders */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 bg-slate-50 border border-slate-100 rounded-lg p-4">
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600">Total Ad Budget</span>
              <span className="font-mono font-semibold text-slate-900">₹{budgetL} L</span>
            </div>
            <input
              type="range"
              min={30}
              max={150}
              step={1}
              value={budgetL}
              onChange={(e) => {
                const v = Number(e.target.value);
                setBudgetL(v);
              }}
              onMouseUp={() => runSim()}
              onTouchEnd={() => runSim()}
              className="w-full accent-[#DC2626]"
            />
          </div>
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600">Elasticity (α saturation)</span>
              <span className="font-mono font-semibold text-slate-900">{alpha.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.45}
              max={0.9}
              step={0.01}
              value={alpha}
              onChange={(e) => setAlpha(Number(e.target.value))}
              onMouseUp={() => runSim()}
              onTouchEnd={() => runSim()}
              className="w-full accent-[#DC2626]"
            />
          </div>
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">Max Segment Cap</span>
                <span className="font-mono font-semibold text-slate-900">{maxMult.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={1.2}
                max={2.6}
                step={0.1}
                value={maxMult}
                onChange={(e) => setMaxMult(Number(e.target.value))}
                onMouseUp={() => runSim()}
                onTouchEnd={() => runSim()}
                className="w-full accent-[#DC2626]"
              />
            </div>
            <button
              onClick={() => runSim()}
              disabled={simLoading}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {simLoading ? "..." : "Apply"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={optChartData} margin={{ top: 8, right: 12, left: 0, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#475569" }} interval={0} angle={-15} textAnchor="end" />
                <YAxis tickFormatter={(v) => `₹${v}L`} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="current_l" name="Current (₹L)" fill="#CBD5E1" radius={[3, 3, 0, 0]} />
                <Bar dataKey="rec_l" name="Recommended (₹L)" fill="#DC2626" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="lg:col-span-6 overflow-x-auto">
            <table className="w-full text-xs font-mono tabular-nums">
              <thead className="bg-slate-50 text-slate-500 font-sans">
                <tr>
                  <th className="text-left font-medium px-3 py-2">Segment</th>
                  <th className="text-right font-medium px-2 py-2">iROAS</th>
                  <th className="text-right font-medium px-2 py-2">Current</th>
                  <th className="text-right font-medium px-2 py-2">Target</th>
                  <th className="text-right font-medium px-3 py-2">Δ%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {simResult.segments.map((s, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-sans text-slate-900">{s.rating_band}★ · {s.objective}</td>
                    <td className={`px-2 py-2 text-right font-medium ${s.iroas < 0 ? "text-[#DC2626]" : "text-slate-900"}`}>{fmtRoas(s.iroas)}</td>
                    <td className="px-2 py-2 text-right text-slate-600">{fmtInr(s.spend_inr, true)}</td>
                    <td className="px-2 py-2 text-right font-semibold text-slate-900">{fmtInr(s.recommended_spend_inr, true)}</td>
                    <td className={`px-3 py-2 text-right ${s.spend_delta_pct >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}>
                      {s.spend_delta_pct >= 0 ? "+" : ""}{s.spend_delta_pct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 2. Forecast with Uncertainty Bands */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">02. All-India 4-Week GMV Forecast (W27–W30)</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Trained on W1–W26 (with Kolkata W21 outage adjusted out) · Shaded 80% and 95% horizon-expanding prediction intervals.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-600">
            Trend: {data.bonus.forecast_india.trend_slope_per_week >= 0 ? "+" : ""}{fmtInr(data.bonus.forecast_india.trend_slope_per_week)}/wk · R² = {data.bonus.forecast_india.r2}
          </span>
        </div>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={forecastData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
              <XAxis dataKey="week" tick={{ fontSize: 10, fill: "#64748B", fontFamily: "IBM Plex Mono" }} interval={1} />
              <YAxis domain={["auto", "auto"]} tickFormatter={(v) => `₹${v}Cr`} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
              <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area type="monotone" dataKey="band95" name="95% Interval" fill="#FECACA" stroke="none" fillOpacity={0.5} />
              <Area type="monotone" dataKey="band80" name="80% Interval" fill="#FCA5A5" stroke="none" fillOpacity={0.5} />
              <Line type="monotone" dataKey="actual_cr" name="Actual GMV (₹Cr)" stroke="#0F172A" strokeWidth={2.2} dot={{ r: 2 }} />
              <Line type="monotone" dataKey="forecast_cr" name="Forecast GMV (₹Cr)" stroke="#DC2626" strokeWidth={2.2} strokeDasharray="5 3" dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* 3. Automated Anomaly Alerts */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="text-base font-semibold text-slate-900">03. Automated Anomaly Alerts (Robust MAD z-score ≥ 3.5)</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Scanning 9 cities × 26 weeks across payment failure rate, GMV, session CVR, and cancellations ({data.bonus.total_anomalies_count} total flags detected).
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="text-left font-medium px-5 py-2.5">Severity</th>
                <th className="text-left font-medium px-3 py-2.5">City · Week</th>
                <th className="text-left font-medium px-3 py-2.5">Metric</th>
                <th className="text-right font-medium px-3 py-2.5">Observed</th>
                <th className="text-right font-medium px-3 py-2.5">Median</th>
                <th className="text-right font-medium px-3 py-2.5">MAD z</th>
                <th className="text-left font-medium px-5 py-2.5">Context</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.bonus.anomalies.map((a, idx) => (
                <tr key={idx} className={a.severity === "critical" ? "bg-red-50/50" : "hover:bg-slate-50"}>
                  <td className={`px-5 py-2.5 font-medium capitalize ${a.severity === "critical" ? "text-[#DC2626]" : "text-amber-700"}`}>
                    {a.severity}
                  </td>
                  <td className="px-3 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                    {a.city} · W{a.week_num}
                  </td>
                  <td className="px-3 py-2.5 text-slate-700">{a.metric}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {a.unit === "%" ? `${a.value}%` : fmtInr(a.value)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500">
                    {a.unit === "%" ? `${a.baseline_median}%` : fmtInr(a.baseline_median)}
                  </td>
                  <td className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold ${Math.abs(a.robust_z) >= 6 ? "text-[#DC2626]" : "text-slate-700"}`}>
                    {a.robust_z > 0 ? "+" : ""}{a.robust_z}
                  </td>
                  <td className="px-5 py-2.5 text-slate-600">{a.context}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
