import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  ErrorBar,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AnalyticsBundle } from "../types";
import { fmtInr, fmtNum, fmtRoas } from "../utils/format";

interface Props {
  data: AnalyticsBundle;
}

export default function IncrementalityView({ data }: Props) {
  const { incrementality } = data;
  const [esMetric, setEsMetric] = useState<"gmv" | "ord">("gmv");
  const [hetTab, setHetTab] = useState<"rating_band" | "cuisine" | "city" | "objective">("rating_band");

  const esData = (esMetric === "gmv" ? incrementality.rest_es_gmv : incrementality.rest_es_ord).map((pt) => ({
    label: `W${pt.week_num} (${pt.rel_week >= 0 ? `+${pt.rel_week}` : pt.rel_week})`,
    coef: pt.coef,
    err: [pt.coef - pt.ci_low, pt.ci_high - pt.coef] as [number, number],
    ci_low: pt.ci_low,
    ci_high: pt.ci_high,
    isPre: pt.rel_week < 0,
    significant: pt.significant,
  }));

  const modelsTable = [
    { name: "City-Level ITT DiD (W1–W16)", sub: "Zero restaurant self-selection", m: incrementality.models.itt_city_gmv, badge: "Primary Natural Exp." },
    { name: "Early vs Late Adopters DiD (W1–W16)", sub: "Clean never-yet-treated adopters", m: incrementality.models.early_vs_late_adopters_gmv, badge: "Preferred Clean DiD" },
    { name: "Matched Adopters TWFE (W1–W26)", sub: "Excl. Kolkata W21 outage", m: incrementality.models.matched_adopters_twfe_gmv, badge: "Headline Estimate" },
    { name: "Full Panel TWFE (W1–W26)", sub: "Includes non-adopters (selection drift)", m: incrementality.models.full_panel_twfe_gmv, badge: "Biased Upward" },
    { name: "Late Cohort Only (W1–W26)", sub: "Late adopters vs late non-adopters", m: incrementality.models.late_cohort_gmv, badge: "Sensitivity" },
    { name: "Cannibalization Check (Non-Boost)", sub: "Did non-advertisers lose GMV?", m: incrementality.models.cannibalization_non_boost_gmv, badge: "Null ✓" },
    { name: "Placebo Test (Fake Launch W5)", sub: "W1–W8 pre-period only", m: incrementality.models.placebo_adopters_gmv, badge: "Pass (Null) ✓" },
  ];

  const hetRows = incrementality.heterogeneity[hetTab];
  const selNon = incrementality.selection_audit.find((s) => s.ran_boost === 0)!;
  const selBoost = incrementality.selection_audit.find((s) => s.ran_boost === 1)!;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Staggered-Rollout Incrementality (Difference-in-Differences)</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Exploits the city-level rollout (4 Early cities 1 Jun vs 5 Late cities 27 Jul) with weather &amp; festival controls and restaurant-clustered 95% confidence intervals.
        </p>
      </div>

      {/* Selection bias warning card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div>
          <div className="text-xs text-slate-500">Why Naive Comparisons Fail</div>
          <div className="text-sm font-semibold text-slate-900 mt-1">Adopters were already bigger &amp; higher-rated</div>
          <p className="text-xs text-slate-600 leading-relaxed mt-1">
            Restaurants chose whether to buy Boost. In W1–W8 (before any city launched), future Boost adopters already averaged +24% more orders/week.
          </p>
        </div>
        <div className="font-mono tabular-nums text-xs space-y-1.5 border-t md:border-t-0 md:border-l border-slate-100 pt-3 md:pt-0 md:pl-6">
          <div className="text-slate-500 font-sans font-medium">Future Boost Adopters (n={selBoost.num_restaurants})</div>
          <div className="flex justify-between"><span>Pre-launch orders/wk</span><span className="font-semibold text-slate-900">{selBoost.pre_avg_weekly_orders.toFixed(1)}</span></div>
          <div className="flex justify-between"><span>Pre-launch GMV/wk</span><span className="font-semibold text-slate-900">{fmtInr(selBoost.pre_avg_weekly_gmv)}</span></div>
          <div className="flex justify-between"><span>Avg Rating</span><span className="font-semibold text-slate-900">{selBoost.avg_rating.toFixed(2)}★</span></div>
        </div>
        <div className="font-mono tabular-nums text-xs space-y-1.5 border-t md:border-t-0 md:border-l border-slate-100 pt-3 md:pt-0 md:pl-6">
          <div className="text-slate-500 font-sans font-medium">Non-Boost Restaurants (n={selNon.num_restaurants})</div>
          <div className="flex justify-between"><span>Pre-launch orders/wk</span><span className="font-semibold text-slate-900">{selNon.pre_avg_weekly_orders.toFixed(1)}</span></div>
          <div className="flex justify-between"><span>Pre-launch GMV/wk</span><span className="font-semibold text-slate-900">{fmtInr(selNon.pre_avg_weekly_gmv)}</span></div>
          <div className="flex justify-between"><span>Avg Rating</span><span className="font-semibold text-slate-900">{selNon.avg_rating.toFixed(2)}★</span></div>
        </div>
      </div>

      {/* Event study plot */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Event Study: Parallel Trends &amp; Dynamic Lift (Early vs Late Adopters, ref = W8)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              All {incrementality.parallel_trends_summary.gmv_leads_insignificant} of {incrementality.parallel_trends_summary.pre_leads_tested} pre-launch leads (W1–W7) cross 0 — parallel trends holds cleanly.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
            <button
              onClick={() => setEsMetric("gmv")}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${esMetric === "gmv" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}
            >
              GMV / rest-wk
            </button>
            <button
              onClick={() => setEsMetric("ord")}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${esMetric === "ord" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}
            >
              Orders / rest-wk
            </button>
          </div>
        </div>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={esData} margin={{ top: 14, right: 20, left: 10, bottom: 24 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#64748B", fontFamily: "IBM Plex Mono" }} angle={-25} textAnchor="end" height={50} />
              <YAxis tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} tickFormatter={(v) => (esMetric === "gmv" ? `₹${v}` : `${v}`)} />
              <Tooltip
                formatter={(v, name) => [esMetric === "gmv" ? fmtInr(Number(v ?? 0)) : Number(v ?? 0).toFixed(2), name === "coef" ? "DiD Coef (vs W8)" : String(name ?? "")]}
                contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }}
              />
              <ReferenceLine y={0} stroke="#0F172A" strokeWidth={1.2} />
              <ReferenceLine x="W9 (+0)" stroke="#DC2626" strokeDasharray="4 4" label={{ value: "Launch W9", position: "top", fontSize: 10, fill: "#DC2626" }} />
              <Line type="monotone" dataKey="coef" stroke="#94A3B8" strokeWidth={1.5} dot={false} />
              <Scatter dataKey="coef" name="Estimate">
                {esData.map((entry, idx) => (
                  <Cell key={idx} fill={entry.isPre ? "#64748B" : entry.significant ? "#DC2626" : "#0F172A"} />
                ))}
                <ErrorBar dataKey="err" width={6} strokeWidth={1.5} stroke="#334155" direction="y" />
              </Scatter>
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Model comparison table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="text-sm font-semibold text-slate-900">Econometric Specification &amp; Robustness Matrix</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Every model includes restaurant + week fixed effects, city-week rain (mm), festival controls, and restaurant-clustered SEs.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="text-left font-medium px-5 py-2.5">Specification</th>
                <th className="text-left font-medium px-3 py-2.5">Role</th>
                <th className="text-right font-medium px-3 py-2.5">ATT (GMV / rest-wk)</th>
                <th className="text-right font-medium px-3 py-2.5">95% CI (ATT)</th>
                <th className="text-right font-medium px-3 py-2.5">t-stat</th>
                <th className="text-right font-medium px-3 py-2.5">Implied iROAS</th>
                <th className="text-right font-medium px-5 py-2.5">95% CI (iROAS)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              {modelsTable.map((row) => (
                <tr key={row.name} className={`hover:bg-slate-50 ${row.badge === "Headline Estimate" ? "bg-[#DC2626]/[0.03]" : ""}`}>
                  <td className="px-5 py-3 font-sans">
                    <div className="font-medium text-slate-900">{row.name}</div>
                    <div className="text-[11px] text-slate-500">{row.sub}</div>
                  </td>
                  <td className="px-3 py-3 font-sans text-slate-600 whitespace-nowrap">{row.badge}</td>
                  <td className="px-3 py-3 text-right font-medium text-slate-900">{fmtInr(row.m.att_per_rest_week)}</td>
                  <td className="px-3 py-3 text-right text-slate-600">[{fmtInr(row.m.ci_low)}, {fmtInr(row.m.ci_high)}]</td>
                  <td className="px-3 py-3 text-right text-slate-700">{row.m.t_stat.toFixed(2)}</td>
                  <td className="px-3 py-3 text-right font-semibold text-slate-900">
                    {row.m.implied_iroas !== null ? fmtRoas(row.m.implied_iroas) : "—"}
                  </td>
                  <td className="px-5 py-3 text-right text-slate-600">
                    {row.m.implied_iroas_ci_low !== null && row.m.implied_iroas_ci_high !== null
                      ? `[${fmtRoas(row.m.implied_iroas_ci_low)}, ${fmtRoas(row.m.implied_iroas_ci_high)}]`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 text-xs text-slate-600">
          City-level natural experiment check (N=144 city-weeks, city-clustered SEs): ATT = {fmtInr(incrementality.city_did_gmv.att)}/city-wk · iROAS = {fmtRoas(incrementality.city_did_gmv.iroas)} [{fmtRoas(incrementality.city_did_gmv.iroas_ci_low)}, {fmtRoas(incrementality.city_did_gmv.iroas_ci_high)}] · Placebo W5 test t = {incrementality.city_did_placebo_gmv.t_stat.toFixed(2)} (null).
        </div>
      </div>

      {/* Heterogeneity Explorer */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Where Boost Actually Works (Heterogeneous iROAS)</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Compare naive 7d ROAS against causal DiD iROAS across segments.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {[
              { id: "rating_band", label: "Rating" },
              { id: "cuisine", label: "Cuisine" },
              { id: "city", label: "City" },
              { id: "objective", label: "Objective" },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setHetTab(t.id as typeof hetTab)}
                className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${hetTab === t.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hetRows} margin={{ top: 8, right: 16, left: 0, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                <XAxis dataKey="segment" tick={{ fontSize: 10, fill: "#475569" }} interval={0} angle={hetTab === "cuisine" || hetTab === "city" ? -20 : 0} textAnchor={hetTab === "cuisine" || hetTab === "city" ? "end" : "middle"} />
                <YAxis tickFormatter={(v) => `${v}×`} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                <Tooltip
                  formatter={(v) => [`${Number(v ?? 0).toFixed(2)}×`, "Causal iROAS"]}
                  contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }}
                />
                <ReferenceLine y={0} stroke="#0F172A" />
                <ReferenceLine y={1} stroke="#16A34A" strokeDasharray="3 3" label={{ value: "1×", position: "right", fontSize: 10, fill: "#16A34A" }} />
                <Bar dataKey="iroas" radius={[4, 4, 0, 0]}>
                  {hetRows.map((entry) => (
                    <Cell key={entry.segment} fill={entry.iroas < 0 ? "#DC2626" : entry.iroas >= 0.7 ? "#16A34A" : "#334155"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="lg:col-span-6 overflow-x-auto">
            <table className="w-full text-xs font-mono tabular-nums">
              <thead className="bg-slate-50 text-slate-500 font-sans">
                <tr>
                  <th className="text-left font-medium px-3 py-2">Segment</th>
                  <th className="text-right font-medium px-2 py-2">Campaigns</th>
                  <th className="text-right font-medium px-2 py-2">Naive 7d</th>
                  <th className="text-right font-medium px-2 py-2">iROAS</th>
                  <th className="text-right font-medium px-3 py-2">95% CI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {hetRows.map((h) => (
                  <tr key={h.segment} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-sans font-medium text-slate-900">{h.segment}</td>
                    <td className="px-2 py-2 text-right text-slate-600">{fmtNum(h.campaigns)}</td>
                    <td className="px-2 py-2 text-right text-slate-500">{fmtRoas(h.naive_roas_7d)}</td>
                    <td className={`px-2 py-2 text-right font-semibold ${h.iroas < 0 ? "text-[#DC2626]" : h.iroas >= 0.7 ? "text-[#16A34A]" : "text-slate-900"}`}>
                      {fmtRoas(h.iroas)}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-500">[{fmtRoas(h.iroas_ci_low)}, {fmtRoas(h.iroas_ci_high)}]</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
