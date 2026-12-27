import { useMemo, useState } from "react";
import {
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
import { Search } from "lucide-react";
import { AnalyticsBundle } from "../types";
import { fmtInr, fmtNum, fmtPct, fmtRoas } from "../utils/format";

interface Props {
  data: AnalyticsBundle;
}

export default function AdsTeamView({ data }: Props) {
  const [selectedCity, setSelectedCity] = useState<string>("All");
  const [campSearch, setCampSearch] = useState<string>("");
  const [sortBy, setSortBy] = useState<"ad_spend_inr" | "roas_7d_deliv" | "ctr_served" | "clicks">("ad_spend_inr");

  const cities = useMemo(() => ["All", ...data.city_summary.map((c) => c.city).sort()], [data.city_summary]);

  const weeklyFiltered = useMemo(() => {
    const byWeek = new Map<number, { week: string; spend: number; clicks: number; impressions: number; gmv: number; orders: number }>();
    for (const r of data.city_weekly) {
      if (selectedCity !== "All" && r.city !== selectedCity) continue;
      if (r.week_num < 9) continue; // Boost launched W9
      const cur = byWeek.get(r.week_num) || { week: `W${r.week_num}`, spend: 0, clicks: 0, impressions: 0, gmv: 0, orders: 0 };
      cur.spend += r.ad_spend_inr;
      cur.clicks += r.clicks;
      cur.impressions += r.impressions;
      cur.gmv += r.gmv_inr;
      cur.orders += r.delivered_orders;
      byWeek.set(r.week_num, cur);
    }
    return Array.from(byWeek.values()).map((w) => ({
      ...w,
      spend_l: Number((w.spend / 100000).toFixed(2)),
      ctr_pct: w.impressions > 0 ? Number(((w.clicks / w.impressions) * 100).toFixed(2)) : 0,
    }));
  }, [data.city_weekly, selectedCity]);

  const attr = data.headline.order_attr_sens;
  const windowSens = [
    { window: "1h Deliv", roas: attr.roas_1h_deliv, orders: attr.ord_1h_deliv, gmv_l: Number((attr.gmv_1h_deliv / 1e5).toFixed(1)) },
    { window: "24h Deliv", roas: attr.roas_24h_deliv, orders: attr.ord_24h_deliv, gmv_l: Number((attr.gmv_24h_deliv / 1e5).toFixed(1)) },
    { window: "72h Deliv", roas: attr.roas_72h_deliv, orders: attr.ord_72h_deliv, gmv_l: Number((attr.gmv_72h_deliv / 1e5).toFixed(1)) },
    { window: "7d Deliv", roas: attr.roas_7d_deliv, orders: attr.ord_7d_deliv, gmv_l: Number((attr.gmv_7d_deliv / 1e5).toFixed(1)) },
    { window: "7d All Attempts", roas: attr.roas_7d_any, orders: attr.ord_7d_any, gmv_l: Number((attr.items_7d_any / 1e5).toFixed(1)) },
  ];

  const campaignsFiltered = useMemo(() => {
    const q = campSearch.trim().toLowerCase();
    return data.top_restaurants
      .filter((r) => (selectedCity === "All" || r.city === selectedCity))
      .filter((r) => !q || r.restaurant_name.toLowerCase().includes(q) || r.restaurant_id.toLowerCase().includes(q) || r.cuisine.toLowerCase().includes(q))
      .sort((a, b) => Number(b[sortBy]) - Number(a[sortBy]));
  }, [data.top_restaurants, selectedCity, campSearch, sortBy]);

  return (
    <div className="space-y-6">
      {/* Header toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Ads Team Performance Console</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Active Boost weeks (W9–W26) · 411 campaigns · Order-level last-click attribution
          </p>
        </div>
        <div className="flex items-center gap-2 overflow-x-auto">
          <label className="text-xs text-slate-500 whitespace-nowrap shrink-0" htmlFor="ads-city-select">City filter</label>
          <select
            id="ads-city-select"
            value={selectedCity}
            onChange={(e) => setSelectedCity(e.target.value)}
            className="text-sm bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#DC2626]/30"
          >
            {cities.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Weekly spend & CTR + Attribution window sensitivity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">
              Weekly Ad Spend &amp; Served CTR ({selectedCity})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Second-wave rollout adds 5 cities at W17, doubling weekly spend volume.
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={weeklyFiltered} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                <XAxis dataKey="week" tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                <YAxis yAxisId="left" tickFormatter={(v) => `₹${v}L`} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                <YAxis yAxisId="right" orientation="right" tickFormatter={(v) => `${v}%`} domain={[0, 4]} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar yAxisId="left" dataKey="spend_l" name="Ad Spend (₹L)" fill="#CBD5E1" radius={[3, 3, 0, 0]} />
                <Line yAxisId="right" type="monotone" dataKey="ctr_pct" name="Served CTR (%)" stroke="#DC2626" strokeWidth={2} dot={{ r: 2.5 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">Attribution Window Sensitivity</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Same ₹77.7 L spend yields 0.13× to 4.01× depending solely on metric spec choice.
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={windowSens} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                <XAxis dataKey="window" tick={{ fontSize: 10, fill: "#475569" }} />
                <YAxis tickFormatter={(v) => `${v}×`} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                <Tooltip
                  formatter={(v) => [`${Number(v ?? 0).toFixed(2)}×`, "Naive ROAS"]}
                  contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }}
                />
                <Bar dataKey="roas" name="Naive ROAS" fill="#1E293B" radius={[4, 4, 0, 0]} barSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* City CTR & Cuisine Conversion Leaderboards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">City CTR Leaderboard (Served vs Viewable)</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-5 py-2.5">City</th>
                  <th className="text-right font-medium px-3 py-2.5">Impressions</th>
                  <th className="text-right font-medium px-3 py-2.5">Clicks</th>
                  <th className="text-right font-medium px-3 py-2.5">Served CTR</th>
                  <th className="text-right font-medium px-5 py-2.5">Viewable CTR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-xs">
                {data.q7_city_ctr.map((row, idx) => (
                  <tr key={row.city} className={`hover:bg-slate-50 ${idx === 0 ? "bg-[#DC2626]/[0.03]" : ""}`}>
                    <td className="px-5 py-2.5 font-sans font-medium text-slate-900">{row.city}</td>
                    <td className="px-3 py-2.5 text-right text-slate-600">{fmtNum(row.impressions)}</td>
                    <td className="px-3 py-2.5 text-right text-slate-600">{fmtNum(row.clicks)}</td>
                    <td className="px-3 py-2.5 text-right font-medium text-slate-900">{fmtPct(row.ctr_served, true)}</td>
                    <td className="px-5 py-2.5 text-right text-slate-600">{fmtPct(row.ctr_viewable, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">Cuisine Click-to-Order Conversion</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-5 py-2.5">Cuisine</th>
                  <th className="text-right font-medium px-3 py-2.5">Clicks</th>
                  <th className="text-right font-medium px-3 py-2.5">24h CVR</th>
                  <th className="text-right font-medium px-3 py-2.5">7d CVR</th>
                  <th className="text-right font-medium px-5 py-2.5">Naive 7d ROAS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-xs">
                {data.q8_cuisine_cvr.map((row, idx) => (
                  <tr key={row.cuisine} className={`hover:bg-slate-50 ${idx === 0 ? "bg-[#DC2626]/[0.03]" : ""}`}>
                    <td className="px-5 py-2.5 font-sans font-medium text-slate-900">{row.cuisine}</td>
                    <td className="px-3 py-2.5 text-right text-slate-600">{fmtNum(row.clicks)}</td>
                    <td className="px-3 py-2.5 text-right font-medium text-slate-900">{fmtPct(row.cvr_24h_deliv_pct)}</td>
                    <td className="px-3 py-2.5 text-right text-slate-600">{fmtPct(row.cvr_7d_deliv_pct)}</td>
                    <td className="px-5 py-2.5 text-right text-slate-700">{fmtRoas(row.naive_roas_7d)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Top Campaigns table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Top Advertiser Campaigns</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Top 10% of advertisers represent 16.0% of spend (low concentration risk).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search restaurant or cuisine"
                value={campSearch}
                onChange={(e) => setCampSearch(e.target.value)}
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#DC2626]/30 w-52"
              />
            </div>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-700"
            >
              <option value="ad_spend_inr">Sort: Spend</option>
              <option value="roas_7d_deliv">Sort: 7d ROAS</option>
              <option value="ctr_served">Sort: CTR</option>
              <option value="clicks">Sort: Clicks</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="text-left font-medium px-5 py-2.5">Restaurant</th>
                <th className="text-left font-medium px-3 py-2.5">City · Cuisine</th>
                <th className="text-right font-medium px-3 py-2.5">Rating</th>
                <th className="text-right font-medium px-3 py-2.5">Objective</th>
                <th className="text-right font-medium px-3 py-2.5">Spend</th>
                <th className="text-right font-medium px-3 py-2.5">CPC</th>
                <th className="text-right font-medium px-3 py-2.5">CTR</th>
                <th className="text-right font-medium px-3 py-2.5">24h ROAS</th>
                <th className="text-right font-medium px-5 py-2.5">7d ROAS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              {campaignsFiltered.slice(0, 20).map((c) => (
                <tr key={c.restaurant_id} className="hover:bg-slate-50">
                  <td className="px-5 py-2.5 font-sans">
                    <div className="font-medium text-slate-900">{c.restaurant_name}</div>
                    <div className="text-[11px] font-mono text-slate-400">{c.restaurant_id}</div>
                  </td>
                  <td className="px-3 py-2.5 font-sans text-slate-600">
                    {c.city} · {c.cuisine}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-700">{c.rating.toFixed(1)}</td>
                  <td className="px-3 py-2.5 text-right font-sans text-slate-600 capitalize">{c.objective}</td>
                  <td className="px-3 py-2.5 text-right font-medium text-slate-900">{fmtInr(c.ad_spend_inr)}</td>
                  <td className="px-3 py-2.5 text-right text-slate-600">₹{c.actual_cpc_inr.toFixed(2)}</td>
                  <td className="px-3 py-2.5 text-right text-slate-600">{fmtPct(c.ctr_served, true)}</td>
                  <td className="px-3 py-2.5 text-right text-slate-700">{fmtRoas(c.roas_24h_deliv)}</td>
                  <td className="px-5 py-2.5 text-right font-medium text-slate-900">{fmtRoas(c.roas_7d_deliv)}</td>
                </tr>
              ))}
              {campaignsFiltered.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-5 py-8 text-center font-sans text-slate-500">
                    No matching campaigns found for this city/filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
