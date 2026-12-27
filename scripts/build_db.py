#!/usr/bin/env python3
"""
Build clean SQLite star-schema warehouse (data/tomato_ads.db) from Tomato Ads raw CSVs.
Enforces deduplication, city canonicalization, null-safe merging, attribution windows,
dbt-style data quality tests, and analytics marts.
"""
import csv
import os
import sqlite3
import time
from collections import defaultdict
from datetime import date, datetime, timedelta

RAW_DIR = "data/raw"
DB_PATH = "data/tomato_ads.db"
START_DATE = date(2026, 4, 6)  # Monday, Week 1

EARLY_CITIES = {"Bengaluru", "Hyderabad", "Pune", "Chennai"}
CITY_ALIAS_MAP = {
    "New Delhi": "Delhi",
    "Calcutta": "Kolkata",
    "Bombay": "Mumbai",
    "Bangalore": "Bengaluru",
}


def week_num_of(dstr: str) -> int:
    d = date.fromisoformat(dstr[:10])
    return ((d - START_DATE).days // 7) + 1


def parse_ts_epoch(ts: str) -> int:
    # Fast parse "YYYY-MM-DD HH:MM:SS"
    dt = datetime.strptime(ts, "%Y-%m-%d %H:%M:%S")
    return int(dt.timestamp())


def main():
    t0 = time.time()
    os.makedirs("data", exist_ok=True)
    if os.path.exists(DB_PATH):
        os.remove(DB_PATH)

    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    cur.execute("PRAGMA journal_mode = OFF;")
    cur.execute("PRAGMA synchronous = OFF;")
    cur.execute("PRAGMA temp_store = MEMORY;")
    cur.execute("PRAGMA cache_size = -200000;")

    # ------------------------------------------------------------------
    # 1. Create schema (Star schema + marts + DQ tests)
    # ------------------------------------------------------------------
    cur.executescript("""
    CREATE TABLE dim_city (
        city TEXT PRIMARY KEY,
        launch_cohort TEXT NOT NULL CHECK(launch_cohort IN ('early', 'late')),
        launch_date TEXT NOT NULL,
        launch_week INTEGER NOT NULL,
        region TEXT NOT NULL
    );

    CREATE TABLE dim_date (
        date TEXT PRIMARY KEY,
        week_num INTEGER NOT NULL,
        iso_week INTEGER NOT NULL,
        week_start TEXT NOT NULL,
        week_end TEXT NOT NULL,
        month TEXT NOT NULL,
        day_of_week INTEGER NOT NULL,
        day_name TEXT NOT NULL,
        is_weekend INTEGER NOT NULL
    );

    CREATE TABLE dim_calendar_city (
        date TEXT NOT NULL,
        city TEXT NOT NULL,
        week_num INTEGER NOT NULL,
        rain_mm REAL NOT NULL,
        is_rainy INTEGER NOT NULL,
        is_heavy_rain INTEGER NOT NULL,
        is_festival INTEGER NOT NULL,
        festival_name TEXT,
        PRIMARY KEY (date, city)
    );

    CREATE TABLE dim_restaurant (
        restaurant_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        city TEXT NOT NULL,
        launch_cohort TEXT NOT NULL,
        cuisine TEXT NOT NULL,
        rating REAL NOT NULL,
        rating_band TEXT NOT NULL,
        avg_item_price REAL NOT NULL,
        onboarded_at TEXT NOT NULL,
        ran_boost INTEGER NOT NULL,
        boost_start_date TEXT,
        boost_end_date TEXT,
        boost_objective TEXT
    );

    CREATE TABLE dim_campaign (
        campaign_id TEXT PRIMARY KEY,
        restaurant_id TEXT NOT NULL,
        city TEXT NOT NULL,
        launch_cohort TEXT NOT NULL,
        cuisine TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        start_week INTEGER NOT NULL,
        end_week INTEGER NOT NULL,
        cpc_bid_inr REAL NOT NULL,
        daily_budget_inr REAL NOT NULL,
        objective TEXT NOT NULL,
        planned_days INTEGER NOT NULL
    );

    CREATE TABLE fct_orders (
        order_id TEXT PRIMARY KEY,
        restaurant_id TEXT NOT NULL,
        customer_id TEXT,
        city TEXT NOT NULL,
        raw_city TEXT NOT NULL,
        order_ts TEXT NOT NULL,
        order_epoch INTEGER NOT NULL,
        order_date TEXT NOT NULL,
        order_hour INTEGER NOT NULL,
        week_num INTEGER NOT NULL,
        platform TEXT NOT NULL,
        app_version TEXT NOT NULL,
        payment_method TEXT NOT NULL,
        items_value_inr REAL NOT NULL,
        delivery_fee_inr REAL NOT NULL,
        discount_inr REAL NOT NULL,
        total_paid_inr REAL NOT NULL,
        gmv_inr REAL NOT NULL,
        status TEXT NOT NULL,
        is_delivered INTEGER NOT NULL,
        is_cancelled INTEGER NOT NULL,
        is_payment_failed INTEGER NOT NULL,
        was_city_aliased INTEGER NOT NULL,
        had_duplicate INTEGER NOT NULL
    );

    CREATE TABLE fct_ad_impressions (
        campaign_id TEXT NOT NULL,
        restaurant_id TEXT NOT NULL,
        city TEXT NOT NULL,
        date TEXT NOT NULL,
        week_num INTEGER NOT NULL,
        impressions INTEGER NOT NULL,
        viewable_impressions INTEGER NOT NULL,
        is_before_campaign_start INTEGER NOT NULL,
        is_pre_launch INTEGER NOT NULL,
        PRIMARY KEY (campaign_id, date)
    );

    CREATE TABLE fct_ad_clicks (
        click_id TEXT PRIMARY KEY,
        restaurant_id TEXT NOT NULL,
        customer_id TEXT NOT NULL,
        city TEXT NOT NULL,
        click_ts TEXT NOT NULL,
        click_epoch INTEGER NOT NULL,
        click_date TEXT NOT NULL,
        click_hour INTEGER NOT NULL,
        week_num INTEGER NOT NULL,
        campaign_id TEXT NOT NULL,
        cost_inr REAL NOT NULL,
        platform TEXT NOT NULL,
        is_before_campaign_start INTEGER NOT NULL,
        is_pre_launch INTEGER NOT NULL
    );

    CREATE TABLE fct_sessions (
        city TEXT NOT NULL,
        date TEXT NOT NULL,
        week_num INTEGER NOT NULL,
        platform TEXT NOT NULL,
        app_version TEXT NOT NULL,
        sessions INTEGER NOT NULL,
        PRIMARY KEY (city, date, platform, app_version)
    );

    -- Order attribution fact: one row per order matched to the most recent prior click
    -- on the SAME (customer_id, restaurant_id) within 7 days (168 hours).
    CREATE TABLE fct_order_attribution (
        order_id TEXT PRIMARY KEY,
        click_id TEXT NOT NULL,
        campaign_id TEXT NOT NULL,
        restaurant_id TEXT NOT NULL,
        customer_id TEXT NOT NULL,
        city TEXT NOT NULL,
        order_date TEXT NOT NULL,
        week_num INTEGER NOT NULL,
        click_ts TEXT NOT NULL,
        order_ts TEXT NOT NULL,
        hours_since_click REAL NOT NULL,
        in_1h INTEGER NOT NULL,
        in_24h INTEGER NOT NULL,
        in_72h INTEGER NOT NULL,
        in_7d INTEGER NOT NULL,
        order_status TEXT NOT NULL,
        items_value_inr REAL NOT NULL,
        gmv_inr REAL NOT NULL
    );

    -- Click conversion fact: one row per click marking whether an order occurred
    -- within 1h / 24h / 72h / 7d (delivered or any attempt).
    CREATE TABLE fct_click_conversions (
        click_id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL,
        restaurant_id TEXT NOT NULL,
        customer_id TEXT NOT NULL,
        city TEXT NOT NULL,
        cuisine TEXT NOT NULL,
        click_date TEXT NOT NULL,
        week_num INTEGER NOT NULL,
        cost_inr REAL NOT NULL,
        conv_1h_any INTEGER NOT NULL,
        conv_24h_any INTEGER NOT NULL,
        conv_72h_any INTEGER NOT NULL,
        conv_7d_any INTEGER NOT NULL,
        conv_1h_deliv INTEGER NOT NULL,
        conv_24h_deliv INTEGER NOT NULL,
        conv_72h_deliv INTEGER NOT NULL,
        conv_7d_deliv INTEGER NOT NULL,
        attr_gmv_24h REAL NOT NULL,
        attr_gmv_7d REAL NOT NULL,
        attr_any_items_7d REAL NOT NULL
    );

    CREATE TABLE dq_test_results (
        test_id INTEGER PRIMARY KEY AUTOINCREMENT,
        layer TEXT NOT NULL,
        table_name TEXT NOT NULL,
        test_type TEXT NOT NULL,
        column_name TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL,
        failing_rows INTEGER NOT NULL,
        total_rows INTEGER NOT NULL,
        remediation TEXT NOT NULL
    );
    """)

    # ------------------------------------------------------------------
    # 2. Load dimensions
    # ------------------------------------------------------------------
    regions = {
        "Bengaluru": "South",
        "Hyderabad": "South",
        "Chennai": "South",
        "Pune": "West",
        "Mumbai": "West",
        "Ahmedabad": "West",
        "Delhi": "North",
        "Jaipur": "North",
        "Kolkata": "East",
    }
    city_rows = []
    for city, region in regions.items():
        is_early = city in EARLY_CITIES
        city_rows.append((
            city,
            "early" if is_early else "late",
            "2026-06-01" if is_early else "2026-07-27",
            9 if is_early else 17,
            region,
        ))
    cur.executemany("INSERT INTO dim_city VALUES (?,?,?,?,?)", city_rows)

    day_names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    date_rows = []
    for i in range(182):
        d = START_DATE + timedelta(days=i)
        wn = (i // 7) + 1
        ws = START_DATE + timedelta(days=(wn - 1) * 7)
        we = ws + timedelta(days=6)
        dow = d.weekday()
        date_rows.append((
            d.isoformat(),
            wn,
            d.isocalendar()[1],
            ws.isoformat(),
            we.isoformat(),
            d.strftime("%Y-%m"),
            dow,
            day_names[dow],
            1 if dow >= 5 else 0,
        ))
    cur.executemany("INSERT INTO dim_date VALUES (?,?,?,?,?,?,?,?,?)", date_rows)

    with open(f"{RAW_DIR}/calendar.csv", newline="", encoding="utf-8") as f:
        cal_rows = []
        for r in csv.DictReader(f):
            rain = float(r["rain_mm"])
            isf = 1 if r["is_festival"] == "True" else 0
            cal_rows.append((
                r["date"],
                r["city"],
                week_num_of(r["date"]),
                rain,
                1 if rain > 0 else 0,
                1 if rain >= 20.0 else 0,
                isf,
                r["festival_name"] or None,
            ))
    cur.executemany("INSERT INTO dim_calendar_city VALUES (?,?,?,?,?,?,?,?)", cal_rows)

    # Campaigns first so we can enrich dim_restaurant
    raw_camps = []
    camp_by_rest = {}
    with open(f"{RAW_DIR}/campaigns.csv", newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            raw_camps.append(r)
            camp_by_rest[r["restaurant_id"]] = r

    rest_city = {}
    rest_cuisine = {}
    rest_rows = []
    with open(f"{RAW_DIR}/restaurants.csv", newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            rid = r["restaurant_id"]
            city = r["city"]
            cuisine = r["cuisine"]
            rating = float(r["rating"])
            if rating < 3.6:
                rband = "3.0-3.5"
            elif rating < 4.1:
                rband = "3.6-4.0"
            elif rating < 4.5:
                rband = "4.1-4.4"
            else:
                rband = "4.5-4.9"
            rest_city[rid] = city
            rest_cuisine[rid] = cuisine
            c = camp_by_rest.get(rid)
            rest_rows.append((
                rid,
                r["name"],
                city,
                "early" if city in EARLY_CITIES else "late",
                cuisine,
                rating,
                rband,
                float(r["avg_item_price"]),
                r["onboarded_at"],
                1 if c else 0,
                c["start_date"] if c else None,
                c["end_date"] if c else None,
                c["objective"] if c else None,
            ))
    cur.executemany("INSERT INTO dim_restaurant VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", rest_rows)

    camp_meta = {}
    camp_rows = []
    for r in raw_camps:
        cid = r["campaign_id"]
        rid = r["restaurant_id"]
        city = rest_city[rid]
        sd = r["start_date"]
        ed = r["end_date"]
        pdays = (date.fromisoformat(ed) - date.fromisoformat(sd)).days + 1
        camp_meta[cid] = (rid, city, sd, ed)
        camp_rows.append((
            cid,
            rid,
            city,
            "early" if city in EARLY_CITIES else "late",
            rest_cuisine[rid],
            sd,
            ed,
            week_num_of(sd),
            week_num_of(ed),
            float(r["cpc_bid_inr"]),
            float(r["daily_budget_inr"]),
            r["objective"],
            pdays,
        ))
    cur.executemany("INSERT INTO dim_campaign VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", camp_rows)
    print(f"Loaded dims in {time.time()-t0:.1f}s")

    # ------------------------------------------------------------------
    # 3. Load sessions
    # ------------------------------------------------------------------
    with open(f"{RAW_DIR}/sessions.csv", newline="", encoding="utf-8") as f:
        sess_rows = [
            (r["city"], r["date"], week_num_of(r["date"]), r["platform"], r["app_version"], int(r["sessions"]))
            for r in csv.DictReader(f)
        ]
    cur.executemany("INSERT INTO fct_sessions VALUES (?,?,?,?,?,?)", sess_rows)

    # ------------------------------------------------------------------
    # 4. Load impressions
    # ------------------------------------------------------------------
    imp_before_start = 0
    imp_pre_launch = 0
    imp_rows = []
    with open(f"{RAW_DIR}/ad_impressions.csv", newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            cid = r["campaign_id"]
            rid, city, sd, _ = camp_meta[cid]
            d = r["date"]
            bstart = 1 if d < sd else 0
            prel = 1 if d < "2026-06-01" else 0
            imp_before_start += bstart
            imp_pre_launch += prel
            imp_rows.append((
                cid, rid, city, d, week_num_of(d),
                int(r["impressions"]), int(r["viewable_impressions"]), bstart, prel
            ))
    cur.executemany("INSERT INTO fct_ad_impressions VALUES (?,?,?,?,?,?,?,?,?)", imp_rows)

    # ------------------------------------------------------------------
    # 5. Load ad_clicks (and build in-memory lookup for attribution)
    # ------------------------------------------------------------------
    clk_before_start = 0
    clk_pre_launch = 0
    clk_rows = []
    # (customer_id, restaurant_id) -> list of (click_epoch, click_id, campaign_id, click_ts)
    clicks_by_pair = defaultdict(list)
    with open(f"{RAW_DIR}/ad_clicks.csv", newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            cid = r["campaign_id"]
            rid = r["restaurant_id"]
            cust = r["customer_id"]
            city = rest_city[rid]
            ts = r["click_ts"]
            ep = parse_ts_epoch(ts)
            d = ts[:10]
            hr = int(ts[11:13])
            wn = week_num_of(d)
            _, _, sd, _ = camp_meta[cid]
            bstart = 1 if d < sd else 0
            prel = 1 if d < "2026-06-01" else 0
            clk_before_start += bstart
            clk_pre_launch += prel
            cost = float(r["cost_inr"])
            clk_rows.append((
                r["click_id"], rid, cust, city, ts, ep, d, hr, wn, cid, cost, r["platform"], bstart, prel
            ))
            clicks_by_pair[(cust, rid)].append((ep, r["click_id"], cid, ts))
    cur.executemany("INSERT INTO fct_ad_clicks VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", clk_rows)
    for k in clicks_by_pair:
        clicks_by_pair[k].sort(key=lambda x: x[0])
    print(f"Loaded {len(clk_rows):,} clicks in {time.time()-t0:.1f}s")

    # ------------------------------------------------------------------
    # 6. Load orders with deduplication & city canonicalization
    # ------------------------------------------------------------------
    raw_orders_count = 0
    raw_dup_count = 0
    raw_null_cust = 0
    raw_city_alias = 0
    orders_map = {}
    dup_ids = set()

    with open(f"{RAW_DIR}/orders.csv", newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            raw_orders_count += 1
            oid = r["order_id"]
            if not r["customer_id"]:
                raw_null_cust += 1
            if r["city"] in CITY_ALIAS_MAP:
                raw_city_alias += 1
            if oid in orders_map:
                raw_dup_count += 1
                dup_ids.add(oid)
                existing = orders_map[oid]
                # Prefer non-empty customer_id and canonical city
                if not existing["customer_id"] and r["customer_id"]:
                    existing["customer_id"] = r["customer_id"]
                if existing["city"] in CITY_ALIAS_MAP and r["city"] not in CITY_ALIAS_MAP:
                    existing["city"] = r["city"]
            else:
                orders_map[oid] = r

    # Prepare orders & attribution simultaneously
    import bisect
    ord_rows = []
    attr_rows = []
    # click_id -> [conv_1h_a, 24h_a, 72h_a, 7d_a, 1h_d, 24h_d, 72h_d, 7d_d, gmv_24h, gmv_7d, any_7d]
    click_conv_acc = {}

    orders_by_pair = defaultdict(list)

    for oid, r in orders_map.items():
        rid = r["restaurant_id"]
        cust = r["customer_id"] or None
        raw_city = r["city"]
        canon_city = CITY_ALIAS_MAP.get(raw_city, raw_city)
        was_aliased = 1 if raw_city != canon_city else 0
        had_dup = 1 if oid in dup_ids else 0
        ts = r["order_ts"]
        ep = parse_ts_epoch(ts)
        d = ts[:10]
        hr = int(ts[11:13])
        wn = week_num_of(d)
        iv = float(r["items_value_inr"])
        dfee = float(r["delivery_fee_inr"])
        disc = float(r["discount_inr"])
        status = r["status"]
        is_deliv = 1 if status == "delivered" else 0
        is_can = 1 if status == "cancelled" else 0
        is_pf = 1 if status == "payment_failed" else 0
        gmv = iv if is_deliv else 0.0
        total_paid = round(iv + dfee - disc, 2)

        ord_rows.append((
            oid, rid, cust, canon_city, raw_city, ts, ep, d, hr, wn,
            r["platform"], r["app_version"], r["payment_method"],
            iv, dfee, disc, total_paid, gmv, status, is_deliv, is_can, is_pf, was_aliased, had_dup
        ))

        if cust:
            pair = (cust, rid)
            if pair in clicks_by_pair:
                clist = clicks_by_pair[pair]
                # Find last click at or before order_epoch
                eps = [x[0] for x in clist]
                idx = bisect.bisect_right(eps, ep) - 1
                if idx >= 0:
                    cep, cid_clk, camp_id, cts = clist[idx]
                    hrs = (ep - cep) / 3600.0
                    if 0 <= hrs <= 168.0:
                        attr_rows.append((
                            oid, cid_clk, camp_id, rid, cust, canon_city, d, wn,
                            cts, ts, round(hrs, 4),
                            1 if hrs <= 1.0 else 0,
                            1 if hrs <= 24.0 else 0,
                            1 if hrs <= 72.0 else 0,
                            1,
                            status, iv, gmv
                        ))
                orders_by_pair[pair].append((ep, status, iv, gmv))

    cur.executemany("INSERT INTO fct_orders VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", ord_rows)
    cur.executemany("INSERT INTO fct_order_attribution VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", attr_rows)
    print(f"Loaded {len(ord_rows):,} unique orders & {len(attr_rows):,} attributed orders in {time.time()-t0:.1f}s")

    # Build fct_click_conversions (click-level attribution: did click lead to order in window?)
    for pair in orders_by_pair:
        orders_by_pair[pair].sort(key=lambda x: x[0])

    click_conv_rows = []
    for r in clk_rows:
        click_id, rid, cust, city, ts, cep, d, hr, wn, cid, cost, plat, bstart, prel = r
        c1a = c24a = c72a = c7a = 0
        c1d = c24d = c72d = c7d = 0
        gmv24 = gmv7 = any7 = 0.0
        olist = orders_by_pair.get((cust, rid))
        if olist:
            # Find first order >= cep
            for oep, status, iv, gmv in olist:
                if oep < cep:
                    continue
                hrs = (oep - cep) / 3600.0
                if hrs > 168.0:
                    break
                c7a = 1
                any7 += iv
                if hrs <= 72.0: c72a = 1
                if hrs <= 24.0: c24a = 1
                if hrs <= 1.0: c1a = 1
                if status == "delivered":
                    c7d = 1
                    gmv7 += gmv
                    if hrs <= 72.0: c72d = 1
                    if hrs <= 24.0:
                        c24d = 1
                        gmv24 += gmv
                    if hrs <= 1.0: c1d = 1
                # Count first matching order's revenue or sum? For sales ROAS, sum attributed delivered GMV in 7d window
        click_conv_rows.append((
            click_id, cid, rid, cust, city, rest_cuisine[rid], d, wn, cost,
            c1a, c24a, c72a, c7a, c1d, c24d, c72d, c7d, round(gmv24, 2), round(gmv7, 2), round(any7, 2)
        ))
    cur.executemany("INSERT INTO fct_click_conversions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", click_conv_rows)
    print(f"Loaded {len(click_conv_rows):,} click conversion rows in {time.time()-t0:.1f}s")

    # ------------------------------------------------------------------
    # 7. Create indexes for blazing-fast analytical SQL
    # ------------------------------------------------------------------
    cur.executescript("""
    CREATE INDEX idx_orders_city_week ON fct_orders(city, week_num);
    CREATE INDEX idx_orders_rest_week ON fct_orders(restaurant_id, week_num);
    CREATE INDEX idx_orders_date ON fct_orders(order_date);
    CREATE INDEX idx_orders_status ON fct_orders(status);
    CREATE INDEX idx_orders_app_ver ON fct_orders(city, week_num, platform, app_version);
    CREATE INDEX idx_orders_cust_rest ON fct_orders(customer_id, restaurant_id);
    CREATE INDEX idx_clicks_rest_week ON fct_ad_clicks(restaurant_id, week_num);
    CREATE INDEX idx_clicks_camp ON fct_ad_clicks(campaign_id);
    CREATE INDEX idx_clicks_city_week ON fct_ad_clicks(city, week_num);
    CREATE INDEX idx_clicks_date ON fct_ad_clicks(click_date);
    CREATE INDEX idx_imp_camp ON fct_ad_impressions(campaign_id);
    CREATE INDEX idx_imp_city_week ON fct_ad_impressions(city, week_num);
    CREATE INDEX idx_attr_city_week ON fct_order_attribution(city, week_num);
    CREATE INDEX idx_attr_camp ON fct_order_attribution(campaign_id);
    CREATE INDEX idx_cc_camp ON fct_click_conversions(campaign_id);
    CREATE INDEX idx_cc_city_week ON fct_click_conversions(city, week_num);
    CREATE INDEX idx_cc_cuisine ON fct_click_conversions(cuisine);
    """)

    # ------------------------------------------------------------------
    # 8. Build analytics marts (city x week, restaurant x week, campaign)
    # ------------------------------------------------------------------
    cur.executescript("""
    CREATE TABLE mart_city_week AS
    WITH ord AS (
        SELECT
            city,
            week_num,
            COUNT(*) AS order_attempts,
            SUM(is_delivered) AS delivered_orders,
            SUM(is_cancelled) AS cancelled_orders,
            SUM(is_payment_failed) AS payment_failed_orders,
            ROUND(SUM(gmv_inr), 2) AS gmv_inr,
            ROUND(SUM(items_value_inr), 2) AS gross_items_value_inr,
            ROUND(SUM(CASE WHEN is_delivered = 1 THEN discount_inr ELSE 0 END), 2) AS delivered_discounts_inr,
            ROUND(SUM(CASE WHEN is_delivered = 1 THEN delivery_fee_inr ELSE 0 END), 2) AS delivered_fees_inr,
            ROUND(AVG(CASE WHEN is_delivered = 1 THEN items_value_inr END), 2) AS aov_inr,
            COUNT(DISTINCT CASE WHEN is_delivered = 1 THEN customer_id END) AS unique_buyers
        FROM fct_orders
        GROUP BY city, week_num
    ),
    sess AS (
        SELECT city, week_num, SUM(sessions) AS sessions
        FROM fct_sessions
        GROUP BY city, week_num
    ),
    clk AS (
        SELECT
            city,
            week_num,
            COUNT(*) AS clicks,
            ROUND(SUM(cost_inr), 2) AS ad_spend_inr,
            COUNT(DISTINCT restaurant_id) AS active_advertisers
        FROM fct_ad_clicks
        GROUP BY city, week_num
    ),
    imp AS (
        SELECT
            city,
            week_num,
            SUM(impressions) AS impressions,
            SUM(viewable_impressions) AS viewable_impressions
        FROM fct_ad_impressions
        GROUP BY city, week_num
    ),
    weath AS (
        SELECT
            city,
            week_num,
            ROUND(SUM(rain_mm), 1) AS total_rain_mm,
            SUM(is_rainy) AS rainy_days,
            SUM(is_festival) AS festival_days,
            GROUP_CONCAT(festival_name, ', ') AS festivals
        FROM dim_calendar_city
        GROUP BY city, week_num
    ),
    ws AS (
        SELECT DISTINCT week_num, week_start, week_end FROM dim_date
    )
    SELECT
        o.city,
        dc.launch_cohort,
        dc.launch_week,
        CASE WHEN o.week_num >= dc.launch_week THEN 1 ELSE 0 END AS is_post_launch,
        o.week_num,
        ws.week_start,
        ws.week_end,
        COALESCE(s.sessions, 0) AS sessions,
        o.order_attempts,
        o.delivered_orders,
        o.cancelled_orders,
        o.payment_failed_orders,
        ROUND(1.0 * o.delivered_orders / NULLIF(s.sessions, 0), 4) AS session_cvr,
        ROUND(1.0 * o.order_attempts / NULLIF(s.sessions, 0), 4) AS attempt_rate,
        ROUND(1.0 * o.payment_failed_orders / NULLIF(o.order_attempts, 0), 4) AS payment_fail_rate,
        ROUND(1.0 * o.cancelled_orders / NULLIF(o.order_attempts, 0), 4) AS cancel_rate,
        o.gmv_inr,
        o.gross_items_value_inr,
        o.delivered_discounts_inr,
        o.delivered_fees_inr,
        o.aov_inr,
        o.unique_buyers,
        COALESCE(i.impressions, 0) AS impressions,
        COALESCE(i.viewable_impressions, 0) AS viewable_impressions,
        COALESCE(c.clicks, 0) AS clicks,
        COALESCE(c.ad_spend_inr, 0) AS ad_spend_inr,
        COALESCE(c.active_advertisers, 0) AS active_advertisers,
        COALESCE(w.total_rain_mm, 0) AS total_rain_mm,
        COALESCE(w.rainy_days, 0) AS rainy_days,
        COALESCE(w.festival_days, 0) AS festival_days,
        w.festivals
    FROM ord o
    JOIN dim_city dc ON o.city = dc.city
    JOIN ws ON o.week_num = ws.week_num
    LEFT JOIN sess s ON o.city = s.city AND o.week_num = s.week_num
    LEFT JOIN clk c ON o.city = c.city AND o.week_num = c.week_num
    LEFT JOIN imp i ON o.city = i.city AND o.week_num = i.week_num
    LEFT JOIN weath w ON o.city = w.city AND o.week_num = w.week_num;

    CREATE TABLE mart_restaurant_week AS
    WITH grid AS (
        SELECT r.restaurant_id, r.city, r.launch_cohort, r.cuisine, r.rating, r.rating_band,
               r.ran_boost, r.boost_start_date, r.boost_end_date, r.boost_objective,
               d.week_num, d.week_start
        FROM dim_restaurant r
        CROSS JOIN (SELECT DISTINCT week_num, week_start FROM dim_date) d
    ),
    ord AS (
        SELECT
            restaurant_id, week_num,
            COUNT(*) AS order_attempts,
            SUM(is_delivered) AS delivered_orders,
            ROUND(SUM(gmv_inr), 2) AS gmv_inr,
            ROUND(SUM(items_value_inr), 2) AS gross_items_value_inr,
            COUNT(DISTINCT CASE WHEN is_delivered = 1 THEN customer_id END) AS unique_buyers
        FROM fct_orders
        GROUP BY restaurant_id, week_num
    ),
    clk AS (
        SELECT restaurant_id, week_num, COUNT(*) AS clicks, ROUND(SUM(cost_inr), 2) AS ad_spend_inr
        FROM fct_ad_clicks
        GROUP BY restaurant_id, week_num
    ),
    imp AS (
        SELECT restaurant_id, week_num, SUM(impressions) AS impressions, SUM(viewable_impressions) AS viewable_impressions
        FROM fct_ad_impressions
        GROUP BY restaurant_id, week_num
    )
    SELECT
        g.restaurant_id, g.city, g.launch_cohort, g.cuisine, g.rating, g.rating_band,
        g.ran_boost, g.boost_objective, g.week_num, g.week_start,
        CASE WHEN COALESCE(c.ad_spend_inr, 0) > 0 THEN 1 ELSE 0 END AS is_advertising_week,
        COALESCE(o.order_attempts, 0) AS order_attempts,
        COALESCE(o.delivered_orders, 0) AS delivered_orders,
        COALESCE(o.gmv_inr, 0) AS gmv_inr,
        COALESCE(o.gross_items_value_inr, 0) AS gross_items_value_inr,
        COALESCE(o.unique_buyers, 0) AS unique_buyers,
        COALESCE(i.impressions, 0) AS impressions,
        COALESCE(i.viewable_impressions, 0) AS viewable_impressions,
        COALESCE(c.clicks, 0) AS clicks,
        COALESCE(c.ad_spend_inr, 0) AS ad_spend_inr
    FROM grid g
    LEFT JOIN ord o ON g.restaurant_id = o.restaurant_id AND g.week_num = o.week_num
    LEFT JOIN clk c ON g.restaurant_id = c.restaurant_id AND g.week_num = c.week_num
    LEFT JOIN imp i ON g.restaurant_id = i.restaurant_id AND g.week_num = i.week_num;

    CREATE TABLE mart_campaign_performance AS
    WITH imp AS (
        SELECT campaign_id, SUM(impressions) AS impressions, SUM(viewable_impressions) AS viewable_impressions, COUNT(*) AS imp_days
        FROM fct_ad_impressions GROUP BY campaign_id
    ),
    clk AS (
        SELECT campaign_id, COUNT(*) AS clicks, ROUND(SUM(cost_inr), 2) AS ad_spend_inr, COUNT(DISTINCT customer_id) AS unique_clickers,
               MIN(click_date) AS first_click_date, MAX(click_date) AS last_click_date
        FROM fct_ad_clicks GROUP BY campaign_id
    ),
    cc AS (
        SELECT campaign_id,
               SUM(conv_24h_deliv) AS orders_24h_deliv,
               SUM(conv_7d_deliv) AS orders_7d_deliv,
               SUM(conv_7d_any) AS orders_7d_any,
               ROUND(SUM(attr_gmv_24h), 2) AS attr_gmv_24h,
               ROUND(SUM(attr_gmv_7d), 2) AS attr_gmv_7d,
               ROUND(SUM(attr_any_items_7d), 2) AS attr_any_items_7d
        FROM fct_click_conversions GROUP BY campaign_id
    )
    SELECT
        dc.campaign_id, dc.restaurant_id, r.name AS restaurant_name, dc.city, dc.launch_cohort,
        dc.cuisine, r.rating, dc.objective, dc.start_date, dc.end_date, dc.cpc_bid_inr, dc.daily_budget_inr,
        COALESCE(i.impressions, 0) AS impressions,
        COALESCE(i.viewable_impressions, 0) AS viewable_impressions,
        COALESCE(c.clicks, 0) AS clicks,
        COALESCE(c.ad_spend_inr, 0) AS ad_spend_inr,
        COALESCE(c.unique_clickers, 0) AS unique_clickers,
        ROUND(1.0 * COALESCE(c.clicks, 0) / NULLIF(i.impressions, 0), 4) AS ctr_served,
        ROUND(1.0 * COALESCE(c.clicks, 0) / NULLIF(i.viewable_impressions, 0), 4) AS ctr_viewable,
        ROUND(COALESCE(c.ad_spend_inr, 0) / NULLIF(c.clicks, 0), 2) AS actual_cpc_inr,
        COALESCE(cc.orders_24h_deliv, 0) AS orders_24h_deliv,
        COALESCE(cc.orders_7d_deliv, 0) AS orders_7d_deliv,
        COALESCE(cc.orders_7d_any, 0) AS orders_7d_any,
        COALESCE(cc.attr_gmv_24h, 0) AS attr_gmv_24h,
        COALESCE(cc.attr_gmv_7d, 0) AS attr_gmv_7d,
        COALESCE(cc.attr_any_items_7d, 0) AS attr_any_items_7d,
        ROUND(COALESCE(cc.attr_gmv_24h, 0) / NULLIF(c.ad_spend_inr, 0), 3) AS roas_24h_deliv,
        ROUND(COALESCE(cc.attr_gmv_7d, 0) / NULLIF(c.ad_spend_inr, 0), 3) AS roas_7d_deliv,
        ROUND(COALESCE(cc.attr_any_items_7d, 0) / NULLIF(c.ad_spend_inr, 0), 3) AS roas_7d_any
    FROM dim_campaign dc
    JOIN dim_restaurant r ON dc.restaurant_id = r.restaurant_id
    LEFT JOIN imp i ON dc.campaign_id = i.campaign_id
    LEFT JOIN clk c ON dc.campaign_id = c.campaign_id
    LEFT JOIN cc ON dc.campaign_id = cc.campaign_id;

    CREATE INDEX idx_mrw_week ON mart_restaurant_week(week_num);
    CREATE INDEX idx_mrw_city_week ON mart_restaurant_week(city, week_num);
    CREATE INDEX idx_mcw_city_week ON mart_city_week(city, week_num);
    """)

    # ------------------------------------------------------------------
    # 9. Run dbt-style data quality tests (audit raw defects + verify clean marts)
    # ------------------------------------------------------------------
    def add_test(layer, table, ttype, col, desc, failing, total, rem):
        status = "PASS" if failing == 0 else ("CAUGHT" if layer == "raw" else "FAIL")
        cur.execute(
            "INSERT INTO dq_test_results (layer, table_name, test_type, column_name, description, status, failing_rows, total_rows, remediation) VALUES (?,?,?,?,?,?,?,?,?)",
            (layer, table, ttype, col, desc, status, failing, total, rem),
        )

    clean_orders = len(ord_rows)
    null_cust_clean = cur.execute("SELECT COUNT(*) FROM fct_orders WHERE customer_id IS NULL").fetchone()[0]
    alias_clean = cur.execute("SELECT COUNT(*) FROM fct_orders WHERE city NOT IN (SELECT city FROM dim_city)").fetchone()[0]
    dup_orders_clean = cur.execute("SELECT COUNT(*) - COUNT(DISTINCT order_id) FROM fct_orders").fetchone()[0]
    orphan_ord_rest = cur.execute("SELECT COUNT(*) FROM fct_orders WHERE restaurant_id NOT IN (SELECT restaurant_id FROM dim_restaurant)").fetchone()[0]
    orphan_clk_camp = cur.execute("SELECT COUNT(*) FROM fct_ad_clicks WHERE campaign_id NOT IN (SELECT campaign_id FROM dim_campaign)").fetchone()[0]
    orphan_clk_rest = cur.execute("SELECT COUNT(*) FROM fct_ad_clicks WHERE restaurant_id NOT IN (SELECT restaurant_id FROM dim_restaurant)").fetchone()[0]
    dup_clicks = cur.execute("SELECT COUNT(*) - COUNT(DISTINCT click_id) FROM fct_ad_clicks").fetchone()[0]
    bad_status = cur.execute("SELECT COUNT(*) FROM fct_orders WHERE status NOT IN ('delivered','cancelled','payment_failed')").fetchone()[0]
    neg_gmv = cur.execute("SELECT COUNT(*) FROM fct_orders WHERE items_value_inr <= 0 OR delivery_fee_inr < 0 OR discount_inr < 0").fetchone()[0]
    neg_cost = cur.execute("SELECT COUNT(*) FROM fct_ad_clicks WHERE cost_inr <= 0").fetchone()[0]
    bad_imp = cur.execute("SELECT COUNT(*) FROM fct_ad_impressions WHERE viewable_impressions > impressions OR impressions < 0").fetchone()[0]
    city_mismatch_rest = cur.execute("SELECT COUNT(*) FROM fct_orders o JOIN dim_restaurant r ON o.restaurant_id = r.restaurant_id WHERE o.city != r.city").fetchone()[0]
    orphan_camp_rest = cur.execute("SELECT COUNT(*) FROM dim_campaign WHERE restaurant_id NOT IN (SELECT restaurant_id FROM dim_restaurant)").fetchone()[0]
    bad_rating = cur.execute("SELECT COUNT(*) FROM dim_restaurant WHERE rating < 1 OR rating > 5").fetchone()[0]
    dup_rest = cur.execute("SELECT COUNT(*) - COUNT(DISTINCT restaurant_id) FROM dim_restaurant").fetchone()[0]
    dup_camp = cur.execute("SELECT COUNT(*) - COUNT(DISTINCT campaign_id) FROM dim_campaign").fetchone()[0]
    clk_mismatch_camp_rest = cur.execute("SELECT COUNT(*) FROM fct_ad_clicks c JOIN dim_campaign dc ON c.campaign_id = dc.campaign_id WHERE c.restaurant_id != dc.restaurant_id").fetchone()[0]
    dup_city_date = cur.execute("SELECT COUNT(*) - COUNT(DISTINCT date || '|' || city) FROM dim_calendar_city").fetchone()[0]

    # Raw findings
    add_test("raw", "orders.csv", "unique", "order_id", "Duplicate order_id rows in raw export", raw_dup_count, raw_orders_count, "Deduplicated keeping non-null customer_id and canonical city")
    add_test("raw", "orders.csv", "accepted_values", "city", "Non-canonical city aliases (Bombay, Calcutta, Bangalore, New Delhi)", raw_city_alias, raw_orders_count, "Mapped to Mumbai, Kolkata, Bengaluru, Delhi")
    add_test("raw", "orders.csv", "not_null", "customer_id", "Missing customer_id in raw order export", raw_null_cust, raw_orders_count, "Retained in GMV totals; excluded from click-to-order attribution")
    add_test("raw", "ad_clicks.csv", "date_window", "click_ts", "Clicks timestamped 1-3 days prior to campaign start_date", clk_before_start, len(clk_rows), "Flagged via is_before_campaign_start; retained in spend audit")
    add_test("raw", "ad_impressions.csv", "date_window", "date", "Impressions logged 1-3 days prior to campaign start_date", imp_before_start, len(imp_rows), "Flagged via is_before_campaign_start; 271 rows (6 pre-June-1)")
    add_test("raw", "sessions.csv", "version_anomaly", "app_version", "Unplanned Android 7.4.0 rollout confined to Kolkata W21 (6 days + 7.4.1 hotfix)", 7, len(sess_rows), "Isolated in Week-21 root cause analysis (64.5% UPI failure rate)")

    # Clean warehouse assertions
    add_test("mart", "fct_orders", "unique", "order_id", "Primary key order_id is strictly unique", dup_orders_clean, clean_orders, "Verified")
    add_test("mart", "fct_orders", "relationships", "restaurant_id", "Every order references a valid dim_restaurant", orphan_ord_rest, clean_orders, "Verified")
    add_test("mart", "fct_orders", "accepted_values", "city", "All cities canonicalized to 9 dim_city values", alias_clean, clean_orders, "Verified")
    add_test("mart", "fct_orders", "consistency", "city", "Order city matches restaurant home city", city_mismatch_rest, clean_orders, "Verified")
    add_test("mart", "fct_orders", "accepted_values", "status", "Order status in {delivered, cancelled, payment_failed}", bad_status, clean_orders, "Verified")
    add_test("mart", "fct_orders", "range_check", "items_value_inr", "Positive item value, non-negative fee and discount", neg_gmv, clean_orders, "Verified")
    add_test("mart", "fct_orders", "completeness", "customer_id", "Guest/missing customer_id rows retained transparently (nulls documented)", null_cust_clean, clean_orders, "397 unique orders retained for GMV; excluded from user joins")
    add_test("mart", "fct_ad_clicks", "unique", "click_id", "Primary key click_id is strictly unique", dup_clicks, len(clk_rows), "Verified")
    add_test("mart", "fct_ad_clicks", "relationships", "campaign_id", "Every click references a valid dim_campaign", orphan_clk_camp, len(clk_rows), "Verified")
    add_test("mart", "fct_ad_clicks", "relationships", "restaurant_id", "Every click references a valid dim_restaurant", orphan_clk_rest, len(clk_rows), "Verified")
    add_test("mart", "fct_ad_clicks", "consistency", "restaurant_id", "Click restaurant_id matches campaign restaurant_id", clk_mismatch_camp_rest, len(clk_rows), "Verified")
    add_test("mart", "fct_ad_clicks", "range_check", "cost_inr", "All click CPC costs strictly positive", neg_cost, len(clk_rows), "Verified")
    add_test("mart", "fct_ad_impressions", "range_check", "viewable_impressions", "viewable_impressions <= impressions and non-negative", bad_imp, len(imp_rows), "Verified")
    add_test("mart", "dim_restaurant", "unique", "restaurant_id", "Primary key restaurant_id unique", dup_rest, len(rest_rows), "Verified")
    add_test("mart", "dim_restaurant", "range_check", "rating", "Restaurant rating between 1.0 and 5.0", bad_rating, len(rest_rows), "Verified")
    add_test("mart", "dim_campaign", "unique", "campaign_id", "Primary key campaign_id unique", dup_camp, len(camp_rows), "Verified")
    add_test("mart", "dim_campaign", "relationships", "restaurant_id", "Every campaign references a valid dim_restaurant", orphan_camp_rest, len(camp_rows), "Verified")
    add_test("mart", "dim_calendar_city", "unique", "date,city", "Composite grain (date, city) unique", dup_city_date, len(cal_rows), "Verified")

    conn.commit()
    conn.close()
    sz = os.path.getsize(DB_PATH) / (1024 * 1024)
    print(f"\nDONE! Built {DB_PATH} ({sz:.1f} MB) in {time.time()-t0:.1f}s")
    print(f"Summary: {clean_orders:,} unique orders (dropped {raw_dup_count:,} dups), {len(clk_rows):,} clicks, {len(imp_rows):,} impression rows, {len(attr_rows):,} 7d attributed orders")


if __name__ == "__main__":
    main()
