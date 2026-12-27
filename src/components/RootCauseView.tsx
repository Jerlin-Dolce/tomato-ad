import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AnalyticsBundle } from "../types";
import { fmtInr, fmtNum } from "../utils/format";

interface Props {
  data: AnalyticsBundle;
}

export default function RootCauseView({ data }: Props) {
  const rc = data.week21_root_cause;
  const sizing = rc.impact_sizing;

  const decompData = rc.decomposition.map((d) => ({
    factor: d.factor.replace("Average Order Value (AOV)", "AOV").replace("Checkout Completion Rate", "Completion Rate").replace("Session → Attempt CVR", "Session CVR").replace("Sessions (Traffic)", "Sessions"),
    impact_k: Math.round(d.gmv_impact_inr / 1000),
    share: d.share_of_drop_pct,
    pct_change: d.pct_change,
  }));

  const dailyChart = rc.daily_summary.map((d) => ({
    date: d.date.slice(5),
    pay_fail_pct: d.attempts > 0 ? Number(((100 * d.pay_failed) / d.attempts).toFixed(1)) : 0,
    ios_fail_pct: d.ios_attempts > 0 ? Number(((100 * d.ios_failed) / d.ios_attempts).toFixed(1)) : 0,
    rain_mm: d.rain_mm,
    gmv_k: Math.round(d.gmv_inr / 1000),
  }));

  const cityW21 = data.city_weekly
    .filter((r) => r.week_num === 20 || r.week_num === 21)
    .reduce<Record<string, { w20: number; w21: number }>>((acc, r) => {
      if (!acc[r.city]) acc[r.city] = { w20: 0, w21: 0 };
      if (r.week_num === 20) acc[r.city].w20 = r.gmv_inr;
      if (r.week_num === 21) acc[r.city].w21 = r.gmv_inr;
      return acc;
    }, {});

  const cityChangeChart = Object.entries(cityW21)
    .map(([city, v]) => ({
      city,
      pct: Number(((100 * (v.w21 - v.w20)) / Math.max(1, v.w20)).toFixed(1)),
    }))
    .sort((a, b) => a.pct - b.pct);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Week-21 Root Cause Forensics: Kolkata GMV Dip</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Week 21 (24–30 Aug 2026) · Multiplicative GMV decomposition, segment drill-down, and monsoon confounder test.
        </p>
      </div>

      {/* Headline finding summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Kolkata W20 → W21 Drop</div>
          <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-[#DC2626]">
            {fmtInr(-rc.gmv_drop_inr)}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {rc.gmv_drop_pct}% WoW · National was +0.7%
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Android v7.4.0 UPI Fail Rate</div>
          <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-[#DC2626]">
            {sizing.v740_upi_fail_rate_pct}%
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {sizing.v740_upi_failed} / {sizing.v740_upi_attempts} failed (baseline {sizing.base_upi_fail_rate_pct}%)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Sized Bug Impact (95% CI)</div>
          <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-900">
            {fmtInr(sizing.direct_gmv_loss_inr)}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {sizing.pct_of_kolkata_drop}% of drop · [{fmtInr(sizing.direct_gmv_loss_ci_low, true)}, {fmtInr(sizing.direct_gmv_loss_ci_high, true)}]
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Rain vs Pay-Fail Correlation</div>
          <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-900">
            r = {sizing.rain_payfail_corr_excl_v740.toFixed(3)}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Excl. v7.4.0 (all rows r = +{sizing.rain_payfail_corr_all.toFixed(3)})
          </div>
        </div>
      </div>

      {/* Exact decomposition + All-India masking chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">Exact Log Decomposition of −₹3.96 L Drop</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              GMV = Sessions × Session-to-Attempt CVR × Checkout Completion × AOV.
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={decompData} layout="vertical" margin={{ top: 4, right: 24, left: 10, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" horizontal={false} />
                <XAxis type="number" tickFormatter={(v) => `₹${v}K`} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                <YAxis type="category" dataKey="factor" width={108} tick={{ fontSize: 12, fill: "#334155" }} />
                <Tooltip
                  formatter={(v) => [`₹${Number(v ?? 0)}K`, "GMV Impact"]}
                  contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }}
                />
                <Bar dataKey="impact_k" radius={[0, 4, 4, 0]} barSize={26}>
                  {decompData.map((d) => (
                    <Cell key={d.factor} fill={d.impact_k < -100 ? "#DC2626" : d.impact_k > 0 ? "#16A34A" : "#64748B"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-xs font-mono tabular-nums">
              <thead className="text-slate-500 border-b border-slate-100 font-sans">
                <tr>
                  <th className="text-left py-1.5 font-medium">Factor</th>
                  <th className="text-right py-1.5 font-medium">W20</th>
                  <th className="text-right py-1.5 font-medium">W21</th>
                  <th className="text-right py-1.5 font-medium">Impact</th>
                  <th className="text-right py-1.5 font-medium">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {rc.decomposition.map((d) => (
                  <tr key={d.factor}>
                    <td className="py-1.5 font-sans text-slate-800">{d.factor}</td>
                    <td className="py-1.5 text-right text-slate-600">{d.w20 > 10 ? fmtNum(d.w20, 1) : d.w20.toFixed(4)}</td>
                    <td className="py-1.5 text-right text-slate-600">{d.w21 > 10 ? fmtNum(d.w21, 1) : d.w21.toFixed(4)}</td>
                    <td className={`py-1.5 text-right font-medium ${d.gmv_impact_inr < -100000 ? "text-[#DC2626]" : "text-slate-900"}`}>
                      {fmtInr(d.gmv_impact_inr)}
                    </td>
                    <td className="py-1.5 text-right text-slate-600">{d.share_of_drop_pct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">Why All-India Looked Fine (+0.7% WoW)</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Raksha Bandhan (28 Aug) lifted Pune, Mumbai, Jaipur, Ahmedabad &amp; Delhi, masking Kolkata's outage.
            </p>
          </div>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cityChangeChart} layout="vertical" margin={{ top: 4, right: 24, left: 10, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" horizontal={false} />
                <XAxis type="number" tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                <YAxis type="category" dataKey="city" width={85} tick={{ fontSize: 12, fill: "#334155" }} />
                <Tooltip
                  formatter={(v) => [`${Number(v ?? 0) > 0 ? "+" : ""}${Number(v ?? 0)}%`, "W20→W21 GMV"]}
                  contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }}
                />
                <Bar dataKey="pct" radius={[0, 4, 4, 0]} barSize={20}>
                  {cityChangeChart.map((d) => (
                    <Cell key={d.city} fill={d.pct < -10 ? "#DC2626" : d.pct > 0 ? "#16A34A" : "#64748B"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Daily timeline proving causation vs monsoon rain */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-slate-900">Kolkata Daily Timeline: v7.4.0 Outage vs Monsoon Rain (Aug 17 – Sep 6)</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Shaded band = Android v7.4.0 active (Aug 24–29). Hotfix v7.4.1 shipped Aug 30 and cut failure rate immediately — while iOS stayed flat through 241 mm of rain.
          </p>
        </div>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={dailyChart} margin={{ top: 10, right: 16, left: 0, bottom: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
              <XAxis dataKey="date" tick={{ fontSize: 10, fill: "#64748B", fontFamily: "IBM Plex Mono" }} interval={1} />
              <YAxis yAxisId="left" tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
              <YAxis yAxisId="right" orientation="right" tickFormatter={(v) => `${v}mm`} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
              <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <ReferenceArea yAxisId="left" x1="08-24" x2="08-29" fill="#FEE2E2" fillOpacity={0.65} label={{ value: "v7.4.0 Live", position: "insideTop", fontSize: 10, fill: "#991B1B" }} />
              <Bar yAxisId="right" dataKey="rain_mm" name="Daily Rain (mm)" fill="#CBD5E1" radius={[2, 2, 0, 0]} />
              <Line yAxisId="left" type="monotone" dataKey="pay_fail_pct" name="All-Platform Pay Fail %" stroke="#DC2626" strokeWidth={2.4} dot={{ r: 2.5 }} />
              <Line yAxisId="left" type="monotone" dataKey="ios_fail_pct" name="iOS Control Pay Fail %" stroke="#0F172A" strokeWidth={1.8} strokeDasharray="4 3" dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* App Version × Payment Method Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="text-sm font-semibold text-slate-900">Kolkata Week-21 Payment Failure Matrix (App Version × Payment Method)</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Isolation proof: Only Android v7.4.0 + UPI broke (64.47% failed). Every other version and payment method remained healthy.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono tabular-nums">
            <thead className="bg-slate-50 text-slate-500 font-sans">
              <tr>
                <th className="text-left font-medium px-5 py-2.5">Platform</th>
                <th className="text-left font-medium px-3 py-2.5">App Version</th>
                <th className="text-left font-medium px-3 py-2.5">Payment</th>
                <th className="text-right font-medium px-3 py-2.5">Attempts</th>
                <th className="text-right font-medium px-3 py-2.5">Delivered</th>
                <th className="text-right font-medium px-3 py-2.5">Payment Failed</th>
                <th className="text-right font-medium px-3 py-2.5">Fail Rate</th>
                <th className="text-right font-medium px-5 py-2.5">Failed Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rc.w21_matrix.map((row, idx) => {
                const isBug = row.app_version === "7.4.0" && row.payment_method === "UPI";
                return (
                  <tr key={idx} className={isBug ? "bg-red-50 font-semibold" : "hover:bg-slate-50"}>
                    <td className="px-5 py-2 font-sans capitalize text-slate-800">{row.platform}</td>
                    <td className="px-3 py-2 text-slate-900">{row.app_version}</td>
                    <td className="px-3 py-2 font-sans text-slate-800">{row.payment_method}</td>
                    <td className="px-3 py-2 text-right text-slate-700">{fmtNum(row.attempts)}</td>
                    <td className="px-3 py-2 text-right text-slate-700">{fmtNum(row.delivered)}</td>
                    <td className={`px-3 py-2 text-right ${isBug ? "text-[#DC2626]" : "text-slate-700"}`}>{fmtNum(row.pay_failed)}</td>
                    <td className={`px-3 py-2 text-right ${isBug ? "text-[#DC2626]" : "text-slate-700"}`}>{row.pay_fail_pct.toFixed(2)}%</td>
                    <td className={`px-5 py-2 text-right ${isBug ? "text-[#DC2626]" : "text-slate-600"}`}>{fmtInr(row.failed_value_inr)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
