import React, { useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import Modal from '../common/Modal';

export default function QrModal({ data, onClose }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (canvasRef.current && data) {
      const qrPayload =
        data.qrPayload ||
        JSON.stringify({
          familyCode: data.familyCode,
          bookingId: data.bookingId,
          visitDate: data.visitDate,
          slotId: data.slotId || data.slotCode
        });

      QRCode.toCanvas(
        canvasRef.current,
        qrPayload,
        {
          width: 220,
          margin: 1.5,
          color: { dark: '#0b2b53', light: '#ffffff' }
        },
        err => {
          if (err) console.error('QR generation failed:', err);
        }
      );
    }
  }, [data]);

  if (!data) return null;

  return (
    <Modal isOpen={Boolean(data)} onClose={onClose} title="Yatra Darshan Pass">
      <div className="modal-qr">
        <canvas ref={canvasRef} />
      </div>

      <p>
        <strong>Family Code:</strong>{' '}
        <span style={{ color: 'var(--marigold)', fontSize: '1.15rem', fontWeight: 700 }}>
          {data.familyCode}
        </span>
      </p>
      {data.bookingId && (
        <p>
          <strong>Booking ID:</strong> {data.bookingId}
        </p>
      )}
      {data.visitDate && (
        <p>
          <strong>Visit Date:</strong> {data.visitDate}
        </p>
      )}
      {(data.slotLabel || data.slotId || data.slotCode) && (
        <p>
          <strong>Slot:</strong> {data.slotLabel || data.slotId || data.slotCode}
        </p>
      )}
      {data.headcount && (
        <p>
          <strong>Persons:</strong> {data.headcount} members
        </p>
      )}

      {data.accessPin && (
        <div
          style={{
            background: 'var(--gold-100)',
            border: '1px solid var(--gold-200)',
            borderRadius: 'var(--radius-sm)',
            padding: '10px 14px',
            margin: '12px 0'
          }}
        >
          <p style={{ margin: 0, fontWeight: 700, color: 'var(--navy-900)' }}>
            Access PIN:{' '}
            <span style={{ fontSize: '1.25rem', letterSpacing: '0.14em', color: 'var(--marigold)' }}>
              {data.accessPin}
            </span>
          </p>
          <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--ink-soft)' }}>
            Keep this PIN safe to view or cancel bookings under My Bookings.
          </p>
        </div>
      )}

      <p style={{ fontSize: '0.82rem', color: 'var(--ink-soft)', marginTop: '8px' }}>
        Present this QR code or your Family Code at the temple entry gate 15 minutes before your slot.
      </p>

      <button type="button" className="modal-close-btn" onClick={onClose}>
        Close
      </button>
    </Modal>
  );
}
