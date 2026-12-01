# Data Analytics Hub

Data Analytics Hub is a full-stack web application for uploading tabular
datasets, cleaning them, analysing them, forecasting trends, generating
insights and recommendations, and producing PDF, Excel and CSV reports.

The application is built as a local-first tool: datasets, cleaned versions,
assistant conversations, saved dashboards and recommendation review states are
stored on the backend and survive browser refreshes and backend restarts.

## Business problem and objective

Small teams often keep operational data in spreadsheets. Moving from raw data
to a decision requires manual cleaning, repeated calculations, and separate
charting tools. Data Analytics Hub brings those steps into one application
while keeping every calculation transparent and deterministic.

## Key features

- Upload CSV, XLSX and legacy XLS files with profiling, type detection and
  quality scoring.
- Reversible data cleaning with preview, undo and reset to the original upload.
- Original and cleaned version switching for every downstream view.
- Column-role mapping with automatic suggestions and manual confirmation.
- KPIs, filters, interactive charts and a paginated data table.
- AI dashboard generator with editable and saved dashboard layouts.
- Deterministic natural-language assistant with saved conversations.
- Automatic insights for growth, rankings, concentration and unusual periods.
- Rule-based business recommendations with review status.
- Linear forecasting with holdout validation.
- PDF, Excel and CSV exports with native Excel charts and typed cells.

## Technology stack

- Frontend: React 19, Vite 8, TypeScript, Tailwind CSS, Recharts,
  React Router, Lucide icons.
- Backend: Python 3.12, FastAPI, Uvicorn, Pydantic, Pandas, openpyxl, xlrd.
- Storage: local SQLite metadata plus files on disk under `backend/data/`.

## System architecture

The React frontend communicates with the FastAPI backend through a REST API.
The backend owns parsing, cleaning, analytics, forecasting, insights,
recommendations and exports. The frontend coordinates state such as the
selected dataset, version, mapping and filters. Uploaded rows are never sent
to an external AI provider; optional AI explanations use only aggregated facts.

## Project folder structure

```text
Data-Analytics-Hub/
├── frontend/        # React application
├── backend/         # FastAPI application and tests
├── docs/            # Stage notes and QA reports
├── qa/              # Local QA outputs (gitignored)
└── README.md
```

## Database and API

- Dataset metadata is stored in SQLite; original and cleaned files are stored on
  disk.
- The REST API covers upload, cleaning, analytics, forecasting, insights,
  recommendations, dashboards, reports and exports.
- The backend health endpoint is `/api/health`.

## Installation

### Backend

```powershell
cd .\Data-Analytics-Hub\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload
```

### Frontend

```powershell
cd .\Data-Analytics-Hub\frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

## Local setup using VS Code

1. Open the project folder in VS Code.
2. Start the backend in one terminal and the frontend in another.
3. Confirm the Help page shows the backend as connected.
4. Upload a CSV or Excel file and follow the cleaning and analytics flow.

## Application usage

1. Upload a dataset.
2. Review profiling and quality information.
3. Clean the data if needed.
4. Confirm column mappings.
5. Explore KPIs, charts and filters.
6. Generate insights, forecasts, recommendations and dashboards.
7. Export reports as PDF, Excel or CSV.

## Screenshots

### AI dashboards

![AI dashboard generated from a natural-language brief](docs/screenshots/ai-dashboard.png)

### KPI editor

![Configurable KPI cards](docs/screenshots/kpi-editor.png)

### Recommendations

![Business recommendations with review controls](docs/screenshots/recommendations.png)

### Reports

![Report preview with KPIs, charts and tables](docs/screenshots/reports.png)

### Original and cleaned data switching

![Dashboard recalculated after switching to the original upload](docs/screenshots/version-switch.png)

### Responsive views

| Desktop | Mobile |
| --- | --- |
| ![Desktop AI dashboards](docs/screenshots/ai-dashboard.png) | ![Mobile AI dashboards](docs/screenshots/mobile-dashboards.png) |
| ![Desktop reports](docs/screenshots/reports.png) | ![Mobile reports](docs/screenshots/mobile-reports.png) |

## Testing results

- Backend test suite: 84 tests passed.
- Frontend production build: passed.
- Frontend lint: 0 errors, 28 warnings.
- PDF, Excel and CSV exports generated and inspected.
- Browser QA: 103 checks passed (76 AI dashboard/recommendation checks + 27 KPI editor
  checks) with 0 console errors, 0 failed requests and no horizontal overflow on
  desktop, tablet and mobile.
- Saved reports lifecycle and Original/Cleaned switching verified in the browser.

## Deployment

The application is ready for free Render hosting. The repository includes a
`render.yaml` blueprint that builds the React frontend, installs the Python
backend, and serves the production build through FastAPI on one public URL.

- Build command: `cd frontend && npm ci && npm run build && cd ../backend && pip install -r requirements.txt`
- Start command: `cd backend && uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Health check: `/api/health`
- Environment: set `ENVIRONMENT=production` to enable per-browser session
  isolation; demo data stays available without an account.

Live demo: https://data-analytics-hub.onrender.com

## Known limitations

- The application is local-first and is not multi-user.
- There is no authentication or shared database.
- Saved dashboards and reports are tied to dataset versions.
- Forecasting is a linear trend with optional seasonality.
- Recommendations are rule-based and bounded to the strongest evidence.
- Free hosting limitations: the Render free tier uses ephemeral storage, so
  uploaded datasets and saved dashboards/reports reset on restart or redeploy;
  the service may also cold-start after inactivity.

## Licences

Third-party licences and attributions are preserved in their respective
packages and dependency files.