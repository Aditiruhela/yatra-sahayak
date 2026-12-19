import React, { useEffect, useState } from 'react';
import { availabilityService } from '../../services/availabilityService';
import { useLanguage } from '../../hooks/useLanguage';
import Loader from '../common/Loader';

export default function SlotPicker({ selectedDate, selectedSlot, onSelectSlot }) {
  const { copy } = useLanguage();
  const spCopy = copy.booking?.slotPicker || {};

  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isFestival, setIsFestival] = useState(false);
  const [hasExtendedHours, setHasExtendedHours] = useState(false);
  const [festivalName, setFestivalName] = useState('');
  const [configuredCapacity, setConfiguredCapacity] = useState(370);

  useEffect(() => {
    if (!selectedDate) {
      setSlots([]);
      return;
    }

    let mounted = true;
    setLoading(true);
    availabilityService
      .getAvailableSlots(selectedDate)
      .then(data => {
        if (mounted) {
          setSlots(data.slots || []);
          setIsFestival(Boolean(data.isFestival));
          setHasExtendedHours(Boolean(data.hasExtendedHours));
          setFestivalName(data.festivalName || '');
          setConfiguredCapacity(data.configuredCapacity || (data.hasExtendedHours ? 784 : 370));
        }
      })
      .catch(() => {
        if (mounted) setSlots([]);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [selectedDate]);

  if (!selectedDate) {
    return (
      <p style={{ color: 'var(--ink-soft)', fontStyle: 'italic', margin: '6px 0' }}>
        {spCopy.selectDatePrompt || 'Select a date from the calendar above to view live hourly darshan slots.'}
      </p>
    );
  }

  if (loading) {
    return <Loader message={spCopy.loadingSlots || 'Checking live slot availability...'} />;
  }

  return (
    <div>
      {(isFestival || hasExtendedHours) && (
        <div
          style={{
            background: 'var(--amber-bg)',
            padding: '8px 12px',
            borderRadius: 'var(--radius-sm)',
            fontSize: '0.85rem',
            color: 'var(--amber)',
            marginBottom: '12px',
            fontWeight: 700
          }}
        >
          {hasExtendedHours
            ? (spCopy.festivalNotice || `★ ${festivalName ? `${festivalName}: ` : ''}Extended Darshan Schedule (7:00 AM – 02:00 AM IST, ${configuredCapacity} seats/hr).`)
            : `★ ${festivalName || 'Mandir Parv'}: Standard seasonal darshan hours (${configuredCapacity} seats/hr).`}
        </div>
      )}

      <div id="slotCards">
        {slots.map(slot => {
          const isSelected = selectedSlot === slot.slotId;
          const isDisabled = slot.status === 'full' || slot.isClosed || slot.isBookingClosed;

          let statusText = `${slot.onlineRemaining} ${spCopy.left || 'left'}`;
          if (slot.isActiveVisit) statusText = 'IN PROGRESS (Counter)';
          else if (slot.isClosed || slot.isExpired) statusText = spCopy.closed || 'CLOSED';
          else if (slot.onlineRemaining <= 0) statusText = spCopy.full || 'FULL';

          return (
            <button
              key={slot.slotId}
              type="button"
              className={`slotCard ${slot.status === 'active' ? 'closed' : slot.status} ${isSelected ? 'selected' : ''}`}
              data-disabled={isDisabled ? 'true' : undefined}
              disabled={isDisabled}
              title={slot.isMidnightSpillover ? `Midnight festival slot on civil date ${slot.civilDate}` : ''}
              onClick={() => {
                if (!isDisabled) onSelectSlot(slot);
              }}
            >
              <p className="slotLabel">
                <span
                  className={`busynessDot ${slot.busynessColor}`}
                  title={`Historical hourly busyness index: ${slot.busynessVal}`}
                />
                {slot.label}
              </p>
              <p className="slotStatus">{statusText}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
