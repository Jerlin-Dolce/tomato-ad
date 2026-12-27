import { useEffect, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AnalyticsBundle } from "../types";
import { fmtInr, fmtNum, fmtPct, fmtRoas } from "../utils/format";

interface Props {
  data: AnalyticsBundle;
}

interface RestaurantDetail {
  profile: {
    restaurant_id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    rating_band: string;
    avg_item_price: number;
    ran_boost: number;
    boost_start_date: string | null;
    boost_end_date: string | null;
  };
  campaign: {
    campaign_id: string;
    objective: string;
    impressions: number;
    viewable_impressions: number;
    clicks: number;
    ad_spend_inr: number;
    ctr_served: number;
    actual_cpc_inr: number;
    orders_24h_deliv: number;
    orders_7d_deliv: number;
    attr_gmv_24h: number;
    attr_gmv_7d: number;
    roas_24h_deliv: number;
    roas_7d_deliv: number;
  } | null;
  weekly: Array<{
    week_num: number;
    week_start: string;
    is_advertising_week: number;
    delivered_orders: number;
    gmv_inr: number;
    clicks: number;
    ad_spend_inr: number;
  }>;
  city_benchmark: {
    avg_ctr_served: number;
    avg_cpc: number;
    avg_roas_7d: number;
    avg_roas_24h: number;
  };
  pre_post: Array<{ is_advertising_week: number; weeks: number; avg_orders_wk: number; avg_gmv_wk: number }>;
  estimated_incrementality: {
    rating_band: string;
    benchmark_iroas: number;
    benchmark_iroas_ci: [number, number];
    estimated_incremental_gmv_inr: number;
    estimated_incremental_orders: number;
    net_gmv_minus_spend_inr: number;
    suggested_cpc_breakeven_inr: number | null;
  };
  clicker_split: {
    unique_clickers: number;
    repeat_customers: number;
  };
}

export default function RestaurantView({ data }: Props) {
  const [selectedId, setSelectedId] = useState<string>(data.top_restaurants[0]?.restaurant_id || "RCHE093");
  const [detail, setDetail] = useState<RestaurantDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetch(`/api/restaurant/${encodeURIComponent(selectedId)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to load restaurant ${selectedId}`);
        return res.json();
      })
      .then((json: RestaurantDetail) => {
        if (active) setDetail(json);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId]);

  const repeatPct =
    detail && detail.clicker_split.unique_clickers > 0
      ? (100 * detail.clicker_split.repeat_customers) / detail.clicker_split.unique_clickers
      : 0;

  const preStats = detail?.pre_post.find((p) => p.is_advertising_week === 0);
  const postStats = detail?.pre_post.find((p) => p.is_advertising_week === 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Restaurant Owner View</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Honest partner scorecard showing reported clicks vs estimated incremental value (top 60 spenders live-queried).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="rest-select" className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            Restaurant
          </label>
          <select
            id="rest-select"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="text-sm bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-slate-900 max-w-xs"
          >
            {data.top_restaurants.map((r) => (
              <option key={r.restaurant_id} value={r.restaurant_id}>
                {r.restaurant_name} ({r.city} · {r.rating}★)
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-4 text-sm">
          {error}
        </div>
      )}

      {loading && !detail && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      )}

      {detail && (
        <>
          {/* Partner identity banner */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500">
                {detail.profile.restaurant_id} · {detail.profile.city} · {detail.profile.cuisine} · {detail.profile.rating.toFixed(1)}★ ({detail.profile.rating_band})
              </div>
              <h3 className="text-xl font-semibold text-slate-900 mt-1">{detail.profile.name}</h3>
              {detail.campaign && (
                <div className="text-xs text-slate-500 mt-1">
                  Campaign {detail.campaign.campaign_id} · {detail.profile.boost_start_date} to {detail.profile.boost_end_date} · Objective: {detail.campaign.objective}
                </div>
              )}
            </div>
            <div className="text-left md:text-right">
              <div className="text-xs text-slate-500">Suggested Break-even CPC</div>
              <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                {detail.estimated_incrementality.suggested_cpc_breakeven_inr !== null
                  ? `₹${detail.estimated_incrementality.suggested_cpc_breakeven_inr.toFixed(2)}`
                  : "—"}
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                Current actual CPC: ₹{detail.campaign?.actual_cpc_inr.toFixed(2) ?? "—"}
              </div>
            </div>
          </div>

          {/* Honest 4-column scorecard */}
          {detail.campaign && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500">Your Ad Spend</div>
                <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-900">
                  {fmtInr(detail.campaign.ad_spend_inr)}
                </div>
                <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                  {fmtNum(detail.campaign.clicks)} clicks · {fmtPct(detail.campaign.ctr_served, true)} CTR (city avg {fmtPct(detail.city_benchmark.avg_ctr_served, true)})
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500">Reported 7d Sales GMV</div>
                <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-900">
                  {fmtInr(detail.campaign.attr_gmv_7d)}
                </div>
                <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                  {fmtRoas(detail.campaign.roas_7d_deliv)} last-click ({fmtRoas(detail.campaign.roas_24h_deliv)} 24h)
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500">Est. Truly Incremental GMV</div>
                <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-[#DC2626]">
                  {fmtInr(detail.estimated_incrementality.estimated_incremental_gmv_inr)}
                </div>
                <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                  Band {detail.estimated_incrementality.rating_band}★ iROAS: {fmtRoas(detail.estimated_incrementality.benchmark_iroas)} (~{fmtNum(detail.estimated_incrementality.estimated_incremental_orders)} extra orders)
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs text-slate-500">Repeat-Buyer Click Share</div>
                <div className="mt-2 text-2xl font-mono font-semibold tabular-nums text-slate-900">
                  {repeatPct.toFixed(1)}%
                </div>
                <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                  {fmtNum(detail.clicker_split.repeat_customers)} of {fmtNum(detail.clicker_split.unique_clickers)} clickers also ordered organically
                </div>
              </div>
            </div>
          )}

          {/* Weekly chart + Actionable plain-English guidance */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6">
              <div className="mb-4">
                <h4 className="text-base font-semibold text-slate-900">Weekly Delivered Orders vs Boost Spend</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pre-Boost avg: {preStats?.avg_orders_wk ?? "—"} orders/wk ({fmtInr(preStats?.avg_gmv_wk)}) · During Boost: {postStats?.avg_orders_wk ?? "—"} orders/wk ({fmtInr(postStats?.avg_gmv_wk)})
                </p>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={detail.weekly.map((w) => ({ ...w, week: `W${w.week_num}` }))} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                    <XAxis dataKey="week" tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} interval={1} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                    <YAxis yAxisId="right" orientation="right" tickFormatter={(v) => `₹${v}`} tick={{ fontSize: 11, fill: "#64748B", fontFamily: "IBM Plex Mono" }} />
                    <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar yAxisId="right" dataKey="ad_spend_inr" name="Boost Spend (₹)" fill="#FECACA" radius={[3, 3, 0, 0]} />
                    <Line yAxisId="left" type="monotone" dataKey="delivered_orders" name="Delivered Orders" stroke="#0F172A" strokeWidth={2.2} dot={{ r: 2.5 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
              <div>
                <h4 className="text-base font-semibold text-slate-900">Plain-English Advice for You</h4>
                <p className="text-sm text-slate-600 leading-relaxed mt-3">
                  Based on causal comparisons across {detail.profile.rating_band}★ restaurants in Tomato's staggered rollout, your current CPC of{" "}
                  <span className="font-mono font-medium text-slate-900">₹{detail.campaign?.actual_cpc_inr.toFixed(2)}</span> likely returns{" "}
                  <span className="font-mono font-medium text-[#DC2626]">{fmtRoas(detail.estimated_incrementality.benchmark_iroas)}</span> in truly new GMV (95% CI:{" "}
                  {fmtRoas(detail.estimated_incrementality.benchmark_iroas_ci[0])}–{fmtRoas(detail.estimated_incrementality.benchmark_iroas_ci[1])}).
                </p>
                <p className="text-sm text-slate-600 leading-relaxed mt-3">
                  {detail.estimated_incrementality.benchmark_iroas < 0.75
                    ? `To break even on incremental GMV, lower your max CPC bid closer to ₹${detail.estimated_incrementality.suggested_cpc_breakeven_inr?.toFixed(2)} and focus budget on new-to-restaurant discovery.`
                    : `Your high rating (${detail.profile.rating.toFixed(1)}★) places you in Tomato's strongest-converting cohort — you convert ad clicks into genuinely new diners more efficiently than peers.`}
                </p>
              </div>
              <div className="pt-4 border-t border-slate-100 text-xs text-slate-500">
                Note: Individual restaurant uplift uses the causal {detail.profile.rating_band}★ cohort benchmark because a single kitchen's weekly orders have too much random noise for standalone inference.
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
