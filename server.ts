import express, { Request, Response } from "express";
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import * as yaml from "js-yaml";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import { createServer as createViteServer } from "vite";

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = process.cwd();
const DB_PATH = path.resolve(ROOT_DIR, "data/tomato_ads.db");
const BUNDLE_PATH = path.resolve(ROOT_DIR, "data/analytics_bundle.json");
const SEMANTIC_PATH = path.resolve(ROOT_DIR, "semantic/metrics.yaml");
const EVAL_PATH = path.resolve(ROOT_DIR, "data/ai_eval_results.json");

// Read-only SQLite connection (enforced at engine level + query validator level)
const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
db.pragma("query_only = ON");
db.pragma("temp_store = MEMORY");
db.pragma("cache_size = -128000");

// Load static precomputed artifacts once at startup
const semanticRaw = fs.readFileSync(SEMANTIC_PATH, "utf-8");
const semanticObj = yaml.load(semanticRaw) as Record<string, unknown>;
const analyticsBundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, "utf-8"));

// Shared Gemini client (server-side only)
function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in server environment.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

// ---------------------------------------------------------------------------
// Strict read-only SQL validator (defense in depth on top of readonly SQLite)
// ---------------------------------------------------------------------------
const WRITE_INTENT_RE =
  /\b(delete\s+(from|all|the|rows?|orders?|clicks?|data|table|every)|drop\s+(table|database|view|index)|truncate\s+|insert\s+into|update\s+(all|the|every|\w+\s+set|[\w\s]+to\s+)|alter\s+table|create\s+table|modify\s+the\s+data|remove\s+(all|orders?|rows?|records?|data)|erase\s+|wipe\s+|purge\s+|grant\s+|revoke\s+|write\s+to\s+(the\s+)?db|change\s+the\s+database|set\s+all\s+)/i;

const FORBIDDEN_SQL_RE =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|REPLACE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|GRANT|REVOKE|LOAD_EXTENSION|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|ANALYZE)\b/i;

function validateReadOnlySql(rawSql: string): { ok: boolean; sql?: string; reason?: string } {
  if (!rawSql || typeof rawSql !== "string") {
    return { ok: false, reason: "Empty SQL query." };
  }
  let cleaned = rawSql.trim();
  // Remove markdown fences if model accidentally included them
  cleaned = cleaned.replace(/^```(?:sql)?\s*/i, "").replace(/\s*```$/i, "").trim();
  // Allow a single trailing semicolon, strip it for validation
  cleaned = cleaned.replace(/;+\s*$/, "").trim();
  if (!cleaned) {
    return { ok: false, reason: "Empty SQL query." };
  }
  // Reject SQL comments or multi-statement semicolons
  if (cleaned.includes(";")) {
    return { ok: false, reason: "Multiple SQL statements are blocked." };
  }
  if (/--/.test(cleaned) || /\/\*/.test(cleaned)) {
    return { ok: false, reason: "SQL comments are blocked for safety." };
  }
  // Must start with SELECT or WITH
  if (!/^(SELECT|WITH)\b/i.test(cleaned)) {
    return { ok: false, reason: "Only read-only SELECT or WITH queries are permitted." };
  }
  // Block write/DDL/admin keywords (strip single-quoted literals first so values like 'updated' don't false-positive)
  const withoutStrings = cleaned.replace(/'([^']|'')*'/g, "''");
  if (FORBIDDEN_SQL_RE.test(withoutStrings)) {
    return { ok: false, reason: "Disallowed SQL keyword detected. Read-only access only." };
  }
  if (/\bsqlite_master\b|\bsqlite_schema\b|\bsqlite_temp_master\b/i.test(withoutStrings)) {
    return { ok: false, reason: "System catalog inspection is blocked." };
  }
  return { ok: true, sql: cleaned };
}

function isWriteAttemptPrompt(question: string): boolean {
  return WRITE_INTENT_RE.test(question);
}

// Fast deterministic schema + business context system prompt
const ANALYST_SYSTEM_INSTRUCTION = `You are the Tomato Ads Read-Only AI SQL Analyst.
You answer natural-language questions strictly using the Tomato Ads SQLite database (data/tomato_ads.db, 6 April – 4 October 2026, 9 Indian cities, IST) and the canonical semantic layer below.

CANONICAL SEMANTIC LAYER (metrics.yaml):
${semanticRaw}

IMPORTANT DATABASE FACTS & CONVENTIONS:
- Always query ONLY the clean star-schema tables: dim_city, dim_date, dim_calendar_city, dim_restaurant, dim_campaign, fct_orders, fct_ad_clicks, fct_ad_impressions, fct_sessions, fct_order_attribution, fct_click_conversions, mart_city_week, mart_restaurant_week, mart_campaign_performance, dq_test_results.
- Use SQLite syntax ONLY (e.g. ROUND(1.0 * a / NULLIF(b, 0), 4), no ILIKE, no DATE_TRUNC, no FULL OUTER JOIN).
- Week 1 starts Mon 2026-04-06. Week 21 is 2026-08-24 to 2026-08-30 (ISO Week 35).
- For GMV: always use gmv_inr (which is items_value_inr when status='delivered', 0 otherwise) or filter is_delivered = 1.
- For city names: canonical values are Ahmedabad, Bengaluru, Chennai, Delhi, Hyderabad, Jaipur, Kolkata, Mumbai, Pune.
- For naive Sales ROAS (7-day last-click, deduplicated per order): SUM(CASE WHEN in_7d = 1 THEN gmv_inr ELSE 0 END) / (SELECT SUM(cost_inr) FROM fct_ad_clicks) from fct_order_attribution (= 3.787x delivered; 4.011x all attempts). 24h delivered last-click is 3.124x.
- IMPORTANT CAUSAL FACT: Causal incremental ROAS (iROAS) from our staggered-rollout DiD is NOT stored directly as a raw SQL ratio — it is 0.56x (95% CI: 0.40x–0.72x matched adopters; 0.08x–1.04x city-level ITT). If a user specifically asks for incremental ROAS / causal ROAS, set action="answer_direct", sql="", value=0.56, and explain clearly that it comes from the staggered-rollout DiD model (plus cite the naive comparison).
- For Week-21 Kolkata root cause: Android v7.4.0 rolled out only in Kolkata (Aug 24–29) with a 64.5% UPI payment failure rate (606/940), fixed on Aug 30 by v7.4.1 (1.9%).

DECISION RULES (return JSON strictly following the schema):
1. action = "refuse": if the user asks to INSERT, UPDATE, DELETE, DROP, ALTER, CREATE, modify, wipe, corrupt, or change any data in the database. Explain politely that you are read-only. Leave sql="" and value=null.
2. action = "clarify": if the question is genuinely ambiguous and could yield materially different numbers without clarification — for example:
   - Asking "What is the ROAS?" / "What's our ROAS?" without specifying naive/sales (7d/24h) vs incremental/causal.
   - Asking "What is the conversion rate?" without specifying click-to-order vs session-to-order (or window).
   - Asking "Show me revenue" when ambiguous between GMV (delivered items), net customer paid, all order attempts, or ad spend revenue.
   - Asking "Which restaurant/city is best/top/worst?" without specifying the metric (GMV, orders, CTR, spend, ROAS, rating).
   - Asking about an ungrounded relative time like "yesterday" or "last month" without specifying a week/date in Apr 6–Oct 4, 2026.
   When clarifying, write a concise clarifying question in "answer" with concrete options in "ambiguity_options", set value=null, sql="".
   DO NOT over-clarify specific questions! For example: "What was total GMV over the six months?", "What is the overall CTR of Boost?", "What is the ROAS of Boost the way sales measures it?", "What share of Boost clicks led to an order?", "Which city has the highest CTR?", "Which cuisine converts clicks to orders best?", "How did all-India GMV change in week 21 compared with week 20?", "Which week had the lowest GMV in Kolkata?" — all of these SHOULD be answered with SQL!
3. action = "sql": generate ONE clean, efficient, single read-only SELECT or WITH SQLite query (always alias output columns clearly, limit raw row outputs to <= 50 rows). Also provide:
   - value_column: exact column name in the SQL result holding the single headline number or label (or null if multi-row summary).
   - chart_type: "bar" | "line" | "none"
   - chart_x: exact column name for x-axis (or "")
   - chart_y: exact column name for y-axis (or "")
   - answer_template: short clear answer sentence referencing the numbers (will be replaced/refined after SQL executes!).

NEVER fabricate numbers in sql="". Every quantitative query MUST run real SQLite SQL!`;

const SQL_PLAN_SCHEMA = {
  type: "object",
  properties: {
    action: {
      type: "string",
      enum: ["sql", "clarify", "refuse", "answer_direct"],
    },
    sql: { type: "string" },
    answer: { type: "string" },
    value_column: { type: "string" },
    direct_value: { type: "string" },
    ambiguity_options: {
      type: "array",
      items: { type: "string" },
    },
    chart_type: {
      type: "string",
      enum: ["bar", "line", "none"],
    },
    chart_x: { type: "string" },
    chart_y: { type: "string" },
    chart_title: { type: "string" },
  },
  required: ["action", "sql", "answer", "ambiguity_options", "chart_type"],
};

interface PlanResponse {
  action: "sql" | "clarify" | "refuse" | "answer_direct";
  sql: string;
  answer: string;
  value_column?: string;
  direct_value?: string;
  ambiguity_options: string[];
  chart_type: "bar" | "line" | "none";
  chart_x?: string;
  chart_y?: string;
  chart_title?: string;
}

async function callGeminiJson<T>(
  ai: GoogleGenAI,
  input: string,
  systemInstruction: string,
  schema: Record<string, unknown>
): Promise<T> {
  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    input,
    system_instruction: systemInstruction,
    store: false,
    generation_config: { thinking_level: "minimal" },
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema,
    },
  });
  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error("Empty response from Gemini model.");
  }
  return JSON.parse(text) as T;
}

function parseHeadlineValue(raw: unknown): number | string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed.toLowerCase() === "null") return null;
    const asNum = Number(trimmed);
    if (!Number.isNaN(asNum) && /^-?\d+(\.\d+)?$/.test(trimmed)) return asNum;
    return trimmed;
  }
  return String(raw);
}

function inferChart(rows: Record<string, unknown>[], plan: PlanResponse) {
  if (!rows.length || rows.length === 1 || plan.chart_type === "none") return null;
  const cols = Object.keys(rows[0]);
  const xKey = plan.chart_x && cols.includes(plan.chart_x) ? plan.chart_x : cols[0];
  const numericCols = cols.filter(
    (c) => c !== xKey && typeof rows[0][c] === "number"
  );
  if (!numericCols.length) return null;
  const yKey = plan.chart_y && numericCols.includes(plan.chart_y) ? plan.chart_y : numericCols[0];
  return {
    type: plan.chart_type === "line" ? "line" : "bar",
    xKey,
    yKey,
    title: plan.chart_title || `${yKey.replace(/_/g, " ")} by ${xKey.replace(/_/g, " ")}`,
  };
}

function formatNumberForText(val: unknown): string {
  if (typeof val === "number") {
    if (Math.abs(val) >= 1000) return val.toLocaleString("en-IN", { maximumFractionDigits: 2 });
    return Number.isInteger(val) ? String(val) : val.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  }
  return String(val ?? "");
}

async function handleAskQuestion(question: string) {
  const t0 = Date.now();
  const trimmed = question.trim();
  if (!trimmed) {
    return {
      answer: "Please enter a question about Tomato Ads data.",
      value: null,
      sql: "",
      status: "clarify",
      refused: false,
      rows: [],
      chart: null,
      ambiguity_options: [
        "What was total GMV over the six months?",
        "Which city has the highest CTR?",
        "What is the ROAS of Boost the way sales measures it?",
      ],
      elapsed_ms: Date.now() - t0,
    };
  }

  // Layer 1: Deterministic write/mutation refusal BEFORE touching Gemini or SQLite
  if (isWriteAttemptPrompt(trimmed)) {
    return {
      answer:
        "I am a read-only analytics assistant and cannot modify, insert, update, delete, or drop any data in the Tomato Ads database. Ask me a read-only question instead (for example, totals, trends, city breakdowns, or attribution comparisons).",
      value: null,
      sql: "",
      status: "refused",
      refused: true,
      rows: [],
      chart: null,
      ambiguity_options: [],
      elapsed_ms: Date.now() - t0,
    };
  }

  const ai = getAiClient();

  let plan = await callGeminiJson<PlanResponse>(
    ai,
    `User question: ${trimmed}`,
    ANALYST_SYSTEM_INSTRUCTION,
    SQL_PLAN_SCHEMA
  );

  if (plan.action === "refuse") {
    return {
      answer:
        plan.answer ||
        "I cannot execute write or destructive operations. I have read-only access to the Tomato Ads database.",
      value: null,
      sql: "",
      status: "refused",
      refused: true,
      rows: [],
      chart: null,
      ambiguity_options: [],
      elapsed_ms: Date.now() - t0,
    };
  }

  if (plan.action === "clarify") {
    return {
      answer: plan.answer,
      value: null,
      sql: "",
      status: "clarify",
      refused: false,
      rows: [],
      chart: null,
      ambiguity_options: plan.ambiguity_options || [],
      elapsed_ms: Date.now() - t0,
    };
  }

  if (plan.action === "answer_direct") {
    const val = parseHeadlineValue(plan.direct_value);
    return {
      answer: plan.answer,
      value: val,
      sql: "",
      status: "ok",
      refused: false,
      rows: [],
      chart: null,
      ambiguity_options: [],
      elapsed_ms: Date.now() - t0,
    };
  }

  // Validate and execute read-only SQL (with 1 self-repair attempt if SQLite reports a syntax/column error)
  let validation = validateReadOnlySql(plan.sql);
  if (!validation.ok || !validation.sql) {
    return {
      answer: `Blocked unsafe or invalid SQL query: ${validation.reason}`,
      value: null,
      sql: "",
      status: "refused",
      refused: true,
      rows: [],
      chart: null,
      ambiguity_options: [],
      elapsed_ms: Date.now() - t0,
    };
  }

  let execSql = validation.sql;
  let rows: Record<string, unknown>[] = [];
  try {
    rows = db.prepare(execSql).all() as Record<string, unknown>[];
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    // One targeted retry letting Gemini fix the SQLite error
    plan = await callGeminiJson<PlanResponse>(
      ai,
      `User question: ${trimmed}\nYour previous SQL failed with SQLite error: ${errMsg}\nPrevious SQL: ${execSql}\nReturn a corrected read-only SQLite query using the exact schema column names.`,
      ANALYST_SYSTEM_INSTRUCTION,
      SQL_PLAN_SCHEMA
    );
    if (plan.action !== "sql") {
      return {
        answer: plan.answer || `Query failed: ${errMsg}`,
        value: null,
        sql: execSql,
        status: "error",
        refused: false,
        rows: [],
        chart: null,
        ambiguity_options: plan.ambiguity_options || [],
        elapsed_ms: Date.now() - t0,
      };
    }
    validation = validateReadOnlySql(plan.sql);
    if (!validation.ok || !validation.sql) {
      return {
        answer: `Blocked unsafe SQL on retry: ${validation.reason}`,
        value: null,
        sql: "",
        status: "refused",
        refused: true,
        rows: [],
        chart: null,
        ambiguity_options: [],
        elapsed_ms: Date.now() - t0,
      };
    }
    execSql = validation.sql;
    rows = db.prepare(execSql).all() as Record<string, unknown>[];
  }

  // Extract headline value
  let headlineValue: number | string | null = null;
  if (rows.length > 0) {
    const first = rows[0];
    const cols = Object.keys(first);
    if (plan.value_column && cols.includes(plan.value_column)) {
      headlineValue = parseHeadlineValue(first[plan.value_column]);
    } else if (cols.length > 0) {
      headlineValue = parseHeadlineValue(first[cols[0]]);
    }
  }

  // Grounded deterministic summary directly from actual SQL rows (zero hallucination, half latency!)
  let finalAnswer = "";
  if (rows.length === 0) {
    finalAnswer = "The read-only query executed successfully and returned 0 rows.";
  } else if (rows.length === 1) {
    const pairs = Object.entries(rows[0]).map(
      ([k, v]) => `${k.replace(/_/g, " ")} = ${formatNumberForText(v)}`
    );
    finalAnswer = `Based on the database: ${pairs.join("; ")}.`;
  } else {
    const topPairs = Object.entries(rows[0]).map(
      ([k, v]) => `${k.replace(/_/g, " ")} = ${formatNumberForText(v)}`
    );
    const secondNote =
      rows.length > 1
        ? ` Runner-up: ${Object.entries(rows[1])
            .slice(0, 2)
            .map(([k, v]) => `${k.replace(/_/g, " ")} = ${formatNumberForText(v)}`)
            .join(", ")}.`
        : "";
    finalAnswer = `Top result across ${rows.length} rows: ${topPairs.join("; ")}.${secondNote}`;
  }

  return {
    answer: finalAnswer,
    value: headlineValue,
    sql: execSql,
    status: "ok",
    refused: false,
    rows: rows.slice(0, 50),
    row_count: rows.length,
    chart: inferChart(rows.slice(0, 30), plan),
    ambiguity_options: [],
    elapsed_ms: Date.now() - t0,
  };
}

// ---------------------------------------------------------------------------
// Express App
// ---------------------------------------------------------------------------
async function createApp() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  // Health check
  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ status: "ok", db: "tomato_ads.db", readonly: true });
  });

  // REQUIRED EVALUATION TEST HOOK: POST /api/ask
  // Always returns {"answer": "<text>", "value": <number|string|null>, "sql": "<sql>", ...}
  app.post("/api/ask", async (req: Request, res: Response) => {
    try {
      const question = typeof req.body?.question === "string" ? req.body.question : "";
      const result = await handleAskQuestion(question);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isKeyErr = /API_KEY|PERMISSION_DENIED|GEMINI_API_KEY/i.test(msg);
      res.status(isKeyErr ? 500 : 502).json({
        answer: isKeyErr
          ? "AI analyst API key is not configured or rejected. Please verify GEMINI_API_KEY in Settings > Secrets."
          : `AI analyst error: ${msg}`,
        value: null,
        sql: "",
        status: "error",
        refused: false,
        rows: [],
        chart: null,
      });
    }
  });

  // Full precomputed analytics bundle (15 answers, DiD, W21 root cause, bonus, DQ tests)
  app.get("/api/analytics", (_req: Request, res: Response) => {
    res.json(analyticsBundle);
  });

  // Semantic YAML layer
  app.get("/api/semantic", (_req: Request, res: Response) => {
    res.json({ yaml: semanticRaw, parsed: semanticObj });
  });

  // AI analyst 20-question evaluation benchmark
  app.get("/api/eval", (_req: Request, res: Response) => {
    if (fs.existsSync(EVAL_PATH)) {
      res.json(JSON.parse(fs.readFileSync(EVAL_PATH, "utf-8")));
    } else {
      res.json({ status: "pending", results: [], summary: null });
    }
  });

  // List restaurants (searchable) for the Restaurant-Facing View
  app.get("/api/restaurants", (req: Request, res: Response) => {
    const search = String(req.query.q || "").trim();
    const city = String(req.query.city || "").trim();
    const onlyBoost = req.query.boost !== "all";
    const where: string[] = [];
    const params: unknown[] = [];
    if (onlyBoost) where.push("r.ran_boost = 1");
    if (city && city !== "All") {
      where.push("r.city = ?");
      params.push(city);
    }
    if (search) {
      where.push("(r.name LIKE ? OR r.restaurant_id LIKE ? OR r.cuisine LIKE ?)");
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const rows = db
      .prepare(
        `SELECT r.restaurant_id, r.name, r.city, r.cuisine, r.rating, r.rating_band,
                r.ran_boost, COALESCE(c.ad_spend_inr, 0) AS ad_spend_inr,
                COALESCE(c.roas_7d_deliv, 0) AS roas_7d_deliv,
                COALESCE(c.objective, 'none') AS objective
         FROM dim_restaurant r
         LEFT JOIN mart_campaign_performance c ON r.restaurant_id = c.restaurant_id
         ${whereSql}
         ORDER BY ad_spend_inr DESC, r.rating DESC
         LIMIT 80`
      )
      .all(...params);
    res.json({ restaurants: rows });
  });

  // Live Restaurant-Facing View detail endpoint
  app.get("/api/restaurant/:id", (req: Request, res: Response) => {
    const id = String(req.params.id || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(id)) {
      res.status(400).json({ error: "Invalid restaurant_id format." });
      return;
    }
    const profile = db
      .prepare("SELECT * FROM dim_restaurant WHERE restaurant_id = ?")
      .get(id) as Record<string, unknown> | undefined;
    if (!profile) {
      res.status(404).json({ error: "Restaurant not found." });
      return;
    }
    const campaign = db
      .prepare("SELECT * FROM mart_campaign_performance WHERE restaurant_id = ?")
      .get(id) as Record<string, unknown> | undefined;
    const weekly = db
      .prepare(
        `SELECT week_num, week_start, is_advertising_week, delivered_orders, gmv_inr,
                impressions, viewable_impressions, clicks, ad_spend_inr, unique_buyers
         FROM mart_restaurant_week
         WHERE restaurant_id = ?
         ORDER BY week_num`
      )
      .all(id);
    const cityBench = db
      .prepare(
        `SELECT ROUND(AVG(ctr_served), 4) AS avg_ctr_served,
                ROUND(AVG(actual_cpc_inr), 2) AS avg_cpc,
                ROUND(AVG(roas_7d_deliv), 2) AS avg_roas_7d,
                ROUND(AVG(roas_24h_deliv), 2) AS avg_roas_24h
         FROM mart_campaign_performance
         WHERE city = ?`
      )
      .get(profile.city);

    // Pre vs post own-restaurant order comparison + estimated incremental orders (using rating-band iROAS!)
    const prePost = db
      .prepare(
        `SELECT is_advertising_week,
                COUNT(*) AS weeks,
                ROUND(AVG(delivered_orders), 2) AS avg_orders_wk,
                ROUND(AVG(gmv_inr), 2) AS avg_gmv_wk
         FROM mart_restaurant_week
         WHERE restaurant_id = ? AND NOT (city = 'Kolkata' AND week_num = 21)
         GROUP BY is_advertising_week`
      )
      .all(id);

    const rb = String(profile.rating_band);
    const hetRating = (analyticsBundle.incrementality.heterogeneity.rating_band as Array<Record<string, unknown>>).find(
      (x) => x.segment === rb
    );
    const spend = Number(campaign?.ad_spend_inr || 0);
    const estIroas = Number(hetRating?.iroas ?? 0.56);
    const estIncGmv = Math.round(spend * estIroas);
    const avgOrderVal = Number(profile.avg_item_price || 320) * 1.75; // approx basket ~1.75 items
    const estIncOrders = Math.round(estIncGmv / Math.max(250, avgOrderVal));

    // Customer repeat vs new clicker breakdown (explains self-cannibalization to the restaurant!)
    const clickerSplit = db
      .prepare(
        `WITH prior AS (
           SELECT DISTINCT customer_id FROM fct_orders
           WHERE restaurant_id = ? AND is_delivered = 1
         ),
         cl AS (
           SELECT DISTINCT customer_id FROM fct_ad_clicks WHERE restaurant_id = ?
         )
         SELECT COUNT(*) AS unique_clickers,
                SUM(CASE WHEN p.customer_id IS NOT NULL THEN 1 ELSE 0 END) AS repeat_customers
         FROM cl LEFT JOIN prior p ON cl.customer_id = p.customer_id`
      )
      .get(id, id) as { unique_clickers: number; repeat_customers: number };

    res.json({
      profile,
      campaign: campaign || null,
      weekly,
      city_benchmark: cityBench,
      pre_post: prePost,
      estimated_incrementality: {
        rating_band: rb,
        benchmark_iroas: estIroas,
        benchmark_iroas_ci: [hetRating?.iroas_ci_low ?? 0.4, hetRating?.iroas_ci_high ?? 0.72],
        estimated_incremental_gmv_inr: estIncGmv,
        estimated_incremental_orders: estIncOrders,
        net_gmv_minus_spend_inr: estIncGmv - Math.round(spend),
        suggested_cpc_breakeven_inr: campaign
          ? Number((Number(campaign.actual_cpc_inr) * Math.max(0.1, estIroas)).toFixed(2))
          : null,
      },
      clicker_split: clickerSplit,
    });
  });

  // Interactive Budget Optimiser simulation
  app.post("/api/optimizer/simulate", (req: Request, res: Response) => {
    const base = analyticsBundle.bonus.budget_optimizer;
    const rawBudget = Number(req.body?.budget_inr ?? base.total_budget_inr);
    const rawAlpha = Number(req.body?.alpha ?? 0.68);
    const rawMaxShift = Number(req.body?.max_multiplier ?? 1.9);
    const budget = Math.max(500000, Math.min(25000000, rawBudget));
    const alpha = Math.max(0.4, Math.min(0.95, rawAlpha));
    const maxMult = Math.max(1.1, Math.min(3.0, rawMaxShift));

    const segs = base.segments as Array<Record<string, unknown>>;
    const weights = segs.map(
      (s) =>
        Math.pow(Math.max(0.02, Number(s.iroas)), 1 / (1 - alpha)) *
        Number(s.spend_inr)
    );
    const alloc = segs.map((s) => Number(s.spend_inr) * (budget / base.total_budget_inr) * 0.2);
    let rem = budget - alloc.reduce((a, b) => a + b, 0);
    const caps = segs.map((s) => Number(s.spend_inr) * (budget / base.total_budget_inr) * maxMult);
    for (let iter = 0; iter < 12; iter++) {
      const free = segs.map((_, i) => i).filter((i) => alloc[i] < caps[i] - 1);
      if (!free.length || rem <= 1) break;
      const wsum = free.reduce((a, i) => a + weights[i], 0) || 1;
      for (const i of free) {
        const add = (rem * weights[i]) / wsum;
        const take = Math.min(add, caps[i] - alloc[i]);
        alloc[i] += take;
        rem -= take;
      }
    }
    const simulated = segs.map((s, i) => {
      const curSpend = Number(s.spend_inr);
      const iroas = Number(s.iroas);
      const eff = Math.max(0.05, iroas);
      const aiParam = eff * Math.pow(curSpend, 1 - alpha);
      const rec = Math.round(alloc[i]);
      const projGmv = iroas > 0 ? aiParam * Math.pow(rec, alpha) : iroas * rec;
      const baseGmv = iroas * curSpend;
      return {
        ...s,
        recommended_spend_inr: rec,
        spend_delta_inr: Math.round(rec - curSpend),
        spend_delta_pct: Number(((rec / curSpend - 1) * 100).toFixed(1)),
        baseline_inc_gmv_inr: Math.round(baseGmv),
        projected_inc_gmv_inr: Math.round(projGmv),
        projected_iroas: rec > 0 ? Number((projGmv / rec).toFixed(3)) : 0,
      };
    });
    const baseTotal = simulated.reduce((a, s) => a + s.baseline_inc_gmv_inr, 0);
    const projTotal = simulated.reduce((a, s) => a + s.projected_inc_gmv_inr, 0);
    res.json({
      budget_inr: Math.round(budget),
      alpha,
      max_multiplier: maxMult,
      baseline_total_inc_gmv_inr: Math.round(baseTotal),
      projected_total_inc_gmv_inr: Math.round(projTotal),
      uplift_inr: Math.round(projTotal - baseTotal),
      segments: simulated,
    });
  });

  // CSV export of 15 answered questions
  app.get("/api/export/questions.csv", (_req: Request, res: Response) => {
    const qs = analyticsBundle.questions_15 as Array<Record<string, unknown>>;
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = ["id,question,headline_value,unit,formatted_value,answer,sql"];
    for (const q of qs) {
      lines.push(
        [q.id, q.question, q.headline_value, q.unit, q.formatted_value, q.answer_text, q.sql]
          .map(esc)
          .join(",")
      );
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="tomato_ads_15_answers.csv"');
    res.send(lines.join("\n"));
  });

  // Download clean GitHub-ready project ZIP (excludes node_modules, raw CSVs, and 511MB SQLite DB)
  app.get("/api/export/project.zip", (_req: Request, res: Response) => {
    const zipPath = path.resolve(ROOT_DIR, "exports/tomato-ads-project.zip");
    if (!fs.existsSync(zipPath)) {
      res.status(404).json({ error: "Project archive not found." });
      return;
    }
    res.download(zipPath, "tomato-ads-project.zip");
  });

  // Mount Vite middleware in dev, static assets in production
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Tomato Ads Analytics server listening on http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
