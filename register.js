// ============================================
// Firebase (loaded dynamically from backend env config)
// ============================================
const API_BASE = window.YATRA_API_BASE || ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? 'http://localhost:8000' : '');
let db = null;

async function initFirebase() {
  if (db) return db;
  const res = await fetch(`${API_BASE}/api/auth/firebase-config`);
  if (!res.ok) throw new Error('Unable to load Firebase configuration from server.');
  const cfg = await res.json();
  if (!cfg.configured || !cfg.apiKey || !cfg.projectId) {
    throw new Error('Firebase configuration missing on server (.env).');
  }
  if (!firebase.apps.length) {
    firebase.initializeApp({
      apiKey: cfg.apiKey,
      authDomain: cfg.authDomain,
      projectId: cfg.projectId,
      storageBucket: cfg.storageBucket,
      messagingSenderId: cfg.messagingSenderId,
      appId: cfg.appId
    });
  }
  db = firebase.firestore();
  return db;
}

const memberCountInput = document.getElementById('memberCount');
const memberInputsDiv = document.getElementById('memberInputs');
const resultDiv = document.getElementById('result');
const dateInput = document.getElementById('visitDate');
const slotSelect = document.getElementById('slotSelect');

// ============================================
// Constants
// ============================================
const MAX_FAMILY_SIZE = 15;
const ONLINE_RATIO = 0.65; // 65% online, 35% counter ke liye reserved
// Ab hardcoded nahi — config/festivals (Firestore) se load hoti hai, loadFestivalDates() dekho
let FESTIVAL_DATES = [];
let festivalDatesLoaded = false;

async function loadFestivalDates() {
  if (festivalDatesLoaded) return;
  await initFirebase();
  const doc = await db.collection('config').doc('festivals').get();
  FESTIVAL_DATES = doc.exists ? (doc.data().dates || []) : [];
  festivalDatesLoaded = true;
}
// Weather credentials are server-only.
const MATHURA_LAT = 27.4924;
const MATHURA_LON = 77.6737;

// JS getDay(): Sun=0 ... Sat=6
const DAY_MULTIPLIERS = { 0: 1.04, 1: 1.00, 2: 0.95, 3: 0.98, 4: 0.99, 5: 0.96, 6: 1.08 };
const HOURLY_BUSYNESS = {
  0: [10,20,34,47,59,67,72,71,66,61,68,76,84,88,86,71],
  1: [8,17,27,40,51,57,61,58,54,58,66,76,84,88,87,80],
  2: [8,18,28,38,47,53,55,53,48,51,60,70,79,83,84,80],
  3: [10,18,28,40,48,55,57,54,50,50,60,72,82,88,87,80],
  4: [8,18,27,39,47,54,58,55,52,56,65,74,82,88,87,81],
  5: [5,15,25,37,44,50,53,50,47,51,65,77,84,86,84,77],
  6: [5,15,28,43,57,68,74,71,64,60,64,79,91,100,96,85]
};

// ============================================
// Date helpers (aaj ki date, local time)
// ============================================
const pad = n => String(n).padStart(2, '0');
const toDateStr = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const now = new Date();
const todayStr = Yatra.date();

const isFestivalDate = d => FESTIVAL_DATES.includes(d);

// ============================================
// Slots: festival > season (Apr-Sep summer, baaki winter)
// ============================================
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const fmtHour = h => `${(h % 12) || 12} ${h % 24 < 12 ? 'AM' : 'PM'}`;

function getSlots(dateStr) {
  let hours, prefix, capacity;
  if (isFestivalDate(dateStr)) {
    hours = [...range(7, 23), 0, 1]; prefix = 'f'; capacity = 784;
  } else {
    const month = parseInt(dateStr.split('-')[1]);
    const summer = month >= 4 && month <= 9;
    hours = [...range(5, 10), ...range(summer ? 16 : 15, 19)]; prefix = 'n'; capacity = 370;
  }
  return hours.map((h, i) => ({
    id: `${prefix}_slot${i + 1}`,
    label: `${fmtHour(h)} - ${fmtHour(h + 1)}`,
    capacity, hour: h
  }));
}

// Aaj ki date pe jis slot ka time nikal chuka hai wo band
// (hour < 5 wale festival slots raat 12-2 AM ke hain, wo agle din ke hain, isliye band nahi)
const isSlotPast = (dateStr, s) =>
  Yatra.past(dateStr, s.id);

// ============================================
// Crowd prediction
// ============================================
function getHourlyBusyness(dow, hour) {
  const d = HOURLY_BUSYNESS[dow];
  if (hour >= 6 && hour <= 21) return d[hour - 6];
  if (hour === 5) return d[0] * 0.5;
  return d[15] * ({ 22: 0.6, 23: 0.4, 0: 0.3, 1: 0.2 }[hour] || 0.5);
}

const busynessToColor = v => (v < 40 ? 'green' : v < 70 ? 'yellow' : 'red');

function festivalMultiplier(dateStr) {
  if (isFestivalDate(dateStr)) return 5.0;
  const days = Math.min(...FESTIVAL_DATES.map(f => Math.abs(new Date(dateStr) - new Date(f)) / 864e5));
  return { 1: 2.5, 2: 1.8, 3: 1.3 }[days] || 1.0;
}

function predictCrowd(dateStr, weatherMult = 1.0, base = 50000) {
  return base * DAY_MULTIPLIERS[new Date(dateStr + 'T12:00:00+05:30').getUTCDay()] * festivalMultiplier(dateStr) * weatherMult;
}

function crowdToColor(crowd, base = 50000) {
  const ratio = crowd / base;
  return ratio < 1.3 ? 'green' : ratio < 2.5 ? 'yellow' : 'red';
}

async function fetchForecast() {
  try {
    const url = `${API_BASE}/api/weather`;
    return await (await fetch(url)).json();
  } catch (err) {
    console.warn('Weather fetch failed, using neutral multiplier:', err.message);
    return null;
  }
}

function getWeatherMultiplier(dateStr, forecast) {
  if (!forecast || !forecast.list) return 1.0;
  const rows = forecast.list.filter(e => {
    const instant = new Date(e.dt * 1000);
    const d = Yatra.date(instant);
    const h = Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',hourCycle:'h23'}).format(instant));
    return d === dateStr && ((h >= 6 && h <= 11) || (h >= 15 && h <= 21));
  });
  if (!rows.length) return 1.0;
  const avgPop = rows.reduce((s, e) => s + e.pop, 0) / rows.length;
  const avgTemp = rows.reduce((s, e) => s + e.main.temp, 0) / rows.length;
  const rain = avgPop > 0.7 ? 0.65 : avgPop > 0.3 ? 0.85 : 1.0;
  return rain * (avgTemp > 36 ? 0.9 : 1.0);
}

// ============================================
// Date choose hone par slot cards
// ============================================
dateInput.addEventListener('change', async () => {
  const date = dateInput.value;
  if (!date) return;
  slotSelect.value = '';
  const box = document.getElementById('slotCards');
  box.innerHTML = '<p>Loading slots...</p>';

  await initFirebase();
  const slots = getSlots(date);
  const docs = await Promise.all(slots.map(s => db.collection('slots').doc(`${date}_${s.id}`).get()));
  const dow = new Date(date + 'T12:00:00+05:30').getUTCDay();

  box.innerHTML = slots.map((s, i) => {
    const onlineCap = Math.floor(s.capacity * ONLINE_RATIO);
    const closed = isSlotPast(date, s);
    const left = closed ? 0 : onlineCap - (docs[i].exists ? docs[i].data().bookedCount : 0);
    const status = left <= 0 ? 'full' : (left / onlineCap) * 100 < 20 ? 'orange' : 'green';
    const dot = busynessToColor(getHourlyBusyness(dow, s.hour));
    return `
      <div class="slotCard ${status}" data-slot-id="${s.id}" ${left <= 0 ? 'data-disabled="true"' : ''}>
        <p class="slotLabel"><span class="busynessDot ${dot}"></span>${s.label}</p>
        <p class="slotStatus">${closed ? 'CLOSED' : left <= 0 ? 'FULL' : left + ' left'}</p>
      </div>`;
  }).join('');
});

document.getElementById('slotCards').addEventListener('click', e => {
  const card = e.target.closest('.slotCard');
  if (!card || card.dataset.disabled) return;
  document.querySelectorAll('.slotCard').forEach(c => c.classList.remove('selected'));
  card.classList.add('selected');
  slotSelect.value = card.dataset.slotId;
});

// ============================================
// Member rows
// ============================================
memberCountInput.addEventListener('input', () => {
  let n = parseInt(memberCountInput.value) || 0;
  if (n > MAX_FAMILY_SIZE) memberCountInput.value = n = MAX_FAMILY_SIZE;
  memberInputsDiv.innerHTML = Array.from({ length: n }, (_, i) => `
    <div class="memberRow">
      <input type="text" class="memberName" placeholder="Member ${i + 1} name" required>
      <label class="checkboxLabel"><input type="checkbox" class="memberHasPhone" checked> Has phone?</label>
    </div>`).join('');
});

// ============================================
// Family code + booking transaction
// ============================================
let submitting = false;
let pendingBooking = null;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomCode = () => {
  const bytes = crypto.getRandomValues(new Uint32Array(6));
  return Array.from(bytes, n => CODE_CHARS[n % CODE_CHARS.length]).join('');
};

async function uniqueFamilyCode() {
  await initFirebase();
  while (true) {
    const code = randomCode();
    if (!(await db.collection('families').doc(code).get()).exists) return code;
  }
}

// Capacity check + family save ek hi transaction mein (overbooking nahi hogi)
async function bookSlot(date, slot, familyCode, familyData) {
  const slotRef = db.collection('slots').doc(`${date}_${slot.id}`);
  const familyRef = db.collection('families').doc(familyCode);
  const onlineCapacity = Math.floor(slot.capacity * ONLINE_RATIO);

  const n = familyData.members.length;
  if (n < 1 || n > MAX_FAMILY_SIZE || familyData.members.some(m => !m.name.trim())) throw new Error('Provide 1–15 named members.');
  if (!slot || isSlotPast(date, slot)) throw new Error('This slot has ended.');

  await db.runTransaction(async tx => {
    const existing = await tx.get(familyRef);
    if (existing.exists) {
      if (existing.data().bookings?.[0]?.bookingId === familyData.bookings[0].bookingId) return;
      throw new Error('Family code collision. Please retry.');
    }
    const snap = await tx.get(slotRef);
    const booked = snap.exists ? snap.data().bookedCount : 0;
    if (booked + n > onlineCapacity) {
      throw new Error(`Is slot mein ${n} online seats nahi bachi (baaki walk-in ke liye reserved hain). Doosra slot choose karo.`);
    }
    tx.set(slotRef, { bookedCount: booked + n, capacity: slot.capacity, onlineCapacity }, { merge: true });
    tx.set(familyRef, familyData);
  });
}

// ============================================
// Form submit
// ============================================
document.getElementById('regForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (submitting) return;
  const visitDate = dateInput.value;
  const slotId = slotSelect.value;

  if (!visitDate || !slotId) {
    resultDiv.innerHTML = '<p class="error">Date aur slot dono choose karo.</p>';
    return;
  }
  if (visitDate < Yatra.date()) {
    resultDiv.innerHTML = '<p class="error">Beeti hui date book nahi ho sakti.</p>';
    return;
  }

  const names = [...document.querySelectorAll('.memberName')].map(i => i.value);
  const phones = [...document.querySelectorAll('.memberHasPhone')].map(i => i.checked);
  resultDiv.innerHTML = '<p>Registering...</p>';

  submitting = true;
  const button = e.target.querySelector('[type="submit"]');
  button.disabled = true;
  try {
    const fingerprint = JSON.stringify([visitDate, slotId, names, phones, document.getElementById('familyName').value, document.getElementById('phone').value]);
    if (!pendingBooking || pendingBooking.fingerprint !== fingerprint) pendingBooking = {fingerprint, code: await uniqueFamilyCode(), id: crypto.randomUUID()};
    const familyCode = pendingBooking.code;
    const slot = getSlots(visitDate).find(s => s.id === slotId);
    if (isSlotPast(visitDate, slot)) throw new Error('Is slot ka time nikal chuka hai, doosra slot choose karo.');

    const familyData = {
      familyName: document.getElementById('familyName').value,
      leadPhone: document.getElementById('phone').value,
      members: names.map((name, i) => ({
        name: name.trim(), hasPhone: phones[i]
      })),
      bookings: [{
        bookingId: pendingBooking.id,
        visitDate, slotId,
        status: "confirmed",
        checkStatus: null,   // null = not arrived yet -> 'checked_in' -> 'checked_out'
        bookedAt: new Date().toISOString(),
        cancelledAt: null
      }],
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    await bookSlot(visitDate, slot, familyCode, familyData);

    resultDiv.innerHTML = `
      <h2>Registered!</h2>
      <p>Your family code: <strong>${familyCode}</strong></p>
      <p>Entry pe ye QR dikhao, ya sirf apna code bata do.</p>
      <canvas id="qrCanvas"></canvas>`;
    try {
      await QRCode.toCanvas(document.getElementById('qrCanvas'), familyCode, { width: 180 });
    } catch (qrErr) {
      console.warn('QR generate nahi hua:', qrErr.message);
      document.getElementById('qrCanvas').replaceWith(
        document.createTextNode('(QR load nahi hua — apna family code yaad rakho: ' + familyCode + ')')
      );
    }
    pendingBooking = null;
    document.getElementById('regForm').reset();
    memberInputsDiv.innerHTML = '';
    document.getElementById('slotCards').innerHTML = '';
    slotSelect.value = '';
  } catch (err) {
    resultDiv.innerHTML = `<p class="error">${Yatra.escape(err.message)}</p>`;
  } finally { submitting = false; button.disabled = false; }
});

// ============================================
// Calendar (beeti dates disabled, pichla mahina band)
// ============================================
let currentMonth = Number(Yatra.date().slice(5,7)) - 1;
let currentYear = Number(Yatra.date().slice(0,4));
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

async function renderCalendar() {
  const grid = document.getElementById('calendarGrid');
  document.getElementById('calendarMonthLabel').textContent = `${MONTHS[currentMonth]} ${currentYear}`;
  document.getElementById('prevMonth').disabled =
    currentYear === now.getFullYear() && currentMonth === now.getMonth();

  grid.innerHTML = '<p>Loading calendar...</p>';
  const forecast = await fetchForecast();
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  grid.innerHTML = '';

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = toDateStr(currentYear, currentMonth, day);
    const box = document.createElement('div');
    box.textContent = day;

    if (dateStr < Yatra.date()) {
      box.className = 'calendarDay';
      box.style.cssText = 'opacity:0.3;cursor:not-allowed';
    } else {
      const color = crowdToColor(predictCrowd(dateStr, getWeatherMultiplier(dateStr, forecast)));
      box.className = `calendarDay ${color}`;
      box.addEventListener('click', () => {
        document.querySelectorAll('.calendarDay').forEach(d => d.classList.remove('selected'));
        box.classList.add('selected');
        dateInput.value = dateStr;
        dateInput.dispatchEvent(new Event('change'));
      });
    }
    grid.appendChild(box);
  }
}

document.getElementById('prevMonth').addEventListener('click', () => {
  if (--currentMonth < 0) { currentMonth = 11; currentYear--; }
  renderCalendar();
});

document.getElementById('nextMonth').addEventListener('click', () => {
  if (++currentMonth > 11) { currentMonth = 0; currentYear++; }
  renderCalendar();
});

initFirebase()
  .then(loadFestivalDates)
  .then(renderCalendar)
  .catch(err => {
    console.error('Initialization failed:', err);
    const grid = document.getElementById('calendarGrid');
    if (grid) grid.innerHTML = `<p class="error">${Yatra.escape(err.message)}</p>`;
  });