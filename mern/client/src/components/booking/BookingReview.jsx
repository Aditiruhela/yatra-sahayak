import React from 'react';
import { formatIndianNumber, formatReadableDate } from '../../utils/formatters';
import { computeDeclaredItemsSummary } from '../../utils/validation';
import { useLanguage } from '../../hooks/useLanguage';
import StatusBadge from '../common/StatusBadge';
import { PhoneDeviceIcon, BackpackIcon, LuggageIcon, SuitcaseIcon } from '../common/Icons';

export default function BookingReview({
  selectedDate,
  selectedSlot,
  dayInfo,
  familyName,
  leadPhone,
  members,
  storagePolicy,
  storageTermsAccepted = true,
  onToggleStorageTerms,
  onEditDateSlot,
  onEditVisitors
}) {
  const { copy, language } = useLanguage();
  const isHindi = language === 'hi';
  const brCopy = copy.booking?.review || {};

  if (!selectedDate || !selectedSlot) return null;

  const itemTotals = computeDeclaredItemsSummary(members);
  const totalDeclaredCount =
    itemTotals.phoneCount +
    itemTotals.backpackCount +
    itemTotals.otherLuggageCount +
    itemTotals.suitcaseCount;

  const policy = storagePolicy || {
    gracePeriodMinutes: 15,
    intervalMinutes: 15,
    ratesPaise: { phone: 500, backpack: 1000, luggage: 1000, suitcase: 1500 },
    maxChargeCapPaise: 50000
  };
  const rates = policy.ratesPaise || { phone: 500, backpack: 1000, luggage: 1000, suitcase: 1500 };
  const potentialPerIntervalInr =
    (itemTotals.phoneCount * (rates.phone ?? 500) +
      itemTotals.backpackCount * (rates.backpack ?? 1000) +
      itemTotals.otherLuggageCount * (rates.luggage ?? 1000) +
      itemTotals.suitcaseCount * (rates.suitcase ?? 1500)) /
    100;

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
          marginBottom: '14px'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
          <strong style={{ fontSize: '0.86rem', color: 'var(--navy-900)' }}>
            {brCopy.belongingsHeading || 'Estimated Cloakroom Item Declaration'}
          </strong>
          <StatusBadge tone="yellow" label="Estimate Only" />
        </div>

        <div className="review-items-strip">
          <span className="review-item-pill"><PhoneDeviceIcon size={14} /><span>Phones: <strong>{itemTotals.phoneCount}</strong> (INR {(rates.phone ?? 500) / 100}/{policy.intervalMinutes}m after grace)</span></span>
          <span className="review-item-pill"><BackpackIcon size={14} /><span>Backpacks: <strong>{itemTotals.backpackCount}</strong> (INR {(rates.backpack ?? 1000) / 100}/{policy.intervalMinutes}m)</span></span>
          <span className="review-item-pill"><LuggageIcon size={14} /><span>Other Luggage: <strong>{itemTotals.otherLuggageCount}</strong> (INR {(rates.luggage ?? 1000) / 100}/{policy.intervalMinutes}m)</span></span>
          <span className="review-item-pill"><SuitcaseIcon size={14} /><span>Large Suitcases: <strong>{itemTotals.suitcaseCount}</strong> (INR {(rates.suitcase ?? 1500) / 100}/{policy.intervalMinutes}m)</span></span>
        </div>

        <p style={{ margin: '8px 0 6px', fontSize: '0.82rem', color: 'var(--ink-soft)' }}>
          <strong>{brCopy.freeGraceLabel || (isHindi ? 'निःशुल्क स्टोरेज समय:' : 'Free Storage Window:')}</strong>{' '}
          {isHindi
            ? <>स्लॉट समाप्ति ({selectedSlot.label}) तक + <strong>{policy.gracePeriodMinutes} मिनट</strong> निःशुल्क ग्रेस अवधि।</>
            : <>Free until slot end ({selectedSlot.label}) + <strong>{policy.gracePeriodMinutes} mins</strong> free grace period.</>}
          {totalDeclaredCount > 0
            ? (isHindi
                ? ` कुल घोषित सामान: ${totalDeclaredCount}। ग्रेस के बाद संभावित अतिरिक्त शुल्क: INR ${potentialPerIntervalInr.toFixed(0)} प्रति ${policy.intervalMinutes}-मिनट अंतराल (अधिकतम सीमा INR ${((policy.maxChargeCapPaise ?? 50000) / 100).toFixed(0)})।`
                : ` Total declared items: ${totalDeclaredCount}. Estimated additional charge if held past grace: INR ${potentialPerIntervalInr.toFixed(0)} per ${policy.intervalMinutes}-minute interval (cap INR ${((policy.maxChargeCapPaise ?? 50000) / 100).toFixed(0)}).`)
            : (isHindi
                ? ' स्टोरेज के लिए कोई सामान घोषित नहीं किया गया (क्लॉकरूम वैकल्पिक है)।'
                : ' No items declared for storage (cloakroom deposit optional).')}
        </p>
        <p style={{ margin: '0 0 8px', fontSize: '0.79rem', color: 'var(--amber)' }}>
          {brCopy.estimateDisclaimer || 'Declaration is an estimate only. Actual deposited items & locker assignments must be verified physically by cloakroom staff.'}
        </p>

        {onToggleStorageTerms && (
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '0.82rem', cursor: 'pointer', margin: 0 }}>
            <input
              type="checkbox"
              checked={Boolean(storageTermsAccepted)}
              onChange={e => onToggleStorageTerms(e.target.checked)}
              style={{ width: 'auto', marginTop: '3px' }}
            />
            <span>
              {brCopy.termsAckLabel || 'I acknowledge that declared items are an estimate only and overstay fees (after free slot + grace period) apply based on staff-verified belongings.'}
            </span>
          </label>
        )}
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
