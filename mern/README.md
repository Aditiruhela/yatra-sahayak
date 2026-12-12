# Yatra Sahayak (MERN + AI)

Production MERN + AI conversion of the temple visit reservation and crowd management system for Shri Krishna Janmabhoomi, Mathura.

---

## 🚀 Windows PowerShell Quick Start

### 1. Start MongoDB Daemon (Terminal 1)
```powershell
& "C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe" --dbpath "C:\Users\Dell\Desktop\yatra-sahayak\.mongo_data" --port 27017 --bind_ip 127.0.0.1
```
*(If `.mongo_data` folder does not exist, PowerShell will create it or run `mkdir C:\Users\Dell\Desktop\yatra-sahayak\.mongo_data`).*

### 2. First-Time Setup & Build (Terminal 2)
```powershell
cd C:\Users\Dell\Desktop\yatra-sahayak\mern

# Copy configuration template
cp server\.env.example server\.env

# Install backend dependencies & run tests
cd server
npm install
npm test

# Setup custom administrator account (Never ships default password)
npm run setup-admin -- mahant SecureAdmin2026! "Mahant Ji"

# Install frontend & build static bundle
cd ..\client
npm install
npm run build
```

### 3. Start Application
```powershell
cd C:\Users\Dell\Desktop\yatra-sahayak\mern\server
npm start
```
Browser mein open karein: **`http://localhost:8000`**

---

## 🧪 Automated Test Suites

```powershell
cd C:\Users\Dell\Desktop\yatra-sahayak\mern\server

# 1. Complete User Journeys A through F (26 automated checks)
npm test

# 2. Roles, Permissions & Visitor Ownership Isolation
node tests/test-roles-and-permissions.js

# 3. Persistent MongoDB Restart & Crash-Safety Verification
node tests/test-persistence-restart.js

# 4. Booking Integrity, Concurrency, Rollback & Quota Separation
node tests/test-booking-integrity-concurrency.js

# 5. Full-Stack End-to-End HTTP Integration (All 8 User Journeys)
node tests/test-browser-and-api-journeys.js
```

---

## 📋 5-Minute Manual Test (Hinglish Guide)

Browser mein `http://localhost:8000` open karein aur ye steps follow karein:

### Step 1: Calendar & Crowd Colors Dekhein (Visitor View)
1. Homepage par **"Book Darshan"** tab par jayein.
2. Month calendar mein har taarikh par color indicator dekhein:
   - **Green**: Normal crowd (< 1.3x)
   - **Yellow**: Moderate crowd (1.3x – 2.5x)
   - **Red**: Peak festival crowd (> 2.5x)
3. Ek upcoming date par click karein (jaise `2026-11-25`).
4. Niche **Time Slots** load honge. Har slot ke sath **Hourly Busyness Dot** (Green/Yellow/Red) aur **Online Seats Remaining** dikhegi (e.g. `240 Seats Left`).
   - *Note down karein*: Maan lijiye pehle slot mein **240** online seats bachi hain.

### Step 2: 3 Logo ki Family Book Karein
1. Form mein details bharein:
   - **Family Name**: `Sharma Parivar`
   - **Lead Mobile**: `9876543210`
   - **Members Count**: `3`
   - Member 1: `Ramesh Sharma` (Has phone: checked)
   - Member 2: `Sita Sharma`
   - Member 3: `Aman Sharma`
   - **Security Access PIN**: `1234` *(Dhyaan de: yeh PIN aapko aage booking dekhne aur cancel karne ke liye chahiye)*
2. **"Register Family (Book Slots)"** button click karein.
3. Screen par **Yatra Darshan Pass (QR Modal)** aayega:
   - **Family Code**: e.g. `44TJ2M` (6-character uppercase)
   - **Persons**: `3 members`
   - **Access PIN**: `1234`
4. Modal close karein. Slot picker mein dekhein:
   - Wahi slot ab **240 se ghat kar 237 seats remaining** show karega (exact 3 seats drop!).

### Step 3: My Bookings & Ownership Check
1. Navbar se **"My Bookings"** tab par jayein.
2. Sirf Family Code daal kar search karein (PIN khali chhod dein):
   - Error aayega: *"Access PIN zaroori hai. Family code ya phone ke saath apna 4-digit PIN bhi daalein."* (Proves: Family code alone cannot expose booking).
3. Ab Mobile `9876543210` aur PIN `1234` daalein -> **"Bookings Dekhein"** click karein.
4. Sharma Parivar ki booking card khulegi:
   - Visit Date, Slot, Channel (`online`), Status: `Confirmed`
   - **"View QR"** click karne par QR pass pop-up hoga.

### Step 4: Gate Check-in (Two-Phase Staff Action)
1. Navbar se **"Staff Sign In"** par jayein.
   - Apne `.env` ya `npm run setup-admin` se configure kiye gaye staff credentials se sign in karein.
2. Ab **"Gate Check-in"** tab par click karein.
3. Family Code box mein Sharma Parivar ka code daalein (ya QR string) -> **"Pass Lookup Karein"** click karein:
   - Booking card display hogi: `Status: ⏳ NOT ARRIVED`
   - Do explicit buttons dikhenge: **"✅ Record Entry"** aur **"🚪 Record Exit"** (Exit button disabled hoga kyunki abhi entry nahi hui).
   - *(Note: Scanner ya code submit karne par entry auto-record NAHI hui — sirf lookup hua)*.
4. **"✅ Record Entry"** button par click karein:
   - Badge green ho jayega: `✓ INSIDE`
   - Entry time stamp display hoga.
5. Dobara "Record Entry" dabane par block hoga: *"Is family ki entry pehle se darj hai."* (accidental double scan prevented).
6. Darshan ke baad **"🚪 Record Exit"** par click karein:
   - Badge grey ho jayega: `✓✓ EXITED`

### Step 5: Counter Walk-in Booking (35% Quota)
1. Navbar se **"Counter Booking"** par jayein.
2. Taarikh aur slot chunein:
   - Notice karein counter quota alag se dikhega (e.g. `130 Counter Seats Left`).
3. 4 pilgrims ke liye pass issue karein:
   - Counter seats 130 se ghat kar **126** ho jayegi.
   - Online quota (`237`) bilkul untouched rahega!

### Step 6: Admin Insights (Predicted Headcount vs Actual)
1. Staff account se Logout karke apna **Admin** account (`npm run setup-admin` ya `.env` mein configured) se sign in karein.
2. **"Admin Insights"** tab par jayein:
   - **Crowd Forecast**: Expected Headcount (e.g. `49,000 shraddhalu`) aur Crowd Level (`GREEN`).
   - **Slot-wise Breakdown**: Actual Bookings breakdown, total confirmed members, and total booked slots.
   - **Fairness Audit**: 65% Online vs 35% Counter reserved quota audit (0 violations).
   - **Differential Privacy**: Real internal count vs Laplace noise public count.

### Step 7: Cancellation & Quota Restore
1. Wapis **"My Bookings"** par jayein.
2. Sharma Parivar (`9876543210` + PIN `1234`) open karein.
3. **"Cancel"** button click karein:
   - Booking `Cancelled` mark ho jayegi.
4. Homepage par slot check karein:
   - Online seats remaining wapis **237 se 240** ho chuki hogi!

---

## 🔒 Security Architecture
- **No Password in Deliverable**: Custom admin accounts are seeded via CLI `npm run setup-admin` with bcrypt salt rounds = 12.
- **PIN Protected Passes**: The 6-character family code printed on the physical QR pass cannot be used alone to cancel or view sensitive contact data; the visitor's private Access PIN is always verified server-side.
- **Role Enforcement**: Express middleware strictly isolates `visitor`, `staff`, and `admin` API endpoints.
- **Atomic Concurrency & Rollback**: Unique compound indices on `idempotencyKey` and `activeBookingKey` prevent duplicate reservations under network retries, while compensating transactions ensure zero leaked seats on partial write failures.
