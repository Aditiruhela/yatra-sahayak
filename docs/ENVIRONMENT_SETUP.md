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
| `FESTIVAL_API_KEY` / `FESTIVAL_EXTERNAL_SYNC` | `festivals.js`, `panchangService.js`, `env.js` | Optional legacy ShubhAI sync (`FESTIVAL_EXTERNAL_SYNC` defaults to `false`). Built-in offline Mathura Panchang handles 2026–2035 calendars without any external API key; safe to omit `FESTIVAL_API_KEY` on Render. |
| `FIREBASE_API_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_APP_ID` | `api.js`, `firebaseAuthService.js`, `emailService.js` | Optional Firebase Auth ID token verification and dynamic Web config endpoint (`/api/auth/firebase-config`). |
| `GOOGLE_CLIENT_ID` | `googleAuthService.js` | Optional OAuth audience check for Google Sign-In ID tokens. |
| `OTP_HMAC_SECRET` | `otpSecurityService.js` | Application HMAC-SHA256 secret for keying hashed single-use OTPs. Auto-generated in `render.yaml`. |
| `PHONE_EMAIL_CLIENT_ID`, `PHONE_EMAIL_API_KEY`, `PHONE_EMAIL_DAILY_CAP`, `PHONE_EMAIL_MONTHLY_CAP`, `PHONE_EMAIL_FREE_EXPIRES_AT` | `smsService.js`, `LoginPage.jsx` | Phone.Email free-tier `+91` SMS widget verification (`1,000/month` free for first 6 months) and automatic expiry/quota shutoff. |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`, `BREVO_DAILY_CAP`, `BREVO_MONTHLY_CAP` | `emailService.js`, `authController.js` | Brevo Transactional Email OTP HTTPS API (300/day free tier; default `290` safety cap) using a verified Brevo sender. |
| `RESEND_API_KEY`, `EMAIL_FROM` | `emailService.js` | Legacy optional email gateway settings. |
| `SMS_PROVIDER` | `smsService.js` | Leave blank when using Phone.Email or interim family-code login. |
| `PRIVACY_RELEASE_WINDOW_MS` | `privacyService.js` | Differential privacy release cache window in ms (default `300000` / 5 min). |

---

## Dual-Channel Free-Tier OTP Setup (Phone.Email + Brevo)

Both external OTP providers are **optional** on boot: when omitted or when free limits expire, Yatra Sahayak preserves Family Code Login and falls back to the active channel without billing or fake OTP responses.

### 1. Mobile (`+91`) SMS Verification — Phone.Email (`1,000 SMS/month` for first 6 months)
1. Visit `https://www.phone.email/` and open the [Phone.Email Admin Dashboard](https://admin.phone.email) to sign in / create a free developer account (do not add a payment card).
2. In your dashboard **Profile Details** / domain settings, register both `http://localhost:5173` (local dev) and your exact Render web domain (e.g. `https://<your-render-service>.onrender.com`, without trailing slash) as authorized domains so the verification button works in browsers.
3. Copy your `CLIENT_ID` and `API_KEY` from **Profile Details**.
4. Configure local [`mern/server/.env`](../mern/server/.env) and **Render Dashboard → Environment**:
   - `PHONE_EMAIL_CLIENT_ID` = `<your Client ID>`
   - `PHONE_EMAIL_API_KEY` = `<your API Key>`
   - `PHONE_EMAIL_DAILY_CAP` = `40` (optional daily safety guardrail)
   - `PHONE_EMAIL_MONTHLY_CAP` = `1000` (free India SMS cap)
   - `PHONE_EMAIL_FREE_EXPIRES_AT` = `YYYY-MM-DD` (set to 6 months after registration so SMS disables automatically before any paid charge)

### 2. Transactional Email OTP — Brevo (`300 emails/day` free, zero credit card)
1. Create a free account at `https://www.brevo.com/` (no credit card required for the Free plan).
2. Open your profile menu → **Senders, Domains & Dedicated IPs → Senders → + Add a sender**, enter `Yatra Sahayak` as From Name and your sender email, then verify ownership with Brevo's email code (note: authenticating a custom domain with DKIM/DMARC under **Domains** gives the best inbox delivery vs. `@gmail.com` senders, which may face DMARC/spam rewriting).
3. Open **Settings → SMTP & API → API Keys & MCP → Generate API key**, name it `yatra-sahayak-render`, and copy the key once displayed.
4. Configure local [`mern/server/.env`](../mern/server/.env) and **Render Dashboard → Environment**:
   - `BREVO_API_KEY` = `<your Brevo v3 API key>`
   - `BREVO_SENDER_EMAIL` = `<exact verified sender email>`
   - `BREVO_SENDER_NAME` = `Yatra Sahayak`
   - `BREVO_DAILY_CAP` = `290`
   - `BREVO_MONTHLY_CAP` = `8700`
   - `OTP_HMAC_SECRET` = `<already auto-generated in Render Blueprint & local .env>`
