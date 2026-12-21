import React from 'react';
import { formatIndianNumber, formatReadableDate } from '../../utils/formatters';
import { useLanguage } from '../../hooks/useLanguage';
import StatusBadge from '../common/StatusBadge';

export default function BookingReview({
  selectedDate,
  selectedSlot,
  dayInfo,
  familyName,
  leadPhone,
  members,
  onEditDateSlot,
  onEditVisitors
}) {
  const { copy } = useLanguage();
  const brCopy = copy.booking?.review || {};

  if (!selectedDate || !selectedSlot) return null;

  const crowdLevel = dayInfo?.level || selectedSlot?.busynessColor || 'green';
  const crowdLabelMap = {
    green: brCopy.crowdLow || 'Low / Calm Crowd',
    yellow: brCopy.crowdModerate || 'Moderate Crowd',
    red: brCopy.crowdHigh || 'High / Festival Crowd'
  };

  const guidelines = Array.isArray(brCopy.guidelines)
    ? brCopy.guidelines
    : [
        'Report at the designated entry gate at least 15 minutes before your slot window.',
        'Carry your Digital QR Pass and a valid government photo ID for verification.',
        'Mobile phones, cameras, smartwatches, and leather items must be deposited in gate cloakrooms.',
        ...(dayInfo?.hasExtendedHours
          ? ['Festival extended darshan hours apply (07:00 AM – 02:00 AM IST).']
          : [])
      ];

  return (
    <div
      style={{
        background: 'var(--gold-50)',
        border: '1px solid var(--gold-200)',
        borderRadius: 'var(--radius)',
        padding: '18px',
        marginBottom: '18px',
        fontSize: '0.9rem'
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '10px',
          flexWrap: 'wrap',
          marginBottom: '14px'
        }}
      >
        <h3 style={{ margin: 0, fontSize: '1.08rem', color: 'var(--navy-900)' }}>
          {brCopy.heading || 'Booking Summary Review'}
        </h3>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {onEditDateSlot && (
            <button type="button" className="btn-secondary" style={{ padding: '4px 10px', fontSize: '0.78rem' }} onClick={onEditDateSlot}>
              {brCopy.editDateBtn || 'Edit Date & Slot'}
            </button>
          )}
          {onEditVisitors && (
            <button type="button" className="btn-secondary" style={{ padding: '4px 10px', fontSize: '0.78rem' }} onClick={onEditVisitors}>
              {brCopy.editVisitorsBtn || 'Edit Visitors'}
            </button>
          )}
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: '12px',
          marginBottom: '14px',
          padding: '12px',
          background: '#ffffff',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border)'
        }}
      >
        <div>
          <span className="summary-label">{brCopy.dateLabel || 'Visit Date'}</span>
          <strong style={{ color: 'var(--navy-900)' }}>{formatReadableDate(selectedDate)}</strong>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>{selectedDate}</div>
        </div>
        <div>
          <span className="summary-label">{brCopy.slotLabel || 'Time Slot'}</span>
          <strong style={{ color: 'var(--navy-900)' }}>{selectedSlot.label}</strong>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
            {selectedSlot.onlineRemaining} {brCopy.seatsLeft || 'seats available'}
          </div>
        </div>
        <div>
          <span className="summary-label">{brCopy.leadLabel || 'Family / Group Name'}</span>
          <strong style={{ color: 'var(--navy-900)' }}>{familyName || '—'}</strong>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>Mobile: {leadPhone || '—'}</div>
        </div>
        <div>
          <span className="summary-label">{brCopy.totalVisitorsLabel || 'Total Visitors'}</span>
          <strong style={{ color: 'var(--navy-900)' }}>{members.length} {brCopy.personsUnit || 'person(s)'}</strong>
        </div>
      </div>

      <div
        style={{
          background: '#ffffff',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border)',
          padding: '12px',
          marginBottom: '14px'
        }}
      >
        <div style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--navy-900)', marginBottom: '8px' }}>
          {brCopy.visitorsHeading || 'Registered Visitor Names'}
        </div>
        <ol style={{ margin: 0, paddingLeft: '18px', color: 'var(--ink-soft)', lineHeight: 1.6 }}>
          {members.map((m, idx) => (
            <li key={idx}>
              <strong>{m.name}</strong>
              {m.hasPhone ? ` · ${brCopy.carriesPhone || 'Carrying phone'}` : ''}
            </li>
          ))}
        </ol>
      </div>

      <div
        style={{
          background: '#ffffff',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border)',
          padding: '12px',
          marginBottom: '14px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px'
        }}
      >
        <div>
          <span className="summary-label">{brCopy.crowdLabel || 'Estimated Crowd Level'}</span>
          <span style={{ fontSize: '0.84rem', color: 'var(--ink-soft)' }}>
            {dayInfo?.expectedCrowd
              ? `~${formatIndianNumber(dayInfo.expectedCrowd)} estimated devotees`
              : crowdLabelMap[crowdLevel]}
            {dayInfo?.festivalName ? ` · ${dayInfo.festivalName}` : ''}
            {dayInfo?.reason ? ` (${dayInfo.reason})` : ''}
          </span>
        </div>
        <StatusBadge tone={crowdLevel} label={crowdLabelMap[crowdLevel] || 'Estimated'} />
      </div>

      <div
        style={{
          background: 'var(--surface-muted)',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border)',
          padding: '12px'
        }}
      >
        <div style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--navy-900)', marginBottom: '6px' }}>
          {brCopy.guidelinesHeading || 'Applicable Temple Entry Guidelines'}
        </div>
        <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--ink-soft)', fontSize: '0.83rem', lineHeight: 1.55 }}>
          {guidelines.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
