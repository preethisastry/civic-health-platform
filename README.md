# PulseMap US — Civic Health Platform

A full-stack civic health surveillance and local community health platform covering all US states, counties (with FIPS codes), and cities.

## Tech Stack

- **Frontend**: React 19, Vite 6 (`client/`)
- **Backend**: Node.js 22+, Express 5 (`server/`)
- **Database**: PostgreSQL (`pg`)
- **Testing**: Vitest + Supertest (`server/tests/api.test.js`)
- **Containerization**: Multi-stage `Dockerfile` + `docker-compose.yml`

---

## Project Structure

```text
civic-health-platform/
├── Dockerfile
├── docker-compose.yml
├── .dockerignore
├── README.md
├── PROJECT_GUIDE.md
├── client/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── main.jsx
│       ├── App.jsx
│       └── index.css
└── server/
    ├── index.js
    ├── app.js
    ├── package.json
    ├── .env.example
    ├── db/
    │   ├── pool.js
    │   ├── schema.sql
    │   ├── seed.js
    │   ├── seedData.js
    │   └── data/us_cities.csv
    ├── middleware/auth.js
    ├── routes/
    │   ├── auth.js
    │   ├── locations.js
    │   ├── alerts.js
    │   ├── reports.js
    │   └── communityHealth.js
    ├── services/
    │   ├── healthSync.js
    │   └── communityHealth.js
    └── tests/api.test.js
```

---

## Quick Start

### Option 1: Docker Compose (Recommended)
Starts PostgreSQL 16 and the production container (Express serving API + built React `client/dist`) on `http://localhost:5001`:

```bash
docker compose up --build
```

### Option 2: Local Development (Hot Reload)
1. Start PostgreSQL and configure `server/.env` (see `server/.env.example`):
   ```env
   PORT=5001
   DATABASE_URL=postgres://pulsemap:<password>@localhost:5432/pulsemap
   DB_SSL=false
   CORS_ORIGIN=http://localhost:5173
   NODE_ENV=development
   COOKIE_SECURE=false
   SESSION_TTL_HOURS=168
   ```
2. Install dependencies and start the API server (automatically initializes schema and seeds 29,858 US locations):
   ```bash
   cd server
   npm install
   npm run dev
   ```
3. Start the Vite dev server (proxies `/api` to `http://localhost:5001`):
   ```bash
   cd client
   npm install
   npm run dev
   ```
4. Open **http://localhost:5173**.

---

## API Endpoints

- `GET /api/health` — Checks server and PostgreSQL (`SELECT 1`)
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/locations/states`, `/counties?state=IL`, `/cities?state=IL&county=Cook`, `/search?q=Chicago`
- `GET /api/alerts`, `POST /api/alerts/sync` (live CDC + WHO sync), `POST /api/alerts` (moderator)
- `GET /api/reports`, `POST /api/reports` (auth), `POST /api/reports/:id/upvote` (auth), `PATCH /api/reports/:id/status` (moderator)
- `GET /api/community-health?state=IL&fips=17031&lat=41.8858&lng=-87.6181` — Live CDC PLACES + Open-Meteo Air Quality + openFDA Recalls

---

## Testing & Build

```bash
# Backend unit & API tests
cd server && npm test

# Production frontend build
cd client && npm run build
```

---

## AWS Deployment (ECR + App Runner / ECS Fargate + RDS)

1. **Create a PostgreSQL database** in **AWS RDS** (note the connection string; set `DB_SSL=true`).
2. **Build and push the Docker image to Amazon ECR**:
   ```bash
   aws ecr create-repository --repository-name civic-health-platform --region us-east-1
   aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <AWS_ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com
   docker build --platform linux/amd64 -t civic-health-platform .
   docker tag civic-health-platform:latest <AWS_ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com/civic-health-platform:latest
   docker push <AWS_ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com/civic-health-platform:latest
   ```
3. **Deploy on AWS App Runner or ECS Fargate**:
   - Port: `5001`
   - Health check path: `/api/health`
   - Environment variables:
     - `NODE_ENV=production`
     - `PORT=5001`
     - `DATABASE_URL=postgres://<user>:<password>@<rds-endpoint>:5432/<db>`
     - `DB_SSL=true`
     - `CORS_ORIGIN=https://<your-aws-domain>`
     - `COOKIE_SECURE=true`
