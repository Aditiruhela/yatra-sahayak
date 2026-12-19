# Yatra Sahayak — Temple Darshan Booking Platform (MERN)
### Shri Krishna Janmabhoomi, Mathura

Production-grade full-stack MERN application for temple darshan slot management, concurrent pilgrimage reservations, cryptographic HMAC-SHA256 gate passes, differential privacy crowd auditing, and grounded AI pilgrimage assistance.

---

## Architecture Diagram

```mermaid
flowchart TD
    subgraph Devotees & Staff
        Pilgrim["Devotee Mobile / Browser"]
        Staff["Gate Staff (Check-in Scanner)"]
        Admin["Temple Administrator"]
    end

    subgraph Frontend ["React 19 + Vite (Port 5173 / Port 80 Nginx)"]
        UI["SPA: 7 Role-Aware Pages"]
        API_Client["Centralized API Client (httpOnly Cookies)"]
        UI --> API_Client
    end

    subgraph Backend ["Express.js API Server (Port 8000)"]
        Router["Express Router & Rate Limiters"]
        AuthMiddleware["JWT & Role Authorization Guard"]
        BookingEngine["Atomic Slot Reservation Engine"]
        CheckinEngine["Gate State Machine (Entry -> Exit)"]
        QRService["HMAC-SHA256 Signature Engine"]
        PrivacyEngine["Laplace Noise Differential Privacy"]
        AIAssistant["Grounded AI Assistant & Guardrail"]

        Router --> AuthMiddleware
        AuthMiddleware --> BookingEngine
        AuthMiddleware --> CheckinEngine
        AuthMiddleware --> QRService
        AuthMiddleware --> PrivacyEngine
        AuthMiddleware --> AIAssistant
    end

    subgraph DataStore ["MongoDB Atlas / Local MongoDB 7"]
        SlotsCol[("Slots (Compound Index)")]
        FamiliesCol[("Families & Bookings")]
        UsersCol[("Users (Staff/Admin)")]
        FestivalsCol[("Festival Calendar")]
        AuditCol[("AuditLog (Immutable)")]
    end

    subgraph ExternalServices ["External Cloud APIs"]
        Groq["Groq Cloud LLM (openai/gpt-oss-20b)"]
        GroqSafety["Groq Safety Guardrail (openai/gpt-oss-safeguard-20b)"]
        OWM["OpenWeatherMap API (Mathura Forecast)"]
        FestivalAPI["Shubh Panchang API"]
    end

    Pilgrim --> UI
    Staff --> UI
    Admin --> UI
    API_Client --> Router

    BookingEngine --> SlotsCol
    BookingEngine --> FamiliesCol
    CheckinEngine --> FamiliesCol
    CheckinEngine --> AuditCol
    AIAssistant --> Groq
    AIAssistant --> GroqSafety
    Backend --> OWM
    Backend --> FestivalAPI
```

---

## Folder Structure

```text
yatra-sahayak/
├── docs/                        # Structure, environment, Render deploy, cleanup & credentials guides
├── render.yaml                  # Single-origin Render free-tier Blueprint
├── docker-compose.yml           # Optional multi-container orchestration
├── CUTOVER.md                   # Firestore -> MongoDB cutover runbook
├── README.md                    # Architecture, getting started, test commands
├── package.json                 # Monorepo scripts (test, build, start)
│
├── mern/
│   ├── server/                  # Node.js + Express API Backend & Static SPA Host
│   │   ├── .env.example         # Primary backend environment template
│   │   ├── package.json         # Backend dependencies & test scripts
│   │   └── src/                 # Config, models, controllers, services, integrations, routes
│   │
│   └── client/                  # React + Vite Frontend SPA
│       ├── .env.example         # Optional client env note (defaults to same-origin /api)
│       ├── src/                 # Pages, components, hooks, locales, services, styles
│       └── tests/               # Phase 7 build & secret bundle audit
│
├── scripts/                     # Secret generator, admin seed, cutover & benchmark utilities
└── tests/                       # Legacy regression verification suites
```

---

## Environment Variables

Use **`mern/server/.env`** as the single primary local backend configuration file (copy from [`mern/server/.env.example`](mern/server/.env.example)). See [`docs/ENVIRONMENT_SETUP.md`](docs/ENVIRONMENT_SETUP.md) for the complete reference and [`docs/RENDER_DEPLOYMENT.md`](docs/RENDER_DEPLOYMENT.md) for Render cloud deployment.

### Key Server Variables (`mern/server/.env`)

| Variable Name | Required | Description | Default / Source |
|---------------|----------|-------------|-------------------|
| `MONGODB_URI` | **Yes** | MongoDB Atlas SRV or local URI | `mongodb://127.0.0.1:27017/yatra_sahayak` |
| `JWT_ACCESS_SECRET` | **Yes** | 64-byte random hex key for access tokens | `node scripts/genSecrets.js` |
| `JWT_REFRESH_SECRET` | **Yes** | 64-byte random hex key for refresh tokens | `node scripts/genSecrets.js` |
| `QR_HMAC_SECRET` | **Yes** | 64-byte random hex key for signing passes | `node scripts/genSecrets.js` |
| `CLIENT_ORIGIN` | No | Allowed CORS origin(s); auto-derived from `RENDER_EXTERNAL_URL` | `http://localhost:5173` |
| `PORT` | **Yes** | HTTP API listen port | `8000` (local) / `10000` (Render) |
| `GEMINI_API_KEY` | No | Google AI Studio key for free-form AI assistant chat | Optional (rule fallback built in) |
| `GROQ_API_KEY` | No | Secondary LLM & safety classifier key (`console.groq.com`) | Optional (heuristic fallback built in) |
| `OPENWEATHER_API_KEY` | No | OpenWeatherMap API key for Mathura forecast | Optional (neutral `1.0` fallback) |
| `FESTIVAL_API_KEY` | No | ShubhAI Panchang API key | Optional (cached MongoDB baseline) |
| `SMS_PROVIDER` | No | SMS gateway provider for transactional OTP | Optional (Interim login active) |

### Client Default (`mern/client`)

`mern/client/src/services/apiClient.js` defaults to `/api` (proxied locally by Vite to `http://localhost:8000` and served same-origin by Express in production). No private secrets or `.env` file are required in `mern/client`.

---

## Getting Started

### 1. Prerequisites
- Node.js 20+ installed
- MongoDB 7 running locally or MongoDB Atlas cluster connection string

### 2. Install Dependencies
```bash
# Install backend dependencies
cd mern/server
npm install

# Install frontend dependencies
cd ../client
npm install
cd ../..
```

### 3. Generate Secure Secrets
```bash
node scripts/genSecrets.js
```
Copy generated secrets into `mern/server/.env`.

### 4. Database Migration & Admin Seeding
```bash
# Run idempotent migration from Firestore exports
node mern/server/src/scripts/migrate.js

# Seed staff and admin users
node mern/server/src/scripts/seedAdmin.js
```

### 5. Start Development Servers
Terminal 1 (Backend API):
```bash
cd mern/server
npm run dev
# Starts at http://localhost:8000
```

Terminal 2 (React Vite Frontend):
```bash
cd mern/client
npm run dev
# Starts at http://localhost:5173
```

---

## Running Automated Verification Tests

The application includes unit tests, integration concurrency tests, and frontend bundle audits.

```bash
# Run entire master test suite from project root
npm test
```

Or run individual suites:
```bash
# Pure function unit tests (no database required)
node mern/server/tests/unit/slotsEngine.test.js
node mern/server/tests/unit/crowdEngine.test.js
node mern/server/tests/unit/qrService.test.js
node mern/server/tests/unit/privacyService.test.js

# Full flow integration test
node mern/server/tests/test-phase9-fullflow.js

# Frontend production build & secret bundle audit
node mern/client/tests/test-phase7-frontend.js
```

---

## Docker Multi-Container Deployment

Run the complete production stack (MongoDB, Express API, React/Nginx) with Docker Compose:

```bash
docker compose up -d --build
```
- Frontend: `http://localhost` (port 80)
- API Healthcheck: `http://localhost:8000/api/health`
- MongoDB: `localhost:27017`

---

## Key Technical Distinctions

1. **Concurrency Protection:** 3-step atomic reservation using atomic MongoDB conditional updates (`$inc: { bookedCount: n }` with query `{ bookedCount: { $lte: limit - n } }`), preventing overselling even during peak festival rushes.
2. **Cryptographic Passes:** Gate passes signed with HMAC-SHA256 (`familyCode|visitDate|slotId|headcount`). QR tampering is cryptographically detected and rejected at the gate.
3. **Differential Privacy:** Public crowd counts are perturbed with mathematically calibrated Laplace noise ($b = \Delta f / \epsilon$), guaranteeing differential privacy for devotee headcount data.
4. **Devotee Data Isolation:** Grounded Groq AI assistant scopes all booking inquiries strictly to the authenticated user's own family code; prompt injections are intercepted and blocked by a dedicated safeguard classifier.
