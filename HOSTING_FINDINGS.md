# Hosting Findings — Yatra Sahayak

## Current Architecture (Before Cutover)

### Frontend
- **Platform:** None formally hosted. Served as static files via Python's built-in HTTP server or VS Code Live Server on the **developer's machine** (localhost:5500 or 127.0.0.1:5500).
- **Evidence:** `main.py` CORS origins = `"http://localhost:5500,http://127.0.0.1:5500"`; no `firebase.json` hosting block detected, no `vercel.json`, no `netlify.toml`, no `render.yaml`.
- **Firebase Hosting:** `firebase.json` not found in the project root (not configured for hosting).

### Backend (AI / Insights)
- **Platform:** FastAPI (`main.py`) running on **localhost:8000** — developer's machine only.
- **Evidence:** `admin.js` line 2: `const API_BASE = "http://localhost:8000"`; `assistant.js` line 2: `const API_BASE = "http://localhost:8000"`. This confirms insights and the assistant only work when the developer runs the Python server locally.
- **No deployment config found** (Render, Railway, Heroku, Fly.io — none detected).

### Database
- **Firestore (Google Firebase)** — cloud-hosted, project `<your-firebase-project-id>`.
- Register, checkin, mybookings pages write directly to Firestore from the browser using the client SDK — this is the security issue being fixed by the MERN migration.

### MERN Stack (In-Progress)
- **Server:** `mern/server/` — Express + Mongoose, not yet deployed.
- **Client:** `mern/client/` — React + Vite, not yet deployed.
- **Local MongoDB:** `.mongo_data/` directory at project root (local `mongod` instance).
- **Target MongoDB:** Atlas (cloud-hosted), URI to be set in `MONGODB_URI`.

---

## Git Remotes

No `.git` folder found — this project has not been initialized as a git repository. No remote hosting detected.

---

## What the Cutover Needs

| Step | Action |
|------|--------|
| 1 | Deploy MERN server to **Render** (free tier, Web Service) |
| 2 | Set all required env vars in Render dashboard |
| 3 | Deploy React client to **Vercel** (free tier) |
| 4 | Add `vercel.json` rewrite: `/api/*` → Render URL (same-origin trick for cookies) |
| 5 | Point `VITE_API_BASE_URL` in Vercel env to the Vercel `/api` prefix (not Render directly) |
| 6 | Set up MongoDB Atlas cluster, whitelist Render IPs, paste Atlas URI into Render env |
| 7 | Set Firestore rules to deny all writes; keep read-only 7 days for rollback |
| 8 | Update (or retire) FastAPI server — it can be stopped once MERN is live |

### Cookie Strategy
JWT tokens in httpOnly cookies. For cross-origin (Render server ↔ Vercel frontend) the cookie must be `SameSite=None; Secure`. The Vercel rewrite (`/api/*` → Render) makes the browser see **same origin**, which avoids Safari's ITP third-party cookie blocking and makes `SameSite=Lax` work too. This is the preferred approach.

### Render Free Tier Cold Starts
Render's free tier spins down after 15 minutes of inactivity. Cold start takes 30–60 seconds. Solution: external pinger (cron-job.org or GitHub Actions) hits `GET /api/health` every 10 minutes.

### DNS / CNAME
No custom domain configured. For production, a custom domain should point to Vercel (frontend). The Vercel rewrite handles backend routing transparently.

---

## Open Questions
- Does the user want to pay for Render's paid tier to avoid cold starts?
- Is a custom domain needed before go-live?
- Will the FastAPI server remain for a transition period or be shut down immediately?

Logged in OPEN_QUESTIONS.md.
