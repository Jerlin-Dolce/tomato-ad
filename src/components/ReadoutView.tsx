import { Printer } from "lucide-react";
import { AnalyticsBundle } from "../types";
import { fmtInr, fmtNum, fmtPct, fmtRoas } from "../utils/format";

interface Props {
  data: AnalyticsBundle;
}

export default function ReadoutView({ data }: Props) {
  const { headline, incrementality, week21_root_cause, bonus } = data;
  const iroas = incrementality.models.matched_adopters_twfe_gmv;
  const itt = incrementality.models.itt_city_gmv;
  const ratingHet = incrementality.heterogeneity.rating_band;

  return (
    <div className="space-y-6">
      <div className="no-print flex items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">2-Page Executive Readout &amp; CFO Memo</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Formatted for A4 PDF export (click button below and select “Save as PDF”).
          </p>
        </div>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          Export 2-Page PDF
        </button>
      </div>

      {/* PAGE 1 */}
      <article className="print-only-full bg-white border border-slate-200 rounded-xl p-8 lg:p-10 space-y-6 max-w-4xl mx-auto">
        <header className="border-b border-slate-200 pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-[#DC2626] font-medium">MEMORANDUM · TOMATO ADS ANALYTICS</p>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 mt-1">
              Is Tomato Boost Actually Incremental?
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              To: CFO, VP Ads &amp; Restaurant Partnerships · Date: December 2026 · Dataset: 6 Apr – 4 Oct 2026 (9 Cities, 1.65M Rows)
            </p>
          </div>
          <div className="text-xs font-mono text-slate-500 sm:text-right">Page 1 of 2</div>
        </header>

        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-slate-900">Executive Summary</h2>
          <p className="text-[13px] leading-relaxed text-slate-700">
            Sales leadership reports a <strong>3.0× return on ad spend (ROAS)</strong> for Tomato Boost. Our audit of 811,935 deduplicated orders and 804,876 ad clicks confirms why they see that figure: last-click attribution credits Boost with <strong>3.12× (24h delivered)</strong> to <strong>3.79× (7d delivered)</strong> and <strong>4.01× (7d incl. failed/cancelled attempts)</strong>. However, exploiting the staggered city rollout (4 Early cities on 1 June vs. 5 Late cities on 27 July) reveals a starkly different causal truth:
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">Causal iROAS</div>
              <div className="text-lg font-mono font-semibold text-[#DC2626]">{fmtRoas(iroas.implied_iroas)}</div>
              <div className="text-[10px] font-mono text-slate-500">95% CI {fmtRoas(iroas.implied_iroas_ci_low)}–{fmtRoas(iroas.implied_iroas_ci_high)}</div>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">City ITT iROAS</div>
              <div className="text-lg font-mono font-semibold text-slate-900">{fmtRoas(itt.implied_iroas)}</div>
              <div className="text-[10px] font-mono text-slate-500">95% CI {fmtRoas(itt.implied_iroas_ci_low)}–{fmtRoas(itt.implied_iroas_ci_high)}</div>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">Delivered GMV</div>
              <div className="text-lg font-mono font-semibold text-slate-900">{fmtInr(headline.gmv_sens.gmv_delivered_items, true)}</div>
              <div className="text-[10px] font-mono text-slate-500">Spend: {fmtInr(headline.ctr_sens.spend, true)}</div>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">Organic Overlap</div>
              <div className="text-lg font-mono font-semibold text-slate-900">~82–85%</div>
              <div className="text-[10px] font-mono text-slate-500">Self-cannibalization</div>
            </div>
          </div>
          <p className="text-[13px] leading-relaxed text-slate-700 pt-1">
            At current CPC pricing (avg <strong>₹9.66/click</strong>), the average advertiser pays ₹1.00 to generate only <strong>₹0.56 in incremental GMV</strong> — meaning Boost destroys value for the typical restaurant before COGS and commissions, creating severe churn and trust risk once partners compare ad spend to bank payouts.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-900">Why the Causal Estimate Is Believable</h2>
          <ul className="text-[13px] leading-relaxed text-slate-700 list-disc pl-5 space-y-1">
            <li><strong>Eliminates self-selection:</strong> Future Boost adopters already averaged 30.2 orders/wk (4.20★) pre-launch vs. 24.4 orders/wk (3.86★) for non-adopters. Comparing adopters across Early vs. Late cities (and city-level ITT across all 1,080 restaurants) removes this bias.</li>
            <li><strong>Parallel trends verified:</strong> All 7 pre-treatment event-study leads (W1–W7 vs. W8) are statistically indistinguishable from zero. Placebo fake-launch tests at W5 yield null effects (city-level t = 0.68; adopters t = 0.91).</li>
            <li><strong>No city-wide cannibalization:</strong> Non-Boost restaurants in Early cities saw +0.19 orders/wk (95% CI [−0.21, +0.58], t = 0.93). The gap between 3.79× naive and 0.56× causal is therefore <em>same-restaurant</em> organic demand captured by paid clicks.</li>
            <li><strong>Clean data foundation:</strong> Removed 1,200 duplicate order IDs, canonicalized 369 aliased city rows (Bombay, Calcutta, Bangalore, New Delhi), and excluded Kolkata W21 outage rows from causal regressions.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-900">Where Boost Works (Heterogeneity by Rating Band)</h2>
          <table className="w-full text-xs font-mono tabular-nums border border-slate-200">
            <thead className="bg-slate-50 text-slate-600 font-sans">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Rating Band</th>
                <th className="text-right px-3 py-2 font-medium">Campaigns</th>
                <th className="text-right px-3 py-2 font-medium">Naive 7d ROAS</th>
                <th className="text-right px-3 py-2 font-medium">Causal iROAS</th>
                <th className="text-right px-3 py-2 font-medium">95% CI</th>
                <th className="text-right px-3 py-2 font-medium">Marginal Slope</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ratingHet.map((h) => (
                <tr key={h.segment}>
                  <td className="px-3 py-1.5 font-sans font-medium text-slate-900">{h.segment}★</td>
                  <td className="px-3 py-1.5 text-right">{fmtNum(h.campaigns)}</td>
                  <td className="px-3 py-1.5 text-right text-slate-500">{fmtRoas(h.naive_roas_7d)}</td>
                  <td className={`px-3 py-1.5 text-right font-semibold ${h.iroas < 0 ? "text-[#DC2626]" : h.iroas >= 0.8 ? "text-[#16A34A]" : "text-slate-900"}`}>{fmtRoas(h.iroas)}</td>
                  <td className="px-3 py-1.5 text-right text-slate-500">[{fmtRoas(h.iroas_ci_low)}, {fmtRoas(h.iroas_ci_high)}]</td>
                  <td className="px-3 py-1.5 text-right">{h.spend_slope.toFixed(2)}×</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-slate-600">
            By cuisine, <strong>Healthy (0.70×)</strong>, <strong>Pizza (0.67×)</strong>, <strong>Biryani (0.66×)</strong>, and <strong>Chinese (0.65×)</strong> outperform <strong>Desserts (0.34×)</strong> and <strong>South Indian (0.42×)</strong>. Campaign objective makes minimal difference (<em>orders</em> 0.58× vs. <em>visibility</em> 0.52×).
          </p>
        </section>
      </article>

      {/* PAGE 2 */}
      <article className="print-only-full print-page-break bg-white border border-slate-200 rounded-xl p-8 lg:p-10 space-y-6 max-w-4xl mx-auto">
        <header className="border-b border-slate-200 pb-4 flex items-end justify-between">
          <div>
            <p className="text-xs font-mono text-slate-500">MEMORANDUM · TOMATO ADS ANALYTICS</p>
            <h2 className="text-xl font-semibold text-slate-900 mt-0.5">Week-21 Outage Audit &amp; Pricing / Targeting Action Plan</h2>
          </div>
          <div className="text-xs font-mono text-slate-500">Page 2 of 2</div>
        </header>

        <section className="space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900">1. Week-21 Kolkata GMV Dip: Android v7.4.0 UPI Outage (Not Rain)</h3>
          <p className="text-[13px] leading-relaxed text-slate-700">
            In Week 21 (24–30 Aug 2026), all-India GMV rose <strong>+0.7%</strong> (+₹1.15 L) thanks to Raksha Bandhan (28 Aug), completely masking a <strong>−20.9% (−₹3.96 L)</strong> collapse in Kolkata. Although Kolkata also experienced <strong>240.7 mm of monsoon rain</strong>, rain is a classic confounder:
          </p>
          <ul className="text-[13px] leading-relaxed text-slate-700 list-disc pl-5 space-y-1">
            <li><strong>Multiplicative decomposition:</strong> Checkout Completion Rate (94.9% → 77.6%) explains <strong>86.0% (−₹3.41 L)</strong> of the drop; AOV explains 9.4% (−₹37 K), Sessions 6.2% (−₹24 K), and Attempt CVR −1.5% (+₹6 K).</li>
            <li><strong>Smoking gun:</strong> Android version <strong>7.4.0</strong> rolled out solely in Kolkata (Aug 24–29). Its <strong>UPI payment failure rate spiked to 64.47% (606/940)</strong> vs. 1.44% baseline — <strong>592.5 excess failed orders = ₹3.35 L direct loss (95% CI: ₹3.19 L–₹3.52 L, 84.6% of total drop)</strong>.</li>
            <li><strong>Causation proof:</strong> iOS 7.3.4 and Web stayed normal (1.7% / 0.8%) through the exact same rainy days. Correlation between rain and payment failure collapses from <strong>+0.229 → −0.029</strong> excluding v7.4.0. Hotfix <strong>v7.4.1 (Aug 30)</strong> restored UPI failure rate to 1.9% immediately.</li>
          </ul>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">2. Concrete Changes to Pricing, Targeting &amp; Reporting</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
            <div className="border border-slate-200 rounded-lg p-4 space-y-1.5">
              <div className="text-xs font-mono text-[#DC2626]">Pricing Reform (Q1 2027)</div>
              <div className="font-semibold text-slate-900">Cut CPC 40–55% or pilot new-customer billing</div>
              <p className="text-slate-600 leading-relaxed">
                Replace flat CPC (~₹9.66) with (a) <strong>₹4.50–₹5.50 CPC</strong> for broad discovery to restore ≥1.0× iROAS, or (b) <strong>zero-charge clicks from 30-day repeat diners</strong> to eliminate organic self-cannibalization while keeping high-intent CPC for new-to-restaurant acquisition.
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-4 space-y-1.5">
              <div className="text-xs font-mono text-[#DC2626]">Targeting Gate (Immediate)</div>
              <div className="font-semibold text-slate-900">Gate Boost eligibility at ≥4.0★</div>
              <p className="text-slate-600 leading-relaxed">
                Pause paid promotion below 3.6★ (−0.27× iROAS destroys partner margin) and prioritize 4.5–4.9★ restaurants (0.87× iROAS, 1.10× slope). Our Budget Optimiser projects <strong>+{fmtInr(bonus.budget_optimizer.uplift_inr, true)} incremental GMV</strong> from the same {fmtInr(bonus.budget_optimizer.total_budget_inr, true)} spend envelope.
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-4 space-y-1.5">
              <div className="text-xs font-mono text-slate-600">Commercial Trust (Immediate)</div>
              <div className="font-semibold text-slate-900">Retire 7d last-click as external sales pitch</div>
              <p className="text-slate-600 leading-relaxed">
                Standardize on <strong>delivered-only GMV</strong> and disclose geo/holdout-calibrated iROAS inside the partner portal. Publish the Repeat-Buyer Click Share metric transparently so sales incentives align with merchant retention.
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-4 space-y-1.5">
              <div className="text-xs font-mono text-slate-600">Reliability Guardrails (Immediate)</div>
              <div className="font-semibold text-slate-900">Deploy city × version × payment circuit breakers</div>
              <p className="text-slate-600 leading-relaxed">
                Our MAD anomaly detector flags Kolkata W21 at <strong>z = +104.7</strong>. Auto-halt app rollouts when any city × version × payment bucket exceeds 5% failure rate over 100 attempts — preventing ₹3.4 L single-week incidents.
              </p>
            </div>
          </div>
        </section>

        <section className="space-y-2 pt-1 border-t border-slate-100">
          <h3 className="text-sm font-semibold text-slate-900">3. Measurement Roadmap &amp; Open Risks</h3>
          <p className="text-[13px] leading-relaxed text-slate-700">
            <strong>Next 30 days:</strong> Run a 10% randomized restaurant holdout (ghost-ads / PSA control) in Mumbai, Delhi, and Bengaluru to tighten iROAS confidence intervals from ±0.16× to ±0.05×, measure 60-day repeat-order LTV of newly acquired diners (which may push lifetime iROAS above 1.0× for top-rated kitchens), and ship the deployed read-only AI SQL analyst to the ads ops team.
          </p>
          <p className="text-[12px] text-slate-500 pt-2">
            Key caveat: This study measures <strong>same-week to 10-week order GMV</strong> only. If Boost-acquired new diners reorder organically 2–3× over the next 6 months, true lifetime iROAS will exceed the short-run 0.56× estimate. Verify LTV via the proposed randomized holdout before cutting pricing permanently.
          </p>
        </section>
      </article>
    </div>
  );
}
