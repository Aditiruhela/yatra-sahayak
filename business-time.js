/* Shared temple business-time helpers. No database access. */
(function(root) {
  const date = (now = new Date()) => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(now);
  const previousDate = d => new Date(Date.parse(d + 'T12:00:00+05:30') - 86400000).toISOString().slice(0,10);
  function start(visitDate, slotId) {
    const match = /^([nf])_slot([1-9][0-9]*)$/.exec(slotId || '');
    if (!match || !/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) throw new Error('Invalid date or slot');
    const month = Number(visitDate.slice(5,7));
    const hours = match[1] === 'f' ? Array.from({length:19}, (_,i)=>i+7)
      : [5,6,7,8,9,10,...Array.from({length: month >= 4 && month <= 9 ? 4 : 5},(_,i)=>i+(month >= 4 && month <= 9 ? 16 : 15))];
    const hour = hours[Number(match[2])-1];
    if (hour === undefined) throw new Error('Invalid slot');
    return Date.parse(visitDate + 'T00:00:00+05:30') + hour * 3600000;
  }
  const end = (d,s) => start(d,s) + 3600000;
  const past = (d,s,now=Date.now()) => end(d,s) <= Number(now);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function qr(raw) {
    let value = raw.trim();
    if (value.startsWith('{')) value = JSON.parse(value).familyCode;
    if (typeof value !== 'string' || !/^[A-Z0-9]{6}$/i.test(value)) throw new Error('Invalid family QR/code');
    return value.toUpperCase();
  }
  root.Yatra = {date, previousDate, start, end, past, escape, qr};
  if (typeof module !== 'undefined') module.exports = root.Yatra;
})(globalThis);
