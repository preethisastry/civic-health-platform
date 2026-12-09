# PulseMap US — Project Walkthrough & Architecture Guide

Use this guide to explain how **PulseMap US** is built, how the React app mounts and communicates with Express/PostgreSQL, where all live public health APIs come from, and how the Docker + AWS deployment works.

---

## 1. How the App Mounts & Runs End-to-End

### Frontend Mounting (`client/`)
1. **`client/index.html`** defines `<div id="root"></div>` and loads `/src/main.jsx`.
2. **`client/src/main.jsx`** mounts the React tree into `#root`:
   ```jsx
   createRoot(document.getElementById('root')).render(
     <StrictMode><App /></StrictMode>
   );
   ```
3. **`client/src/App.jsx`** runs an initial `useEffect(..., [])` on mount to fetch:
   - `GET /api/health` → verifies API + PostgreSQL connectivity (`API: ok`)
   - `GET /api/auth/me` → checks if an HTTP-only session cookie is active
   - `GET /api/locations/states` → loads all 52 US states/territories
   - `GET /api/alerts` & `GET /api/reports` → loads initial alerts and community reports
4. **Cascading Filters & Live Updates**:
   - Selecting a **State** triggers `GET /api/locations/counties?state=...`
   - Selecting a **County** triggers `GET /api/locations/cities?state=...&county=...`
   - Selecting any **State / County / City** also triggers `GET /api/community-health` and pre-fills the **Submit Community Report** form's location fields.

### Backend Startup & Serving (`server/`)
1. **`server/index.js`** calls `initializeAndSeed(pool)` (runs `schema.sql` and seeds `us_locations` if empty) and starts listening on `PORT` (`5001`).
2. **`server/app.js`** configures:
   - Security & parsing: `trust proxy` (for AWS load balancers), `helmet`, `cors` (with `credentials: true`), `express.json`, `cookieParser`, and `/api/` rate limiting.
   - Health check: `GET /api/health` runs `SELECT 1` against PostgreSQL (`200 ok` or `503 error`).
   - API routers: `/api/auth`, `/api/locations`, `/api/alerts`, `/api/reports`, `/api/community-health`.
   - **Production Single-Container Serving**: If `client/dist` exists, Express serves the built React static files and falls back to `client/dist/index.html` for non-`/api/*` routes.

---

## 2. Where All the Data & APIs Come From

Every dataset and API in the app is **real, public, and requires no paid API key**:

| Feature | Source | Endpoint / Dataset | How It Maps to Our App |
|---|---|---|---|
| **US States, Counties, Cities & FIPS** | US Cities CSV + `@nickgraffis/us-counties` | `server/db/data/us_cities.csv` | Seeded into `us_locations` (29,858 cities, 3,216 counties, 52 states/territories, lat/lng, FIPS codes) |
| **State Respiratory Surveillance** | **CDC** (Socrata Open Data) | `https://data.cdc.gov/resource/f3zz-zga5.json` | Synced into `official_alerts` via `POST /api/alerts/sync` (`server/services/healthSync.js`) |
| **Global Health Indicators** | **WHO** Global Health Observatory | `https://ghoapi.azureedge.net/api/Indicator` | Synced into `official_alerts` via `POST /api/alerts/sync` (`server/services/healthSync.js`) |
| **County Health Profile** | **CDC PLACES** (2025 release) | `https://chronicdata.cdc.gov/resource/swc5-untb.json` | Queried live by 5-digit County FIPS (`locationid`) in `server/services/communityHealth.js` |
| **Live Air Quality (AQI, PM2.5, PM10, Ozone)** | **Open-Meteo** Air Quality API | `https://air-quality-api.open-meteo.com/v1/air-quality` | Queried live by selected city `latitude` & `longitude` |
| **State Food Recalls** | **openFDA** Enforcement API | `https://api.fda.gov/food/enforcement.json` | Queried live by 2-letter state code (`distribution_pattern:<STATE>`) |
| **Community Reports** | User-submitted | `POST /api/reports` | Stored in PostgreSQL (`community_reports` + `report_upvotes`) |

---

## 3. Database Schema & Authentication

Defined in `server/db/schema.sql`:
- `users` (`resident` or `moderator` roles, `bcryptjs` password hashes)
- `sessions` (random 32-byte hex session IDs stored in HTTP-only `pulsemap_sid` cookies)
- `us_locations` (states, counties, cities, FIPS codes, coordinates)
- `official_alerts` (CDC & WHO surveillance alerts, deduplicated by `(source, external_id)`)
- `community_reports` & `report_upvotes` (resident reports, upvoting, moderator status workflow: `Reported` → `Under Review` → `Verified` → `Resolved`)

---

## 4. Docker & AWS Deployment Design

- **Multi-stage `Dockerfile`**:
  - **Stage 1 (`client-builder`)**: Installs `client/` deps and runs `npm run build` to produce `client/dist`.
  - **Stage 2 (`production`)**: Installs production-only `server/` deps (`npm ci --omit=dev`), copies `server/` + `client/dist`, runs as non-root `USER node`, exposes `5001`, and defines a Docker `HEALTHCHECK` on `/api/health`.
- **AWS Readiness**:
  - `app.set('trust proxy', 1)` in `server/app.js` ensures secure cookies and rate limiting work behind an AWS Application Load Balancer or App Runner proxy.
  - `DB_SSL=true` in `server/db/pool.js` enables TLS for AWS RDS PostgreSQL.
  - `GET /api/health` (`SELECT 1`) gives AWS ECS / App Runner a fast, zero-table-scan health check.
