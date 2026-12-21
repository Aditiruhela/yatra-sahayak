import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { downloadDarshanPassPng } from '../../utils/qrDownload';
import Modal from '../common/Modal';

export default function QrModal({ data, onClose }) {
  const canvasRef = useRef(null);
  const [downloading, setDownloading] = useState(false);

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

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadDarshanPassPng({
        qrPayload: data.qrPayload,
        familyCode: data.familyCode,
        bookingId: data.bookingId,
        visitDate: data.visitDate,
        slotLabel: data.slotLabel,
        slotId: data.slotId || data.slotCode,
        headcount: data.headcount
      });
    } finally {
      setDownloading(false);
    }
  };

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

      <p style={{ fontSize: '0.82rem', color: 'var(--ink-soft)', marginTop: '10px' }}>
        Present this QR code or your Family Code at the temple entry gate 15 minutes before your slot.
      </p>

      <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap', marginTop: '16px' }}>
        <button type="button" className="btn-secondary" onClick={handleDownload} disabled={downloading}>
          {downloading ? 'Preparing Pass...' : 'Download QR Pass'}
        </button>
        <button type="button" className="modal-close-btn" style={{ marginTop: 0 }} onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
