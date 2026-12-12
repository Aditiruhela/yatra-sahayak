// Shared header/nav, injected on every page so the site feels like one place
// instead of separate disconnected HTML files. Edit the nav links here once —
// every page picks up the change.

const NAV_LINKS = [
  { href: 'index.html', label: 'Book Darshan', page: 'register' },
  { href: 'mybookings.html', label: 'My Bookings', page: 'bookings' },
  { href: 'checkin.html', label: 'Check-in', page: 'checkin' },
  { href: 'assistant.html', label: 'Assistant', page: 'assistant' },
  { href: 'admin.html', label: 'Insights', page: 'admin' },
];

function currentPageId() {
  const file = location.pathname.split('/').pop() || 'index.html';
  const match = NAV_LINKS.find(l => l.href === file);
  return match ? match.page : 'register';
}

function renderNav() {
  const active = currentPageId();

  const header = document.createElement('header');
  header.className = 'site-header';
  header.innerHTML = `
    <div class="site-header-inner">
      <a class="brand" href="index.html">
        <svg class="brand-mark" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 2 L20 20 H4 Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
          <path d="M12 2 L12 20" stroke="currentColor" stroke-width="1.2"/>
          <path d="M8 20 V15 Q8 12 12 12 Q16 12 16 15 V20" stroke="currentColor" stroke-width="1.2" fill="none"/>
        </svg>
        <span>Yatra Sahayak</span>
      </a>
      <nav class="site-nav" aria-label="Main">
        ${NAV_LINKS.map(l => `<a href="${l.href}" ${l.page === active ? 'class="active" aria-current="page"' : ''}>${l.label}</a>`).join('')}
      </nav>
      <button class="nav-toggle" aria-label="Toggle menu" aria-expanded="false">
        <svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      </button>
    </div>
  `;
  document.body.insertBefore(header, document.body.firstChild);

  const toggle = header.querySelector('.nav-toggle');
  const nav = header.querySelector('.site-nav');
  toggle.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
  });
}

document.addEventListener('DOMContentLoaded', renderNav);
