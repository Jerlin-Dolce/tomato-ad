# Tomato Ads: Is Restaurant Advertising Actually Incremental?

Complete, reproducible analytics project, causal inference study, executive dashboard, restaurant partner view, and read-only AI SQL analyst built strictly on `tomato_ads_v1.zip` (1,656,881 data rows, 9 Indian cities, 6 April – 4 October 2026).

## Key Findings

1. **Incremental ROAS is 0.56×, not 3.0×.** Sales' 3× headline comes from last-click attribution (3.12× 24h delivered, 3.79× 7d delivered, 4.01× 7d all attempts). Exploiting the staggered rollout (4 Early cities launched 1 June vs. 5 Late cities launched 27 July) yields **0.56× causal iROAS** (95% CI: 0.40×–0.72× matched adopters; 0.08×–1.04× city-level ITT). All 7 pre-launch event-study leads cross zero and placebo tests are null.
2. **Rating drives profitability.** Sub-3.6★ restaurants lose money (**−0.27× iROAS**); 4.5–4.9★ restaurants reach **0.87× iROAS** (1.10× marginal slope).
3. **Week-21 Kolkata dip (−20.9%, −₹3.96 L) was caused by Android v7.4.0 UPI errors, not rain.** UPI payment failure rate spiked to **64.47% (606/940)** on v7.4.0 vs. 1.44% baseline (**₹3.35 L direct loss, 84.6% of drop**). Hotfix v7.4.1 (Aug 30) restored normal rates (1.9%) immediately. Excluding v7.4.0, rain-to-failure correlation collapses from `+0.229` to **`−0.029`**.
4. **Data hygiene caught 6 production export issues:** 1,200 duplicate `order_id` rows, 369 aliased city names (`Bombay`, `Calcutta`, `Bangalore`, `New Delhi`), 400 blank `customer_id` rows, 368 pre-start clicks, 271 pre-start impressions, and the Kolkata-only `v7.4.0`/`v7.4.1` rollout.

## Reproduce

```bash
python3 scripts/build_db.py        # Builds clean star-schema SQLite DB (data/tomato_ads.db) + 24 DQ tests
python3 scripts/analyze_all.py     # Solves 15 Qs, DiD, Event Study, W21 decomposition, Optimiser, Forecast, Alerts
npm run dev                        # Starts Express + Vite server with POST /api/ask read-only AI SQL analyst
```

## API Evaluation Hook

`POST /api/ask` with `{"question": "..."}` returns:

```json
{
  "answer": "...",
  "value": 440228493,
  "sql": "SELECT ..."
}
```

- Opens SQLite with `{ readonly: true }` and `PRAGMA query_only = ON`.
- Refuses write/DDL/mutation prompts (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, multi-statement `;`, comments).
- Asks clarifying questions when a prompt is ambiguous (`value: null, sql: ""`).
- Grounded strictly in `semantic/metrics.yaml`.

## Project Layout

- `scripts/build_db.py` — ETL, deduplication, canonicalization, attribution windows, DQ tests
- `scripts/analyze_all.py` — 15 Qs, TWFE DiD, event study, heterogeneity, W21 forensics, bonus analyses
- `semantic/metrics.yaml` — Canonical semantic layer consumed by the AI analyst
- `server.ts` — Express API + read-only AI SQL analyst (`POST /api/ask`)
- `src/` — Executive Overview, Incrementality, Week-21 Cause, Ads Team, Restaurant View, 15 Questions, AI Analyst, Optimiser/Forecast/Alerts, Models & YAML, Print-Ready 2-Page CFO Memo
