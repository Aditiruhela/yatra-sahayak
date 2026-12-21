import QRCode from 'qrcode';

/**
 * Generates a high-contrast downloadable PNG card containing the verified QR pass
 * and booking summary (never exposes sensitive PINs).
 */
export async function downloadDarshanPassPng({
  qrPayload,
  familyCode,
  bookingId,
  visitDate,
  slotLabel,
  slotId,
  headcount
}) {
  const payload =
    qrPayload ||
    JSON.stringify({
      familyCode,
      bookingId,
      visitDate,
      slotId
    });

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, payload, {
    width: 260,
    margin: 2,
    color: { dark: '#0b2b53', light: '#ffffff' }
  });

  const cardWidth = 420;
  const cardHeight = 470;
  const cardCanvas = document.createElement('canvas');
  cardCanvas.width = cardWidth;
  cardCanvas.height = cardHeight;
  const ctx = cardCanvas.getContext('2d');

  // Card background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cardWidth, cardHeight);

  // Header band
  ctx.fillStyle = '#0b2b53';
  ctx.fillRect(0, 0, cardWidth, 74);

  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('Yatra Sahayak · Darshan Pass', cardWidth / 2, 34);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '12px sans-serif';
  ctx.fillText('Shri Krishna Janmabhoomi Temple, Mathura', cardWidth / 2, 56);

  // QR placement
  ctx.drawImage(qrCanvas, (cardWidth - 240) / 2, 92, 240, 240);

  // Booking details
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0b2b53';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText(`Family Code: ${familyCode || '-'}`, 34, 360);

  ctx.fillStyle = '#334155';
  ctx.font = '13px sans-serif';
  ctx.fillText(`Booking ID: ${bookingId || '-'}`, 34, 384);
  ctx.fillText(`Visit Date: ${visitDate || '-'}`, 34, 406);
  ctx.fillText(`Time Slot: ${slotLabel || slotId || '-'}`, 34, 428);
  ctx.fillText(`Visitors: ${headcount || 1} member(s) · Report 15 mins early`, 34, 450);

  const dataUrl = cardCanvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `yatra-pass-${(familyCode || 'darshan').toLowerCase()}-${bookingId || 'qr'}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
