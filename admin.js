// Uses explicit window.YATRA_API_BASE, localhost FastAPI in local dev, or same-origin in production.
const API_BASE = window.YATRA_API_BASE || ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? 'http://localhost:8000' : '');

const dateInput = document.getElementById('dateInput');
const refreshBtn = document.getElementById('refreshBtn');

const crowdCard = document.getElementById('crowdCard');
const fairnessCard = document.getElementById('fairnessCard');
const privacyCard = document.getElementById('privacyCard');
const bookingsCard = document.getElementById('bookingsCard');

// Default: aaj ki date
dateInput.value = Yatra.date();

async function fetchJson(url) {
  if (!window.adminToken) window.adminToken = prompt('Local demo admin token:') || '';
  const res = await fetch(url, {headers:{'X-Admin-Token':window.adminToken}});
  if (!res.ok) throw new Error(`Status ${res.status}`);
  return res.json();
}

async function loadCrowd(date) {
  crowdCard.innerHTML = 'Loading...';
  try {
    const data = await fetchJson(`${API_BASE}/api/insights/crowd?date_str=${date}`);
    crowdCard.innerHTML = `
      <p>Expected crowd: <strong>${data.expected_crowd.toLocaleString()}</strong></p>
      <p>Level: <span class="badge ${data.level}">${data.level.toUpperCase()}</span></p>
    `;
  } catch (err) {
    crowdCard.innerHTML = `<p class="error">Crowd data nahi mila: ${err.message}</p>`;
  }
}

async function loadFairness() {
  fairnessCard.innerHTML = 'Loading...';
  try {
    const data = await fetchJson(`${API_BASE}/api/insights/fairness`);
    const violationsHtml = data.violations.length
      ? data.violations.map(v => `<li>${v.slot_id}: ${v.booked} booked vs ${v.online_capacity} online capacity</li>`).join('')
      : '<li>Koi violation nahi mila.</li>';
    fairnessCard.innerHTML = `
      <p>Total capacity: ${data.total_capacity} | Online: ${data.total_online_capacity} | Booked: ${data.total_booked}</p>
      <p>Counter ke liye reserved: ${data.reserved_for_counter} (${data.reserved_pct}%)</p>
      <ul>${violationsHtml}</ul>
    `;
  } catch (err) {
    fairnessCard.innerHTML = `<p class="error">Fairness data nahi mila: ${err.message}</p>`;
  }
}

async function loadPrivacy(date) {
  privacyCard.innerHTML = 'Loading...';
  try {
    const data = await fetchJson(`${API_BASE}/api/insights/privacy?date_str=${date}`);
    privacyCard.innerHTML = `
      <p>Experimental noise demonstration; no privacy guarantee.</p>
      <p>Noisy demonstration count (high privacy, epsilon=1): <strong>${data.noisy_high_privacy}</strong></p>
      <p>Noisy demonstration count (low privacy, epsilon=5): ${data.noisy_low_privacy}</p>
    `;
  } catch (err) {
    privacyCard.innerHTML = `<p class="error">Privacy data nahi mila: ${err.message}</p>`;
  }
}

async function loadBookings(date) {
  bookingsCard.innerHTML = 'Loading...';
  try {
    const data = await fetchJson(`${API_BASE}/api/insights/bookings?date_str=${date}`);
    if (!data.slots.length) {
      bookingsCard.innerHTML = '<p>Is date ki koi booking nahi hai.</p>';
      return;
    }
    const slotsHtml = data.slots.map(slot => `
      <div class="bookingCard">
        <strong>${slot.slot_id}</strong>
        <ul>
          ${slot.families.map(f => `<li>${Yatra.escape(f.family_name)} (${f.code}) — ${f.status}, ${f.member_count} members</li>`).join('')}
        </ul>
      </div>
    `).join('');
    bookingsCard.innerHTML = `
      ${slotsHtml}
      <p>Confirmed members total: ${data.confirmed_members_from_families} | Slots bookedCount total: ${data.slots_booked_count_total}</p>
    `;
  } catch (err) {
    bookingsCard.innerHTML = `<p class="error">Bookings data nahi mila: ${err.message}</p>`;
  }
}

function loadAll() {
  const date = dateInput.value;
  loadCrowd(date);
  loadFairness();
  loadPrivacy(date);
  loadBookings(date);
}

refreshBtn.addEventListener('click', loadAll);
document.addEventListener('DOMContentLoaded', loadAll);
