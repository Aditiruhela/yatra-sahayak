# Yatra Sahayak — Beginner Render Deployment Guide

This guide deploys both the **React frontend** and **Express backend** together on **Render's Free Web Service tier** using [`render.yaml`](../render.yaml). Once deployed, anyone can open the website on mobile or desktop with your laptop and local servers switched off.

---

## Step 1 — Set Up Free Cloud Database (MongoDB Atlas M0)

1. Sign in to [MongoDB Atlas](https://cloud.mongodb.com/) and open your **Cluster0** (M0 Free Tier, AWS Mumbai `ap-south-1` recommended for Mathura traffic).
2. **Create an application database user (least privilege):**
   - Go to **Security → Database Access → Add New Database User**.
   - Choose **Password** authentication, create a dedicated user (e.g., `yatra_app_user`), generate a strong alphanumeric password (or URL-encode special characters), and grant **Built-in Role: `readWrite` scoped only to the `yatra_sahayak` database**.
3. **Allow Render outbound IP addresses:**
   - Go to **Security → Network Access → Add IP Address**.
   - Select **Allow Access From Anywhere (`0.0.0.0/0`)** because Render free-tier services rotate outbound IPs.
4. **Copy your SRV connection string:**
   - Go to **Deployment → Database → Connect → Drivers (Node.js)**.
   - Copy the `mongodb+srv://...` string, insert your database user and password (no `<` or `>` brackets), and ensure `/yatra_sahayak` is the database name before `?retryWrites=true&w=majority`.

---

## Step 2 — Deploy via Render Blueprint (`render.yaml`)

1. Push your reviewed commits to GitHub (`main` branch).
2. Open [Render Dashboard](https://dashboard.render.com/) → **New + → Blueprint**.
3. Select the `Aditiruhela/yatra-sahayak` repository.
4. Render automatically configures:
   - **Plan:** `Free`
   - **Build Command:** `npm --prefix mern/client ci --include=dev && npm --prefix mern/client run build && npm --prefix mern/server ci --omit=dev`
   - **Start Command:** `npm --prefix mern/server start`
   - **Health Check Path:** `/api/health`
   - **Auto-generated secrets:** `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `QR_HMAC_SECRET`, `INTERNAL_SYNC_KEY`, `STAFF_ENROLLMENT_CODE`
5. When prompted, paste **only**:
   - **`MONGODB_URI`** — your MongoDB Atlas SRV string from Step 1.
6. Click **Deploy Blueprint**.

---

## Step 3 — Optional Enhancements (In Render Dashboard → Environment)

The app works out-of-the-box for bookings, check-in, crowd estimates, and rule-based assistant answers with zero extra keys. To enable live AI chat, live weather, or seeded admin/staff accounts:

- **AI Assistant:** Add `GEMINI_API_KEY` ([Google AI Studio](https://aistudio.google.com/apikey)) and/or `GROQ_API_KEY` ([Groq Console](https://console.groq.com/keys)).
- **Weather Forecast:** Add `OPENWEATHER_API_KEY` ([OpenWeatherMap](https://home.openweathermap.org/api_keys)).
- **Admin & Staff Login:** Either add strong `ADMIN_PASSWORD` + `STAFF_PASSWORD` (and real `ADMIN_EMAIL` / `STAFF_EMAIL`) in **Environment** before first boot, or run `npm run setup-admin -- <username> "<StrongPassword>" "Admin Name"` once in Render Shell, then sign in and change temporary passwords if prompted.
- **Keep-Warm Ping (Optional Free Workaround):** Render Free spins down after **15 minutes** without HTTP traffic (`30–60s` cold start). A free ping every **10–14 minutes** to `GET https://<your-service>.onrender.com/api/health` keeps it responsive (~720–744 hrs/month within Render's 750 free hours/month).

---

## Step 4 — Verify After Deployment

1. Open `https://<your-service>.onrender.com/api/health` → expect `{"status":"ok",...}`.
2. Open `https://<your-service>.onrender.com/` from your phone on cellular data (laptop powered off).
3. Test slot lookup, booking + QR generation, `/assistant` Hinglish query, and confirm `/api/admin/integrations` rejects unauthenticated requests (`401`).
