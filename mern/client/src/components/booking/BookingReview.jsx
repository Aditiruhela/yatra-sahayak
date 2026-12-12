import React from 'react';
import { formatReadableDate } from '../../utils/formatters';
import { useLanguage } from '../../hooks/useLanguage';

export default function BookingReview({ selectedDate, selectedSlot, familyName, leadPhone, members }) {
  const { copy } = useLanguage();
  const brCopy = copy.booking?.review || {};

  if (!selectedDate || !selectedSlot) return null;

  return (
    <div
      style={{
        background: 'var(--gold-50)',
        border: '1px solid var(--gold-200)',
        borderRadius: 'var(--radius)',
        padding: '14px 16px',
        marginBottom: '16px',
        fontSize: '0.88rem'
      }}
    >
      <div style={{ fontWeight: 700, color: 'var(--navy-900)', marginBottom: '6px' }}>
        {brCopy.heading || 'Booking Summary Review'}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', color: 'var(--ink-soft)' }}>
        <div>
          <strong>{brCopy.dateLabel || 'Date:'}</strong> {formatReadableDate(selectedDate)}
        </div>
        <div>
          <strong>{brCopy.slotLabel || 'Slot:'}</strong> {selectedSlot.label}
        </div>
        <div>
          <strong>{brCopy.pilgrimsLabel || 'Pilgrims:'}</strong> {members.length}
        </div>
        <div>
          <strong>{brCopy.leadLabel || 'Lead:'}</strong> {familyName || '—'} ({leadPhone || '—'})
        </div>
      </div>
    </div>
  );
}
