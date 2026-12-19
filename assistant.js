// Uses explicit window.YATRA_API_BASE, localhost FastAPI in local dev, or same-origin in production.
const API_BASE = window.YATRA_API_BASE || ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? 'http://localhost:8000' : '');

const chatWindow = document.getElementById('chatWindow');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');

// history [["user","..."], ["assistant","..."]] format mein backend ko bhejni hai
let history = [];

function addMessage(role, text) {
  const bubble = document.createElement('div');
  bubble.className = `chatBubble ${role}`;
  bubble.textContent = text;
  chatWindow.appendChild(bubble);
  chatWindow.scrollTop = chatWindow.scrollHeight;
  return bubble;
}

// Welcome message dikhao page load pe
addMessage('assistant', 'Namaste! Main Yatra Sahayak hoon. Booking, slots, timings ya festival din ke baare mein poochho.');

chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();

  const message = chatInput.value.trim();
  if (!message) return;

  addMessage('user', message);
  chatInput.value = '';
  chatInput.disabled = true;

  const typingBubble = addMessage('assistant', 'Sahayak type kar raha hai...');
  typingBubble.classList.add('typing');

  try {
    const response = await fetch(`${API_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history })
    });

    if (!response.ok) {
      throw new Error(`Server ne error diya (status ${response.status})`);
    }

    const data = await response.json();
    history = data.history;
    typingBubble.remove();
    addMessage('assistant', data.reply);
  } catch (err) {
    typingBubble.remove();
    addMessage('assistant', `Kuch dikkat aayi: ${err.message}. Backend chal raha hai check karo.`);
  } finally {
    chatInput.disabled = false;
    chatInput.focus();
  }
});