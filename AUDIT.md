# Yatra Sahayak — System Audit (Phase 0)

Generated: 2026-11-18  
Auditor: Phase 0 Discovery Run

---

## 1. Old System Routes & Features

### FastAPI backend (`main.py`)

| Method | Route | Feature | Auth |
|--------|-------|---------|------|
| POST | `/api/chat` | AI assistant (LangChain → Groq) | None |
| GET | `/api/insights/fairness` | Fairness report | X-Admin-Token header |
| GET | `/api/insights/privacy` | Laplace-noised booking count | X-Admin-Token header |
| GET | `/api/insights/crowd` | Crowd prediction (weather + multipliers) | X-Admin-Token header |
| GET | `/api/insights/bookings` | Per-slot booking summary | X-Admin-Token header |
| GET | `/api/health` | Liveness check | None |
| GET | `/api/weather` | OpenWeather forecast proxy | None |

### Frontend (vanilla JS)

| File | Features |
|------|----------|
| `register.js` | Book darshan: family code gen, slot cards, Firebase transaction |
| `checkin.js` | Staff gate: QR scan, manual code lookup, check-in/check-out toggle |
| `mybookings.js` | View / cancel bookings by phone (uses `limit(1)` → shows only 1 family) |
| `admin.js` | Insights dashboard (crowd, fairness, privacy, bookings) |
| `assistant.js` | Chat UI calling FastAPI `/api/chat` |
| `nav.js` | Shared navigation bar |

---

## 2. Firestore Reads & Writes

| Collection | Operation | Where |
|-----------|-----------|-------|
| `slots` | Read (booking status per slot) | `register.js`, `agent_tools.py` |
| `slots` | Write (bookedCount +/- ) | `register.js` (transaction), `checkin.js` (cancel path) |
| `families` | Read (lookup by code or phone) | `checkin.js`, `mybookings.js`, `agent_tools.py` |
| `families` | Write (create new, update checkStatus) | `register.js`, `checkin.js` |
| `config/festivals` | Read (festival date list) | `register.js`, `agent_tools.py` |
| `config/festivals` | Write (update dates) | `festival_updater.py` |

---

## 3. Secrets Used

> **Values are NOT listed here. Only variable names.**

| Secret | Where Defined | Where Used |
|--------|--------------|-----------|
| `GROQ_API_KEY` | `.env` (root) | `safety_filter.py`, `yatra_assistant.py` (via Groq SDK) |
| `FESTIVAL_API_KEY` | `.env` (root) | `festival_updater.py` (ShubhAI Panchang API, `X-API-Key` header) |
| `OPENWEATHER_API_KEY` | `.env` (root) | `main.py` `/api/weather`, `predict.py` |
| `FIREBASE_PROJECT_ID` | `.env` (root), `.env.example` | `festival_updater.py`, `mern/server/.env` |
| `FIREBASE_API_KEY` | `.env` (root), `register.js` (HARDCODED) | Firebase client SDK init in `register.js` |
| `ADMIN_API_TOKEN` | Expected in env, default empty | `main.py` `require_admin()` guard |
| `JWT_SECRET` | `mern/server/.env` (weak default) | `mern/server/src/controllers/authController.js` |
| `ADMIN_PASSWORD` | `mern/server/.env` | Seed in `authController.js` |
| `STAFF_PASSWORD` | `mern/server/.env` | Seed in `authController.js` |
| `STAFF_ENROLLMENT_CODE` | Expected in env, hardcoded fallback | `authController.js` |
| `serviceAccountKey.json` | Project root (file) | `export_sample.py`, `festival_updater.py`, all `firebase_admin` usage |

### ⚠️ Secrets Found Hardcoded in Frontend (Must Rotate)

- **`FIREBASE_API_KEY`** is hardcoded directly in `register.js` lines 5–11 (Firebase `initializeApp` call).
  - The Firebase web API key is semi-public (it only restricts which Firebase project is used), but it still must not appear in the MERN client code per the non-negotiable rules.
  - **Action required:** Rotate or leave as-is (Firebase web keys are not super-secret), but ensure it is served only from the MERN backend `GET /api/auth/firebase-config` and never embedded in React client bundle.

### ⚠️ No git repository found

No `.git` folder exists in the project root, so there is no git history to scan for accidentally committed secrets. If a git repo is initialized later, run `git log --all --oneline` and check with `git secret scan` or `truffleHog`.

---

## 4. Known Bugs (from spec)

| ID | Bug | Location |
|----|-----|----------|
| a | Cancel does not release the seat | `checkin.js` cancel path, never updates slot `bookedCount` |
| b | No authentication: anyone can see/cancel by phone number | `mybookings.js` — no JWT, just phone |
| c | Top-level `visitDate`/`slotId` in old families (instead of `bookings[]`) | Firestore family `44TJ2M` confirmed in `schema_sample.json` |
| d | Festival capacity: `register.js` uses 784, old agent assumed 370 | `predict.py` default 370 |
| e | `FIREBASE_API_KEY` and Firebase config hardcoded in `register.js` | Lines 4–11 of `register.js` |
| f | Slot-time logic duplicated in `register.js` and `agent_tools.py` | Fixed in MERN via `slotsEngine.js` |
| g | `mybookings.js` uses `limit(1)` so multi-family phone shows only one | Line ~50 of `mybookings.js` |
| h | `get_family_booking()` lets anyone read any family by code | `agent_tools.py` line 113 — no auth check |

---

## 5. MERN Backend Gaps vs. Spec

The `/mern` folder has substantial work but is **missing** several spec-required items:

| Required (Phase 1 spec) | Status |
|------------------------|--------|
| `zod` for env validation | ❌ Missing |
| `helmet` middleware | ❌ Missing |
| `express-rate-limit` | ❌ Missing |
| `pino` logger | ❌ Missing |
| `JWT_ACCESS_SECRET` + `JWT_REFRESH_SECRET` (separate) | ❌ Missing (only `JWT_SECRET`) |
| `QR_HMAC_SECRET` | ❌ Missing |
| `server/src/config/env.js` with zod validation | ❌ Missing |
| `scripts/genSecrets.js` | ❌ Missing |
| `.env.example` with per-variable comments | ⚠️ Exists but incomplete |
| `Festival` model (separate from Config) | ❌ Missing (uses generic Config model) |
| `AuditLog` model | ❌ Missing |
| `GET /api/slots?date=` (Phase 3 single-truth endpoint) | ❌ Missing (uses calendar/slots) |
| httpOnly cookie JWT flow | ❌ Missing (Bearer token only) |
| CORS strict (CLIENT_ORIGIN) | ❌ Missing (origin: `'*'`) |

---

## 6. Hosting Discovery Summary

See `HOSTING_FINDINGS.md` for details.

---

## 7. Viva Concept: Why Secrets Live Only on the Server

**Question:** "Register.js mein Firebase API key kyun nahi honi chahiye?"

**Answer:**  
Client-side code (HTML/JS loaded in a browser) is visible to anyone — `View Source`, DevTools, or simply downloading the page. Any secret embedded there becomes public.

Specific risks:
1. **API quota abuse:** Anyone who sees your `OPENWEATHER_API_KEY` in the browser bundle can make calls against your quota. With a Groq key, they could rack up LLM charges.
2. **Data breach:** A Firebase service-account key or admin token in the browser lets strangers read/write your entire database.
3. **No revocation path:** Once a key is in a shipped JS file it may be cached, archived by the Wayback Machine, or copied. Rotating it doesn't help — old copies still work until the key is revoked at the provider.

**The safe pattern:**
- The browser only receives `VITE_API_BASE_URL` — the URL of your own backend.
- The backend holds all secrets in environment variables (`.env`, never committed).
- The backend fetches weather, festivals, and AI on behalf of the user, then returns only the data the client needs.
- If a secret leaks from the backend it can be rotated server-side without touching any client code.
