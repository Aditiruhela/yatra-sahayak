# Credentials Management & Rotation Guide

**Golden Rule:** Never commit real secrets, `.env` files, or `serviceAccountKey.json` to Git, and never expose private keys inside `VITE_*` variables or client code.

---

## 1. Where Credentials Are Stored

- **Local Development:** Single primary backend file at [`mern/server/.env`](../mern/server/.env) (gitignored).
- **Pre-Cleanup Protected Backup (Outside OneDrive):** `C:\Users\Dell\AppData\Local\YatraSahayakBackups\20261219_1840\secrets_protected` (restricted NTFS ACL to current Windows user only).
- **Production (Render):** Render Dashboard → **Service → Environment** (never stored in `render.yaml`).

---

## 2. How Local Credentials Were Initialized

- Existing valid `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `QR_HMAC_SECRET` in `mern/server/.env` were preserved untouched.
- Missing application-owned credentials (`ADMIN_PASSWORD`, `STAFF_PASSWORD`, `STAFF_ENROLLMENT_CODE`, `INTERNAL_SYNC_KEY`) were generated with Node.js `crypto.randomBytes` (24–32 random bytes).
- To retrieve your generated local values for testing or admin login, inspect `mern/server/.env` locally in your editor.

---

## 3. First-Login Password Change Flow (Admin & Staff)

1. Initial seeded `admin` / `staff` accounts created from `ADMIN_PASSWORD` / `STAFF_PASSWORD` are marked `mustChangePassword: true` **only when first created** (existing accounts' passwords are never overwritten on server restart).
2. On first login in the web app, a security notice banner invites the signed-in admin/staff user to set a new password (minimum 8 characters) via `POST /api/auth/change-password`.
3. Alternatively, create or update an admin password via CLI without env seeding:
   ```bash
   npm --prefix mern/server run setup-admin -- mahant "<StrongPassword>" "Temple Admin"
   ```

---

## 4. Rotating Previously Exposed or Compromised Credentials

Because earlier repository commits pushed an unrestricted Google/Firebase `AIza...` key and default test passwords (`admin123`, `staff123`, `MANDIR2026`) before cleanup:

1. **Google / Firebase Web API Key (`FIREBASE_API_KEY`):** In Google Cloud Console → **APIs & Services → Credentials**, rotate the key if Gemini/Generative Language APIs were enabled on it; restrict browser Firebase keys by HTTP referrers and allowed APIs only (never Gemini).
2. **Gemini API Key (`GEMINI_API_KEY`):** Generate/rotate at [Google AI Studio](https://aistudio.google.com/apikey) (`sync: false` or Render Dashboard only; never client-side).
3. **Groq API Key (`GROQ_API_KEY`):** Since the key appeared in an earlier screenshot/local test session, rotate it at [Groq Console](https://console.groq.com/keys) before production launch.
4. **OpenWeather (`OPENWEATHER_API_KEY`) & Optional Panchang (`FESTIVAL_API_KEY`):** Manage at [OpenWeather](https://home.openweathermap.org/api_keys). Note: `FESTIVAL_EXTERNAL_SYNC` defaults to `false` because Yatra Sahayak runs an offline Mathura Panchang engine (`@ishubhamx/panchangam-js`) without requiring `FESTIVAL_API_KEY` (obsolete ShubhAI keys can be safely deleted on Render).
5. **JWT / HMAC Signing Secrets:** Never reuse local secrets in production; `render.yaml` generates isolated secrets via `generateValue: true`.
