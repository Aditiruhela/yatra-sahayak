// Firebase loaded dynamically from backend env config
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

const resultDiv = document.getElementById('checkinResult');

function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ============================================
// Core: family code -> find today's booking -> toggle checkStatus
// (null -> 'checked_in' -> 'checked_out'). One function handles both
// entry and exit, so staff never has to pick a mode.
// ============================================
async function processFamilyCode(rawCode) {
  let code;
  try { code = Yatra.qr(rawCode); } catch (err) { resultDiv.textContent = err.message; return; }
  if (!code) return;
  resultDiv.innerHTML = '<p>Checking...</p>';

  try {
    await initFirebase();
    const familyRef = db.collection('families').doc(code);
    const today = Yatra.date();
    const isEntry = document.getElementById('gateAction').value === 'entry';

    const outcome = await db.runTransaction(async tx => {
      const doc = await tx.get(familyRef);
      if (!doc.exists) throw new Error('Ye family code nahi mila.');

      const family = doc.data();
      const candidates = (family.bookings || []).filter(b => b.status !== 'cancelled' &&
        (isEntry ? Date.now() >= Yatra.start(b.visitDate,b.slotId) && !Yatra.past(b.visitDate,b.slotId) : b.checkStatus === 'checked_in'));
      if (candidates.length > 1) throw new Error('Multiple eligible bookings: staff must resolve this record.');
      const booking = candidates[0];

      if (!booking) throw new Error('Aaj ki koi booking nahi mili is family ki.');
      if (booking.status === 'cancelled') throw new Error('Ye booking cancelled hai.');
      if (booking.checkStatus === 'checked_out') throw new Error('Ye pass already use ho chuka hai (family exit kar chuki hai).');

      if (isEntry && booking.checkStatus === 'checked_in') throw new Error('Entry already recorded');
      if (!isEntry && booking.checkStatus !== 'checked_in') throw new Error('Entry must be recorded first');
      const now = new Date().toISOString();

      const updatedBookings = family.bookings.map(b => b.bookingId !== booking.bookingId ? b : {
        ...b,
        checkStatus: isEntry ? 'checked_in' : 'checked_out',
        checkInAt: isEntry ? now : (b.checkInAt || null),
        checkOutAt: isEntry ? null : now
      });

      tx.update(familyRef, { bookings: updatedBookings });
      return { isEntry, family, booking };
    });

    renderCheckResult(outcome);
  } catch (err) {
    resultDiv.innerHTML = `<p class="error">${Yatra.escape(err.message)}</p>`;
  }
}

function renderCheckResult({ isEntry, family, booking }) {
  resultDiv.innerHTML = `
    <div class="bookingCard confirmed">
      <div>
        <p><strong>${Yatra.escape(family.familyName)}</strong> — ${family.members.length} members</p>
        <p class="slotStatus">${booking.visitDate} · ${booking.slotId}</p>
      </div>
      <span class="badge confirmed">${isEntry ? 'Entry recorded' : 'Exit recorded'}</span>
    </div>`;
}

// ============================================
// Search by name or phone (small demo-scale dataset,
// so a client-side filter over all families is fine here)
// ============================================
async function searchFamilies(query) {
  const q = query.trim().toLowerCase();
  if (!q) return;
  resultDiv.innerHTML = '<p>Searching...</p>';

  await initFirebase();
  const snap = await db.collection('families').get();
  const matches = [];
  snap.forEach(doc => {
    const f = doc.data();
    const nameHit = (f.members || []).some(m => m.name.toLowerCase().includes(q));
    const phoneHit = (f.leadPhone || '').includes(q);
    if (nameHit || phoneHit) matches.push({ code: doc.id, name: f.familyName, phone: f.leadPhone });
  });

  if (!matches.length) {
    resultDiv.innerHTML = '<p class="error">Koi family nahi mili.</p>';
    return;
  }

  resultDiv.innerHTML = matches.map(m => `
    <div class="bookingCard" data-code="${m.code}" style="cursor:pointer">
      <p><strong>${Yatra.escape(m.name)}</strong> — ${Yatra.escape(m.phone)}</p>
      <span class="badge confirmed">${m.code}</span>
    </div>`).join('');
}

// Search result se ek family choose karne par usi code se check-in/out chalao
resultDiv.addEventListener('click', e => {
  const card = e.target.closest('[data-code]');
  if (card) processFamilyCode(card.dataset.code);
});

document.getElementById('codeBtn').addEventListener('click', () =>
  processFamilyCode(document.getElementById('codeInput').value));

document.getElementById('searchBtn').addEventListener('click', () =>
  searchFamilies(document.getElementById('searchInput').value));

// ============================================
// QR camera scanner — same-code repeat scans within 3s ignored,
// warna ek hi scan Entry aur Exit dono turant kar deta
// ============================================
let lastScan = { code: '', time: 0 };

function onQrDetected(decodedText) {
  const now = Date.now();
  if (decodedText === lastScan.code && now - lastScan.time < 3000) return;
  lastScan = { code: decodedText, time: now };
  processFamilyCode(decodedText);
}

const scanner = new Html5Qrcode("qr-reader");
scanner.start(
  { facingMode: "environment" },
  { fps: 10, qrbox: 220 },
  onQrDetected
).catch(() => {
  document.getElementById('qr-reader').innerHTML =
    '<p class="error">Camera access nahi mila — neeche manually check karo.</p>';
});
