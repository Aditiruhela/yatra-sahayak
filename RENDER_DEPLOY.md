# Yatra Sahayak — Render Free-Tier Production Deployment Guide

This guide deploys **both the React frontend (`mern/client`) and Express API (`mern/server`) as a single public Render Web Service** using [`render.yaml`](render.yaml). No local server, laptop, or AntiGravity session is required once deployed.

---

## 1. Architecture on Render

```text
Browser / Mobile (Anywhere)
        │ HTTPS (same origin)
        ▼
https://<your-service>.onrender.com
   ├── /*          -> Express serves mern/client/dist (React Vite SPA)
   └── /api/*      -> Express API + Hybrid AI Assistant + QR HMAC + Auth
        │
        ├── MongoDB Atlas M0 (Free Cloud Database)
        └── External APIs (Gemini, Groq, OpenWeather, Panchang — all optional/fallback-safe)
```

Why single-origin on Render?
- Zero separate frontend hosting needed, zero cross-origin cookie issues (`HttpOnly; Secure; SameSite=Lax`), and zero `localhost` references in production assets (`VITE_API_BASE_URL=/api`).

---

## 2. Database Setup (MongoDB Atlas Free M0)

1. Sign in at [MongoDB Atlas](https://cloud.mongodb.com/) and create an **M0 Free** cluster (recommended region: AWS `ap-south-1` Mumbai).
2. Under **Security → Database Access**, create a database user with read/write permission on your database.
3. Under **Security → Network Access**, add IP `0.0.0.0/0` (Render free-tier outbound IPs rotate).
4. Copy the SRV connection string (`mongodb+srv://<user>:<password>@<cluster>.mongodb.net/yatra_sahayak?retryWrites=true&w=majority`).

---

## 3. Deploy via Render Blueprint (`render.yaml`)

1. Push the cleaned branch (after your own review) to GitHub.
2. Open [Render Dashboard](https://dashboard.render.com/) → **New + → Blueprint** (or **New + → Web Service** connected to your repo).
3. Render reads [`render.yaml`](render.yaml) automatically:
   - **Service Name:** `yatra-sahayak` (or your chosen name)
   - **Runtime:** `Node`
   - **Plan:** `Free`
   - **Build Command:** `npm --prefix mern/client ci --include=dev && npm --prefix mern/client run build && npm --prefix mern/server ci --omit=dev`
   - **Start Command:** `npm --prefix mern/server start`
   - **Health Check Path:** `/api/health`
4. Supply the prompted secret environment variables (`sync: false`) in Render before finishing creation.

---

## 4. Required & Optional Environment Variables (Names Only)

| Variable | Required | Notes |
| --- | --- | --- |
| `NODE_ENV` | Yes | Set to `production` (pre-configured in `render.yaml`) |
| `PORT` | Yes | Managed by Render (`10000` default in `render.yaml`) |
| `VITE_API_BASE_URL` | Yes | Set to `/api` so frontend builds use same-origin API calls |
| `MONGODB_URI` | Yes | MongoDB Atlas SRV connection string |
| `JWT_ACCESS_SECRET` | Yes | Auto-generated via `generateValue: true` in Blueprint |
| `JWT_REFRESH_SECRET` | Yes | Auto-generated via `generateValue: true` in Blueprint |
| `QR_HMAC_SECRET` | Yes | Auto-generated via `generateValue: true` in Blueprint |
| `INTERNAL_SYNC_KEY` | Yes | Auto-generated secret header for scheduled festival sync |
| `CLIENT_ORIGIN` | Optional | Auto-allows Render's `RENDER_EXTERNAL_URL` + same-origin host; set comma-separated origins only if adding custom domains or Vercel |
| `COOKIE_SAME_SITE` | Optional | Defaults automatically (`lax` same-origin, `none` cross-origin HTTPS) |
| `GEMINI_API_KEY` | Optional | Primary free-form AI assistant key (Google AI Studio) |
| `GEMINI_MODEL` | Optional | Default: `gemini-3.5-flash-lite` |
| `GROQ_API_KEY` | Optional | Secondary LLM fallback & optional safety classifier |
| `GROQ_MODEL` | Optional | Default: `openai/gpt-oss-20b` |
| `GROQ_SAFETY_MODEL` | Optional | Default: `openai/gpt-oss-safeguard-20b` |
| `OPENWEATHER_API_KEY` | Optional | Live Mathura 5-day forecast (cached 30 min in MongoDB; neutral `1.0` fallback if unavailable) |
| `FESTIVAL_API_KEY` | Optional | ShubhAI Panchang key (MongoDB baseline dates preserved if inactive) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Optional | Admin account seeding; or create via `npm --prefix mern/server run setup-admin` |
| `STAFF_EMAIL`, `STAFF_PASSWORD` | Optional | Staff account seeding |
| `STAFF_ENROLLMENT_CODE` | Optional | Server passcode required by staff enrollment |

*(Note: If you accidentally pushed an `AIza...` Google/Firebase key or default passwords earlier, rotate them before adding values to Render.)*

---

## 5. Free-Tier Limits & Operational Expectations

| Service | Free-Tier Limits & Behavior |
| --- | --- |
| **Render Free Web Service** | Spins down after **15 minutes** of no inbound HTTP/WebSocket traffic (`30–60s` cold start on wake-up); **750 free instance-hours/month** per workspace; **ephemeral filesystem** (no local DB/logs survive restarts). Optional free keep-warm ping every 10–14 min to `GET /api/health` via UptimeRobot or cron-job.org (~720–744 hrs/month). |
| **MongoDB Atlas M0** | **512 MB** shared storage, shared RAM, no credit card required; free clusters may auto-pause after extended total inactivity (~60 days). |
| **Google Gemini (Free Tier)** | Subject to per-minute and daily quotas (observed `15` RPM free-tier limit on `gemini-3.5-flash-lite`). Structured timings, crowd forecasts, festival lists, booking lookups, greetings, and FAQs run **locally without calling Gemini**; 429 errors open a cooldown breaker and fail over cleanly. |
| **Groq Free Tier** | Low per-minute request/token caps (HTTP `429` under bursts). Guarded by heuristic pre-filters + `Retry-After` cooldown breaker. |
| **OpenWeatherMap Free** | Cached in MongoDB for 30 minutes (`WeatherCache`) and falls back to neutral `1.0` multiplier on 429/outage. |
| **Firebase Spark (Legacy Only)** | Not required for the MERN deployment. If keeping legacy static Firebase pages active separately, lock Firestore Rules and restrict the Web API key by HTTP referrer and allowed APIs in Google Cloud Console. |

---

## 6. Post-Deploy Verification Checklist

1. Open `https://<your-service>.onrender.com/api/health` → expect HTTP `200` (`status: "ok"`).
2. Open `https://<your-service>.onrender.com/` from mobile data (laptop off) → homepage loads with no console errors.
3. Verify Booking, My Bookings (`Family Code + PIN`), QR Pass modal, Crowd Forecast, and Gate Check-in.
4. Test `/api/chat` with Hinglish (`kl 5 logo ke liye morning slots?`), Hindi, and English queries.
5. Confirm `GET /api/admin/integrations` and `GET /.env` do not expose any server data or secrets (`401` on admin without token; SPA HTML only on unknown routes).
