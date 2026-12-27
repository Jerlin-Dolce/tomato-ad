export type NavTab =
  | "overview"
  | "ads"
  | "restaurant"
  | "incrementality"
  | "rootcause"
  | "questions"
  | "analyst"
  | "bonus"
  | "models"
  | "readout";

export interface AnalyticsBundle {
  meta: {
    dataset: string;
    date_range: string;
    raw_rows_total: number;
    cities: number;
    restaurants: number;
    boost_restaurants: number;
    unique_orders: number;
    duplicate_orders_removed: number;
  };
  headline: {
    gmv_sens: {
      gmv_delivered_items: number;
      gmv_delivered_net_paid: number;
      gmv_delivered_incl_fee: number;
      gmv_all_attempts_items: number;
      unique_orders: number;
      delivered_orders: number;
      cancelled_orders: number;
      payment_failed_orders: number;
    };
    ctr_sens: {
      imp: number;
      vimp: number;
      clk: number;
      spend: number;
      ctr_served: number;
      ctr_viewable: number;
    };
    order_attr_sens: {
      ord_1h_any: number;
      ord_24h_any: number;
      ord_72h_any: number;
      ord_7d_any: number;
      ord_1h_deliv: number;
      ord_24h_deliv: number;
      ord_72h_deliv: number;
      ord_7d_deliv: number;
      gmv_1h_deliv: number;
      gmv_24h_deliv: number;
      gmv_72h_deliv: number;
      gmv_7d_deliv: number;
      items_7d_any: number;
      roas_1h_deliv: number;
      roas_24h_deliv: number;
      roas_72h_deliv: number;
      roas_7d_deliv: number;
      roas_7d_any: number;
      roas_24h_any: number;
      roas_1h_any: number;
    };
    click_attr_sens: Record<string, number>;
  };
  questions_15: Array<{
    id: number;
    question: string;
    answer_text: string;
    headline_value: number | string;
    formatted_value: string;
    unit: string;
    spec_note: string;
    sql: string;
  }>;
  q7_city_ctr: Array<{
    city: string;
    impressions: number;
    viewable_impressions: number;
    clicks: number;
    ctr_served: number;
    ctr_viewable: number;
  }>;
  q8_cuisine_cvr: Array<{
    cuisine: string;
    clicks: number;
    orders_24h_deliv: number;
    orders_7d_deliv: number;
    cvr_24h_deliv_pct: number;
    cvr_7d_deliv_pct: number;
    naive_roas_7d: number;
  }>;
  q9_aov_check: {
    post_launch: Array<{ ran_boost: number; delivered_orders: number; avg_items_value_inr: number; avg_total_paid_inr: number; avg_discount_inr: number }>;
    pre_launch: Array<{ ran_boost: number; delivered_orders: number; avg_items_value_inr: number }>;
    welch_t: number;
  };
  q12_top_spenders: Array<{
    restaurant_id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    clicks: number;
    total_spend_inr: number;
  }>;
  incrementality: {
    sales_claimed_roas: number;
    naive_7d_any_roas: number;
    naive_7d_deliv_roas: number;
    naive_24h_deliv_roas: number;
    naive_1h_deliv_roas: number;
    selection_audit: Array<{
      ran_boost: number;
      num_restaurants: number;
      avg_rating: number;
      avg_item_price: number;
      pre_avg_weekly_orders: number;
      pre_avg_weekly_gmv: number;
    }>;
    selection_trends: Array<Record<string, number>>;
    city_event_series: Array<{
      week_num: number;
      early_avg_orders: number;
      late_avg_orders: number;
      diff_orders: number;
      early_avg_gmv: number;
      late_avg_gmv: number;
      diff_gmv: number;
      early_spend: number;
      late_spend: number;
    }>;
    city_did_gmv: {
      att: number;
      se_cluster: number;
      ci_low: number;
      ci_high: number;
      t_stat: number;
      iroas: number;
      iroas_ci_low: number;
      iroas_ci_high: number;
    };
    city_did_ord: {
      att: number;
      se_cluster: number;
      ci_low: number;
      ci_high: number;
      t_stat: number;
    };
    city_did_placebo_gmv: { att: number; se_cluster: number; t_stat: number };
    city_did_placebo_ord: { att: number; se_cluster: number; t_stat: number };
    models: Record<string, ModelResult>;
    rest_es_gmv: EventStudyPoint[];
    rest_es_ord: EventStudyPoint[];
    parallel_trends_summary: {
      pre_leads_tested: number;
      gmv_leads_insignificant: number;
      ord_leads_insignificant: number;
      avg_pre_coef_gmv: number;
      avg_pre_coef_ord: number;
    };
    heterogeneity: {
      city: HetRow[];
      cuisine: HetRow[];
      rating_band: HetRow[];
      objective: HetRow[];
    };
  };
  week21_root_cause: {
    kol_w20: Record<string, number | string>;
    kol_w21: Record<string, number | string>;
    kol_w22: Record<string, number | string>;
    gmv_drop_inr: number;
    gmv_drop_pct: number;
    decomposition: Array<{
      factor: string;
      w20: number;
      w21: number;
      pct_change: number;
      gmv_impact_inr: number;
      share_of_drop_pct: number;
    }>;
    daily_summary: Array<{
      date: string;
      attempts: number;
      delivered: number;
      pay_failed: number;
      gmv_inr: number;
      v740_attempts: number;
      v740_failed: number;
      v741_attempts: number;
      v741_failed: number;
      ios_attempts: number;
      ios_failed: number;
      rain_mm: number;
      sessions: number;
    }>;
    w21_matrix: Array<{
      platform: string;
      app_version: string;
      payment_method: string;
      attempts: number;
      delivered: number;
      pay_failed: number;
      cancelled: number;
      pay_fail_pct: number;
      failed_value_inr: number;
    }>;
    rain_context: Array<{
      week_num: number;
      total_rain_mm: number;
      sessions: number;
      delivered_orders: number;
      gmv_inr: number;
      payment_failed_orders: number;
      payment_fail_rate: number;
    }>;
    impact_sizing: {
      base_upi_fail_rate_pct: number;
      v740_upi_fail_rate_pct: number;
      v740_upi_attempts: number;
      v740_upi_failed: number;
      excess_failed_upi_orders: number;
      direct_gmv_loss_inr: number;
      direct_gmv_loss_ci_low: number;
      direct_gmv_loss_ci_high: number;
      pct_of_kolkata_drop: number;
      residual_rain_and_variance_inr: number;
      rain_payfail_corr_all: number;
      rain_payfail_corr_excl_v740: number;
    };
  };
  bonus: {
    budget_optimizer: {
      total_budget_inr: number;
      baseline_total_inc_gmv_inr: number;
      projected_total_inc_gmv_inr: number;
      uplift_inr: number;
      elasticity_alpha: number;
      segments: OptimizerSegment[];
    };
    forecast_india: {
      trend_slope_per_week: number;
      r2: number;
      resid_std_inr: number;
      series: Array<{
        week_num: number;
        week_start: string;
        actual_gmv_inr: number | null;
        ad_spend_inr: number | null;
        forecast_gmv_inr: number | null;
        lo80: number | null;
        hi80: number | null;
        lo95: number | null;
        hi95: number | null;
        is_forecast: boolean;
      }>;
    };
    anomalies: Array<{
      city: string;
      week_num: number;
      week_start: string;
      metric: string;
      value: number;
      baseline_median: number;
      robust_z: number;
      severity: "critical" | "warning";
      unit: string;
      context: string;
    }>;
    total_anomalies_count: number;
  };
  city_summary: Array<{
    city: string;
    launch_cohort: string;
    launch_date: string;
    launch_week: number;
    region: string;
    total_restaurants: number;
    boost_restaurants: number;
    total_gmv_inr: number;
    total_delivered_orders: number;
    total_attempts: number;
    total_pay_failed: number;
    total_cancelled: number;
    total_ad_spend_inr: number;
    total_clicks: number;
    total_impressions: number;
    total_viewable_impressions: number;
    ctr_served_pct: number;
    ctr_viewable_pct: number;
  }>;
  city_weekly: Array<{
    city: string;
    launch_cohort: string;
    week_num: number;
    week_start: string;
    sessions: number;
    order_attempts: number;
    delivered_orders: number;
    cancelled_orders: number;
    payment_failed_orders: number;
    payment_fail_rate: number;
    cancel_rate: number;
    session_cvr: number;
    gmv_inr: number;
    aov_inr: number;
    impressions: number;
    clicks: number;
    ad_spend_inr: number;
    total_rain_mm: number;
    festival_days: number;
    festivals: string | null;
  }>;
  top_restaurants: Array<{
    restaurant_id: string;
    restaurant_name: string;
    city: string;
    launch_cohort: string;
    cuisine: string;
    rating: number;
    objective: string;
    start_date: string;
    end_date: string;
    cpc_bid_inr: number;
    daily_budget_inr: number;
    impressions: number;
    viewable_impressions: number;
    clicks: number;
    ad_spend_inr: number;
    ctr_served: number;
    ctr_viewable: number;
    actual_cpc_inr: number;
    orders_24h_deliv: number;
    orders_7d_deliv: number;
    attr_gmv_24h: number;
    attr_gmv_7d: number;
    roas_24h_deliv: number;
    roas_7d_deliv: number;
    roas_7d_any: number;
  }>;
  dq_tests: Array<{
    test_id: number;
    layer: "raw" | "mart";
    table_name: string;
    test_type: string;
    column_name: string;
    description: string;
    status: "PASS" | "CAUGHT" | "FAIL";
    failing_rows: number;
    total_rows: number;
    remediation: string;
  }>;
}

export interface ModelResult {
  n_obs: number;
  n_restaurants: number;
  treated_rest_weeks: number;
  total_spend_inr: number;
  att_per_rest_week: number;
  se_cluster: number;
  ci_low: number;
  ci_high: number;
  t_stat: number;
  total_incremental: number;
  total_incremental_ci_low: number;
  total_incremental_ci_high: number;
  implied_iroas: number | null;
  implied_iroas_ci_low: number | null;
  implied_iroas_ci_high: number | null;
  spend_slope: number | null;
}

export interface EventStudyPoint {
  week_num: number;
  rel_week: number;
  coef: number;
  se: number;
  ci_low: number;
  ci_high: number;
  significant: boolean;
}

export interface HetRow {
  segment: string;
  campaigns: number;
  total_spend_inr: number;
  ctr_served: number;
  naive_roas_7d: number;
  naive_roas_24h: number;
  att_gmv_wk: number;
  att_gmv_ci_low: number;
  att_gmv_ci_high: number;
  att_ord_wk: number;
  iroas: number;
  iroas_ci_low: number;
  iroas_ci_high: number;
  spend_slope: number;
  t_stat: number;
}

export interface OptimizerSegment {
  rating_band: string;
  objective: string;
  campaigns: number;
  spend_inr: number;
  ctr_served: number;
  naive_roas_7d: number;
  avg_cpc_inr: number;
  iroas: number;
  iroas_ci_low: number;
  iroas_ci_high: number;
  t_stat: number;
  att_gmv_wk: number;
  recommended_spend_inr: number;
  spend_delta_inr: number;
  spend_delta_pct: number;
  baseline_inc_gmv_inr: number;
  projected_inc_gmv_inr: number;
  projected_iroas: number;
}
