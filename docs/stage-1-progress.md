# Stage 1 progress — Foundation & UI shell

Status: **complete, awaiting approval before Stage 2.**

## Scope delivered

### Project setup
- [x] `frontend/` created with Vite + React + TypeScript
- [x] `backend/` created as a FastAPI application package
- [x] Free dependencies installed and pinned (`package.json`, `requirements.txt`)
- [x] Tailwind CSS, PostCSS, `@/*` alias and `/api` dev proxy configured
- [x] Design tokens for surfaces, brand colour and chart palette
- [x] Root `.gitignore` covering both apps

### Interface
- [x] Application shell with fixed desktop sidebar, collapsible rail (persisted
      in `localStorage`) and a mobile slide-out drawer
- [x] Tabler-inspired sidebar: brand, workspace switcher, grouped navigation,
      stage badges, roadmap card
- [x] Top navigation: page title, stage badge, demo indicator, help shortcut,
      notifications menu and account menu
- [x] Dashboard: quick-start cards, four KPI cards, revenue trend area chart,
      channel donut, insight previews, activity feed and dataset table
- [x] Routes for all planned pages, each an honest placeholder showing its
      stage and planned capabilities
- [x] 404 page and `/login` placeholder (authentication deliberately not built)
- [x] Help page with roadmap and a live backend status card
- [x] Responsive layouts verified at 1440px and 390px
- [x] Demo data isolated in `frontend/src/data/demo.ts` and labelled in the UI

### Backend
- [x] FastAPI app with CORS for the Vite origins
- [x] `GET /api/health`, `GET /api/health/live`, `GET /`
- [x] Typed settings via `pydantic-settings` and `.env.example`
- [x] Local virtual environment created and dependencies installed

### Documentation
- [x] `README.md` with Windows PowerShell startup instructions
- [x] This progress record

## Verification results

| Check | Command / method | Result |
| --- | --- | --- |
| Type-check + production build | `npm run build` | Pass (889 kB JS, 32 kB CSS) |
| Lint | `npm run lint` | 0 errors, 2 Fast Refresh warnings (shadcn variant exports) |
| Backend health | `curl http://127.0.0.1:8000/api/health` | `200` with `status: ok` |
| API root and liveness | `curl /` and `/api/health/live` | `200` |
| Dev-server proxy | `curl http://127.0.0.1:5173/api/health` | `200`, proxied to FastAPI |
| All 15 routes | HTTP status sweep | `200` for every route |
| Dashboard render | Headless Chrome DOM dump | KPIs, charts, tables, sidebar present |
| Chart rendering | Headless Chrome screenshot | Area chart and donut render |
| Help page status | Headless Chrome screenshot | "Backend connected" |
| Mobile layout | narrow-viewport scrollWidth check + 500 px screenshot | No horizontal overflow; layout reflows to one column |

## Defects found and fixed during verification

1. **TypeScript 7 rejects `baseUrl`** — removed it; `paths` now resolves
   relative to `tsconfig.app.json`.
2. **Charts rendered empty** — Recharts entry animations were stuck at frame 0
   in the screenshot pass; animations are disabled on the area and pie series
   so charts are visible immediately (also better for filters and printing).
3. **Horizontal page overflow at 390 px** — a visually hidden table header was
   absolutely positioned against the viewport and escaped the table's scroll
   container; the wrapper is now `relative` so it clips correctly.
4. **Placeholder "Where you are" list truncated** — now shows the full product
   map with live/stage badges.

## Known limitations (intentional)

- No authentication, uploads, cleaning, analytics engine, reports or AI calls.
- No MySQL or Pandas wiring yet; `frontend/src/data/demo.ts` supplies every
  number shown.
- The production bundle is a single 889 kB chunk (267 kB gzip) because Recharts
  loads with the dashboard. Code-splitting is a sensible later optimisation;
  it is not required for Stage 1.
- Dark mode tokens exist but no theme switcher is exposed.

## Remaining work

Stages 2–8 as listed in the README. Nothing from Stage 1 is outstanding.
