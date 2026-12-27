import { useEffect, useState } from "react";
import { AnalyticsBundle } from "../types";
import { fmtNum } from "../utils/format";

interface Props {
  data: AnalyticsBundle;
}

export default function ModelsView({ data }: Props) {
  const [yamlText, setYamlText] = useState<string>("");
  const [dqFilter, setDqFilter] = useState<"all" | "raw" | "mart">("all");

  useEffect(() => {
    fetch("/api/semantic")
      .then((r) => r.json())
      .then((j) => setYamlText(j.yaml || ""))
      .catch(() => {});
  }, []);

  const dqFiltered = data.dq_tests.filter((t) => dqFilter === "all" || t.layer === dqFilter);
  const rawCaught = data.dq_tests.filter((t) => t.layer === "raw").length;
  const martPass = data.dq_tests.filter((t) => t.layer === "mart" && t.status === "PASS").length;
  const martTotal = data.dq_tests.filter((t) => t.layer === "mart").length;

  const ambiguities = [
    {
      term: "GMV",
      raw: "“the value of orders”",
      resolved: "SUM(items_value_inr) WHERE status = 'delivered' (₹44.02 Cr)",
      why: "Cancelled/failed attempts generate zero value; delivery fees are pass-through; discounts are contra-revenue.",
    },
    {
      term: "Attributed Order & ROAS",
      raw: "“an order from an ad click (Sales reports 3×)”",
      resolved: "Order-level last-click (customer_id, restaurant_id): 24h deliv = 3.12×, 7d deliv = 3.79×",
      why: "Prevents multi-click double-counting. Causal DiD iROAS (0.56×) reported alongside as the true lift.",
    },
    {
      term: "CTR Denominator",
      raw: "“clicks divided by impressions”",
      resolved: "Served impressions primary (2.29%); viewable CTR secondary (3.52%)",
      why: "Standard CPC billing denominator across ad marketplaces; viewable CTR tracks creative placement.",
    },
    {
      term: "Production Duplicates & Aliases",
      raw: "“exported from production; check before trusting”",
      resolved: "Removed 1,200 duplicate order_ids; mapped Bombay→Mumbai, Calcutta→Kolkata, Bangalore→Bengaluru, New Delhi→Delhi",
      why: "Duplicates inflated raw GMV by ~₹6.9 L and split city-level reporting across 13 strings instead of 9 cities.",
    },
    {
      term: "Calendar Week",
      raw: "“a calendar week”",
      resolved: "Monday–Sunday anchored to 2026-04-06 = Week 1 (Week 21 = Aug 24–30 / ISO W35)",
      why: "Ensures 26 exact 7-day buckets with zero partial boundary weeks.",
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Data Models, Quality Tests &amp; Semantic Layer</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Star schema in SQLite (`data/tomato_ads.db`) · {rawCaught} raw defects caught &amp; remediated · {martPass}/{martTotal} warehouse tests passing.
        </p>
      </div>

      {/* Star Schema Lineage SVG */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 overflow-x-auto">
        <h3 className="text-sm font-semibold text-slate-900 mb-4">Warehouse Architecture (Raw → Star Schema → Analytics Marts)</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 min-w-[680px]">
          <div className="space-y-2">
            <div className="text-xs font-mono text-slate-500 mb-2">Dimensions (Conformed)</div>
            {[
              ["dim_city", "9 rows · early/late cohort"],
              ["dim_date", "182 rows · 26 exact weeks"],
              ["dim_calendar_city", "1,638 rows · rain & festivals"],
              ["dim_restaurant", "1,080 rows · rating & cuisine"],
              ["dim_campaign", "411 rows · bid, budget, objective"],
            ].map(([name, desc]) => (
              <div key={name} className="border border-slate-200 rounded-lg px-3.5 py-2 bg-slate-50">
                <div className="text-xs font-mono font-semibold text-slate-900">{name}</div>
                <div className="text-[11px] text-slate-500">{desc}</div>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-mono text-slate-500 mb-2">Facts (Atomic Grain)</div>
            {[
              ["fct_orders", "811,935 deduped orders"],
              ["fct_ad_clicks", "804,876 CPC clicks"],
              ["fct_ad_impressions", "30,821 campaign × day"],
              ["fct_sessions", "4,920 city × day × platform × ver"],
              ["fct_order_attribution", "54,128 7d last-click orders"],
              ["fct_click_conversions", "804,876 click 1h/24h/72h/7d flags"],
            ].map(([name, desc]) => (
              <div key={name} className="border border-[#DC2626]/25 rounded-lg px-3.5 py-2 bg-red-50/30">
                <div className="text-xs font-mono font-semibold text-slate-900">{name}</div>
                <div className="text-[11px] text-slate-600">{desc}</div>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-mono text-slate-500 mb-2">Marts &amp; Semantic Layer</div>
            {[
              ["mart_city_week", "234 rows · DiD, forecasts, anomalies"],
              ["mart_restaurant_week", "28,080 rows · TWFE & partner view"],
              ["mart_campaign_performance", "411 rows · CTR & ROAS windows"],
              ["dq_test_results", "24 dbt-style integrity assertions"],
              ["semantic/metrics.yaml", "Canonical definitions for AI analyst"],
            ].map(([name, desc]) => (
              <div key={name} className="border border-slate-300 rounded-lg px-3.5 py-2 bg-white">
                <div className="text-xs font-mono font-semibold text-slate-900">{name}</div>
                <div className="text-[11px] text-slate-500">{desc}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Resolved Metric Spec Ambiguities */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="text-sm font-semibold text-slate-900">Resolved Ambiguities from Boost Metric Spec (v0.3)</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="text-left font-medium px-5 py-2.5">Metric / Term</th>
                <th className="text-left font-medium px-3 py-2.5">Ambiguous Spec</th>
                <th className="text-left font-medium px-3 py-2.5">Resolved Decision</th>
                <th className="text-left font-medium px-5 py-2.5">Rationale</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ambiguities.map((a) => (
                <tr key={a.term} className="hover:bg-slate-50">
                  <td className="px-5 py-3 font-medium text-slate-900 whitespace-nowrap">{a.term}</td>
                  <td className="px-3 py-3 text-slate-500 italic">{a.raw}</td>
                  <td className="px-3 py-3 font-mono text-[11px] text-slate-800">{a.resolved}</td>
                  <td className="px-5 py-3 text-slate-600">{a.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* DQ Tests table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">Data Quality Tests (dbt-style Assertions)</h3>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(["all", "raw", "mart"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setDqFilter(f)}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize cursor-pointer ${dqFilter === f ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}
              >
                {f === "all" ? "All (24)" : f === "raw" ? `Raw Caught (${rawCaught})` : `Mart Verified (${martTotal})`}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="text-left font-medium px-5 py-2.5">Layer</th>
                <th className="text-left font-medium px-3 py-2.5">Table · Column</th>
                <th className="text-left font-medium px-3 py-2.5">Test</th>
                <th className="text-right font-medium px-3 py-2.5">Flagged</th>
                <th className="text-left font-medium px-3 py-2.5">Status</th>
                <th className="text-left font-medium px-5 py-2.5">Remediation / Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dqFiltered.map((t) => (
                <tr key={t.test_id} className={t.status === "CAUGHT" ? "bg-amber-50/40" : "hover:bg-slate-50"}>
                  <td className="px-5 py-2.5 font-mono uppercase text-[10px] text-slate-500">{t.layer}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-900 whitespace-nowrap">{t.table_name}.{t.column_name}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-600">{t.test_type}</td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800">{fmtNum(t.failing_rows)}</td>
                  <td className={`px-3 py-2.5 font-medium ${t.status === "PASS" ? "text-[#16A34A]" : t.status === "CAUGHT" ? "text-amber-700" : "text-[#DC2626]"}`}>
                    {t.status}
                  </td>
                  <td className="px-5 py-2.5 text-slate-600">{t.remediation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Semantic YAML */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100">
          <h3 className="text-sm font-semibold text-slate-900">semantic/metrics.yaml (Live Source Used by AI Analyst)</h3>
        </div>
        <pre className="p-5 bg-slate-900 text-slate-100 font-mono text-[11px] leading-relaxed overflow-x-auto max-h-[420px]">
          {yamlText || "Loading semantic layer..."}
        </pre>
      </div>
    </div>
  );
}
