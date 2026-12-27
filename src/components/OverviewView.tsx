import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowRight } from "lucide-react";
import { AnalyticsBundle, NavTab } from "../types";
import { fmtInr, fmtNum, fmtPct, fmtRoas } from "../utils/format";

interface Props {
  data: AnalyticsBundle;
  onNavigate: (tab: NavTab) => void;
}

export default function OverviewView({ data, onNavigate }: Props) {
  const { headline, incrementality, week21_root_cause, meta } = data;
  const gmv = headline.gmv_sens;
  const attr = headline.order_attr_sens;
  const ctr = headline.ctr_sens;
  const iroas = incrementality.models.matched_adopters_twfe_gmv.implied_iroas ?? 0.56;
  const iroasLo = incrementality.models.matched_adopters_twfe_gmv.implied_iroas_ci_low ?? 0.4;
  const iroasHi = incrementality.models.matched_adopters_twfe_gmv.implied_iroas_ci_high ?? 0.72;

  const roasBridge = [
    { label: "Sales Claim", roas: 3.0, color: "#64748B", note: "Headline benchmark" },
    { label: "7d All Attempts", roas: attr.roas_7d_any, color: "#94A3B8", note: "Incl. cancelled & failed" },
    { label: "7d Delivered", roas: attr.roas_7d_deliv, color: "#475569", note: "Order last-click" },
    { label: "24h Delivered", roas: attr.roas_24h_deliv, color: "#334155", note: "Tighter intent window" },
    { label: "Causal iROAS", roas: iroas, color: "#DC2626", note: "DiD matched adopters" },
  ];

  const rolloutChart = incrementality.city_event_series.map((d) => ({
    week: `W${d.week_num}`,
    Early: Math.round(d.early_avg_gmv / 100000 * 100) / 100,
    Late: Math.round(d.late_avg_gmv / 100000 * 100) / 100,
  }));

  return (
    <div className="space-y-8">
      {/* Executive thesis hero */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-3xl space-y-3">
            <p className="text-xs font-medium text-slate-500 tracking-wide">
              Executive Verdict · 6 Apr – 4 Oct 2026 · 9 Cities · {fmtNum(meta.raw_rows_total)} Raw Rows
            </p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
              Boost generates <span className="text-[#DC2626]">0.56× causal ROAS</span> — roughly one-fifth of the 3.0× Sales claims.
            </h2>
            <p className="text-[15px] leading-relaxed text-slate-600 max-w-2xl">
              Over 80% of last-click attributed revenue comes from organic repeat demand that would have ordered anyway. Meanwhile, the Week-21 Kolkata GMV drop (−20.9%) was caused by an unplanned Android 7.4.0 UPI payment outage — not monsoon rain.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <button
              onClick={() => onNavigate("incrementality")}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#DC2626] text-white rounded-lg hover:bg-[#B91C1C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Inspect DiD Proof
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={() => onNavigate("readout")}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-white text-slate-900 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              CFO 2-Page Memo
            </button>
          </div>
        </div>
      </section>

      {/* Primary KPI strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Delivered GMV (6 months)</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {fmtInr(gmv.gmv_delivered_items, true)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {fmtNum(gmv.delivered_orders)} orders · {fmtNum(meta.duplicate_orders_removed)} dups removed
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Total Boost Ad Spend</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {fmtInr(ctr.spend, true)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {fmtNum(ctr.clk)} clicks · {fmtPct(ctr.ctr_served, true)} served CTR
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Naive 7d vs Causal iROAS</div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span className="text-2xl font-semibold font-mono tabular-nums text-[#DC2626]">
              {fmtRoas(iroas)}
            </span>
            <span className="text-sm font-mono tabular-nums text-slate-400">
              vs {fmtRoas(attr.roas_7d_deliv)} naive
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            95% CI: {fmtRoas(iroasLo)} – {fmtRoas(iroasHi)} · ~82% cannibalized
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Kolkata Week-21 Drop</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {fmtInr(-week21_root_cause.gmv_drop_inr, true)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {week21_root_cause.gmv_drop_pct}% WoW · {week21_root_cause.impact_sizing.pct_of_kolkata_drop}% from v7.4.0 UPI bug
          </div>
        </div>
      </section>

      {/* Main 2-column visual proofs */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">Why Reported ROAS Misleads</h3>
            <p className="text-xs text-slate-500 mt-1">
              Last-click attribution takes credit for existing organic buyers; staggered DiD isolates incremental GMV.
            </p>
          </div>
          <div className="h-72 w-full mt-auto">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={roasBridge} layout="vertical" margin={{ top: 4, right: 24, left: 10, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" horizontal={false} />
                <XAxis type="number" domain={[0, 4.5]} tickFormatter={(v) => `${v}×`} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                <YAxis type="category" dataKey="label" width={108} tick={{ fontSize: 12, fill: "#334155" }} />
                <Tooltip
                  formatter={(v) => [`${Number(v ?? 0).toFixed(2)}×`, "ROAS"]}
                  contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }}
                />
                <ReferenceLine x={1} stroke="#0F172A" strokeDasharray="4 4" label={{ value: "1× Break-even", position: "top", fontSize: 10, fill: "#0F172A" }} />
                <Bar dataKey="roas" radius={[0, 4, 4, 0]} barSize={28}>
                  {roasBridge.map((entry) => (
                    <Cell key={entry.label} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Staggered Rollout: Avg Weekly GMV per City</h3>
              <p className="text-xs text-slate-500 mt-1">
                Early cities (4) launched Week 9 (1 Jun) · Late cities (5) launched Week 17 (27 Jul) · Note Kolkata W21 dip.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 whitespace-nowrap shrink-0">₹ Lakhs</span>
          </div>
          <div className="h-72 w-full mt-auto">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rolloutChart} margin={{ top: 12, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                <XAxis dataKey="week" tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} interval={2} />
                <YAxis domain={["auto", "auto"]} tickFormatter={(v) => `₹${v}L`} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                <Tooltip
                  formatter={(v) => [`₹${Number(v ?? 0).toFixed(2)} L`, "Avg City GMV"]}
                  contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <ReferenceLine x="W9" stroke="#DC2626" strokeDasharray="3 3" label={{ value: "Early W9", position: "insideTopRight", fontSize: 10, fill: "#DC2626" }} />
                <ReferenceLine x="W17" stroke="#0F172A" strokeDasharray="3 3" label={{ value: "Late W17", position: "insideTopRight", fontSize: 10, fill: "#0F172A" }} />
                <Line type="monotone" dataKey="Early" name="Early Cities (4)" stroke="#DC2626" strokeWidth={2.2} dot={{ r: 2 }} />
                <Line type="monotone" dataKey="Late" name="Late Cities (5)" stroke="#334155" strokeWidth={2.2} dot={{ r: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Key Decisions & Action Summary */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <h3 className="text-base font-semibold text-slate-900">Three Evidence-Backed Recommendations</h3>
          <button
            onClick={() => onNavigate("bonus")}
            className="text-xs font-medium text-[#DC2626] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Simulate budget shift →
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-5">
          <div>
            <div className="text-xs font-mono text-slate-500 mb-1.5">01. Re-price &amp; Re-target Boost</div>
            <h4 className="text-sm font-semibold text-slate-900">Restrict eligibility &amp; cut repeat-buyer CPC</h4>
            <p className="text-xs leading-relaxed text-slate-600 mt-1.5">
              Sub-3.6★ restaurants return −0.27× causal iROAS (losing money) while 4.5–4.9★ reach 0.87× (1.10× marginal slope). Gate Boost at ≥4.0★ and exclude 30-day repeat diners from CPC billing.
            </p>
          </div>
          <div>
            <div className="text-xs font-mono text-slate-500 mb-1.5">02. Replace Sales ROAS Metric</div>
            <h4 className="text-sm font-semibold text-slate-900">Publish holdout-calibrated iROAS</h4>
            <p className="text-xs leading-relaxed text-slate-600 mt-1.5">
              Switching from 7d last-click (3.79×) to delivered-only + geo/restaurant holdout calibration protects long-term restaurant trust and lowers post-trial ad churn.
            </p>
          </div>
          <div>
            <div className="text-xs font-mono text-slate-500 mb-1.5">03. Guardrail City Releases</div>
            <h4 className="text-sm font-semibold text-slate-900">Add automated payment-fail circuit breakers</h4>
            <p className="text-xs leading-relaxed text-slate-600 mt-1.5">
              National GMV rose +0.7% in W21 while Kolkata bled ₹3.96 L from v7.4.0 UPI errors (64.5% fail rate). Automated city × version × payment-method alerts stop rollouts within 15 minutes.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
