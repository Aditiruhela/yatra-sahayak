# Production Deployment Runbook — Yatra Sahayak MERN

This runbook documents every manual step required to deploy the Yatra Sahayak MERN stack to production using MongoDB Atlas, Render (Node.js API), and Vercel (React Frontend).

---

## 1. MongoDB Atlas Setup

### Step 1.1: Create Cluster & Database User
1. Log in to [MongoDB Atlas](https://cloud.mongodb.com/).
2. Create a new free M0 or shared cluster (select AWS `ap-south-1` Mumbai region for lowest latency to Mathura devotees).
3. Under **Security > Database Access**:
   - Click **Add New Database User**.
   - Authentication Method: **Password**.
   - Set Username: `yatra_admin` (or your choice).
   - Generate a strong password and save it securely.
   - User Privileges: `Read and write to any database` (or restrict to `yatra_sahayak`).

### Step 1.2: Network Access & IP Allowlist
Render and serverless cloud hosts dynamically rotate outbound IPs.
1. Under **Security > Network Access**:
   - Click **Add IP Address**.
   - Select **Allow Access From Anywhere** (`0.0.0.0/0`).
   - Entry comment: `Render and Vercel cloud deployment`.
   - Click **Confirm**.

### Step 1.3: Obtain Connection String
1. Under **Deployment > Database**:
   - Click **Connect** on your cluster.
   - Select **Drivers** (Node.js).
   - Copy the SRV URI:
     ```text
     mongodb+srv://<username>:<password>@cluster0.abcde.mongodb.net/yatra_sahayak?retryWrites=true&w=majority&appName=YatraSahayak
     ```
   - Replace `<username>` and `<password>` with your created database credentials.

---

## 2. Backend Deployment (Render Web Service)

### Step 2.1: Create Render Web Service
1. Log in to [Render Dashboard](https://dashboard.render.com/).
2. Click **New + > Web Service**.
3. Connect your GitHub / GitLab repository containing `yatra-sahayak`.
4. Configure service parameters:
   - **Name:** `yatra-sahayak-api`
   - **Region:** `Singapore` or `Frankfurt` (choose nearest available to India).
   - **Branch:** `main`
   - **Root Directory:** `mern/server`
   - **Runtime:** `Node`
   - **Build Command:** `npm ci`
   - **Start Command:** `npm start` (or `node src/index.js`)
   - **Plan:** Free or Starter ($7/mo)

### Step 2.2: Configure Environment Variables
Under the service's **Environment** tab, set the following keys:

| Variable Name | Required | Example / Description |
|---------------|----------|-----------------------|
| `NODE_ENV` | Yes | `production` |
| `PORT` | Yes | `8000` (or leave default assigned by Render) |
| `CLIENT_ORIGIN` | Yes | `https://yatra-sahayak.vercel.app` (your Vercel frontend URL) |
| `MONGODB_URI` | Yes | `mongodb+srv://...` (Atlas SRV string obtained in Step 1.3) |
| `JWT_ACCESS_SECRET` | Yes | 64-byte random hex string (generated via `node scripts/genSecrets.js`) |
| `JWT_REFRESH_SECRET` | Yes | 64-byte random hex string (generated via `node scripts/genSecrets.js`) |
| `QR_HMAC_SECRET` | Yes | 64-byte random hex string (generated via `node scripts/genSecrets.js`) |
| `GROQ_API_KEY` | Optional | `gsk_...` (from console.groq.com) |
| `GROQ_MODEL` | Optional | `openai/gpt-oss-20b` |
| `GROQ_SAFETY_MODEL` | Optional | `openai/gpt-oss-safeguard-20b` |
| `OPENWEATHER_API_KEY`| Optional | 32-character hex API key from openweathermap.org |
| `FESTIVAL_API_KEY` | Optional | Shubh API festival key |

### Step 2.3: Database Migration & Admin Seeding
Once deployed on Render, execute initial migration and seed admin via the Render Shell or one-time remote run:
```bash
node src/scripts/migrate.js
node src/scripts/seedAdmin.js
```

### Step 2.4: Cold Starts & External Keep-Warm Pinger
Render's free tier spins down after 15 minutes of inactivity, causing a 30–60 second delay on the first cold request:
1. Register a free account at [cron-job.org](https://cron-job.org) or [UptimeRobot](https://uptimerobot.com).
2. Create a new monitor pinging:
   ```text
   GET https://yatra-sahayak-api.onrender.com/api/health
   ```
3. Schedule frequency: **Every 10 minutes**.
4. This keeps the Node.js process warm and active continuously without sleeping.

---

## 3. Frontend Deployment (Vercel)

### Step 3.1: Connect Vercel Project
1. Log in to [Vercel](https://vercel.com).
2. Click **Add New > Project**.
3. Import your repository.
4. Set build settings:
   - **Framework Preset:** `Vite`
   - **Root Directory:** Click edit and select `mern/client`.
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - **Install Command:** `npm install`

### Step 3.2: Environment Variables
Add under **Settings > Environment Variables**:
- `VITE_API_BASE_URL`: `/api` (or `https://yatra-sahayak-api.onrender.com/api` if not using rewrites).

### Step 3.3: Vercel Reverse Proxy Rewrites
A `vercel.json` file is present in `mern/client/vercel.json`:
```json
{
  "rewrites": [
    {
      "source": "/api/:path*",
      "destination": "https://yatra-sahayak-api.onrender.com/api/:path*"
    },
    {
      "source": "/(.*)",
      "destination": "/index.html"
    }
  ]
}
```
*Benefits of Reverse Proxy Rewrites:*
- Both frontend and backend appear under the same origin (`yatra-sahayak.vercel.app`).
- First-party cookies (`SameSite=Lax`) work without browser third-party cookie blocking.
- Avoids CORS pre-flight delays on standard API calls.

### Step 3.4: Cross-Origin Cookie Fallback (If on separate domains)
If Vercel rewrites are NOT used and the client calls Render directly cross-origin:
- The server sets cookies with `SameSite=None; Secure`.
- In `mern/server/src/controllers/authController.js`, cookies are set with:
  ```javascript
  const isProd = process.env.NODE_ENV === 'production';
  const cookieOptions = {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax'
  };
  ```
- This ensures cookies are reliably sent over HTTPS across distinct domains.

---

## 4. Post-Deployment Verification Checklist

Verify all services in live production:
- [ ] `GET https://<api-domain>/api/health` returns `200 OK` with `{ status: "ok" }`.
- [ ] Devotee can view available darshan slots on the calendar (`/book`).
- [ ] Devotee can reserve a booking and receive an HMAC-SHA256 signed QR pass.
- [ ] Gate staff can log in (`/login`) and scan/validate devotee passes (`/checkin`).
- [ ] Devotee can check registration status via AI Assistant widget (`/assistant`).
- [ ] Admin can log in and view live crowd insights, reconcile slot drift, and check fairness (`/admin/insights`).
