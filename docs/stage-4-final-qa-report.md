# Stage 4.4 & 4.5 — Final QA Report

**Project:** SalesIQ-AI / Data Analytics Hub (`C:\Users\ingwa\OneDrive\Desktop\SalesIQ-AI`)
**Scope:** AI Dashboards (Stage 4.4) and Business Recommendations (Stage 4.5)
**Date:** 2026-12-01
**Environment:** Windows, FastAPI + pandas backend on `127.0.0.1:8000`, Vite/React frontend on `localhost:5173`
**Tools:** pytest, pandas (independent calculation), TypeScript/Vite build, oxlint, Playwright driving the installed Chrome (headless, free — no paid tools or API keys)

---

## 1. Executive summary

| Metric | Count |
| --- | --- |
| Checks executed | **215** |
| Passed | **215** |
| Failed | **0** |
| Defects found and fixed, then retested | **7** |
| Checklist features completed and retested | **2** (KPI configuration editor, mobile status pill) |
| Blocked / not tested | **0** |

The previously reported review-persistence problem was verified end to end through a real browser refresh, navigation, dataset-version switching and a backend process restart against a temporary database. The KPI configuration gap found in the first QA pass was then implemented and verified with 27 browser checks, two new backend tests and a restart-persistence run.

**Verdict in one line:** Stage 4.4 and Stage 4.5 are ready to complete; the project is ready to proceed to Reports and Exports.

---

## 2. Stage 4.4 test results

| # | Test | Expected | Actual | Result | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | Dashboard generation | Generated widgets match the brief and use real calculations | 8 widgets; revenue, growth, orders, top product, trend, product, city and category cards; values matched independent pandas totals | **PASS** | `qa/screenshots/01-generated.png`, API probe |
| 1a | Brief: "total revenue, total orders, monthly trends, top 5 products, city-wise revenue" | Matching KPIs/charts, top 5 | Revenue ₹1,33,686; 20 orders; trend chart; product/city charts; product limit = 5 | **PASS** | Browser `Product chart limited to top 5 — limit=5` |
| 1b | Unsupported metric / missing column | Graceful message, no fabricated value | Text measure → "not numeric enough to aggregate."; missing mapped column → HTTP 400 with a clear message | **PASS** | API probe |
| 2 | Add widgets | KPI and chart added without regenerating; KPI configuration opens; count updates | Both add correctly (8 → 9 → 10), count updates, and every KPI card opens with Metric/Aggregate/Format/Decimals controls | **PASS** | `qa/qa_kpi_editor.py` |
| 3 | KPI editing | Edit icon, metric/column, sum/avg/count/distinct/min/max, currency/number/percent, decimals, recalculation, invalid aggregation | All six aggregations and three formats work; count 20, average unit price ₹6,284.80, distinct cities 4, min ₹0.00, max ₹55,000.00; decimal places applied; invalid aggregation rejected with HTTP 422; manual titles preserved | **PASS** | `08-kpi-editor.png`, 27 browser checks, 2 pytest tests |
| 4 | Chart editing | Line, area, bar, horizontal bar, donut; X, measure, aggregation, grouping, limit; auto titles; custom titles preserved | All five types render; X/measure/aggregation/grouping/limit recalculate; auto titles follow the axis; a manually edited title survives type and aggregation changes | **PASS** | Browser chart-editing checks |
| 5 | Widget management | Move up/down, resize, hide/unhide, remove, add after removal; layout intact | All actions work; order, width and visibility preserved | **PASS** | Browser widget checks |
| 6 | Dashboard name | Visible border, clear label, editable, concise generated title, full description separate, long names do not overlap, rename/save | Border and visible "Dashboard name" label present; long brief yields "Sales performance dashboard"; 80-character names do not overlap the buttons; rename and save work | **PASS** | `01-generated.png`, `03-saved.png` |
| 7 | Original/Cleaned switch | Automatic recalculation, correct version/rows/revenue, layout/name/settings preserved, no stale values | Switching recalculated ₹1,33,686 → ₹1,37,686 and 30.1% → 16.5%; rows 20 → 22; name, order, widths and settings preserved; board marked as a draft | **PASS** | Browser version-switch checks |
| 8 | Dashboard persistence | Save, list, rename, reopen, refresh, navigate, backend restart, delete, dataset association | All passed; a saved **custom KPI** (metric, aggregation, format, decimals, title) also survived a backend process restart | **PASS** | Browser + isolated restart test |

### Notes on Test 1
- "Monthly" in the brief prioritises the time-trend chart, but the chart plots the raw date column. Month/week bucketing is not part of the current chart schema; this is a documented scope limitation, not a crash or fabricated result.
- No fabricated data was observed: datasets without revenue/price/quantity never produced a revenue KPI.

### KPI editor details
- New declarative `KpiSpec { column, aggregation, format, decimals }`; columns may be a real numeric column, `__revenue__` or row count.
- Supported aggregations: sum, average, count, distinct count, minimum, maximum. Distinct count also works on text columns.
- Formats: currency, number, percentage; decimals 0–4.
- The editor is available on generated KPI cards (starting from a "Preset" option) and on newly added cards.
- Auto titles follow the metric/aggregation until the user types a custom title.

---

## 3. Stage 4.5 test results

| # | Test | Expected | Actual | Result | Evidence |
| --- | --- | --- | --- | --- | --- |
| 9 | Recommendation generation | Real evidence, growth/decline, concentration, duplicates, extremes, priorities, actions, no unsupported claims | All five rules produced evidence that matched independent pandas calculations; priorities followed the documented thresholds | **PASS** | Section 5 |
| 10 | Filters | Categories, priorities, review statuses, counts agree | All categories, Growth, Product, Concentration, Data quality and all priority/status filters agreed with displayed cards ("Showing N of M") | **PASS** | Browser filter checks |
| 11 | Review controls | Acknowledge, dismiss, reset, timestamps, counters, labels | Status labels, summary counters and reviewed timestamps updated correctly; Reset and Reopen restored Open | **PASS** | Browser review checks |
| 12 | Review persistence | Refresh, navigate, backend restart, version switch; SQLite; stable IDs | Acknowledged and dismissed states survived a real browser refresh, page navigation, a dataset-version round trip and a **backend process restart** | **PASS** | Restart test (section 6) |
| 13 | Original/Cleaned recommendations | Recalculate, correct version/rows, duplicates disappear, values reflect data, separate review states, no stale cache | 22 → 20 rows; duplicate recommendation present only on Original; Laptop 39.9% → 41.1%; growth 16.5% → 30.1%; review status restored per version | **PASS** | Section 5 and browser |
| 14 | Recommendations UI | Tab borders, active styling, Supporting Calculations visibility, show/hide, responsive cards, no overlap | Borders on every tab including All categories; active tab green; button visible; panel expands/collapses; cards stack cleanly | **PASS** | `05-recommendations.png`, `07-mobile-recommendations.png` |
| 15 | Analysis status indicator | Awaiting analysis, Analysing, complete with timestamp, failed; both pages | All four states verified in the browser on both pages, and the pill is now visible on mobile | **PASS** | `qa/qa_status_states.py`, `qa/qa_kpi_editor.py` |

### Observation on Test 13 (not a failure)
On the **Original** data, `Category` contains both `home` and `Home`. Grouping is case-sensitive, so the lowercase `home` group appears to fall 100% versus the previous period. The claim is supported by the literal values and disappears after cleaning; normalising category case before recommendations would make the wording less alarming.

---

## 4. Bugs found and fixed

| # | Issue | Root cause | Files modified | Fix | Retest |
| --- | --- | --- | --- | --- | --- |
| 1 | Switching Original/Cleaned left stale KPI/chart values | Preview uniqueness key covered only widget shapes, not version/mapping/filters | `frontend/src/pages/ai-dashboards-page.tsx` | `previewKey()` includes version, mapping and filters | ₹1,33,686 → ₹1,37,686 and back → **PASS** |
| 2 | Dashboard name became a truncated description | `suggest_name()` returned the first 80 characters of any brief | `backend/app/services/dashboards.py` | Short briefs remain titles; long briefs become a concise title | New pytest + browser **PASS** |
| 3 | "top 5 products" produced 8 products | The brief was only used for ordering, never for limits | `backend/app/services/dashboards.py` | Parse `top N` and apply it to grouped charts (bounded 1–50) | New pytest + browser limit=5 **PASS** |
| 4 | Status pill stuck on "Awaiting analysis" | It depended on the analytics-page query, which is only populated after mapping confirmation | `dataset-selector.tsx`, `ai-dashboards-page.tsx`, `recommendations-page.tsx` | Selector accepts `analyzedAt` / `analyzing` / `failed`; both pages pass their calculation timestamp and state | `Analyzed Just now` on both pages **PASS** |
| 5 | Dashboard name input had no visible border or label | `border-transparent` and only an `aria-label` | `frontend/src/pages/ai-dashboards-page.tsx` | Always-visible input border and a visible "Dashboard name" label | Browser computed style **PASS** |
| 6 | Line/area charts titled "… over time" with a non-date X axis | Title helper ignored the mapped date column | `frontend/src/pages/ai-dashboards-page.tsx` | "over time" only when X is the mapped date; otherwise "… by X" | Browser `Revenue by Product` **PASS** |
| 7 | Failed calculation did not show "Analysis failed" | No failure state existed in the selector | `frontend/src/pages/ai-dashboards-page.tsx` | Dedicated `analysisFailed` state set on generate/preview failure | Status probe on both pages **PASS** |
| 8 | KPI cards could not be configured (checklist Tests 2–3) | Stage 4.4 only supported preset KPI ids; no declarative KPI spec or controls | `backend/app/schemas/dashboards.py`, `backend/app/services/dashboards.py`, `frontend/src/lib/dashboards.ts`, `frontend/src/lib/format.ts`, `frontend/src/components/dashboards/dashboard-widget-card.tsx`, `frontend/src/pages/ai-dashboards-page.tsx` | Added `KpiSpec`, `compute_custom_kpi`, formatting/decimals, metric/aggregation/format/decimal controls, auto titles, and recalculation | 27 browser checks + 2 pytest tests + restart test **PASS** |
| 9 | Analysis status was hidden below 640 px | `hidden sm:inline-flex` on the status span | `frontend/src/components/analytics/dataset-selector.tsx` | Always rendered; verified at 390 px with no overflow | `qa/qa_kpi_editor.py` **PASS** |

No working module was rewritten, no feature was removed and no test was weakened. Regression tests added:
- `backend/tests/test_stage4_4.py::test_long_description_gets_concise_name_and_top_n_limit`
- `backend/tests/test_stage4_4.py::test_custom_kpi_configuration_aggregations_and_persistence`
- `backend/tests/test_stage4_4.py::test_custom_kpi_rejects_unsupported_aggregation`
- Playwright harnesses under `qa/` for the frontend fixes.

---

## 5. Data accuracy

Independently calculated from the stored CSV files with pandas (no application code), then compared with the live API and UI.

| Measure | Original (independent) | Original (app) | Cleaned (independent) | Cleaned (app) |
| --- | --- | --- | --- | --- |
| Rows | 22 | 22 | 20 | 20 |
| Total revenue (price × quantity) | 137,686 | 137,686 | 133,686 | 133,686 |
| Revenue growth (last 9 days vs previous 9) | +16.48% | +16.5% | +30.11% | +30.1% |
| Latest-period revenue | 44,491 | 44,491 | 44,491 | 44,491 |
| Previous-period revenue | 38,195 | 38,195 | 34,195 | 34,195 |
| Laptop share of revenue | 39.95% | 39.9% | 41.14% | 41.1% |
| Top-three product share | 62.1% | 62.1% | 63.96% | 64.0% |
| Exact duplicate rows | 2 (9.1%) | 2 (9.1%) | 0 | 0 |
| Distinct orders | 20 | 20 | 20 | 20 |
| Average unit price | — | — | 6,284.80 | ₹6,284.80 |
| Minimum unit price | 299.00 | ₹299.00 | 0.00 | ₹0.00 |
| Maximum unit price | 55,000.00 | ₹55,000.00 | 55,000.00 | ₹55,000.00 |
| Distinct cities | 4 | 4 | 4 | 4 |
| Extreme values (>3× IQR) | — | not raised | 2 (10.0%) | 10.0% |

Recommendation categories observed:
- **Original:** Product, Growth ×2, Concentration, Data quality.
- **Cleaned:** Product, Growth ×2, Concentration, Data quality (extreme values replaces duplicates).

The application's figures matched the independently calculated values in every comparison. No fabricated number was found.

---

## 6. Persistence results

| Scenario | Dashboard layout/settings | Recommendation review |
| --- | --- | --- |
| Browser refresh | **PASS** — saved list and reopened board keep widgets, titles, widths and values | **PASS** — Acknowledged/Dismissed survive |
| Navigate away and return | **PASS** | **PASS** |
| Backend process restart (isolated temporary DB) | **PASS** — name, widget count and KPI values survived; a configured KPI kept its metric, aggregation, format, decimals and title | **PASS** — `acknowledged` and `dismissed` restored with timestamps |
| Dataset switching | **PASS** — dashboards listed per dataset | **PASS** — recommendations recalculated for the selected dataset |
| Dataset-version switching | **PASS** — values recalculated, layout retained, board marked draft; custom KPI min changed ₹0.00 ↔ ₹299.00 | **PASS** — review status restored; Original and Cleaned keep separate statuses |

The restart test used a separate FastAPI instance on port 8010 with `DATA_DIR` pointing at a temporary folder, so the developer server and the real library were untouched. The temporary data was deleted afterwards; the real database contains only the original 5 datasets, 2 dashboards and 1 pre-existing review.

---

## 7. Build and code quality

| Check | Command | Result |
| --- | --- | --- |
| Backend test suite | `python -m pytest tests -q` | **77 passed**, 1 warning (Starlette deprecation) |
| Frontend type-check + production build | `npm run build` | **PASS** (TypeScript clean, Vite built in ~4 s) |
| Bundle size | same | 1,270 kB JS / 355 kB gzip — chunk-size warning only |
| Lint | `npm run lint` | **0 errors**, 26 warnings (pre-existing React Compiler guidance) |
| Browser console errors | Playwright listener | **0** |
| Unhandled page exceptions | Playwright listener | **0** |
| Failed network requests | Playwright listener | **0** |
| Frontend unit tests | `package.json` | No test script configured; Playwright harnesses provide UI regression coverage |

Independent regression smoke test (all rendered, no console errors): Dashboard, Upload data, Datasets, Data cleaning, Analytics, Forecasting, Insights, AI Assistant, Help, plus the sidebar navigation.

---

## 8. Remaining issues

1. **No month/week bucketing for "monthly" briefs.** The trend chart plots the raw date column. Honest, but not literally monthly. A future chart-spec `granularity` field would close this.
2. **Case-sensitive category grouping** can produce a dramatic but literal "home revenue fell 100%" on raw data that contains `home` and `Home`; cleaning resolves it.
3. **No frontend unit-test framework.** The Playwright harnesses (`qa/qa_browser.py`, `qa/qa_kpi_editor.py`, `qa/qa_status_states.py`, `qa/qa_edge_cases.py`) are the frontend regression protection.
4. **Playwright is dev-only** and installed in `backend/.venv`; it is not pinned in `requirements.txt`. Add it to a QA requirements file if these tests should run in CI.
5. **Line/area charts require a date X axis**, and grouping by the same column as X is rejected with a clear message. This is intentional validation, not a defect.

---

## 9. Final verdict

- **Stage 4.4 (AI Dashboards): READY to complete.** Generation, KPI configuration, chart editing, layout management, version recalculation and persistence are all implemented and verified.
- **Stage 4.5 (Business Recommendations): READY to complete.** All checks passed, including real browser persistence and a backend-restart test.
- **Reports and Exports: ready to start.** The only recommended follow-up before or alongside that work is month/week bucketing for trend charts.

### Test artifacts
- `qa/qa_browser.py` — 76 real-browser checks across Stage 4.4/4.5, responsive layout and regression routes
- `qa/qa_kpi_editor.py` — 27 checks for KPI configuration, persistence and mobile status
- `qa/qa_status_states.py` — loading / complete / failed status states
- `qa/qa_edge_cases.py` — 10 messy/edge datasets plus invalid-input and restart-persistence checks
- `qa/screenshots/` — generated dashboard, KPI editor, saved state, recommendations, tablet and mobile screenshots, `results.json`
