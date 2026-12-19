# Environment Configuration Guide

Yatra Sahayak uses **one primary local backend environment file**: [`mern/server/.env`](../mern/server/.env) (gitignored). The React frontend defaults to same-origin `/api` (`VITE_API_BASE_URL` in [`mern/client/src/services/apiClient.js`](../mern/client/src/services/apiClient.js)) and requires **no** private secrets or client `.env` file.

In production on Render, environment variables are managed in **Render Dashboard → Environment** or auto-generated via [`render.yaml`](../render.yaml).

---

## Required Variables

| Variable | Local File | Render Blueprint | Purpose & Source |
| :--- | :--- | :--- | :--- |
| `MONGODB_URI` | `mern/server/.env` | Prompted (`sync: false`) | MongoDB Atlas SRV string (`mongodb+srv://...`) in production or `mongodb://127.0.0.1:27017/yatra_sahayak` locally. Must never contain `<placeholder>` brackets or unencoded special characters. |
| `JWT_ACCESS_SECRET` | `mern/server/.env` | Auto (`generateValue: true`) | 64-byte hex key signing 15-minute access cookies/tokens. |
| `JWT_REFRESH_SECRET` | `mern/server/.env` | Auto (`generateValue: true`) | 64-byte hex key signing 7-day refresh tokens. |
| `QR_HMAC_SECRET` | `mern/server/.env` | Auto (`generateValue: true`) | 64-byte hex key signing darshan QR passes against gate tampering. |
| `PORT` | `mern/server/.env` | Set (`10000`) | HTTP listen port (`8000` locally, `$PORT` injected by Render). |
| `NODE_ENV` | `mern/server/.env` | Set (`production`) | Runtime mode (`development`, `production`, or `test`). |
| `VITE_API_BASE_URL` | `apiClient.js` default `/api` | Set (`/api`) | Same-origin `/api` path in production; Vite proxies `/api` to `http://localhost:8000` locally. |

---

## Optional & Integration Variables

The server starts and serves bookings, check-in, crowd estimates, and rule-based assistant replies even if external API keys are omitted.

| Variable | Consumed In | Purpose & Source |
| :--- | :--- | :--- |
| `CLIENT_ORIGIN` | `mern/server/src/config/env.js`, `index.js` | Allowed CORS origins. Automatically derived from `RENDER_EXTERNAL_URL` + same-origin host on Render; set comma-separated URLs only if adding an external frontend domain. |
| `COOKIE_SAME_SITE` | `mern/server/src/controllers/authController.js` | Optional cookie policy override (`lax` for same-origin, `none` for cross-origin HTTPS). |
| `INTERNAL_SYNC_KEY` | `mern/server/src/controllers/integrationsController.js` | Shared header key (`X-Internal-Key`) for automated festival sync pings. Auto-generated in `render.yaml`. |
| `STAFF_ENROLLMENT_CODE` | `mern/server/src/controllers/authController.js` | Passcode required when an admin creates/enrolls staff accounts via `/api/auth/register-staff`. Auto-generated in `render.yaml`. |
| `ADMIN_PASSWORD` / `STAFF_PASSWORD` | `authController.js`, `seedAdmin.js` | Initial temporary passwords used **only if** the `admin`/`staff` user does not yet exist in MongoDB (never overwrites existing passwords). Triggers first-login password change notice (`mustChangePassword`). |
| `ADMIN_EMAIL` / `STAFF_EMAIL` | `authController.js`, `seedAdmin.js` | Contact emails for seeded admin/staff accounts. Local `.test` placeholders are skipped until real addresses are supplied in production. |
| `GEMINI_API_KEY` | `mern/server/src/integrations/assistant.js` | Google AI Studio key for free-form AI answers (falls back to Groq / deterministic rules on quota 429 or if omitted). |
| `GEMINI_MODEL` | `mern/server/src/config/env.js`, `assistant.js` | Default: `gemini-3.5-flash-lite`. |
| `GROQ_API_KEY` | `assistant.js`, `safety.js` | Groq Cloud key for secondary LLM fallback and optional safety classifier (`console.groq.com`). |
| `GROQ_MODEL` / `GROQ_SAFETY_MODEL` | `env.js`, `assistant.js`, `safety.js` | Defaults: `openai/gpt-oss-20b` and `openai/gpt-oss-safeguard-20b`. |
| `OPENWEATHER_API_KEY` | `weather.js`, `crowdEngine.js` | OpenWeatherMap 5-day forecast key (`openweathermap.org`). Neutral `1.0` multiplier used when omitted or throttled. |
| `FESTIVAL_API_KEY` | `festivals.js`, `panchangService.js` | ShubhAI Panchang key (`shubh.live`). Seeded MongoDB festival dates preserved if invalid/missing. |
| `FIREBASE_API_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_APP_ID` | `api.js`, `firebaseAuthService.js`, `emailService.js` | Optional Firebase Auth ID token verification and dynamic Web config endpoint (`/api/auth/firebase-config`). |
| `GOOGLE_CLIENT_ID` | `googleAuthService.js` | Optional OAuth audience check for Google Sign-In ID tokens. |
| `RESEND_API_KEY`, `BREVO_API_KEY`, `EMAIL_FROM`, `BREVO_SENDER_EMAIL` | `emailService.js` | Optional transactional email providers for verification/password reset links. |
| `GITHUB_TOKEN` | `githubService.js` | Optional GitHub PAT increasing GitHub API rate limit from 60 to 5,000 req/hr for roadmap audits. |
| `SMS_PROVIDER` | `smsService.js` | Leave blank to keep interim login (`familyCode` + `phone`) active without paid SMS gateways. |
| `PRIVACY_RELEASE_WINDOW_MS` | `privacyService.js` | Differential privacy release cache window in ms (default `300000` / 5 min). |
