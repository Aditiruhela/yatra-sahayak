# Integration Notes — Yatra Sahayak

## Festival API (ShubhAI Panchang)

**Endpoint:** `GET https://shubh.live/api/v1/panchang/festivals`  
**Auth header:** `X-API-Key: <FESTIVAL_API_KEY>`  
**Query params:** `lat`, `lon`, `year`  
**Used in:** `festival_updater.py`, `mern/server/src/services/panchangService.js`

### Phase 0 Test Result (one call made, 2026-11-18)

| Field | Value |
|-------|-------|
| HTTP Status | 401 |
| Error body | `{"error":"Invalid or inactive API key."}` |
| Rate-limit headers | None returned (401 before quota check) |
| Docs URL | Not referenced in response or codebase |

### Key Status

The `FESTIVAL_API_KEY` in `.env` is **invalid or inactive**. The API rejected it with 401.

**Action required:** Obtain a valid key from https://shubh.live or use the manual festival date list.

### Fallback Defaults (applied because quota is unknown)

Per the spec, when the API quota is unknown, DEFAULT to:
- **Sync at most once per day** — the backend will not call the festival API more than once per 24 hours.
- **Cache in MongoDB** — festival dates are stored in the `config` collection (Mongo key: `festivals`) and served from there.
- **Admin manual refresh** with a **1-hour cooldown** — the admin dashboard button calls `POST /api/festivals/sync` which is rate-limited to 1 call per hour.
- **External pinger** (GitHub Actions or cron-job.org) may call `POST /api/internal/festival-sync` with a secret `X-Internal-Key` header to trigger a daily sync, bypassing the admin UI cooldown.

> [!NOTE]
> The existing `panchangService.js` in the MERN server attempts to sync on boot if the Config collection is empty. This is correct — but it will fail silently until a valid key is supplied.

---

## OpenWeather API

**Endpoint:** `https://api.openweathermap.org/data/2.5/forecast`  
**Auth param:** `appid=<OPENWEATHER_API_KEY>`  
**Cache TTL:** 30 minutes (Mongo TTL index)  
**Fallback:** neutral multiplier (1.0), crowd shows `FALLBACK`  
**Free tier:** 60 calls/minute, 1000 calls/day (OWM free plan)  
**Mathura coords:** lat=27.4924, lon=77.6737

> [!IMPORTANT]
> `OPENWEATHER_API_KEY` must never appear in client-side code. The MERN server proxies weather via `GET /api/crowd/forecast` and caches in Mongo.

---

## Groq (AI Assistant + Safety Filter)

**SDK:** `groq` Python (old system), LangChain.js (MERN)  
**Models used in old system:**
- Safety classifier: `openai/gpt-oss-safeguard-20b`
- Assistant: (from `yatra_assistant.py` — not read yet, assumed same family)

**MERN defaults (from spec):**
- `GROQ_MODEL`: `openai/gpt-oss-20b`
- `GROQ_SAFETY_MODEL`: `openai/gpt-oss-safeguard-20b`

**Validation:** On first use, call Groq `/models` list once. If configured model names are absent, STOP and ask the user which replacement to use.

---

## OTP / SMS Provider

No SMS provider is currently configured.  
**Status:** `OTP_NOT_CONFIGURED`  
**Interim login:** family code + full phone number (rate-limited: 5 attempts/hour/IP+code)  
**Production requirement:** A real Indian SMS provider with DLT registration is needed for OTP delivery.  
Logged in OPEN_QUESTIONS.md.

---

## Firebase (Legacy)

Used by the old system only. The MERN migration preserves Firebase for:
1. `GET /api/auth/firebase-config` — serves Firebase web config to client dynamically.
2. `POST /api/auth/firebase` — accepts Firebase ID tokens for pilgrim sign-in.

**Post-cutover:** Firestore rules will be set to deny all writes (read-only 7 days, then lock fully).
