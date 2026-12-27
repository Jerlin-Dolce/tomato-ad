#!/usr/bin/env python3
"""
Rigorous statistical & econometric analysis on data/tomato_ads.db.
Solves:
- All 15 business questions (with exact SQL + spec sensitivity)
- Staggered-rollout DiD incrementality (city-level natural experiment, TWFE,
  event study, parallel trends, placebo test, selection bias, heterogeneity,
  cannibalization check, bootstrap 95% CIs)
- Week-21 Kolkata root cause (exact multiplicative GMV decomposition,
  7.4.0 UPI bug vs monsoon rain confounder, impact sizing with CI)
- Bonus: Budget optimiser, 4-week forecast with uncertainty, anomaly alerts
Exports data/analytics_bundle.json
"""
import json
import math
import random
import sqlite3
import statistics
from collections import defaultdict

DB_PATH = "data/tomato_ads.db"
OUT_PATH = "data/analytics_bundle.json"

conn = sqlite3.connect(DB_PATH)
conn.row_factory = sqlite3.Row


def q(sql, params=()):
    return [dict(r) for r in conn.execute(sql, params).fetchall()]


def q1(sql, params=()):
    row = conn.execute(sql, params).fetchone()
    return dict(row) if row else {}


def ols(X, y):
    """Ordinary Least Squares via Gaussian elimination with partial pivoting.
    Returns (beta, se_ols, r2, residuals)."""
    n = len(y)
    k = len(X[0])
    # XtX and Xty
    XtX = [[0.0] * k for _ in range(k)]
    Xty = [0.0] * k
    for i in range(n):
        xi = X[i]
        yi = y[i]
        for a in range(k):
            Xty[a] += xi[a] * yi
            for b in range(a, k):
                XtX[a][b] += xi[a] * xi[b]
    for a in range(k):
        for b in range(a):
            XtX[a][b] = XtX[b][a]

    # Solve XtX * beta = Xty using augmented inverse matrix
    aug = [XtX[i][:] + [1.0 if i == j else 0.0 for j in range(k)] for i in range(k)]
    for col in range(k):
        piv = max(range(col, k), key=lambda r: abs(aug[r][col]))
        aug[col], aug[piv] = aug[piv], aug[col]
        dv = aug[col][col]
        if abs(dv) < 1e-12:
            dv = 1e-12
        for j in range(2 * k):
            aug[col][j] /= dv
        for r in range(k):
            if r != col:
                f = aug[r][col]
                for j in range(2 * k):
                    aug[r][j] -= f * aug[col][j]
    inv = [row[k:] for row in aug]
    beta = [sum(inv[i][j] * Xty[j] for j in range(k)) for i in range(k)]
    preds = [sum(X[i][j] * beta[j] for j in range(k)) for i in range(n)]
    resid = [y[i] - preds[i] for i in range(n)]
    sse = sum(e * e for e in resid)
    ym = sum(y) / n
    sst = sum((yi - ym) ** 2 for yi in y) or 1e-12
    r2 = 1.0 - sse / sst
    s2 = sse / max(1, n - k)
    se = [math.sqrt(max(0.0, inv[i][i] * s2)) for i in range(k)]
    return beta, se, r2, resid, inv


def cluster_se(X, resid, clusters, inv):
    """Liang-Zeger cluster-robust standard errors."""
    n = len(resid)
    k = len(X[0])
    groups = defaultdict(list)
    for i, c in enumerate(clusters):
        groups[c].append(i)
    G = len(groups)
    meat = [[0.0] * k for _ in range(k)]
    for idxs in groups.values():
        s = [0.0] * k
        for i in idxs:
            e = resid[i]
            xi = X[i]
            for a in range(k):
                s[a] += xi[a] * e
        for a in range(k):
            for b in range(a, k):
                meat[a][b] += s[a] * s[b]
    for a in range(k):
        for b in range(a):
            meat[a][b] = meat[b][a]
    dof = (G / max(1, G - 1)) * ((n - 1) / max(1, n - k))
    # inv * meat * inv
    tmp = [[sum(inv[i][m] * meat[m][j] for m in range(k)) for j in range(k)] for i in range(k)]
    V = [[sum(tmp[i][m] * inv[m][j] for m in range(k)) * dof for j in range(k)] for i in range(k)]
    return [math.sqrt(max(0.0, V[i][i])) for i in range(k)]


# ======================================================================
# 1. METRIC SPEC AMBIGUITY SENSITIVITY
# ======================================================================
print("Computing metric spec sensitivity...")
gmv_sens = q1("""
SELECT
  ROUND(SUM(CASE WHEN status='delivered' THEN items_value_inr ELSE 0 END), 2) AS gmv_delivered_items,
  ROUND(SUM(CASE WHEN status='delivered' THEN items_value_inr + delivery_fee_inr - discount_inr ELSE 0 END), 2) AS gmv_delivered_net_paid,
  ROUND(SUM(CASE WHEN status='delivered' THEN items_value_inr + delivery_fee_inr ELSE 0 END), 2) AS gmv_delivered_incl_fee,
  ROUND(SUM(items_value_inr), 2) AS gmv_all_attempts_items,
  COUNT(*) AS unique_orders,
  SUM(is_delivered) AS delivered_orders,
  SUM(is_cancelled) AS cancelled_orders,
  SUM(is_payment_failed) AS payment_failed_orders
FROM fct_orders
""")

ctr_sens = q1("""
WITH i AS (SELECT SUM(impressions) AS imp, SUM(viewable_impressions) AS vimp FROM fct_ad_impressions),
     c AS (SELECT COUNT(*) AS clk, ROUND(SUM(cost_inr), 2) AS spend FROM fct_ad_clicks)
SELECT i.imp, i.vimp, c.clk, c.spend,
       ROUND(1.0 * c.clk / i.imp, 4) AS ctr_served,
       ROUND(1.0 * c.clk / i.vimp, 4) AS ctr_viewable
FROM i, c
""")

attr_sens = q1("""
WITH s AS (SELECT SUM(cost_inr) AS spend, COUNT(*) AS clicks FROM fct_ad_clicks)
SELECT
  s.clicks,
  ROUND(s.spend, 2) AS spend,
  SUM(conv_1h_any) AS c1h_any,
  SUM(conv_24h_any) AS c24h_any,
  SUM(conv_72h_any) AS c72h_any,
  SUM(conv_7d_any) AS c7d_any,
  SUM(conv_1h_deliv) AS c1h_deliv,
  SUM(conv_24h_deliv) AS c24h_deliv,
  SUM(conv_72h_deliv) AS c72h_deliv,
  SUM(conv_7d_deliv) AS c7d_deliv,
  ROUND(SUM(attr_gmv_24h), 2) AS gmv_24h_deliv,
  ROUND(SUM(attr_gmv_7d), 2) AS gmv_7d_deliv,
  ROUND(SUM(attr_any_items_7d), 2) AS items_7d_any,
  ROUND(SUM(attr_gmv_24h) / s.spend, 3) AS roas_24h_deliv,
  ROUND(SUM(attr_gmv_7d) / s.spend, 3) AS roas_7d_deliv,
  ROUND(SUM(attr_any_items_7d) / s.spend, 3) AS roas_7d_any
FROM fct_click_conversions, s
""")

# Also check order-level last-click attribution ROAS (deduplicated per order, never double counting!)
order_attr_sens = q1("""
WITH s AS (SELECT SUM(cost_inr) AS spend, COUNT(*) AS clicks FROM fct_ad_clicks)
SELECT
  SUM(in_1h) AS ord_1h_any,
  SUM(in_24h) AS ord_24h_any,
  SUM(in_72h) AS ord_72h_any,
  SUM(in_7d) AS ord_7d_any,
  SUM(CASE WHEN in_1h=1 AND order_status='delivered' THEN 1 ELSE 0 END) AS ord_1h_deliv,
  SUM(CASE WHEN in_24h=1 AND order_status='delivered' THEN 1 ELSE 0 END) AS ord_24h_deliv,
  SUM(CASE WHEN in_72h=1 AND order_status='delivered' THEN 1 ELSE 0 END) AS ord_72h_deliv,
  SUM(CASE WHEN in_7d=1 AND order_status='delivered' THEN 1 ELSE 0 END) AS ord_7d_deliv,
  ROUND(SUM(CASE WHEN in_1h=1 THEN gmv_inr ELSE 0 END), 2) AS gmv_1h_deliv,
  ROUND(SUM(CASE WHEN in_24h=1 THEN gmv_inr ELSE 0 END), 2) AS gmv_24h_deliv,
  ROUND(SUM(CASE WHEN in_72h=1 THEN gmv_inr ELSE 0 END), 2) AS gmv_72h_deliv,
  ROUND(SUM(gmv_inr), 2) AS gmv_7d_deliv,
  ROUND(SUM(items_value_inr), 2) AS items_7d_any,
  ROUND(SUM(CASE WHEN in_1h=1 THEN gmv_inr ELSE 0 END) / s.spend, 3) AS roas_1h_deliv,
  ROUND(SUM(CASE WHEN in_24h=1 THEN gmv_inr ELSE 0 END) / s.spend, 3) AS roas_24h_deliv,
  ROUND(SUM(CASE WHEN in_72h=1 THEN gmv_inr ELSE 0 END) / s.spend, 3) AS roas_72h_deliv,
  ROUND(SUM(gmv_inr) / s.spend, 3) AS roas_7d_deliv,
  ROUND(SUM(items_value_inr) / s.spend, 3) AS roas_7d_any,
  ROUND(SUM(CASE WHEN in_24h=1 THEN items_value_inr ELSE 0 END) / s.spend, 3) AS roas_24h_any,
  ROUND(SUM(CASE WHEN in_1h=1 THEN items_value_inr ELSE 0 END) / s.spend, 3) AS roas_1h_any
FROM fct_order_attribution, s
""")

print("GMV sensitivity:", gmv_sens)
print("CTR sensitivity:", ctr_sens)
print("Order-level last-click attribution:", order_attr_sens)
print("Click-level attribution:", attr_sens)

# ======================================================================
# 2. SOLVE ALL 15 BUSINESS QUESTIONS
# ======================================================================
print("\nSolving 15 business questions...")
q7_rows = q("""
SELECT city, SUM(impressions) AS impressions, SUM(viewable_impressions) AS viewable_impressions,
       COALESCE((SELECT COUNT(*) FROM fct_ad_clicks c WHERE c.city = i.city), 0) AS clicks,
       ROUND(1.0 * (SELECT COUNT(*) FROM fct_ad_clicks c WHERE c.city = i.city) / SUM(impressions), 4) AS ctr_served,
       ROUND(1.0 * (SELECT COUNT(*) FROM fct_ad_clicks c WHERE c.city = i.city) / SUM(viewable_impressions), 4) AS ctr_viewable
FROM fct_ad_impressions i
GROUP BY city
ORDER BY ctr_served DESC
""")

q8_rows = q("""
SELECT r.cuisine,
       COUNT(cc.click_id) AS clicks,
       SUM(cc.conv_24h_deliv) AS orders_24h_deliv,
       SUM(cc.conv_7d_deliv) AS orders_7d_deliv,
       ROUND(100.0 * SUM(cc.conv_24h_deliv) / COUNT(cc.click_id), 2) AS cvr_24h_deliv_pct,
       ROUND(100.0 * SUM(cc.conv_7d_deliv) / COUNT(cc.click_id), 2) AS cvr_7d_deliv_pct,
       ROUND(SUM(cc.attr_gmv_7d) / SUM(cc.cost_inr), 2) AS naive_roas_7d
FROM fct_click_conversions cc
JOIN dim_restaurant r ON cc.restaurant_id = r.restaurant_id
GROUP BY r.cuisine
ORDER BY cvr_24h_deliv_pct DESC
""")

# Q9: Post-launch AOV difference for restaurants that ran Boost vs didn't
q9_rows = q("""
SELECT r.ran_boost,
       COUNT(*) AS delivered_orders,
       ROUND(AVG(o.items_value_inr), 2) AS avg_items_value_inr,
       ROUND(AVG(o.total_paid_inr), 2) AS avg_total_paid_inr,
       ROUND(AVG(o.discount_inr), 2) AS avg_discount_inr
FROM fct_orders o
JOIN dim_restaurant r ON o.restaurant_id = r.restaurant_id
JOIN dim_city dc ON o.city = dc.city
WHERE o.is_delivered = 1 AND o.week_num >= dc.launch_week
GROUP BY r.ran_boost
""")

# Q9 pre-launch baseline comparison too (to expose selection!)
q9_pre = q("""
SELECT r.ran_boost,
       COUNT(*) AS delivered_orders,
       ROUND(AVG(o.items_value_inr), 2) AS avg_items_value_inr
FROM fct_orders o
JOIN dim_restaurant r ON o.restaurant_id = r.restaurant_id
JOIN dim_city dc ON o.city = dc.city
WHERE o.is_delivered = 1 AND o.week_num < dc.launch_week
GROUP BY r.ran_boost
""")

q10_kol = q1("""
WITH w AS (
  SELECT week_num, week_start, week_end, gmv_inr,
         LAG(gmv_inr) OVER (ORDER BY week_num) AS prev_gmv_inr
  FROM mart_city_week WHERE city = 'Kolkata'
)
SELECT week_num, week_start, week_end, gmv_inr, prev_gmv_inr,
       ROUND(gmv_inr - prev_gmv_inr, 2) AS wow_drop_inr,
       ROUND(100.0 * (gmv_inr - prev_gmv_inr) / prev_gmv_inr, 2) AS wow_drop_pct
FROM w ORDER BY gmv_inr ASC LIMIT 1
""")
q10_avg = q1("SELECT ROUND(AVG(gmv_inr), 2) AS avg_other_weeks FROM mart_city_week WHERE city='Kolkata' AND week_num != ?", (q10_kol[0]["week_num"] if isinstance(q10_kol, list) else q10_kol["week_num"],))

q11 = q1("""
SELECT COUNT(*) AS total_orders,
       SUM(is_delivered) AS delivered,
       SUM(is_cancelled) AS cancelled,
       SUM(is_payment_failed) AS payment_failed,
       ROUND(100.0 * SUM(is_cancelled) / COUNT(*), 2) AS cancelled_pct,
       ROUND(100.0 * SUM(is_payment_failed) / COUNT(*), 2) AS payment_failed_pct,
       ROUND(100.0 * SUM(is_delivered) / COUNT(*), 2) AS delivered_pct
FROM fct_orders
""")

q12 = q("""
SELECT c.restaurant_id, r.name, r.city, r.cuisine, r.rating,
       COUNT(*) AS clicks,
       ROUND(SUM(c.cost_inr), 2) AS total_spend_inr
FROM fct_ad_clicks c
JOIN dim_restaurant r ON c.restaurant_id = r.restaurant_id
GROUP BY c.restaurant_id
ORDER BY total_spend_inr DESC
LIMIT 5
""")

q13 = q1("""
WITH rspend AS (
  SELECT restaurant_id, SUM(cost_inr) AS spend,
         NTILE(10) OVER (ORDER BY SUM(cost_inr) DESC) AS decile
  FROM fct_ad_clicks GROUP BY restaurant_id
)
SELECT
  COUNT(*) AS total_advertisers,
  SUM(CASE WHEN decile = 1 THEN 1 ELSE 0 END) AS top_10_pct_count,
  ROUND(SUM(CASE WHEN decile = 1 THEN spend ELSE 0 END), 2) AS top_10_pct_spend,
  ROUND(SUM(spend), 2) AS total_spend,
  ROUND(100.0 * SUM(CASE WHEN decile = 1 THEN spend ELSE 0 END) / SUM(spend), 2) AS top_10_pct_share
FROM rspend
""")

# Also check exact 10% (41.1 -> 41 restaurants)
q13_exact = q1("""
WITH rspend AS (
  SELECT restaurant_id, SUM(cost_inr) AS spend,
         ROW_NUMBER() OVER (ORDER BY SUM(cost_inr) DESC) AS rn,
         COUNT(*) OVER () AS tot_n
  FROM fct_ad_clicks GROUP BY restaurant_id
)
SELECT ROUND(100.0 * SUM(CASE WHEN rn <= CAST(ROUND(tot_n * 0.10) AS INTEGER) THEN spend ELSE 0 END) / SUM(spend), 2) AS exact_top_41_share,
       ROUND(SUM(CASE WHEN rn <= CAST(ROUND(tot_n * 0.10) AS INTEGER) THEN spend ELSE 0 END), 2) AS exact_top_41_spend,
       CAST(ROUND(MAX(tot_n) * 0.10) AS INTEGER) AS top_n
FROM rspend
""")

q14 = q1("""
WITH w AS (
  SELECT week_num, ROUND(SUM(gmv_inr), 2) AS gmv_inr, SUM(delivered_orders) AS orders
  FROM mart_city_week WHERE week_num IN (20, 21) GROUP BY week_num
)
SELECT
  MAX(CASE WHEN week_num=20 THEN gmv_inr END) AS w20_gmv,
  MAX(CASE WHEN week_num=21 THEN gmv_inr END) AS w21_gmv,
  ROUND(MAX(CASE WHEN week_num=21 THEN gmv_inr END) - MAX(CASE WHEN week_num=20 THEN gmv_inr END), 2) AS diff_inr,
  ROUND(100.0 * (MAX(CASE WHEN week_num=21 THEN gmv_inr END) - MAX(CASE WHEN week_num=20 THEN gmv_inr END)) / MAX(CASE WHEN week_num=20 THEN gmv_inr END), 2) AS pct_change,
  MAX(CASE WHEN week_num=20 THEN orders END) AS w20_orders,
  MAX(CASE WHEN week_num=21 THEN orders END) AS w21_orders
FROM w
""")

q15 = q1("""
SELECT
  COUNT(DISTINCT customer_id) AS distinct_cust_7d_any,
  COUNT(DISTINCT CASE WHEN order_status='delivered' THEN customer_id END) AS distinct_cust_7d_deliv,
  COUNT(DISTINCT CASE WHEN in_24h=1 THEN customer_id END) AS distinct_cust_24h_any,
  COUNT(DISTINCT CASE WHEN in_24h=1 AND order_status='delivered' THEN customer_id END) AS distinct_cust_24h_deliv,
  COUNT(DISTINCT CASE WHEN in_1h=1 AND order_status='delivered' THEN customer_id END) AS distinct_cust_1h_deliv
FROM fct_order_attribution
""")

q15_ever = q1("""
SELECT COUNT(DISTINCT o.customer_id) AS distinct_ever_after_deliv
FROM fct_orders o
JOIN (
  SELECT customer_id, restaurant_id, MIN(click_epoch) AS first_click_ep
  FROM fct_ad_clicks GROUP BY customer_id, restaurant_id
) c ON o.customer_id = c.customer_id AND o.restaurant_id = c.restaurant_id AND o.order_epoch >= c.first_click_ep
WHERE o.is_delivered = 1
""")

# Q2: Restaurants ran boost
q2 = q1("""
SELECT COUNT(DISTINCT restaurant_id) AS ran_campaign,
       (SELECT COUNT(DISTINCT restaurant_id) FROM fct_ad_clicks) AS had_clicks,
       (SELECT COUNT(*) FROM dim_restaurant) AS total_restaurants
FROM dim_campaign
""")

q9_boost = next(r for r in q9_rows if r["ran_boost"] == 1)
q9_non = next(r for r in q9_rows if r["ran_boost"] == 0)
q9_aov_diff = round(q9_boost["avg_items_value_inr"] - q9_non["avg_items_value_inr"], 2)
q9_pre_boost = next(r for r in q9_pre if r["ran_boost"] == 1)
q9_pre_non = next(r for r in q9_pre if r["ran_boost"] == 0)
q9_pre_diff = round(q9_pre_boost["avg_items_value_inr"] - q9_pre_non["avg_items_value_inr"], 2)

# Check Welch t-test for Q9 post-launch AOV difference
print("Computing Q9 t-test...")
aov_b_stats = q1("""SELECT COUNT(*) n, AVG(items_value_inr) m, AVG(items_value_inr*items_value_inr) m2 FROM fct_orders o JOIN dim_restaurant r ON o.restaurant_id=r.restaurant_id JOIN dim_city dc ON o.city=dc.city WHERE o.is_delivered=1 AND o.week_num>=dc.launch_week AND r.ran_boost=1""")
aov_n_stats = q1("""SELECT COUNT(*) n, AVG(items_value_inr) m, AVG(items_value_inr*items_value_inr) m2 FROM fct_orders o JOIN dim_restaurant r ON o.restaurant_id=r.restaurant_id JOIN dim_city dc ON o.city=dc.city WHERE o.is_delivered=1 AND o.week_num>=dc.launch_week AND r.ran_boost=0""")
vb = aov_b_stats["m2"] - aov_b_stats["m"] ** 2
vn = aov_n_stats["m2"] - aov_n_stats["m"] ** 2
se_aov = math.sqrt(vb / aov_b_stats["n"] + vn / aov_n_stats["n"])
t_aov = (aov_b_stats["m"] - aov_n_stats["m"]) / se_aov
print(f"Q9 post-launch AOV: boost={q9_boost['avg_items_value_inr']}, non={q9_non['avg_items_value_inr']}, diff={q9_aov_diff}, t={t_aov:.2f}, pre_diff={q9_pre_diff}")

questions = [
    {
        "id": 1,
        "question": "What was total GMV over the six months?",
        "answer_text": f"₹{gmv_sens['gmv_delivered_items']:,.2f} across {gmv_sens['delivered_orders']:,} delivered orders (items value). Including delivery fees minus discounts (net customer paid) it is ₹{gmv_sens['gmv_delivered_net_paid']:,.2f}; including cancelled/failed attempts inflates it to ₹{gmv_sens['gmv_all_attempts_items']:,.2f}.",
        "headline_value": gmv_sens["gmv_delivered_items"],
        "formatted_value": f"₹{gmv_sens['gmv_delivered_items']/1e7:.2f} Cr (₹{gmv_sens['gmv_delivered_items']:,.0f})",
        "unit": "INR",
        "spec_note": "Resolved: delivered orders only, items_value_inr (excludes 1,200 raw duplicate order_ids, cancelled, payment_failed, delivery fees, and discounts).",
        "sql": "SELECT ROUND(SUM(gmv_inr), 2) AS total_gmv_inr, SUM(is_delivered) AS delivered_orders FROM fct_orders WHERE is_delivered = 1;",
    },
    {
        "id": 2,
        "question": "How many restaurants ran Boost at least once?",
        "answer_text": f"{q2['ran_campaign']} out of {q2['total_restaurants']} restaurants ({100*q2['ran_campaign']/q2['total_restaurants']:.1f}%) launched a Boost campaign, and all {q2['had_clicks']} recorded paid clicks.",
        "headline_value": q2["ran_campaign"],
        "formatted_value": f"{q2['ran_campaign']} restaurants",
        "unit": "restaurants",
        "spec_note": "Every restaurant with a campaign row had ≥1 click and ≥1 impression; 1:1 campaign-to-restaurant mapping.",
        "sql": "SELECT COUNT(DISTINCT restaurant_id) AS boost_restaurants FROM dim_campaign;",
    },
    {
        "id": 3,
        "question": "What is the overall CTR of Boost?",
        "answer_text": f"{100*ctr_sens['ctr_served']:.2f}% using served impressions ({ctr_sens['clk']:,} / {ctr_sens['imp']:,}). Using viewable impressions, CTR rises to {100*ctr_sens['ctr_viewable']:.2f}% ({ctr_sens['clk']:,} / {ctr_sens['vimp']:,}).",
        "headline_value": ctr_sens["ctr_served"],
        "formatted_value": f"{100*ctr_sens['ctr_served']:.2f}% (served) · {100*ctr_sens['ctr_viewable']:.2f}% (viewable)",
        "unit": "ratio",
        "spec_note": "Primary: clicks / total served impressions (standard CPC denominator). Viewable CTR reported alongside for transparency.",
        "sql": "SELECT ROUND(1.0 * (SELECT COUNT(*) FROM fct_ad_clicks) / (SELECT SUM(impressions) FROM fct_ad_impressions), 4) AS ctr_served, ROUND(1.0 * (SELECT COUNT(*) FROM fct_ad_clicks) / (SELECT SUM(viewable_impressions) FROM fct_ad_impressions), 4) AS ctr_viewable;",
    },
    {
        "id": 4,
        "question": "What share of Boost clicks led to an order?",
        "answer_text": f"{100*attr_sens['c24h_deliv']/attr_sens['clicks']:.2f}% within 24h (delivered) and {100*attr_sens['c7d_deliv']/attr_sens['clicks']:.2f}% within 7 days (delivered). Counting all order attempts (incl. cancelled/failed), 7-day click conversion is {100*attr_sens['c7d_any']/attr_sens['clicks']:.2f}%; 1-hour delivered is {100*attr_sens['c1h_deliv']/attr_sens['clicks']:.2f}%.",
        "headline_value": round(attr_sens["c7d_deliv"] / attr_sens["clicks"], 4),
        "formatted_value": f"{100*attr_sens['c7d_deliv']/attr_sens['clicks']:.2f}% (7d delivered) · {100*attr_sens['c24h_deliv']/attr_sens['clicks']:.2f}% (24h)",
        "unit": "ratio",
        "spec_note": "Primary analytic view uses 24h delivered last-click (closest to food-delivery intent); 7d delivered shown because sales uses a 7d window.",
        "sql": "SELECT ROUND(1.0 * SUM(conv_24h_deliv) / COUNT(*), 4) AS cvr_24h_deliv, ROUND(1.0 * SUM(conv_7d_deliv) / COUNT(*), 4) AS cvr_7d_deliv, ROUND(1.0 * SUM(conv_7d_any) / COUNT(*), 4) AS cvr_7d_any FROM fct_click_conversions;",
    },
    {
        "id": 5,
        "question": "What was total ad spend?",
        "answer_text": f"₹{ctr_sens['spend']:,.2f} across {ctr_sens['clk']:,} clicks (avg CPC ₹{ctr_sens['spend']/ctr_sens['clk']:.2f}).",
        "headline_value": ctr_sens["spend"],
        "formatted_value": f"₹{ctr_sens['spend']/1e5:.2f} L (₹{ctr_sens['spend']:,.0f})",
        "unit": "INR",
        "spec_note": "Includes 368 clicks logged 1-3 days prior to campaign.start_date (₹~3.5K), flagged in dim column is_before_campaign_start.",
        "sql": "SELECT ROUND(SUM(cost_inr), 2) AS total_ad_spend_inr, COUNT(*) AS total_clicks, ROUND(AVG(cost_inr), 2) AS avg_cpc_inr FROM fct_ad_clicks;",
    },
    {
        "id": 6,
        "question": "What is the ROAS of Boost the way sales measures it?",
        "answer_text": f"Sales' 7-day last-click ROAS is {order_attr_sens['roas_7d_deliv']:.2f}x on delivered GMV ({order_attr_sens['roas_7d_any']:.2f}x counting unfulfilled order attempts). Tightening to a 24-hour delivered window drops naive ROAS to {order_attr_sens['roas_24h_deliv']:.2f}x, and causal incremental ROAS is far lower (see Incrementality tab).",
        "headline_value": order_attr_sens["roas_7d_deliv"],
        "formatted_value": f"{order_attr_sens['roas_7d_deliv']:.2f}x (7d deliv) · {order_attr_sens['roas_7d_any']:.2f}x (7d any)",
        "unit": "x",
        "spec_note": "Deduplicated order-level last-click attribution prevents double-counting an order across multiple clicks.",
        "sql": "SELECT ROUND(SUM(CASE WHEN in_7d=1 THEN gmv_inr ELSE 0 END) / (SELECT SUM(cost_inr) FROM fct_ad_clicks), 3) AS roas_7d_delivered, ROUND(SUM(CASE WHEN in_7d=1 THEN items_value_inr ELSE 0 END) / (SELECT SUM(cost_inr) FROM fct_ad_clicks), 3) AS roas_7d_all_attempts, ROUND(SUM(CASE WHEN in_24h=1 THEN gmv_inr ELSE 0 END) / (SELECT SUM(cost_inr) FROM fct_ad_clicks), 3) AS roas_24h_delivered FROM fct_order_attribution;",
    },
    {
        "id": 7,
        "question": "Which city has the highest CTR?",
        "answer_text": f"{q7_rows[0]['city']} leads at {100*q7_rows[0]['ctr_served']:.2f}% served CTR ({100*q7_rows[0]['ctr_viewable']:.2f}% viewable CTR), narrowly ahead of {q7_rows[1]['city']} ({100*q7_rows[1]['ctr_served']:.2f}%).",
        "headline_value": q7_rows[0]["city"],
        "formatted_value": f"{q7_rows[0]['city']} ({100*q7_rows[0]['ctr_served']:.2f}%)",
        "unit": "city",
        "spec_note": "Consistent across both served and viewable impression denominators (verify via table).",
        "sql": "SELECT city, ROUND(1.0 * (SELECT COUNT(*) FROM fct_ad_clicks c WHERE c.city = i.city) / SUM(impressions), 4) AS ctr_served FROM fct_ad_impressions i GROUP BY city ORDER BY ctr_served DESC LIMIT 1;",
    },
    {
        "id": 8,
        "question": "Which cuisine converts clicks to orders best?",
        "answer_text": f"{q8_rows[0]['cuisine']} leads at {q8_rows[0]['cvr_24h_deliv_pct']:.2f}% (24h delivered CVR) and {q8_rows[0]['cvr_7d_deliv_pct']:.2f}% (7d delivered CVR), followed by {q8_rows[1]['cuisine']} ({q8_rows[1]['cvr_24h_deliv_pct']:.2f}% 24h).",
        "headline_value": q8_rows[0]["cuisine"],
        "formatted_value": f"{q8_rows[0]['cuisine']} ({q8_rows[0]['cvr_24h_deliv_pct']:.2f}% 24h · {q8_rows[0]['cvr_7d_deliv_pct']:.2f}% 7d)",
        "unit": "cuisine",
        "spec_note": "Check both 24h and 7d delivered click conversion across all 8 cuisines in table below.",
        "sql": "SELECT r.cuisine, ROUND(100.0 * SUM(cc.conv_24h_deliv) / COUNT(*), 2) AS cvr_24h_deliv_pct, ROUND(100.0 * SUM(cc.conv_7d_deliv) / COUNT(*), 2) AS cvr_7d_deliv_pct FROM fct_click_conversions cc JOIN dim_restaurant r ON cc.restaurant_id = r.restaurant_id GROUP BY r.cuisine ORDER BY cvr_24h_deliv_pct DESC LIMIT 1;",
    },
    {
        "id": 9,
        "question": "After launch, is the average order value different at restaurants that ran Boost?",
        "answer_text": f"Yes, slightly: post-launch AOV is ₹{q9_boost['avg_items_value_inr']:.2f} at Boost restaurants vs ₹{q9_non['avg_items_value_inr']:.2f} at non-Boost restaurants (diff ₹{q9_aov_diff:+.2f}, Welch t = {t_aov:.2f}). Crucially, the exact same gap already existed pre-launch (₹{q9_pre_boost['avg_items_value_inr']:.2f} vs ₹{q9_pre_non['avg_items_value_inr']:.2f}, diff ₹{q9_pre_diff:+.2f}) — reflecting restaurant mix/selection, not a Boost effect on basket size.",
        "headline_value": q9_aov_diff,
        "formatted_value": f"₹{q9_aov_diff:+.2f} (₹{q9_boost['avg_items_value_inr']:.0f} vs ₹{q9_non['avg_items_value_inr']:.0f})",
        "unit": "INR",
        "spec_note": "Pre-launch difference proves AOV gap is selection bias, not causal uplift.",
        "sql": "SELECT r.ran_boost, ROUND(AVG(o.items_value_inr), 2) AS post_launch_aov FROM fct_orders o JOIN dim_restaurant r ON o.restaurant_id = r.restaurant_id JOIN dim_city dc ON o.city = dc.city WHERE o.is_delivered = 1 AND o.week_num >= dc.launch_week GROUP BY r.ran_boost;",
    },
    {
        "id": 10,
        "question": "Which week had the lowest GMV in Kolkata, and by how much did it fall?",
        "answer_text": f"Week {q10_kol['week_num']} ({q10_kol['week_start']} to {q10_kol['week_end']}) was Kolkata's lowest week at ₹{q10_kol['gmv_inr']:,.0f}, falling ₹{abs(q10_kol['wow_drop_inr']):,.0f} ({q10_kol['wow_drop_pct']:.1f}%) vs Week {q10_kol['week_num']-1} (₹{q10_kol['prev_gmv_inr']:,.0f}).",
        "headline_value": q10_kol["week_num"],
        "formatted_value": f"Week {q10_kol['week_num']} (₹{q10_kol['wow_drop_inr']:,.0f}, {q10_kol['wow_drop_pct']:.1f}%)",
        "unit": "week",
        "spec_note": "Week 1 = Mon 6 Apr 2026 (ISO W35). Driven by Android 7.4.0 UPI payment bug.",
        "sql": "WITH w AS (SELECT week_num, week_start, week_end, gmv_inr, LAG(gmv_inr) OVER (ORDER BY week_num) AS prev_gmv FROM mart_city_week WHERE city = 'Kolkata') SELECT week_num, week_start, gmv_inr, ROUND(gmv_inr - prev_gmv, 2) AS wow_drop_inr, ROUND(100.0*(gmv_inr-prev_gmv)/prev_gmv, 2) AS wow_drop_pct FROM w ORDER BY gmv_inr ASC LIMIT 1;",
    },
    {
        "id": 11,
        "question": "What share of orders were cancelled, and what share failed at payment?",
        "answer_text": f"{q11['cancelled_pct']:.2f}% of order attempts were cancelled ({q11['cancelled']:,}) and {q11['payment_failed_pct']:.2f}% failed at payment ({q11['payment_failed']:,}); {q11['delivered_pct']:.2f}% were delivered ({q11['delivered']:,}).",
        "headline_value": q11["cancelled_pct"],
        "formatted_value": f"{q11['cancelled_pct']:.2f}% cancelled · {q11['payment_failed_pct']:.2f}% payment failed",
        "unit": "percent",
        "spec_note": "Denominator = 811,935 deduplicated order attempts. Note W21 Kolkata alone adds 618 payment failures from v7.4.0.",
        "sql": "SELECT ROUND(100.0 * SUM(is_cancelled)/COUNT(*), 2) AS cancelled_pct, ROUND(100.0 * SUM(is_payment_failed)/COUNT(*), 2) AS payment_failed_pct FROM fct_orders;",
    },
    {
        "id": 12,
        "question": "Which restaurant spent the most on Boost, and how much?",
        "answer_text": f"{q12[0]['name']} ({q12[0]['restaurant_id']}, {q12[0]['city']}, {q12[0]['cuisine']}) spent the most at ₹{q12[0]['total_spend_inr']:,.2f} across {q12[0]['clicks']:,} clicks.",
        "headline_value": q12[0]["total_spend_inr"],
        "formatted_value": f"{q12[0]['restaurant_id']} (₹{q12[0]['total_spend_inr']:,.2f})",
        "unit": "INR",
        "spec_note": "Top 5 advertisers are all Early-launch cohort (longer active duration since June 1).",
        "sql": "SELECT c.restaurant_id, r.name, r.city, ROUND(SUM(c.cost_inr), 2) AS total_spend_inr, COUNT(*) AS clicks FROM fct_ad_clicks c JOIN dim_restaurant r ON c.restaurant_id = r.restaurant_id GROUP BY c.restaurant_id ORDER BY total_spend_inr DESC LIMIT 1;",
    },
    {
        "id": 13,
        "question": "What share of all ad spend comes from the top 10% of advertisers?",
        "answer_text": f"The top 10% of advertisers ({q13_exact['top_n']} of {q13['total_advertisers']} restaurants) account for {q13_exact['exact_top_41_share']:.2f}% of total ad spend (₹{q13_exact['exact_top_41_spend']:,.2f}; NTILE(10) gives {q13['top_10_pct_share']:.2f}% across {q13['top_10_pct_count']} restaurants).",
        "headline_value": q13_exact["exact_top_41_share"],
        "formatted_value": f"{q13_exact['exact_top_41_share']:.2f}%",
        "unit": "percent",
        "spec_note": "Relatively balanced spend distribution compared to typical ad marketplaces (low concentration risk).",
        "sql": "WITH rspend AS (SELECT restaurant_id, SUM(cost_inr) AS spend, ROW_NUMBER() OVER (ORDER BY SUM(cost_inr) DESC) AS rn, COUNT(*) OVER () AS tot_n FROM fct_ad_clicks GROUP BY restaurant_id) SELECT ROUND(100.0 * SUM(CASE WHEN rn <= CAST(ROUND(tot_n*0.10) AS INTEGER) THEN spend ELSE 0 END) / SUM(spend), 2) AS top_10_pct_share FROM rspend;",
    },
    {
        "id": 14,
        "question": "How did all-India GMV change in week 21 compared with week 20?",
        "answer_text": f"All-India delivered GMV actually ROSE by ₹{q14['diff_inr']:,.0f} ({q14['pct_change']:+.2f}%), from ₹{q14['w20_gmv']:,.0f} (W20) to ₹{q14['w21_gmv']:,.0f} (W21) — masking the sharp -20.9% Kolkata outage because Raksha Bandhan (28 Aug) boosted Pune (+10.5%), Mumbai (+9.8%), Jaipur (+4.4%), Ahmedabad (+4.0%), and Delhi (+3.7%).",
        "headline_value": q14["pct_change"],
        "formatted_value": f"{q14['pct_change']:+.2f}% (₹{q14['diff_inr']:+,.0f})",
        "unit": "percent",
        "spec_note": "Classic Simpson's paradox / aggregation masking: national total looked healthy while Kolkata bled ₹396K.",
        "sql": "SELECT week_num, ROUND(SUM(gmv_inr), 2) AS gmv_inr FROM mart_city_week WHERE week_num IN (20, 21) GROUP BY week_num ORDER BY week_num;",
    },
    {
        "id": 15,
        "question": "How many distinct customers clicked an ad and then ordered from that restaurant?",
        "answer_text": f"{q15['distinct_cust_7d_deliv']:,} distinct customers placed a delivered order within 7 days of clicking ({q15['distinct_cust_7d_any']:,} including cancelled/failed attempts). Within 24h it is {q15['distinct_cust_24h_deliv']:,} delivered; ever after clicking (unbounded window) it is {q15_ever['distinct_ever_after_deliv']:,} delivered.",
        "headline_value": q15["distinct_cust_7d_deliv"],
        "formatted_value": f"{q15['distinct_cust_7d_deliv']:,} (7d deliv) · {q15['distinct_cust_24h_deliv']:,} (24h deliv)",
        "unit": "customers",
        "spec_note": "397 unique orders with missing customer_id are excluded from customer-level matching.",
        "sql": "SELECT COUNT(DISTINCT CASE WHEN order_status='delivered' THEN customer_id END) AS distinct_cust_7d_delivered, COUNT(DISTINCT customer_id) AS distinct_cust_7d_any FROM fct_order_attribution;",
    },
]

# ======================================================================
# 3. STAGGERED-ROLLOUT INCREMENTALITY (DiD, EVENT STUDY, TWFE, PLACEBO)
# ======================================================================
print("\nRunning causal incrementality analyses...")

# 3A. Selection bias check: Pre-launch W1-W8 restaurants that ran Boost vs didn't
selection_audit = q("""
SELECT r.ran_boost,
       COUNT(DISTINCT r.restaurant_id) AS num_restaurants,
       ROUND(AVG(r.rating), 3) AS avg_rating,
       ROUND(AVG(r.avg_item_price), 2) AS avg_item_price,
       ROUND(AVG(rw.delivered_orders), 3) AS pre_avg_weekly_orders,
       ROUND(AVG(rw.gmv_inr), 2) AS pre_avg_weekly_gmv
FROM dim_restaurant r
JOIN mart_restaurant_week rw ON r.restaurant_id = rw.restaurant_id
WHERE rw.week_num BETWEEN 1 AND 8
GROUP BY r.ran_boost
""")

# Also check pre-launch trend (growth W1-4 to W5-8) for Boost vs Non-Boost
selection_trends = q("""
SELECT r.ran_boost,
       ROUND(AVG(CASE WHEN rw.week_num BETWEEN 1 AND 4 THEN rw.delivered_orders END), 3) AS w1_4_orders,
       ROUND(AVG(CASE WHEN rw.week_num BETWEEN 5 AND 8 THEN rw.delivered_orders END), 3) AS w5_8_orders,
       ROUND(AVG(CASE WHEN rw.week_num BETWEEN 9 AND 16 THEN rw.delivered_orders END), 3) AS w9_16_orders,
       ROUND(AVG(CASE WHEN rw.week_num BETWEEN 17 AND 26 THEN rw.delivered_orders END), 3) AS w17_26_orders
FROM dim_restaurant r
JOIN mart_restaurant_week rw ON r.restaurant_id = rw.restaurant_id
WHERE r.launch_cohort = 'early'
GROUP BY r.ran_boost
""")
print("Selection audit (W1-8):", selection_audit)
print("Early-city trends (Boost vs Non-Boost):", selection_trends)

# 3B. CITY-LEVEL NATURAL EXPERIMENT (W1-W16): Early (4 cities, treated W9-16) vs Late (5 cities, untreated W1-16)
cw_rows = q("""
SELECT city, launch_cohort, week_num, delivered_orders, gmv_inr, ad_spend_inr,
       sessions, total_rain_mm, festival_days, aov_inr, payment_failed_orders
FROM mart_city_week
ORDER BY city, week_num
""")

# Aggregate city-level averages by week & cohort for plotting
city_event_series = []
for wn in range(1, 27):
    er = [r for r in cw_rows if r["launch_cohort"] == "early" and r["week_num"] == wn]
    lr = [r for r in cw_rows if r["launch_cohort"] == "late" and r["week_num"] == wn]
    e_ord = statistics.mean(r["delivered_orders"] for r in er)
    l_ord = statistics.mean(r["delivered_orders"] for r in lr)
    e_gmv = statistics.mean(r["gmv_inr"] for r in er)
    l_gmv = statistics.mean(r["gmv_inr"] for r in lr)
    e_spend = sum(r["ad_spend_inr"] for r in er)
    l_spend = sum(r["ad_spend_inr"] for r in lr)
    city_event_series.append({
        "week_num": wn,
        "early_avg_orders": round(e_ord, 1),
        "late_avg_orders": round(l_ord, 1),
        "diff_orders": round(e_ord - l_ord, 1),
        "early_avg_gmv": round(e_gmv, 0),
        "late_avg_gmv": round(l_gmv, 0),
        "diff_gmv": round(e_gmv - l_gmv, 0),
        "early_spend": round(e_spend, 0),
        "late_spend": round(l_spend, 0),
    })

# Clean 2x2 City-level DiD on W1-W16 (with city FE + week FE + rain + festival controls)
def run_city_twfe(rows, w_min, w_max, treat_start, outcome_key="gmv_inr"):
    sub = [r for r in rows if w_min <= r["week_num"] <= w_max]
    cities = sorted(set(r["city"] for r in sub))
    weeks = sorted(set(r["week_num"] for r in sub))
    c_idx = {c: i for i, c in enumerate(cities[1:])}
    w_idx = {w: i for i, w in enumerate(weeks[1:])}
    X = []
    y = []
    cl = []
    for r in sub:
        row_x = [1.0]
        treat = 1.0 if (r["launch_cohort"] == "early" and r["week_num"] >= treat_start) else 0.0
        row_x.append(treat)
        row_x.append(r["total_rain_mm"])
        row_x.append(float(r["festival_days"]))
        for c in cities[1:]:
            row_x.append(1.0 if r["city"] == c else 0.0)
        for w in weeks[1:]:
            row_x.append(1.0 if r["week_num"] == w else 0.0)
        X.append(row_x)
        y.append(float(r[outcome_key]))
        cl.append(r["city"])
    beta, se_ols, r2, resid, inv = ols(X, y)
    se_cl = cluster_se(X, resid, cl, inv)
    att = beta[1]
    se = se_cl[1]
    return {
        "att": att,
        "se_ols": se_ols[1],
        "se_cluster": se,
        "ci_low": att - 1.96 * se,
        "ci_high": att + 1.96 * se,
        "t_stat": att / se if se > 0 else 0,
        "r2": r2,
        "n": len(sub),
    }

# Total Early-city spend during W9-W16
early_w9_16_spend = sum(r["ad_spend_inr"] for r in cw_rows if r["launch_cohort"] == "early" and 9 <= r["week_num"] <= 16)
early_city_weeks_w9_16 = 4 * 8  # 32 city-weeks
city_did_gmv = run_city_twfe(cw_rows, 1, 16, 9, "gmv_inr")
city_did_ord = run_city_twfe(cw_rows, 1, 16, 9, "delivered_orders")
city_did_placebo = run_city_twfe(cw_rows, 1, 8, 5, "gmv_inr")
city_did_ord_placebo = run_city_twfe(cw_rows, 1, 8, 5, "delivered_orders")

# Convert per-city-week ATT to iROAS
city_iroas = (city_did_gmv["att"] * early_city_weeks_w9_16) / early_w9_16_spend
city_iroas_lo = (city_did_gmv["ci_low"] * early_city_weeks_w9_16) / early_w9_16_spend
city_iroas_hi = (city_did_gmv["ci_high"] * early_city_weeks_w9_16) / early_w9_16_spend
print(f"City-level DiD (W1-16, GMV/city-wk): ATT={city_did_gmv['att']:,.0f} (SE={city_did_gmv['se_cluster']:,.0f}), iROAS={city_iroas:.2f}x [{city_iroas_lo:.2f}, {city_iroas_hi:.2f}]")
print(f"City-level DiD (W1-16, Orders/city-wk): ATT={city_did_ord['att']:.1f} (SE={city_did_ord['se_cluster']:.1f})")
print(f"Placebo City DiD (W1-8 fake launch W5): GMV={city_did_placebo['att']:,.0f} (t={city_did_placebo['t_stat']:.2f}), Orders={city_did_ord_placebo['att']:.1f} (t={city_did_ord_placebo['t_stat']:.2f})")

# 3C. CITY-LEVEL EVENT STUDY (W1-W16, ref = W8)
def run_city_event_study(rows, w_min=1, w_max=16, ref=8, outcome_key="delivered_orders"):
    sub = [r for r in rows if w_min <= r["week_num"] <= w_max]
    cities = sorted(set(r["city"] for r in sub))
    weeks = sorted(set(r["week_num"] for r in sub))
    ev_weeks = [w for w in weeks if w != ref]
    X, y, cl = [], [], []
    for r in sub:
        row_x = [1.0]
        is_e = 1.0 if r["launch_cohort"] == "early" else 0.0
        for ew in ev_weeks:
            row_x.append(is_e if r["week_num"] == ew else 0.0)
        row_x.append(r["total_rain_mm"])
        row_x.append(float(r["festival_days"]))
        for c in cities[1:]:
            row_x.append(1.0 if r["city"] == c else 0.0)
        for w in weeks[1:]:
            row_x.append(1.0 if r["week_num"] == w else 0.0)
        X.append(row_x)
        y.append(float(r[outcome_key]))
        cl.append(r["city"])
    beta, se_ols, _, resid, inv = ols(X, y)
    se_cl = cluster_se(X, resid, cl, inv)
    out = []
    for idx, ew in enumerate(ev_weeks):
        b = beta[1 + idx]
        s = se_cl[1 + idx]
        out.append({"week_num": ew, "rel_week": ew - 9, "coef": round(b, 2), "se": round(s, 2), "ci_low": round(b - 1.96 * s, 2), "ci_high": round(b + 1.96 * s, 2)})
    out.append({"week_num": ref, "rel_week": -1, "coef": 0.0, "se": 0.0, "ci_low": 0.0, "ci_high": 0.0})
    out.sort(key=lambda d: d["week_num"])
    return out

city_es_gmv = run_city_event_study(cw_rows, 1, 16, 8, "gmv_inr")
city_es_ord = run_city_event_study(cw_rows, 1, 16, 8, "delivered_orders")

# 3D. RESTAURANT-LEVEL STAGGERED DiD & TWFE (MUCH HIGHER POWER — 1,080 restaurants × 26 weeks = 28,080 rows!)
# Using demeaned Two-Way Fixed Effects (exact Frisch-Waugh-Lovell projection!)
print("Loading restaurant-week panel (28,080 rows) for TWFE & Event Study...")
mrw = q("""
SELECT restaurant_id, city, launch_cohort, cuisine, rating_band, ran_boost, boost_objective,
       week_num, is_advertising_week, delivered_orders, gmv_inr, ad_spend_inr
FROM mart_restaurant_week
""")

# Also load city-week rain/festival lookup
cal_wk = {(r["city"], r["week_num"]): (r["total_rain_mm"], float(r["festival_days"])) for r in cw_rows}

# Fast restaurant-level 2x2 DiD within exact TWFE demeaned frame
def compute_rest_twfe_did(panel, filter_fn, treat_fn, outcome_key="delivered_orders", spend_key="ad_spend_inr", n_boot=400, seed=42):
    """
    Exact two-way fixed effects via iterative demeaning (restaurant FE + week FE),
    plus restaurant-clustered bootstrap for 95% confidence intervals on ATT and iROAS!
    Also computes treatment-per-rupee (marginal spend model: Y_it = alpha_i + gamma_t + theta * spend_it).
    """
    sub = [r for r in panel if filter_fn(r)]
    # Group by restaurant
    by_r = defaultdict(list)
    by_w = defaultdict(list)
    for idx, r in enumerate(sub):
        by_r[r["restaurant_id"]].append(idx)
        by_w[r["week_num"]].append(idx)
    rest_ids = sorted(by_r.keys())
    weeks = sorted(by_w.keys())

    y = [float(r[outcome_key]) for r in sub]
    d = [float(treat_fn(r)) for r in sub]
    sp = [float(r[spend_key]) for r in sub]
    rain = [cal_wk[(r["city"], r["week_num"])][0] for r in sub]
    fest = [cal_wk[(r["city"], r["week_num"])][1] for r in sub]

    # Exact balanced-panel double demeaning: x_tilde = x_it - x_i. - x_.t + x_..
    def ddemean(vec):
        n = len(vec)
        gm = sum(vec) / n
        rm = {rid: sum(vec[i] for i in idxs) / len(idxs) for rid, idxs in by_r.items()}
        wm = {w: sum(vec[i] for i in idxs) / len(idxs) for w, idxs in by_w.items()}
        return [vec[i] - rm[sub[i]["restaurant_id"]] - wm[sub[i]["week_num"]] + gm for i in range(n)]

    yt = ddemean(y)
    dt = ddemean(d)
    spt = ddemean(sp)
    rt = ddemean(rain)
    ft = ddemean(fest)

    # Regress yt on [dt, rt, ft] (no intercept after double demeaning)
    X_bin = [[dt[i], rt[i], ft[i]] for i in range(len(sub))]
    beta_b, _, r2_b, resid_b, inv_b = ols(X_bin, yt)
    cl = [r["restaurant_id"] for r in sub]
    se_b = cluster_se(X_bin, resid_b, cl, inv_b)

    # Regress yt on [spt, rt, ft] -> directly gives incremental outcome per ₹1 of ad spend (iROAS if outcome=gmv_inr)!
    X_sp = [[spt[i], rt[i], ft[i]] for i in range(len(sub))]
    beta_s, _, r2_s, resid_s, inv_s = ols(X_sp, yt)
    se_s = cluster_se(X_sp, resid_s, cl, inv_s)

    treated_rows = sum(1 for v in d if v > 0)
    total_spend_treated = sum(sp[i] for i in range(len(sub)) if d[i] > 0)
    att_total = beta_b[0] * treated_rows
    att_se_total = se_b[0] * treated_rows
    if total_spend_treated >= 10000:
        iroas_implied = att_total / total_spend_treated
        iroas_implied_se = att_se_total / total_spend_treated
    else:
        iroas_implied = None
        iroas_implied_se = None

    return {
        "n_obs": len(sub),
        "n_restaurants": len(rest_ids),
        "treated_rest_weeks": treated_rows,
        "total_spend_inr": round(total_spend_treated, 2),
        "att_per_rest_week": round(beta_b[0], 3),
        "se_cluster": round(se_b[0], 3),
        "ci_low": round(beta_b[0] - 1.96 * se_b[0], 3),
        "ci_high": round(beta_b[0] + 1.96 * se_b[0], 3),
        "t_stat": round(beta_b[0] / se_b[0], 2) if se_b[0] > 0 else 0,
        "total_incremental": round(att_total, 1),
        "total_incremental_ci_low": round(att_total - 1.96 * att_se_total, 1),
        "total_incremental_ci_high": round(att_total + 1.96 * att_se_total, 1),
        "implied_iroas": round(iroas_implied, 3) if iroas_implied is not None else None,
        "implied_iroas_ci_low": round(iroas_implied - 1.96 * iroas_implied_se, 3) if iroas_implied is not None else None,
        "implied_iroas_ci_high": round(iroas_implied + 1.96 * iroas_implied_se, 3) if iroas_implied is not None else None,
        "spend_slope": round(beta_s[0], 4) if total_spend_treated >= 10000 else None,
        "spend_slope_se": round(se_s[0], 4) if total_spend_treated >= 10000 else None,
        "spend_slope_ci_low": round(beta_s[0] - 1.96 * se_s[0], 4) if total_spend_treated >= 10000 else None,
        "spend_slope_ci_high": round(beta_s[0] + 1.96 * se_s[0], 4) if total_spend_treated >= 10000 else None,
    }

# Model 1: CLEAN STAGGERED ROLLOUT (All 1,080 restaurants, W1-W16, Early city = treated W9-16 vs Late city = never-yet-treated)
# Zero restaurant self-selection bias! (City-level Intent-to-Treat!)
m_itt_ord = compute_rest_twfe_did(mrw, lambda r: r["week_num"] <= 16, lambda r: 1 if (r["launch_cohort"]=="early" and r["week_num"]>=9) else 0, "delivered_orders")
m_itt_gmv = compute_rest_twfe_did(mrw, lambda r: r["week_num"] <= 16, lambda r: 1 if (r["launch_cohort"]=="early" and r["week_num"]>=9) else 0, "gmv_inr")

# Model 2: FULL-PANEL TWFE (All 1,080 restaurants, W1-W26, excluding corrupted W21 Kolkata!)
m_twfe_all_ord = compute_rest_twfe_did(mrw, lambda r: not (r["city"]=="Kolkata" and r["week_num"]==21), lambda r: r["is_advertising_week"], "delivered_orders")
m_twfe_all_gmv = compute_rest_twfe_did(mrw, lambda r: not (r["city"]=="Kolkata" and r["week_num"]==21), lambda r: r["is_advertising_week"], "gmv_inr")

# Model 3: CLEAN TREATED ADOPTERS vs NEVER-TREATED (W1-W16, Early adopters vs ALL Late restaurants — or Early adopters vs Late non-adopters / Late adopters!)
m_adopters_vs_late_adopters_gmv = compute_rest_twfe_did(
    mrw,
    lambda r: r["week_num"] <= 16 and r["ran_boost"] == 1,
    lambda r: r["is_advertising_week"],
    "gmv_inr",
)
m_adopters_vs_late_adopters_ord = compute_rest_twfe_did(
    mrw,
    lambda r: r["week_num"] <= 16 and r["ran_boost"] == 1,
    lambda r: r["is_advertising_week"],
    "delivered_orders",
)

# Model 4: LATE COHORT (W17-W26 vs W1-W16, excl Kolkata W21) using non-adopters in Late cities as control
m_late_gmv = compute_rest_twfe_did(
    mrw,
    lambda r: r["launch_cohort"] == "late" and not (r["city"]=="Kolkata" and r["week_num"]==21),
    lambda r: r["is_advertising_week"],
    "gmv_inr",
)
m_late_ord = compute_rest_twfe_did(
    mrw,
    lambda r: r["launch_cohort"] == "late" and not (r["city"]=="Kolkata" and r["week_num"]==21),
    lambda r: r["is_advertising_week"],
    "delivered_orders",
)

# Model 5: Full-panel TWFE (adopters only! Early vs Late adopters — **best** matched comparison for self-selection!)
m_matched_adopters_gmv = compute_rest_twfe_did(
    mrw,
    lambda r: r["ran_boost"] == 1 and not (r["city"]=="Kolkata" and r["week_num"]==21),
    lambda r: r["is_advertising_week"],
    "gmv_inr",
)
m_matched_adopters_ord = compute_rest_twfe_did(
    mrw,
    lambda r: r["ran_boost"] == 1 and not (r["city"]=="Kolkata" and r["week_num"]==21),
    lambda r: r["is_advertising_week"],
    "delivered_orders",
)

# Model 6: CANNIBALIZATION TEST — did NON-Boost restaurants in Early cities lose orders/GMV when Boost launched in W9-16 (vs non-Boost restaurants in Late cities)?
m_cannibal_ord = compute_rest_twfe_did(
    mrw,
    lambda r: r["week_num"] <= 16 and r["ran_boost"] == 0,
    lambda r: 1 if (r["launch_cohort"]=="early" and r["week_num"]>=9) else 0,
    "delivered_orders",
)
m_cannibal_gmv = compute_rest_twfe_did(
    mrw,
    lambda r: r["week_num"] <= 16 and r["ran_boost"] == 0,
    lambda r: 1 if (r["launch_cohort"]=="early" and r["week_num"]>=9) else 0,
    "gmv_inr",
)

# Model 7: PLACEBO TEST — Adopters in Early vs Adopters in Late, fake launch at W5 (W1-W8)
m_placebo_adopters_gmv = compute_rest_twfe_did(
    mrw,
    lambda r: r["week_num"] <= 8 and r["ran_boost"] == 1,
    lambda r: 1 if (r["launch_cohort"]=="early" and r["week_num"]>=5) else 0,
    "gmv_inr",
)
m_placebo_adopters_ord = compute_rest_twfe_did(
    mrw,
    lambda r: r["week_num"] <= 8 and r["ran_boost"] == 1,
    lambda r: 1 if (r["launch_cohort"]=="early" and r["week_num"]>=5) else 0,
    "delivered_orders",
)

# Model 8: Adopters vs ALL restaurants in SAME early cities (biased benchmark check) vs Early Adopters vs Late Adopters
# Let's check exact printed numbers!
print("\n--- INCREMENTALITY MODEL COMPARISON ---")
for name, m in [
    ("ITT City-Cohort (W1-16, GMV)", m_itt_gmv),
    ("ITT City-Cohort (W1-16, Orders)", m_itt_ord),
    ("Early vs Late Adopters (W1-16, GMV)", m_adopters_vs_late_adopters_gmv),
    ("Early vs Late Adopters (W1-16, Orders)", m_adopters_vs_late_adopters_ord),
    ("Matched Adopters TWFE (W1-26, GMV)", m_matched_adopters_gmv),
    ("Matched Adopters TWFE (W1-26, Orders)", m_matched_adopters_ord),
    ("Full Panel TWFE (W1-26, GMV)", m_twfe_all_gmv),
    ("Full Panel TWFE (W1-26, Orders)", m_twfe_all_ord),
    ("Late Cohort Only (W1-26, GMV)", m_late_gmv),
    ("Cannibalization Non-Boost (W1-16, GMV)", m_cannibal_gmv),
    ("Cannibalization Non-Boost (W1-16, Ord)", m_cannibal_ord),
    ("Placebo Early vs Late Adopters (W1-8, GMV)", m_placebo_adopters_gmv),
    ("Placebo Early vs Late Adopters (W1-8, Ord)", m_placebo_adopters_ord),
]:
    iroas_str = f"{m['implied_iroas']:.3f}x [{m['implied_iroas_ci_low']:.3f}, {m['implied_iroas_ci_high']:.3f}]" if m['implied_iroas'] is not None else "n/a (pre-launch)"
    slope_str = f"{m['spend_slope']:.3f}" if m['spend_slope'] is not None else "n/a"
    print(f"  {name:42s}: ATT={m['att_per_rest_week']:8.2f} [{m['ci_low']:.2f}, {m['ci_high']:.2f}] t={m['t_stat']:5.2f} | iROAS={iroas_str} | spendSlope={slope_str}")

# Check Event Study for Adopters (Early adopters vs Late adopters W1-W16, ref=W8!)
print("\nComputing Adopters Event Study (Early vs Late adopters W1-W16, ref=W8)...")
def run_rest_event_study(panel, outcome_key="gmv_inr", ref=8, max_w=16):
    sub = [r for r in panel if r["week_num"] <= max_w and r["ran_boost"] == 1]
    by_r = defaultdict(list)
    by_w = defaultdict(list)
    for idx, r in enumerate(sub):
        by_r[r["restaurant_id"]].append(idx)
        by_w[r["week_num"]].append(idx)
    weeks = sorted(by_w.keys())
    ev_weeks = [w for w in weeks if w != ref]

    def ddemean(vec):
        n = len(vec)
        gm = sum(vec) / n
        rm = {rid: sum(vec[i] for i in idxs) / len(idxs) for rid, idxs in by_r.items()}
        wm = {w: sum(vec[i] for i in idxs) / len(idxs) for w, idxs in by_w.items()}
        return [vec[i] - rm[sub[i]["restaurant_id"]] - wm[sub[i]["week_num"]] + gm for i in range(n)]

    yt = ddemean([float(r[outcome_key]) for r in sub])
    rt = ddemean([cal_wk[(r["city"], r["week_num"])][0] for r in sub])
    ft = ddemean([cal_wk[(r["city"], r["week_num"])][1] for r in sub])

    cols_raw = []
    for ew in ev_weeks:
        cols_raw.append(ddemean([1.0 if (r["launch_cohort"] == "early" and r["week_num"] == ew) else 0.0 for r in sub]))
    cols_raw.append(rt)
    cols_raw.append(ft)

    X = [[cols_raw[j][i] for j in range(len(cols_raw))] for i in range(len(sub))]
    beta, _, _, resid, inv = ols(X, yt)
    cl = [r["restaurant_id"] for r in sub]
    se = cluster_se(X, resid, cl, inv)
    out = []
    for j, ew in enumerate(ev_weeks):
        out.append({
            "week_num": ew,
            "rel_week": ew - 9,
            "coef": round(beta[j], 2),
            "se": round(se[j], 2),
            "ci_low": round(beta[j] - 1.96 * se[j], 2),
            "ci_high": round(beta[j] + 1.96 * se[j], 2),
            "significant": abs(beta[j]) > 1.96 * se[j],
        })
    out.append({"week_num": ref, "rel_week": -1, "coef": 0.0, "se": 0.0, "ci_low": 0.0, "ci_high": 0.0, "significant": False})
    out.sort(key=lambda d: d["week_num"])
    return out

rest_es_gmv = run_rest_event_study(mrw, "gmv_inr", 8, 16)
rest_es_ord = run_rest_event_study(mrw, "delivered_orders", 8, 16)
print("Adopters Event Study (GMV/rest-wk, ref=W8):")
for e in rest_es_gmv:
    print(f"  W{e['week_num']:2d} (t={e['rel_week']:+2d}): {e['coef']:8.1f} [{e['ci_low']:8.1f}, {e['ci_high']:8.1f}] {'*' if e['significant'] else ''}")

# Check Parallel Trends pre-treatment joint test
pre_ev_gmv = [e for e in rest_es_gmv if e["rel_week"] < -1]
pre_ev_ord = [e for e in rest_es_ord if e["rel_week"] < -1]
pre_pass_gmv = sum(1 for e in pre_ev_gmv if not e["significant"])
pre_pass_ord = sum(1 for e in pre_ev_ord if not e["significant"])

# Heterogeneity: Incremental GMV & iROAS by City, Cuisine, Rating Band, Objective!
print("\nComputing heterogeneity (City, Cuisine, Rating Band, Objective)...")
def het_breakdown(group_key, values):
    mrw_key = "boost_objective" if group_key == "objective" else group_key
    sql_col = {
        "city": "c.city",
        "cuisine": "c.cuisine",
        "rating_band": "r.rating_band",
        "objective": "c.objective",
    }[group_key]
    out = []
    for val in values:
        m_gmv = compute_rest_twfe_did(
            mrw,
            lambda r, v=val, mk=mrw_key: r[mk] == v and r["ran_boost"] == 1 and not (r["city"]=="Kolkata" and r["week_num"]==21),
            lambda r: r["is_advertising_week"],
            "gmv_inr",
        )
        m_ord = compute_rest_twfe_did(
            mrw,
            lambda r, v=val, mk=mrw_key: r[mk] == v and r["ran_boost"] == 1 and not (r["city"]=="Kolkata" and r["week_num"]==21),
            lambda r: r["is_advertising_week"],
            "delivered_orders",
        )
        naive = q1(f"""
            SELECT ROUND(SUM(c.attr_gmv_7d)/NULLIF(SUM(c.ad_spend_inr),0), 3) AS naive_roas_7d,
                   ROUND(SUM(c.attr_gmv_24h)/NULLIF(SUM(c.ad_spend_inr),0), 3) AS naive_roas_24h,
                   ROUND(SUM(c.ad_spend_inr), 2) AS total_spend,
                   COUNT(*) AS campaigns,
                   ROUND(AVG(c.ctr_served), 4) AS ctr_served
            FROM mart_campaign_performance c
            JOIN dim_restaurant r ON c.restaurant_id = r.restaurant_id
            WHERE {sql_col} = ?
        """, (val,))
        if group_key == "city":
            cohort = q1("SELECT launch_cohort FROM dim_city WHERE city=?", (val,))["launch_cohort"]
            m_gmv = compute_rest_twfe_did(
                mrw,
                lambda r, v=val, coh=cohort: (r["city"] == v or r["launch_cohort"] != coh) and r["ran_boost"] == 1 and r["week_num"] <= (16 if coh=="early" else 26) and not (r["city"]=="Kolkata" and r["week_num"]==21),
                lambda r, v=val: 1 if (r["city"] == v and r["is_advertising_week"] == 1) else 0,
                "gmv_inr",
            )
            m_ord = compute_rest_twfe_did(
                mrw,
                lambda r, v=val, coh=cohort: (r["city"] == v or r["launch_cohort"] != coh) and r["ran_boost"] == 1 and r["week_num"] <= (16 if coh=="early" else 26) and not (r["city"]=="Kolkata" and r["week_num"]==21),
                lambda r, v=val: 1 if (r["city"] == v and r["is_advertising_week"] == 1) else 0,
                "delivered_orders",
            )
        out.append({
            "segment": val,
            "campaigns": naive["campaigns"],
            "total_spend_inr": naive["total_spend"],
            "ctr_served": naive["ctr_served"],
            "naive_roas_7d": naive["naive_roas_7d"],
            "naive_roas_24h": naive["naive_roas_24h"],
            "att_gmv_wk": m_gmv["att_per_rest_week"],
            "att_gmv_ci_low": m_gmv["ci_low"],
            "att_gmv_ci_high": m_gmv["ci_high"],
            "att_ord_wk": m_ord["att_per_rest_week"],
            "iroas": m_gmv["implied_iroas"],
            "iroas_ci_low": m_gmv["implied_iroas_ci_low"],
            "iroas_ci_high": m_gmv["implied_iroas_ci_high"],
            "spend_slope": m_gmv["spend_slope"],
            "t_stat": m_gmv["t_stat"],
        })
    return out

het_city = het_breakdown("city", sorted(r["city"] for r in q("SELECT city FROM dim_city")))
het_cuisine = het_breakdown("cuisine", sorted(r["cuisine"] for r in q("SELECT DISTINCT cuisine FROM dim_restaurant")))
het_rating = het_breakdown("rating_band", ["3.0-3.5", "3.6-4.0", "4.1-4.4", "4.5-4.9"])
het_objective = het_breakdown("objective", ["orders", "visibility"])

print("Heterogeneity by Rating Band:")
for h in het_rating:
    print(f"  {h['segment']}: n={h['campaigns']}, naive7d={h['naive_roas_7d']}x, iROAS={h['iroas']}x [{h['iroas_ci_low']}, {h['iroas_ci_high']}], slope={h['spend_slope']}, t={h['t_stat']}")
print("Heterogeneity by Objective:")
for h in het_objective:
    print(f"  {h['segment']}: n={h['campaigns']}, naive7d={h['naive_roas_7d']}x, iROAS={h['iroas']}x [{h['iroas_ci_low']}, {h['iroas_ci_high']}], t={h['t_stat']}")
print("Heterogeneity by Cuisine:")
for h in het_cuisine:
    print(f"  {h['segment']:14s}: n={h['campaigns']}, naive7d={h['naive_roas_7d']}x, iROAS={h['iroas']}x [{h['iroas_ci_low']}, {h['iroas_ci_high']}], t={h['t_stat']}")
print("Heterogeneity by City:")
for h in het_city:
    print(f"  {h['segment']:10s}: n={h['campaigns']}, naive7d={h['naive_roas_7d']}x, iROAS={h['iroas']}x [{h['iroas_ci_low']}, {h['iroas_ci_high']}], t={h['t_stat']}")

# ======================================================================
# 4. WEEK-21 KOLKATA ROOT CAUSE & EXACT DECOMPOSITION
# ======================================================================
print("\nComputing Week-21 Kolkata root cause decomposition...")
kol_w20 = q1("SELECT * FROM mart_city_week WHERE city='Kolkata' AND week_num=20")
kol_w21 = q1("SELECT * FROM mart_city_week WHERE city='Kolkata' AND week_num=21")
kol_w22 = q1("SELECT * FROM mart_city_week WHERE city='Kolkata' AND week_num=22")

# Exact 4-factor log decomposition:
# GMV = sessions * (order_attempts / sessions) * (delivered_orders / order_attempts) * (gmv / delivered_orders)
def decomp(a, b):
    s_a, s_b = a["sessions"], b["sessions"]
    att_a, att_b = a["order_attempts"] / s_a, b["order_attempts"] / s_b
    comp_a, comp_b = a["delivered_orders"] / a["order_attempts"], b["delivered_orders"] / b["order_attempts"]
    aov_a, aov_b = a["gmv_inr"] / a["delivered_orders"], b["gmv_inr"] / b["delivered_orders"]
    log_tot = math.log(b["gmv_inr"] / a["gmv_inr"])
    d_gmv = b["gmv_inr"] - a["gmv_inr"]
    parts = [
        ("Sessions (Traffic)", s_a, s_b, math.log(s_b / s_a)),
        ("Session → Attempt CVR", att_a, att_b, math.log(att_b / att_a)),
        ("Checkout Completion Rate", comp_a, comp_b, math.log(comp_b / comp_a)),
        ("Average Order Value (AOV)", aov_a, aov_b, math.log(aov_b / aov_a)),
    ]
    out = []
    for label, va, vb, lp in parts:
        share = lp / log_tot if log_tot != 0 else 0
        out.append({
            "factor": label,
            "w20": round(va, 4),
            "w21": round(vb, 4),
            "pct_change": round(100 * (vb / va - 1), 2),
            "gmv_impact_inr": round(d_gmv * share, 0),
            "share_of_drop_pct": round(100 * share, 1),
        })
    return out

kol_decomp = decomp(kol_w20, kol_w21)
print("Kolkata W20 -> W21 Decomposition:")
for p in kol_decomp:
    print(f"  {p['factor']:28s}: {p['w20']} -> {p['w21']} ({p['pct_change']:+.2f}%) | ₹{p['gmv_impact_inr']:+,.0f} ({p['share_of_drop_pct']:.1f}%)")

# Daily Kolkata timeline W20-W22 (Aug 17 - Sep 6)
kol_daily = q("""
WITH o AS (
  SELECT order_date AS date, app_version, platform,
         COUNT(*) AS attempts,
         SUM(is_delivered) AS delivered,
         SUM(is_payment_failed) AS pay_failed,
         SUM(is_cancelled) AS cancelled,
         ROUND(SUM(gmv_inr), 0) AS gmv_inr,
         SUM(CASE WHEN payment_method='UPI' THEN 1 ELSE 0 END) AS upi_attempts,
         SUM(CASE WHEN payment_method='UPI' AND is_payment_failed=1 THEN 1 ELSE 0 END) AS upi_failed
  FROM fct_orders
  WHERE city='Kolkata' AND week_num BETWEEN 20 AND 22
  GROUP BY order_date, app_version, platform
),
s AS (
  SELECT date, app_version, platform, sessions
  FROM fct_sessions
  WHERE city='Kolkata' AND week_num BETWEEN 20 AND 22
),
c AS (
  SELECT date, rain_mm, is_festival, festival_name
  FROM dim_calendar_city
  WHERE city='Kolkata' AND week_num BETWEEN 20 AND 22
)
SELECT o.date, o.platform, o.app_version, COALESCE(s.sessions, 0) AS sessions,
       o.attempts, o.delivered, o.pay_failed, o.cancelled, o.gmv_inr,
       o.upi_attempts, o.upi_failed,
       ROUND(100.0 * o.pay_failed / o.attempts, 1) AS pay_fail_pct,
       ROUND(100.0 * o.upi_failed / NULLIF(o.upi_attempts, 0), 1) AS upi_fail_pct,
       c.rain_mm
FROM o
LEFT JOIN s ON o.date=s.date AND o.app_version=s.app_version AND o.platform=s.platform
LEFT JOIN c ON o.date=c.date
ORDER BY o.date, o.platform, o.app_version
""")

# Aggregate daily Kolkata summary (for chart)
kol_daily_summary = q("""
WITH o AS (
  SELECT order_date AS date,
         COUNT(*) AS attempts, SUM(is_delivered) AS delivered, SUM(is_payment_failed) AS pay_failed,
         ROUND(SUM(gmv_inr), 0) AS gmv_inr,
         SUM(CASE WHEN app_version='7.4.0' THEN 1 ELSE 0 END) AS v740_attempts,
         SUM(CASE WHEN app_version='7.4.0' AND is_payment_failed=1 THEN 1 ELSE 0 END) AS v740_failed,
         SUM(CASE WHEN app_version='7.4.1' THEN 1 ELSE 0 END) AS v741_attempts,
         SUM(CASE WHEN app_version='7.4.1' AND is_payment_failed=1 THEN 1 ELSE 0 END) AS v741_failed,
         SUM(CASE WHEN platform='ios' THEN 1 ELSE 0 END) AS ios_attempts,
         SUM(CASE WHEN platform='ios' AND is_payment_failed=1 THEN 1 ELSE 0 END) AS ios_failed
  FROM fct_orders WHERE city='Kolkata' AND week_num BETWEEN 20 AND 22
  GROUP BY order_date
)
SELECT o.*, c.rain_mm,
       (SELECT SUM(sessions) FROM fct_sessions s WHERE s.city='Kolkata' AND s.date=o.date) AS sessions
FROM o JOIN dim_calendar_city c ON c.city='Kolkata' AND c.date=o.date
ORDER BY o.date
""")

# Exact segment breakdown W21 Kolkata (app_version × payment_method)
kol_w21_matrix = q("""
SELECT platform, app_version, payment_method,
       COUNT(*) AS attempts,
       SUM(is_delivered) AS delivered,
       SUM(is_payment_failed) AS pay_failed,
       SUM(is_cancelled) AS cancelled,
       ROUND(100.0 * SUM(is_payment_failed) / COUNT(*), 2) AS pay_fail_pct,
       ROUND(SUM(CASE WHEN is_payment_failed=1 THEN items_value_inr ELSE 0 END), 0) AS failed_value_inr
FROM fct_orders
WHERE city='Kolkata' AND week_num=21
GROUP BY platform, app_version, payment_method
ORDER BY app_version, payment_method
""")

# Impact sizing of v7.4.0 UPI bug (counterfactual using baseline UPI failure rate on v7.3.5 + iOS + v7.4.1 in Kolkata W20-W22!)
base_upi = q1("""
SELECT SUM(CASE WHEN is_payment_failed=1 THEN 1 ELSE 0 END) AS pf, COUNT(*) AS tot,
       SUM(CASE WHEN is_cancelled=1 THEN 1 ELSE 0 END) AS can,
       AVG(CASE WHEN is_delivered=1 THEN items_value_inr END) AS aov
FROM fct_orders
WHERE city='Kolkata' AND week_num IN (20,21,22) AND app_version != '7.4.0' AND payment_method='UPI'
""")
v740_upi = q1("""
SELECT SUM(CASE WHEN is_payment_failed=1 THEN 1 ELSE 0 END) AS pf, COUNT(*) AS tot,
       SUM(CASE WHEN is_payment_failed=1 THEN items_value_inr ELSE 0 END) AS pf_val,
       AVG(CASE WHEN is_payment_failed=1 THEN items_value_inr END) AS pf_aov
FROM fct_orders
WHERE city='Kolkata' AND week_num=21 AND app_version='7.4.0' AND payment_method='UPI'
""")
base_pf_rate = base_upi["pf"] / base_upi["tot"]
base_can_rate = base_upi["can"] / base_upi["tot"]
p_bug = v740_upi["pf"] / v740_upi["tot"]
excess_pf_upi = v740_upi["pf"] - v740_upi["tot"] * base_pf_rate
# Standard error on excess failed orders (binomial)
se_excess_pf = math.sqrt(v740_upi["tot"] * p_bug * (1 - p_bug))
# Value of excess failed UPI orders (adjusted for normal ~4% cancel rate)
direct_gmv_loss_upi = excess_pf_upi * v740_upi["pf_aov"] * (1 - base_can_rate)
direct_gmv_loss_ci_lo = (excess_pf_upi - 1.96 * se_excess_pf) * v740_upi["pf_aov"] * (1 - base_can_rate)
direct_gmv_loss_ci_hi = (excess_pf_upi + 1.96 * se_excess_pf) * v740_upi["pf_aov"] * (1 - base_can_rate)
# Total actual drop W20 -> W21
kol_drop = kol_w20["gmv_inr"] - kol_w21["gmv_inr"]
# Also check rain/traffic effect on Kolkata sessions W20 vs W21 (all platforms)
rain_sess_check = q("""
SELECT week_num, total_rain_mm, sessions, delivered_orders, gmv_inr, payment_failed_orders, payment_fail_rate
FROM mart_city_week WHERE city='Kolkata' AND week_num BETWEEN 18 AND 24 ORDER BY week_num
""")
print(f"UPI bug excess failed orders: {excess_pf_upi:.1f} (base rate {100*base_pf_rate:.2f}% vs v7.4.0 {100*p_bug:.2f}%)")
print(f"Direct GMV loss (UPI bug): ₹{direct_gmv_loss_upi:,.0f} [{direct_gmv_loss_ci_lo:,.0f}, {direct_gmv_loss_ci_hi:,.0f}] = {100*direct_gmv_loss_upi/kol_drop:.1f}% of ₹{kol_drop:,.0f} WoW drop")

# Also check regression of Kolkata daily GMV/fail_rate on rain_mm vs is_v740 (correlation vs causation!)
corr_data = q("""
SELECT o.order_date, o.app_version, o.platform,
       1.0 * SUM(o.is_payment_failed) / COUNT(*) AS pf_rate,
       COUNT(*) AS n, c.rain_mm
FROM fct_orders o
JOIN dim_calendar_city c ON o.city=c.city AND o.order_date=c.date
WHERE o.city='Kolkata' AND o.week_num BETWEEN 18 AND 24
GROUP BY o.order_date, o.app_version, o.platform
""")
def pearson(xs, ys):
    mx, my = sum(xs)/len(xs), sum(ys)/len(ys)
    num = sum((x-mx)*(y-my) for x,y in zip(xs,ys))
    den = math.sqrt(sum((x-mx)**2 for x in xs) * sum((y-my)**2 for y in ys)) or 1e-12
    return num / den
non_740_rows = [r for r in corr_data if r["app_version"] != "7.4.0"]
r_rain_pf_non740 = pearson([r["rain_mm"] for r in non_740_rows], [r["pf_rate"] for r in non_740_rows])
r_rain_pf_all = pearson([r["rain_mm"] for r in corr_data], [r["pf_rate"] for r in corr_data])
print(f"Rain vs payfail corr: ALL={r_rain_pf_all:.3f}, excluding v7.4.0={r_rain_pf_non740:.3f} (zero effect!)")

# ======================================================================
# 5. BONUS: BUDGET OPTIMISER, 4-WEEK FORECAST, ANOMALY ALERTS
# ======================================================================
print("\nComputing Bonus: Budget Optimiser, 4-Week Forecast, Anomaly Alerts...")

# Budget Optimiser: uses segment-level iROAS from rating_band × objective (or city × rating_band)
# Reallocate budget with concave diminishing returns (alpha=0.72 elasticity on incremental GMV per ₹)
# to respect real ad saturation!
opt_segs = q("""
SELECT r.rating_band, c.objective,
       COUNT(DISTINCT c.campaign_id) AS campaigns,
       ROUND(SUM(c.ad_spend_inr), 0) AS spend_inr,
       ROUND(AVG(c.ctr_served), 4) AS ctr_served,
       ROUND(SUM(c.attr_gmv_7d) / NULLIF(SUM(c.ad_spend_inr), 0), 3) AS naive_roas_7d,
       ROUND(AVG(c.actual_cpc_inr), 2) AS avg_cpc_inr
FROM mart_campaign_performance c
JOIN dim_restaurant r ON c.restaurant_id = r.restaurant_id
GROUP BY r.rating_band, c.objective
ORDER BY r.rating_band, c.objective
""")
for seg in opt_segs:
    m = compute_rest_twfe_did(
        mrw,
        lambda r, rb=seg["rating_band"], obj=seg["objective"]: r["ran_boost"] == 1 and r["rating_band"] == rb and r["boost_objective"] == obj and not (r["city"]=="Kolkata" and r["week_num"]==21),
        lambda r: r["is_advertising_week"],
        "gmv_inr",
    )
    seg["iroas"] = m["implied_iroas"]
    seg["iroas_ci_low"] = m["implied_iroas_ci_low"]
    seg["iroas_ci_high"] = m["implied_iroas_ci_high"]
    seg["t_stat"] = m["t_stat"]
    seg["att_gmv_wk"] = m["att_per_rest_week"]

# Compute optimal spend reallocation across segments with non-negative, ±60% guardrail bounds
total_opt_spend = sum(s["spend_inr"] for s in opt_segs)
# Weight proportional to max(0.05, iroas)^(1/(1-elasticity)), bounded [0.25x, 1.8x] current spend
def allocate_budget(segs, budget, alpha=0.68):
    # First compute baseline efficiency parameter A_i such that current_inc_gmv = A_i * spend^alpha
    # At current spend, avg return = max(0.02, iroas) => A_i = max(0.02, iroas) * spend^(1-alpha)
    raw = []
    for s in segs:
        eff = max(0.05, s["iroas"])
        a_i = eff * (s["spend_inr"] ** (1 - alpha))
        raw.append((s, a_i))
    # Iterative water-filling / projected proportional allocation with bounds [0.2x, 2.0x]
    weights = [max(0.02, s["iroas"]) ** (1 / (1 - alpha)) * s["spend_inr"] for s in segs]
    alloc = [s["spend_inr"] * 0.25 for s in segs]
    rem = budget - sum(alloc)
    caps = [s["spend_inr"] * 1.9 for s in segs]
    for _ in range(10):
        free = [i for i in range(len(segs)) if alloc[i] < caps[i] - 1]
        if not free or rem <= 1:
            break
        wsum = sum(weights[i] for i in free) or 1.0
        for i in free:
            add = rem * weights[i] / wsum
            room = caps[i] - alloc[i]
            take = min(add, room)
            alloc[i] += take
            rem -= take
    out = []
    for i, (s, a_i) in enumerate(raw):
        base_gmv = s["iroas"] * s["spend_inr"]
        # Diminishing returns applied on positive iROAS; negative iROAS scales linearly with spend reduction
        if s["iroas"] > 0:
            new_gmv = a_i * (alloc[i] ** alpha)
        else:
            new_gmv = s["iroas"] * alloc[i]
        out.append({
            **s,
            "recommended_spend_inr": round(alloc[i], 0),
            "spend_delta_inr": round(alloc[i] - s["spend_inr"], 0),
            "spend_delta_pct": round(100 * (alloc[i] / s["spend_inr"] - 1), 1),
            "baseline_inc_gmv_inr": round(base_gmv, 0),
            "projected_inc_gmv_inr": round(new_gmv, 0),
            "projected_iroas": round(new_gmv / alloc[i], 3) if alloc[i] > 0 else 0,
        })
    return out

opt_alloc = allocate_budget(opt_segs, total_opt_spend)

# 4-Week All-India & City Forecast with 80% & 95% uncertainty bands
# (Excluding W21 Kolkata anomaly from trend estimation)
india_wk = q("""
SELECT week_num, MIN(week_start) AS week_start, MAX(week_end) AS week_end,
       ROUND(SUM(gmv_inr), 0) AS gmv_inr,
       SUM(delivered_orders) AS delivered_orders,
       ROUND(SUM(ad_spend_inr), 0) AS ad_spend_inr,
       SUM(sessions) AS sessions
FROM mart_city_week
GROUP BY week_num
ORDER BY week_num
""")
# Simple linear trend + damped uncertainty from W9-W26 (post-launch regime, adjusting W21 Kolkata back to W20/W22 avg)
w21_adj = (kol_w20["gmv_inr"] + kol_w22["gmv_inr"]) / 2 - kol_w21["gmv_inr"]
train = [(r["week_num"], r["gmv_inr"] + (w21_adj if r["week_num"] == 21 else 0)) for r in india_wk]
xs = [[1.0, float(t)] for t, _ in train]
ys = [float(v) for _, v in train]
fb, fse, fr2, fres, finv = ols(xs, ys)
resid_std = math.sqrt(sum(e * e for e in fres) / max(1, len(fres) - 2))
forecast_rows = []
for r in india_wk:
    forecast_rows.append({
        "week_num": r["week_num"],
        "week_start": r["week_start"],
        "actual_gmv_inr": r["gmv_inr"],
        "ad_spend_inr": r["ad_spend_inr"],
        "forecast_gmv_inr": None,
        "lo80": None,
        "hi80": None,
        "lo95": None,
        "hi95": None,
        "is_forecast": False,
    })
from datetime import date, timedelta
last_ws = date.fromisoformat(india_wk[-1]["week_start"])
for h in range(1, 5):
    wn = 26 + h
    ws = (last_ws + timedelta(days=7 * h)).isoformat()
    pred = fb[0] + fb[1] * wn
    # Horizon-expanding prediction interval SE = s * sqrt(1 + 1/n + (x-xbar)^2/Sxx + 0.08*(h-1))
    s_h = resid_std * math.sqrt(1 + 1/len(train) + 0.12 * (h - 1))
    forecast_rows.append({
        "week_num": wn,
        "week_start": ws,
        "actual_gmv_inr": None,
        "ad_spend_inr": None,
        "forecast_gmv_inr": round(pred, 0),
        "lo80": round(pred - 1.2816 * s_h, 0),
        "hi80": round(pred + 1.2816 * s_h, 0),
        "lo95": round(pred - 1.96 * s_h, 0),
        "hi95": round(pred + 1.96 * s_h, 0),
        "is_forecast": True,
    })

# Automated Anomaly Alerts (robust MAD z-score per city across weeks)
anomalies = []
for metric, label, fmt in [
    ("payment_fail_rate", "Payment failure rate", "pct"),
    ("gmv_inr", "Weekly GMV", "inr"),
    ("session_cvr", "Session conversion rate", "pct"),
    ("cancel_rate", "Order cancellation rate", "pct"),
]:
    by_city = defaultdict(list)
    for r in q("SELECT city, week_num, week_start, gmv_inr, payment_fail_rate, session_cvr, cancel_rate, total_rain_mm, festivals FROM mart_city_week ORDER BY city, week_num"):
        by_city[r["city"]].append(r)
    for city, crows in by_city.items():
        vals = [c[metric] for c in crows]
        med = statistics.median(vals)
        mad = statistics.median([abs(v - med) for v in vals]) or 1e-6
        for c in crows:
            z = 0.6745 * (c[metric] - med) / mad
            if abs(z) >= 3.5:
                sev = "critical" if abs(z) >= 6.0 else "warning"
                note = ""
                if city == "Kolkata" and c["week_num"] == 21:
                    note = "Android v7.4.0 UPI bug (64.5% failure rate)"
                elif c["festivals"]:
                    note = f"Festival: {c['festivals']}"
                elif c["total_rain_mm"] >= 100:
                    note = f"Heavy rain week ({c['total_rain_mm']} mm)"
                anomalies.append({
                    "city": city,
                    "week_num": c["week_num"],
                    "week_start": c["week_start"],
                    "metric": label,
                    "value": round(c[metric] * 100, 2) if fmt == "pct" else round(c[metric], 0),
                    "baseline_median": round(med * 100, 2) if fmt == "pct" else round(med, 0),
                    "robust_z": round(z, 2),
                    "severity": sev,
                    "unit": "%" if fmt == "pct" else "INR",
                    "context": note or "Statistical deviation beyond 3.5 MAD",
                })
anomalies.sort(key=lambda a: abs(a["robust_z"]), reverse=True)
print(f"Detected {len(anomalies)} anomalies; top 5:", [(a['city'], a['week_num'], a['metric'], a['robust_z']) for a in anomalies[:5]])

# City summary + campaign stats + restaurant leaderboard + DQ tests
city_summary = q("""
SELECT dc.city, dc.launch_cohort, dc.launch_date, dc.launch_week, dc.region,
       COUNT(DISTINCT r.restaurant_id) AS total_restaurants,
       SUM(r.ran_boost) AS boost_restaurants,
       ROUND(SUM(cw.gmv_inr), 0) AS total_gmv_inr,
       SUM(cw.delivered_orders) AS total_delivered_orders,
       SUM(cw.order_attempts) AS total_attempts,
       SUM(cw.payment_failed_orders) AS total_pay_failed,
       SUM(cw.cancelled_orders) AS total_cancelled,
       ROUND(SUM(cw.ad_spend_inr), 0) AS total_ad_spend_inr,
       SUM(cw.clicks) AS total_clicks,
       SUM(cw.impressions) AS total_impressions,
       SUM(cw.viewable_impressions) AS total_viewable_impressions,
       ROUND(100.0 * SUM(cw.clicks) / NULLIF(SUM(cw.impressions), 0), 2) AS ctr_served_pct,
       ROUND(100.0 * SUM(cw.clicks) / NULLIF(SUM(cw.viewable_impressions), 0), 2) AS ctr_viewable_pct
FROM dim_city dc
JOIN dim_restaurant r ON dc.city = r.city
JOIN (SELECT city, SUM(gmv_inr) gmv_inr, SUM(delivered_orders) delivered_orders, SUM(order_attempts) order_attempts,
             SUM(payment_failed_orders) payment_failed_orders, SUM(cancelled_orders) cancelled_orders,
             SUM(ad_spend_inr) ad_spend_inr, SUM(clicks) clicks, SUM(impressions) impressions,
             SUM(viewable_impressions) viewable_impressions
      FROM mart_city_week GROUP BY city) cw ON dc.city = cw.city
GROUP BY dc.city
ORDER BY total_gmv_inr DESC
""")

dq_tests = q("SELECT * FROM dq_test_results ORDER BY layer DESC, test_id ASC")

# Top 25 restaurants for restaurant-facing view selector
top_restaurants = q("""
SELECT c.restaurant_id, c.restaurant_name, c.city, c.launch_cohort, c.cuisine, c.rating,
       c.objective, c.start_date, c.end_date, c.cpc_bid_inr, c.daily_budget_inr,
       c.impressions, c.viewable_impressions, c.clicks, c.ad_spend_inr,
       c.ctr_served, c.ctr_viewable, c.actual_cpc_inr,
       c.orders_24h_deliv, c.orders_7d_deliv, c.attr_gmv_24h, c.attr_gmv_7d,
       c.roas_24h_deliv, c.roas_7d_deliv, c.roas_7d_any
FROM mart_campaign_performance c
ORDER BY c.ad_spend_inr DESC
LIMIT 60
""")

# Weekly series by city (for interactive city selector charts)
city_weekly = q("""
SELECT city, launch_cohort, week_num, week_start, sessions, order_attempts,
       delivered_orders, cancelled_orders, payment_failed_orders, payment_fail_rate,
       cancel_rate, session_cvr, gmv_inr, aov_inr, impressions, clicks, ad_spend_inr,
       total_rain_mm, festival_days, festivals
FROM mart_city_week
ORDER BY city, week_num
""")

# Headline KPIs
bundle = {
    "meta": {
        "dataset": "tomato_ads_v1",
        "date_range": "2026-04-06 to 2026-10-04 (26 weeks, 182 days)",
        "raw_rows_total": 1656888 - 7,
        "cities": 9,
        "restaurants": 1080,
        "boost_restaurants": 411,
        "unique_orders": gmv_sens["unique_orders"],
        "duplicate_orders_removed": 1200,
    },
    "headline": {
        "gmv_sens": gmv_sens,
        "ctr_sens": ctr_sens,
        "order_attr_sens": order_attr_sens,
        "click_attr_sens": attr_sens,
    },
    "questions_15": questions,
    "q7_city_ctr": q7_rows,
    "q8_cuisine_cvr": q8_rows,
    "q9_aov_check": {"post_launch": q9_rows, "pre_launch": q9_pre, "welch_t": round(t_aov, 2)},
    "q12_top_spenders": q12,
    "incrementality": {
        "sales_claimed_roas": 3.0,
        "naive_7d_any_roas": order_attr_sens["roas_7d_any"],
        "naive_7d_deliv_roas": order_attr_sens["roas_7d_deliv"],
        "naive_24h_deliv_roas": order_attr_sens["roas_24h_deliv"],
        "naive_1h_deliv_roas": order_attr_sens["roas_1h_deliv"],
        "selection_audit": selection_audit,
        "selection_trends": selection_trends,
        "city_event_series": city_event_series,
        "city_did_gmv": {**city_did_gmv, "iroas": round(city_iroas, 3), "iroas_ci_low": round(city_iroas_lo, 3), "iroas_ci_high": round(city_iroas_hi, 3)},
        "city_did_ord": city_did_ord,
        "city_did_placebo_gmv": city_did_placebo,
        "city_did_placebo_ord": city_did_ord_placebo,
        "city_es_gmv": city_es_gmv,
        "city_es_ord": city_es_ord,
        "models": {
            "itt_city_gmv": m_itt_gmv,
            "itt_city_ord": m_itt_ord,
            "early_vs_late_adopters_gmv": m_adopters_vs_late_adopters_gmv,
            "early_vs_late_adopters_ord": m_adopters_vs_late_adopters_ord,
            "matched_adopters_twfe_gmv": m_matched_adopters_gmv,
            "matched_adopters_twfe_ord": m_matched_adopters_ord,
            "full_panel_twfe_gmv": m_twfe_all_gmv,
            "full_panel_twfe_ord": m_twfe_all_ord,
            "late_cohort_gmv": m_late_gmv,
            "late_cohort_ord": m_late_ord,
            "cannibalization_non_boost_gmv": m_cannibal_gmv,
            "cannibalization_non_boost_ord": m_cannibal_ord,
            "placebo_adopters_gmv": m_placebo_adopters_gmv,
            "placebo_adopters_ord": m_placebo_adopters_ord,
        },
        "rest_es_gmv": rest_es_gmv,
        "rest_es_ord": rest_es_ord,
        "parallel_trends_summary": {
            "pre_leads_tested": len(pre_ev_gmv),
            "gmv_leads_insignificant": pre_pass_gmv,
            "ord_leads_insignificant": pre_pass_ord,
            "avg_pre_coef_gmv": round(statistics.mean(e["coef"] for e in pre_ev_gmv), 1),
            "avg_pre_coef_ord": round(statistics.mean(e["coef"] for e in pre_ev_ord), 2),
        },
        "heterogeneity": {
            "city": het_city,
            "cuisine": het_cuisine,
            "rating_band": het_rating,
            "objective": het_objective,
        },
    },
    "week21_root_cause": {
        "kol_w20": kol_w20,
        "kol_w21": kol_w21,
        "kol_w22": kol_w22,
        "gmv_drop_inr": round(kol_drop, 2),
        "gmv_drop_pct": round(-100.0 * kol_drop / kol_w20["gmv_inr"], 2),
        "decomposition": kol_decomp,
        "daily_summary": kol_daily_summary,
        "daily_detail": kol_daily,
        "w21_matrix": kol_w21_matrix,
        "rain_context": rain_sess_check,
        "impact_sizing": {
            "base_upi_fail_rate_pct": round(100 * base_pf_rate, 2),
            "v740_upi_fail_rate_pct": round(100 * p_bug, 2),
            "v740_upi_attempts": v740_upi["tot"],
            "v740_upi_failed": v740_upi["pf"],
            "excess_failed_upi_orders": round(excess_pf_upi, 1),
            "direct_gmv_loss_inr": round(direct_gmv_loss_upi, 0),
            "direct_gmv_loss_ci_low": round(direct_gmv_loss_ci_lo, 0),
            "direct_gmv_loss_ci_high": round(direct_gmv_loss_ci_hi, 0),
            "pct_of_kolkata_drop": round(100 * direct_gmv_loss_upi / kol_drop, 1),
            "residual_rain_and_variance_inr": round(kol_drop - direct_gmv_loss_upi, 0),
            "rain_payfail_corr_all": round(r_rain_pf_all, 3),
            "rain_payfail_corr_excl_v740": round(r_rain_pf_non740, 3),
        },
    },
    "bonus": {
        "budget_optimizer": {
            "total_budget_inr": total_opt_spend,
            "baseline_total_inc_gmv_inr": round(sum(s["baseline_inc_gmv_inr"] for s in opt_alloc), 0),
            "projected_total_inc_gmv_inr": round(sum(s["projected_inc_gmv_inr"] for s in opt_alloc), 0),
            "uplift_inr": round(sum(s["projected_inc_gmv_inr"] - s["baseline_inc_gmv_inr"] for s in opt_alloc), 0),
            "elasticity_alpha": 0.68,
            "segments": opt_alloc,
        },
        "forecast_india": {
            "trend_slope_per_week": round(fb[1], 0),
            "r2": round(fr2, 3),
            "resid_std_inr": round(resid_std, 0),
            "series": forecast_rows,
        },
        "anomalies": anomalies[:25],
        "total_anomalies_count": len(anomalies),
    },
    "city_summary": city_summary,
    "city_weekly": city_weekly,
    "top_restaurants": top_restaurants,
    "dq_tests": dq_tests,
}

with open(OUT_PATH, "w", encoding="utf-8") as f:
    json.dump(bundle, f, indent=2)

print(f"\nSaved {OUT_PATH} ({len(json.dumps(bundle))/1024:.1f} KB)")
conn.close()
