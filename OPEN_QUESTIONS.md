# Open Questions — Yatra Sahayak MERN Migration

## OQ-001: SMS Provider for OTP (Phase 4)

**Status:** Unresolved — blocking live OTP  
**Question:** Which SMS provider will be used for pilgrim OTP delivery?  
**Context:** India requires DLT (Distributed Ledger Technology) registration for transactional SMS. Providers include MSG91, Twilio India, TextLocal, and Kaleyra.  
**Assumption made:** Interim login (family code + full phone number) is active until a real SMS provider is configured. `SMS_PROVIDER` env var is optional; if absent, the system logs `OTP_NOT_CONFIGURED` and uses the interim flow.  
**Action:** User must register with an Indian SMS provider, complete DLT registration, obtain a sender ID and template, and set `SMS_PROVIDER`, `SMS_API_KEY`, `SMS_SENDER_ID` in the production `.env`.

---

## OQ-002: Festival API Key Invalid (Phase 0.3 / Phase 6)

**Status:** Unresolved  
**Question:** The `FESTIVAL_API_KEY` in `.env` returns HTTP 401 (Invalid or inactive API key) from `https://shubh.live/api/v1/panchang/festivals`.  
**Assumption made:** The festival dates from the last successful Firestore export (`data-export/config.json`) will be used as the seed for the initial migration. Admin can manually add/remove dates via the admin UI.  
**Action:** User should check https://shubh.live for account status or obtain a new API key. Until then, festival sync will fail silently and the MERN app will serve the cached Mongo dates.

---

## OQ-003: Render Free Tier vs Paid (Phase 9 / Phase 10)

**Status:** Preference needed  
**Question:** Render free tier sleeps after 15 minutes of inactivity (30–60 s cold start). Does the user want to upgrade to Render's paid tier (~$7/month), or is the external pinger (cron-job.org) sufficient?  
**Assumption made:** External pinger (cron-job.org, free) will be used to keep the server warm by calling `GET /api/health` every 10 minutes.

---

## OQ-004: Custom Domain Before Go-Live (Phase 10)

**Status:** Preference needed  
**Question:** Should a custom domain (e.g., yatrasahayak.in) be configured before the cutover, or is the Vercel subdomain (`*.vercel.app`) acceptable for initial launch?  
**Assumption made:** Vercel subdomain is acceptable for initial launch. Custom domain can be added later.

---

## OQ-005: FastAPI Transition Period (Phase 10)

**Status:** Decision needed  
**Question:** After the MERN cutover, should the FastAPI server (`main.py`) remain running for a few days as a fallback, or be shut down immediately?  
**Assumption made:** FastAPI server will be stopped after the MERN server passes smoke tests. Its Firestore access remains read-only for 7 days per the rollback plan.

---

## OQ-006: Groq Model Availability (Phase 6)

**Status:** Deferred to Phase 6  
**Question:** The spec requires calling the Groq models list on first use to verify `GROQ_MODEL` and `GROQ_SAFETY_MODEL` are available. If either is missing from the list, we must stop and ask the user.  
**Current assumed models:** `openai/gpt-oss-20b` (assistant), `openai/gpt-oss-safeguard-20b` (safety).  
**Action:** Will be resolved during Phase 6 implementation.
