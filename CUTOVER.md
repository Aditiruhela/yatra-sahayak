# Production Cutover Runbook & Rollback Plan — Yatra Sahayak
### Shri Krishna Janmabhoomi, Mathura

This document provides a numbered, battle-tested operational runbook to transition the temple darshan booking system from the legacy prototype (Firebase Firestore + FastAPI + vanilla JS) to the production-grade MERN stack (MongoDB Atlas + Express + React + Node.js).

---

## 1. Executive Summary & Cutover Window

- **Target Systems:**
  - **Legacy:** Firestore (`<your-firebase-project-id>`), FastAPI on `localhost:8000`, Vanilla frontend on `localhost:5500`.
  - **Production:** MongoDB Atlas M0/Dedicated, Express API on Render (`yatra-sahayak-api.onrender.com`), React Vite on Vercel (`yatrasahayak.in` / `yatra-sahayak.vercel.app`).
- **Maintenance Window:** Recommended during off-peak temple hours: **11:00 PM – 11:30 PM IST** (30 minutes total downtime).
- **Core Guarantees:**
  - **Zero Data Loss:** All family registrations, confirmed devotee bookings, and slot counts preserved.
  - **Family Code Preservation:** Every 6-character family code (`44TJ2M`, `RGCPH3`, etc.) is retained unchanged.
  - **Legacy Pass Compatibility:** Devotees holding existing paper passes or raw family codes continue to be admitted via staff terminal scans (`isLegacy: true`).
  - **Rollback Safety:** Legacy Firestore remains read-only for 7 days post-cutover.

---

## 2. Pre-Cutover Preparation Checklist (T-24 Hours)

- [ ] **Step 0.1:** Notify temple management and IT sevadaars of the 30-minute maintenance window.
- [ ] **Step 0.2:** Deploy production Express API to Render per [DEPLOY.md](file:///c:/Users/Dell/OneDrive/Desktop/yatra-sahayak/DEPLOY.md) and confirm `GET /api/health` returns `200 OK`.
- [ ] **Step 0.3:** Deploy React Vite frontend to Vercel per [DEPLOY.md](file:///c:/Users/Dell/OneDrive/Desktop/yatra-sahayak/DEPLOY.md).
- [ ] **Step 0.4:** Configure Render environment variables (`MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `QR_HMAC_SECRET`, `CLIENT_ORIGIN`).
- [ ] **Step 0.5:** Seed staff and administrator accounts:
  ```bash
  node mern/server/src/scripts/seedAdmin.js
  ```
- [ ] **Step 0.6:** Run dry-run verification harness locally:
  ```bash
  node mern/server/tests/test-phase10-cutover-dryrun.js
  ```

---

## 3. Live Cutover Execution Runbook (Numbered Steps)

### Step 1: Announce Maintenance Window & Freeze Legacy Writes (T-00:00)
1. Display a maintenance banner on the old frontend (`index.html`):
   *"Shri Krishna Janmabhoomi Darshan booking system is undergoing scheduled maintenance (11:00 PM – 11:30 PM IST). Bookings will resume shortly."*
2. **Freeze Legacy Writes in Firebase Console:**
   - Navigate to [Firebase Console](https://console.firebase.google.com/) > `<your-firebase-project-id>` > **Firestore Database** > **Rules**.
   - Update security rules to deny all public writes while preserving read access:
   ```javascript
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       // Freeze writes during cutover: allow reads for rollback, deny all writes
       match /{document=**} {
         allow read: if true;
         allow write: if false;
       }
     }
   }
   ```
   - Click **Publish**. This prevents split-brain state or race conditions while the final export is captured.

---

### Step 2: Final Delta Export from Firestore (T+00:05)
Capture the exact, final state of all Firestore documents:
```bash
# Run using the python virtual environment
python scripts/export_firestore.py
```
- Verify the output:
  - `data-export/slots.json` (non-zero size)
  - `data-export/families.json` (non-zero size)
  - `data-export/config.json` (non-zero size)
  - `data-export/export.log` updated with final counts.

---

### Step 3: Run Idempotent Migration into MongoDB Atlas (T+00:10)
Execute the migration script targeting the production MongoDB Atlas instance:
```bash
node mern/server/src/scripts/migrate.js
```
- **What happens:**
  - Normalizes any remaining legacy top-level `visitDate`/`slotId` records into `bookings[]`.
  - Natural key upserts on `(date, slotCode)` for slots, `familyCode` for families.
  - Running twice changes nothing (idempotent).
  - Logs family codes only; zero devotee PII printed.

---

### Step 4: Run Automated Slot Reconciliation & Repair (T+00:15)
Audit slot capacities against actual confirmed devotee headcounts to repair any historical drift:
```bash
node scripts/cutover_sync.js
```
Alternatively, trigger the repair endpoint via the authenticated Admin API:
```bash
curl -X GET "https://yatra-sahayak-api.onrender.com/api/admin/reconcile?repair=true" \
  -H "Authorization: Bearer <ADMIN_JWT_TOKEN>"
```
- Confirms:
  - Stored `bookedCount` matches the sum of members in all confirmed bookings.
  - Any drift is repaired and written to the append-only `AuditLog`.

---

### Step 5: Production Smoke Testing Checklist (T+00:20)
Before pointing live devotee traffic, perform verification smoke tests on the production staging URL:

| Test Item | Verification Method | Expected Result | Checked |
|-----------|---------------------|-----------------|---------|
| 1. System Health | `GET /api/health` | HTTP 200, `{ status: "ok" }` | [ ] |
| 2. Calendar & Slots | Open `/book` | Displays summer/winter timings, 65% online limits | [ ] |
| 3. Create Darshan Booking | Reserve booking for test devotee | HTTP 201, 6-char familyCode returned | [ ] |
| 4. HMAC QR Pass | View booking QR modal | Cryptographic HMAC-SHA256 signature generated | [ ] |
| 5. Staff Gate Check-in | Staff scans QR at `/checkin` | Status changes to `checked_in`, action `entry` | [ ] |
| 6. Exit Gate Check-out | Staff scans QR a 2nd time | Status changes to `checked_out`, action `exit` | [ ] |
| 7. Exit Twice Rejection | Staff scans QR a 3rd time | HTTP 400 Bad Request (Exit twice rejected) | [ ] |
| 8. Legacy Pass Acceptance | Staff scans raw legacy family code | HTTP 200 OK (`isLegacy: true`) | [ ] |
| 9. Devotee Cancellation | Cancel booking via `/my-bookings` | HTTP 200, slot `bookedCount` released | [ ] |
| 10. AI Assistant Tool Call | Devotee queries booking status | Returns own family info, isolates other devotees | [ ] |
| 11. Differential Privacy | `GET /api/public/privacy-count` | Returns Laplace-noised count, ZERO real count | [ ] |

---

### Step 6: DNS Cutover & Traffic Migration (T+00:25)
1. **Update DNS Records:**
   - In your DNS registrar (e.g. GoDaddy / Cloudflare):
     - Point root domain `@` (or `yatrasahayak.in`) CNAME / A record to `cname.vercel-dns.com` (or Vercel apex IP `76.76.21.21`).
     - Point `api.yatrasahayak.in` (if used) to Render web service.
2. **Verify SSL & Proxy Rewrites:**
   - Confirm automatic Let's Encrypt SSL certificates are active on Vercel.
   - Verify `/api/*` requests route through Vercel's `vercel.json` rewrite to Render without CORS issues.
3. **Remove Maintenance Banner:**
   - Devotees now access the modern React frontend.
4. **Shutdown Legacy Local Servers:**
   - Terminate the legacy FastAPI server (`uvicorn main:app`) and static Python server (`localhost:5500`).

---

### Step 7: Post-Cutover Monitoring & Warm-Up Pinger (T+00:30)
1. Configure free pinger at [cron-job.org](https://cron-job.org) hitting:
   `https://yatra-sahayak-api.onrender.com/api/health` every 10 minutes to prevent Render free-tier cold starts.
2. Monitor server logs in Render Dashboard for unhandled errors.

---

## 4. Rollback Plan (7-Day Fallback Window)

If an unrecoverable failure occurs during the cutover window (e.g., persistent database connection failure, critical authentication bug):

### Numbered Rollback Steps:
1. **Step R.1 (Immediate Notification):** Alert temple authorities that cutover is aborting and falling back to the legacy system.
2. **Step R.2 (DNS Reversion - 5 minutes):**
   - Revert DNS CNAME/A records to point back to the legacy host (or temporary static backup server).
3. **Step R.3 (Restore Firestore Write Rules - 2 minutes):**
   - In Firebase Console > Firestore > Rules, restore read/write access:
   ```javascript
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /{document=**} {
         allow read, write: if true;
       }
     }
   }
   ```
   - Click **Publish**.
4. **Step R.4 (Restart FastAPI Server):**
   - Relaunch the Python FastAPI backend service:
   ```bash
   uvicorn main:app --host 0.0.0.0 --port 8000
   ```
5. **Step R.5 (Incident Analysis):**
   - Capture MongoDB diagnostic logs and AuditLog records.
   - Keep Firestore as the live primary database for the next 7 days while resolving root causes.
