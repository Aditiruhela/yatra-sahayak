# Benchmark Rate Limiting Plan

## 1. Rate Limiter Configuration in `mern/server/src`

In the backend codebase, `express-rate-limit` is imported and configured in the following locations:

### Primary (Global API Gatekeeper)
* **File:** [`mern/server/src/index.js`](file:///c:/Users/Dell/OneDrive/Desktop/yatra-sahayak/mern/server/src/index.js#L19-L56)
  * **Line 19:** `const rateLimit = require('express-rate-limit');`
  * **Lines 49–56:** Global limiter definition and mounting on `/api`:
    ```javascript
    // 5. Rate Limiting (100 requests per 15 minutes per IP)
    const limiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 100,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Bahut zyada requests. Kripya 15 minute baad prayas karein.' }
    });
    app.use('/api', limiter);
    ```

### Secondary (Route-Specific Limiters)
* **File:** [`mern/server/src/controllers/authController.js`](file:///c:/Users/Dell/OneDrive/Desktop/yatra-sahayak/mern/server/src/controllers/authController.js#L3-L144)
  * **Line 3:** `const rateLimit = require('express-rate-limit');`
  * **Lines 115–128:** `interimLoginLimiter` (5 attempts per hour per IP + family code)
  * **Lines 133–144:** `otpSendLimiter` (3 requests per 10 minutes per IP + phone)
* **File:** [`mern/server/src/routes/api.js`](file:///c:/Users/Dell/OneDrive/Desktop/yatra-sahayak/mern/server/src/routes/api.js#L3-L19)
  * **Line 3:** `const rateLimit = require('express-rate-limit');`
  * **Lines 12–19:** `chatLimiter` (30 requests per minute per IP on `/api/chat`)

---

## 2. Proposed Single-File Change (`mern/server/src/index.js`)

To enable load testing and benchmarking across `/api` routes without triggering HTTP 429 errors, the built-in `skip` option of `express-rate-limit` can be configured to bypass rate limiting strictly when `NODE_ENV === 'benchmark'`.

### Proposed Diff (Proposal Only — Not Applied)

```diff
--- a/mern/server/src/index.js
+++ b/mern/server/src/index.js
@@ -46,11 +46,12 @@
 app.use(pinoHttp({ logger }));
 
 // 5. Rate Limiting (100 requests per 15 minutes per IP)
 const limiter = rateLimit({
   windowMs: 15 * 60 * 1000,
   max: 100,
   standardHeaders: true,
   legacyHeaders: false,
+  skip: () => (process.env.NODE_ENV === 'benchmark' || env.NODE_ENV === 'benchmark'),
   message: { error: 'Bahut zyada requests. Kripya 15 minute baad prayas karein.' }
 });
 app.use('/api', limiter);
```

---

## 3. Exact PowerShell Commands

### A. Start Server in Benchmark Mode
Run in PowerShell from the repository root:
```powershell
$env:NODE_ENV = "benchmark"; node mern/server/src/index.js
```
*Or, to start it in a separate background window:*
```powershell
Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$env:NODE_ENV='benchmark'; cd '$PWD'; node mern/server/src/index.js"
```

### B. Run Autocannon Benchmark
Run against the benchmark server instance (5 connections, 2 seconds duration):
```powershell
npx autocannon -c 5 -d 2 http://localhost:8000/api/health
```

---

## 4. Environment Enforcement Confirmation

* **When `NODE_ENV=development`**:
  `skip` evaluates to `false`. Every request is tracked in the 15-minute sliding window; exceeding 100 requests returns `HTTP 429 Too Many Requests`.
* **When `NODE_ENV=production`**:
  `skip` evaluates to `false`. Strict rate limiting remains fully active to protect against DDoS and abuse.
* **When `NODE_ENV` is unset**:
  [`mern/server/src/config/env.js`](file:///c:/Users/Dell/OneDrive/Desktop/yatra-sahayak/mern/server/src/config/env.js#L32) defaults `NODE_ENV` to `'development'`, guaranteeing that rate limiting is enabled by default.


---

## 5. Zod Validation for `NODE_ENV` in `env.js`

In [`mern/server/src/config/env.js`](file:///c:/Users/Dell/OneDrive/Desktop/yatra-sahayak/mern/server/src/config/env.js#L32), `NODE_ENV` is defined on line 32 as:

```javascript
NODE_ENV: z.string().default('development'),
```

Because the schema uses `z.string()` without an enum restriction (`z.enum(['development', 'production'])`), it safely accepts `"benchmark"` as a valid environment value without triggering a Zod validation error on boot.

---

## 6. Complete Inventory of `express-rate-limit` Instances

There are four distinct `express-rate-limit` instances in `mern/server/src`:

| # | File Path | Line Range | Instance Name | Configuration | Scope |
|:---:|---|:---:|---|---|---|
| **1** | [`mern/server/src/index.js`](file:///c:/Users/Dell/OneDrive/Desktop/yatra-sahayak/mern/server/src/index.js#L49-L56) | Lines 49–56 | `limiter` | `windowMs: 15 * 60 * 1000`, `max: 100` | Global `/api` router middleware |
| **2** | [`mern/server/src/controllers/authController.js`](file:///c:/Users/Dell/OneDrive/Desktop/yatra-sahayak/mern/server/src/controllers/authController.js#L115-L128) | Lines 115–128 | `interimLoginLimiter` | `windowMs: 60 * 60 * 1000`, `max: 5`, custom key (IP + familyCode) | `POST /api/auth/interim-login` |
| **3** | [`mern/server/src/controllers/authController.js`](file:///c:/Users/Dell/OneDrive/Desktop/yatra-sahayak/mern/server/src/controllers/authController.js#L133-L144) | Lines 133–144 | `otpSendLimiter` | `windowMs: 10 * 60 * 1000`, `max: 3`, custom key (IP + phone) | `POST /api/auth/otp/send` & `/auth/phone/send-otp` |
| **4** | [`mern/server/src/routes/api.js`](file:///c:/Users/Dell/OneDrive/Desktop/yatra-sahayak/mern/server/src/routes/api.js#L12-L19) | Lines 12–19 | `chatLimiter` | `windowMs: 60 * 1000`, `max: 30` | `POST /api/chat` |

---

## 7. Proposed Shared Helper: `src/middleware/rateLimits.js`

To consolidate bypass logic and prevent code duplication, a shared middleware module can export a unified skip guard or preconfigured limiters.

### Proposed Code: `mern/server/src/middleware/rateLimits.js` (Proposal Only — Not Created)

```javascript
/**
 * rateLimits.js — Centralized rate-limiting configuration with dual-gate benchmark bypass.
 *
 * SAFETY GUARD:
 * Rate limits are skipped ONLY if BOTH conditions are met:
 * 1. NODE_ENV === 'benchmark'
 * 2. CLIENT_ORIGIN points to localhost or loopback (prevents accidental production bypass)
 */

const rateLimit = require('express-rate-limit');
const { env } = require('../config/env');

function shouldSkipLimiter() {
  const isBenchmark = (process.env.NODE_ENV === 'benchmark' || env.NODE_ENV === 'benchmark');
  const origin = env.CLIENT_ORIGIN || process.env.CLIENT_ORIGIN || '';
  const isLocalhost = origin.includes('localhost') || origin.includes('127.0.0.1');

  // Both gates must evaluate to true
  return isBenchmark && isLocalhost;
}

// 1. Global API Limiter (100 req / 15 min)
const globalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkipLimiter,
  message: { error: 'Bahut zyada requests. Kripya 15 minute baad prayas karein.' }
});

// 2. Interim Login Limiter (5 attempts / hr / IP+code)
const interimLoginLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkipLimiter,
  keyGenerator: (req) => {
    const rawCode = (req.body && req.body.familyCode) ? String(req.body.familyCode).trim().toUpperCase() : 'UNKNOWN';
    return `${req.ip}_${rawCode}`;
  },
  validate: { keyGeneratorIpFallback: false },
  message: { error: 'Bahut zyada login prayas. Kripya 1 ghante baad prayas karein.' }
});

// 3. OTP Send Limiter (3 req / 10 min / IP+phone)
const otpSendLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkipLimiter,
  keyGenerator: (req) => {
    const rawPhone = (req.body && req.body.phone) ? String(req.body.phone).trim() : 'UNKNOWN';
    return `${req.ip}_${rawPhone}`;
  },
  validate: { keyGeneratorIpFallback: false },
  message: { error: 'Bahut zyada OTP anurodh. Kripya 10 minute baad prayas karein.' }
});

// 4. AI Chat Limiter (30 req / min)
const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: shouldSkipLimiter,
  validate: { keyGeneratorIpFallback: false },
  message: { error: 'Bahut zyada chat requests. Kripya 1 minute baad prayas karein.' }
});

module.exports = {
  shouldSkipLimiter,
  globalApiLimiter,
  interimLoginLimiter,
  otpSendLimiter,
  chatLimiter
};
```

---

## 8. Confirmation of Production Default Enforcement

* **Production Environment (`NODE_ENV=production`)**:
  `isBenchmark` evaluates to `false`. Therefore, `shouldSkipLimiter()` evaluates to `false`, and all limiters actively enforce quotas.
* **Accidental Misconfiguration Protection**:
  Even if an operator mistakenly configures `NODE_ENV=benchmark` on a live production deployment, `isLocalhost` evaluates to `false` (since `CLIENT_ORIGIN` is a live domain such as `https://yatrasahayak.in`), ensuring the limiters will **not** be bypassed.
* **Default Behavior**:
  If `NODE_ENV` is omitted or unassigned, line 32 of `env.js` defaults to `'development'`, guaranteeing that all rate limits remain strictly enabled out of the box.
