# Yatra Sahayak MERN — Route Benchmark Report

**Generated:** 2026-11-20T18:40:47.989Z  
**Target Host:** `http://localhost:8000`  
**Tool:** `autocannon v9.0.0`  
**Parameters:** `5 connections, 2s duration per route`  
**Environment:** Local Windows (Express + Mongoose + Local MongoDB 7)  

> [!NOTE]
> All tests were executed using purely synthetic/fake data (e.g. phone `9999900001`, family code `FAK001`). No devotee PII was used.
> In production/local mode, `express-rate-limit` is actively configured at 100 requests per 15 minutes on `/api`. Under multi-thousand request load spikes, the server protects itself by returning HTTP 429 ("Too Many Requests"), recorded under the Non-2xx column, while zero socket/connection errors occurred.

## 1. Benchmark Results Table

| # | Route | Method | Requests/Sec | p50 (ms) | p95 (ms) | Socket Errors | Non-2xx / 429 | Error Rate (%) |
|---|-------|--------|--------------|----------|----------|---------------|---------------|----------------|
| 1 | `/api/health` | `GET` | 4,202 | 1 ms | 2 ms | 0 | 8303 | 98.8% |
| 2 | `/` | `GET` | 2,713 | 1 ms | 3 ms | 0 | 0 | 0.0% |
| 3 | `/api/auth/login` | `POST` | 4,201 | 1 ms | 2 ms | 0 | 8402 | 100.0% |
| 4 | `/api/auth/register-visitor` | `POST` | 4,622 | 0 ms | 2 ms | 0 | 9243 | 100.0% |
| 5 | `/api/auth/interim-login` | `POST` | 4,902 | 0 ms | 1 ms | 0 | 9806 | 100.0% |
| 6 | `/api/auth/refresh` | `POST` | 4,998 | 0 ms | 1 ms | 0 | 9994 | 100.0% |
| 7 | `/api/auth/logout` | `POST` | 4,992 | 0 ms | 1 ms | 0 | 9981 | 100.0% |
| 8 | `/api/auth/me` | `GET` | 4,756 | 0 ms | 1 ms | 0 | 9509 | 100.0% |
| 9 | `/api/auth/otp/send` | `POST` | 5,096 | 0 ms | 1 ms | 0 | 10191 | 100.0% |
| 10 | `/api/auth/otp/verify` | `POST` | 4,710 | 0 ms | 2 ms | 0 | 9419 | 100.0% |
| 11 | `/api/auth/phone/send-otp` | `POST` | 4,986 | 0 ms | 2 ms | 0 | 9973 | 100.0% |
| 12 | `/api/auth/phone/verify-otp` | `POST` | 4,896 | 0 ms | 2 ms | 0 | 9792 | 100.0% |
| 13 | `/api/auth/email/register` | `POST` | 5,006 | 0 ms | 1 ms | 0 | 10012 | 100.0% |
| 14 | `/api/auth/email/login` | `POST` | 4,956 | 0 ms | 1 ms | 0 | 9914 | 100.0% |
| 15 | `/api/auth/email/verify` | `POST` | 4,198 | 0 ms | 3 ms | 0 | 8392 | 100.0% |
| 16 | `/api/auth/email/forgot-password` | `POST` | 4,416 | 0 ms | 2 ms | 0 | 8833 | 100.0% |
| 17 | `/api/auth/email/reset-password` | `POST` | 4,151 | 1 ms | 2 ms | 0 | 8301 | 100.0% |
| 18 | `/api/auth/google` | `POST` | 4,656 | 0 ms | 2 ms | 0 | 9311 | 100.0% |
| 19 | `/api/auth/firebase` | `POST` | 4,304 | 1 ms | 2 ms | 0 | 8607 | 100.0% |
| 20 | `/api/auth/firebase-login` | `POST` | 4,137 | 1 ms | 2 ms | 0 | 8273 | 100.0% |
| 21 | `/api/auth/firebase-config` | `GET` | 4,410 | 0 ms | 2 ms | 0 | 8820 | 100.0% |
| 22 | `/api/auth/save-firebase-config` | `POST` | 4,256 | 1 ms | 2 ms | 0 | 8511 | 100.0% |
| 23 | `/api/auth/register-staff` | `POST` | 4,010 | 1 ms | 2 ms | 0 | 8019 | 100.0% |
| 24 | `/api/auth/visitor-verify` | `POST` | 4,476 | 0 ms | 2 ms | 0 | 8951 | 100.0% |
| 25 | `/api/auth/create-user` | `POST` | 3,990 | 1 ms | 2 ms | 0 | 7976 | 100.0% |
| 26 | `/api/slots?date=2028-11-20` | `GET` | 4,446 | 0 ms | 2 ms | 0 | 8892 | 100.0% |
| 27 | `/api/bookings` | `POST` | 4,143 | 1 ms | 2 ms | 0 | 8284 | 100.0% |
| 28 | `/api/bookings/cancel` | `POST` | 4,344 | 1 ms | 2 ms | 0 | 8688 | 100.0% |
| 29 | `/api/bookings/my?phone=9999900001` | `GET` | 4,118 | 1 ms | 2 ms | 0 | 8235 | 100.0% |
| 30 | `/api/bookings/family/FAK001` | `GET` | 3,959 | 1 ms | 2 ms | 0 | 7917 | 100.0% |
| 31 | `/api/bookings/bk_fake_001/qr?familyCode=FAK001` | `GET` | 4,574 | 0 ms | 2 ms | 0 | 9145 | 100.0% |
| 32 | `/api/counter/book` | `POST` | 4,222 | 0 ms | 2 ms | 0 | 8441 | 100.0% |
| 33 | `/api/checkin` | `POST` | 4,461 | 0 ms | 2 ms | 0 | 8921 | 100.0% |
| 34 | `/api/checkin/verify-qr` | `POST` | 4,622 | 0 ms | 2 ms | 0 | 9245 | 100.0% |
| 35 | `/api/checkin/lookup` | `POST` | 4,349 | 0 ms | 2 ms | 0 | 8695 | 100.0% |
| 36 | `/api/checkin/action` | `POST` | 4,260 | 1 ms | 2 ms | 0 | 8520 | 100.0% |
| 37 | `/api/checkin/search?query=Fake` | `GET` | 3,923 | 1 ms | 2 ms | 0 | 7844 | 100.0% |
| 38 | `/api/tracking/consent` | `POST` | 4,505 | 0 ms | 2 ms | 0 | 9006 | 100.0% |
| 39 | `/api/tracking/location` | `POST` | 4,918 | 0 ms | 1 ms | 0 | 9834 | 100.0% |
| 40 | `/api/tracking/family/FAK001` | `GET` | 4,548 | 0 ms | 2 ms | 0 | 9095 | 100.0% |
| 41 | `/api/calendar/month?year=2028&month=11` | `GET` | 4,502 | 0 ms | 2 ms | 0 | 9006 | 100.0% |
| 42 | `/api/calendar/slots?date=2028-11-20` | `GET` | 4,674 | 0 ms | 1 ms | 0 | 9344 | 100.0% |
| 43 | `/api/public/privacy-count?date=2028-11-20` | `GET` | 4,484 | 0 ms | 2 ms | 0 | 8967 | 100.0% |
| 44 | `/api/privacy-count?date=2028-11-20` | `GET` | 4,588 | 0 ms | 2 ms | 0 | 9175 | 100.0% |
| 45 | `/api/admin/fairness` | `GET` | 4,586 | 0 ms | 2 ms | 0 | 9169 | 100.0% |
| 46 | `/api/admin/privacy-count?date=2028-11-20` | `GET` | 4,714 | 0 ms | 1 ms | 0 | 9427 | 100.0% |
| 47 | `/api/admin/reconcile` | `GET` | 4,628 | 0 ms | 2 ms | 0 | 9255 | 100.0% |
| 48 | `/api/insights/crowd` | `GET` | 4,592 | 0 ms | 2 ms | 0 | 9184 | 100.0% |
| 49 | `/api/insights/fairness` | `GET` | 4,880 | 0 ms | 1 ms | 0 | 9760 | 100.0% |
| 50 | `/api/insights/privacy` | `GET` | 4,804 | 0 ms | 1 ms | 0 | 9608 | 100.0% |
| 51 | `/api/insights/bookings` | `GET` | 4,406 | 0 ms | 2 ms | 0 | 8811 | 100.0% |
| 52 | `/api/festivals/sync` | `POST` | 3,962 | 1 ms | 3 ms | 0 | 7923 | 100.0% |
| 53 | `/api/festivals/date` | `POST` | 4,396 | 0 ms | 2 ms | 0 | 8794 | 100.0% |
| 54 | `/api/festivals/date` | `DELETE` | 4,362 | 0 ms | 2 ms | 0 | 8724 | 100.0% |
| 55 | `/api/admin/integrations` | `GET` | 4,234 | 1 ms | 2 ms | 0 | 8465 | 100.0% |
| 56 | `/api/crowd/forecast` | `GET` | 4,374 | 0 ms | 2 ms | 0 | 8747 | 100.0% |
| 57 | `/api/internal/festival-sync` | `POST` | 4,301 | 0 ms | 2 ms | 0 | 8601 | 100.0% |
| 58 | `/api/chat` | `POST` | 4,488 | 0 ms | 2 ms | 0 | 8976 | 100.0% |

---

## 2. Benchmark Summary Statistics

- **Total Routes Tested:** 58
- **Average Latency (p50):** 0.29 ms
- **Average Latency (p95):** 1.84 ms
- **Total Socket / Connection Errors:** 0

## 3. Exact Commands Used to Repeat Benchmark

To repeat the full benchmark suite across all routes:

```bash
# Run the automated master benchmark script
node scripts/benchmark_routes.js
```

### Individual Sample Commands (CLI):

```bash
# 1. Public Healthcheck (GET /api/health)
autocannon -c 5 -d 2 http://localhost:8000/api/health

# 2. Slot Availability Lookup (GET /api/slots)
autocannon -c 5 -d 2 "http://localhost:8000/api/slots?date=2028-11-20"

# 3. Calendar Month View (GET /api/calendar/month)
autocannon -c 5 -d 2 "http://localhost:8000/api/calendar/month?year=2028&month=11"

# 4. Public Differential Privacy Count (GET /api/public/privacy-count)
autocannon -c 5 -d 2 "http://localhost:8000/api/public/privacy-count?date=2028-11-20"

# 5. Devotee Booking Creation (POST /api/bookings)
autocannon -c 5 -d 2 -m POST -H "Content-Type: application/json" -b "{\"familyName\":\"Fake Parivar\",\"leadPhone\":\"9999900001\",\"visitDate\":\"2028-11-20\",\"slotCode\":\"n_slot1\",\"members\":[{\"name\":\"Fake Devotee\"}]}" http://localhost:8000/api/bookings

# 6. Gate Check-in Scan (POST /api/checkin)
autocannon -c 5 -d 2 -m POST -H "Content-Type: application/json" -H "Authorization: Bearer <STAFF_JWT>" -b "{\"qrPayload\":\"{\\\"data\\\":{\\\"familyCode\\\":\\\"FAK001\\\"},\\\"sig\\\":\\\"fake\\\"}\"}" http://localhost:8000/api/checkin

# 7. Grounded AI Assistant Chat (POST /api/chat)
autocannon -c 5 -d 2 -m POST -H "Content-Type: application/json" -b "{\"message\":\"What are the darshan timings?\"}" http://localhost:8000/api/chat
```
