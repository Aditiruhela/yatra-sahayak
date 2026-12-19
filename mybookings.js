// ===============================
// Firebase Config (loaded dynamically from backend env config)
// ===============================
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

const phoneInput   = document.getElementById("phoneInput");
const fetchBtn      = document.getElementById("fetchBtn");
const bookingsList  = document.getElementById("bookingsList");

let currentFamilyDocId = null; // cache so cancel/QR don't re-query Firestore

const today = () => Yatra.date();

// ===============================
// Fetch Bookings (uses a query instead of scanning every family)
// ===============================
async function loadBookings() {
  currentFamilyDocId = null;
  const phone = phoneInput.value.trim();
  if (!phone) return alert("Please enter your phone number.");

  bookingsList.innerHTML = "<p>Loading bookings...</p>";

  try {
    await initFirebase();
    const snap = await db.collection("families")
      .where("leadPhone", "==", phone)
      .get();

    if (snap.empty) {
      bookingsList.innerHTML = "<p>No bookings found for this phone number.</p>";
      return;
    }

    const bookings = snap.docs.flatMap(doc => (doc.data().bookings || []).map(b => ({ ...b, familyCode: doc.id })))
      .sort((a, b) => a.visitDate.localeCompare(b.visitDate));

    renderBookings(bookings);
  } catch (err) {
    console.error("Fetch bookings error:", err);
    bookingsList.innerHTML = "<p>Unable to fetch bookings.</p>";
  }
}

// ===============================
// Render (upcoming + previous share one card builder)
// ===============================
function bookingCard(b, { showActions }) {
  const status = b.status === "cancelled" ? "Cancelled"
    : showActions ? (b.status || "Confirmed")
    : "Expired";

  return `
    <div class="bookingCard">
      <h3>Booking</h3>
      <p><strong>Date:</strong> ${Yatra.escape(b.visitDate)}</p>
      <p><strong>Slot:</strong> ${Yatra.escape(b.slotId)}</p>
      <p><strong>Status:</strong>
        <span class="badge${showActions ? " confirmed" : ""}">${Yatra.escape(status)}</span>
      </p>
      ${showActions ? `
        <button class="qrBtn" data-family-code="${b.familyCode}" data-booking-id="${b.bookingId}">View QR</button>
        <button class="cancelBtn" data-family-code="${b.familyCode}" data-booking-id="${b.bookingId}">Cancel</button>
      ` : ""}
    </div>`;
}

function renderBookings(bookings) {
  const t = today();
  const upcoming = bookings.filter(b => !Yatra.past(b.visitDate, b.slotId) && b.status !== "cancelled");
  const previous = bookings.filter(b => Yatra.past(b.visitDate, b.slotId) || b.status === "cancelled");

  bookingsList.innerHTML = `
    <h2>Upcoming Bookings</h2>
    ${upcoming.length ? upcoming.map(b => bookingCard(b, { showActions: true })).join("")
                       : "<p>No upcoming bookings.</p>"}
    <h2>Previous Bookings</h2>
    ${previous.length ? previous.map(b => bookingCard(b, { showActions: false })).join("")
                       : "<p>No previous bookings.</p>"}
  `;
}

// ===============================
// QR Code
// ===============================
let qrLibLoaded = null;
function loadQRCodeLibrary() {
  if (qrLibLoaded) return qrLibLoaded;
  qrLibLoaded = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
  return qrLibLoaded;
}

async function showQR(booking) {
  if (!window.QRCode) await loadQRCodeLibrary();

  const modal = document.createElement("div");
  modal.id = "qrModal";
  modal.innerHTML = `
    <div class="qrBox">
      <h2>Booking QR</h2>
      <div id="qrCode"></div>
      <p><strong>Family Code:</strong> ${Yatra.escape(booking.familyCode)}</p>
      <p><strong>Booking ID:</strong> ${Yatra.escape(booking.bookingId)}</p>
      <p><strong>Date:</strong> ${Yatra.escape(booking.visitDate)}</p>
      <p><strong>Slot:</strong> ${Yatra.escape(booking.slotId)}</p>
      <button id="closeQR">Close</button>
    </div>`;
  document.body.appendChild(modal);

  new QRCode(document.getElementById("qrCode"), {
    text: booking.familyCode,
    width: 220,
    height: 220
  });

  modal.querySelector("#closeQR").onclick = () => modal.remove();
}

// ===============================
// Cancel Booking (reuses the cached family doc id, one write, no full scan)
// ===============================
async function cancelBooking(bookingId) {
  if (!currentFamilyDocId) return;
  if (!confirm("Are you sure you want to cancel this booking?")) return;

  try {
    const ref = db.collection('families').doc(currentFamilyDocId);
    await db.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists) throw new Error('Family not found');
      const family = snapshot.data();
      const bookings = family.bookings || [];
      const index = bookings.findIndex(b => b.bookingId === bookingId);
      if (index < 0) throw new Error('Booking not found');
      const booking = bookings[index];
      if (booking.status === 'cancelled') return;
      if (booking.checkStatus) throw new Error('Cannot cancel after check-in');
      if (Yatra.past(booking.visitDate, booking.slotId)) throw new Error('Cannot cancel an expired booking');
      const slotRef = db.collection('slots').doc(`${Yatra.escape(booking.visitDate)}_${Yatra.escape(booking.slotId)}`);
      const slot = await tx.get(slotRef);
      const count = family.members.length;
      if (!slot.exists || !Number.isInteger(slot.data().bookedCount) || slot.data().bookedCount < count) throw new Error('Capacity mismatch: staff reconciliation required');
      bookings[index] = {...booking, status:'cancelled', cancelledAt:new Date().toISOString()};
      tx.update(slotRef, {bookedCount:slot.data().bookedCount-count});
      tx.update(ref, {bookings});
    });

    alert("Booking cancelled successfully.");
    loadBookings();
  } catch (err) {
    console.error("Cancel booking error:", err);
    alert(err.message);
  }
}

// ===============================
// Find one booking (for QR) from the cached family doc
// ===============================
async function findBookingAndShowQR(bookingId) {
  if (!currentFamilyDocId) return;

  try {
    await initFirebase();
    const doc = await db.collection("families").doc(currentFamilyDocId).get();
    const booking = (doc.data().bookings || []).find(b => b.bookingId === bookingId);

    if (!booking) return alert("Booking not found.");
    showQR({ ...booking, familyCode: currentFamilyDocId });
  } catch (err) {
    console.error("QR booking error:", err);
    alert("Unable to load booking QR.");
  }
}

// ===============================
// Events
// ===============================
fetchBtn.addEventListener("click", loadBookings);

bookingsList.addEventListener("click", (e) => {
  currentFamilyDocId = e.target.dataset.familyCode;
  const bookingId = e.target.dataset.bookingId;
  if (!bookingId) return;

  if (e.target.classList.contains("qrBtn")) findBookingAndShowQR(bookingId);
  if (e.target.classList.contains("cancelBtn")) cancelBooking(bookingId);
});