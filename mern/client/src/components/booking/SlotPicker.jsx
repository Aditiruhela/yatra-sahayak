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
      {isFestival && (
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
          {spCopy.festivalNotice || '★ Vishesh Tyohar Slot Schedule: Mandir open until 02:00 AM.'}
        </div>
      )}

      <div id="slotCards">
        {slots.map(slot => {
          const isSelected = selectedSlot === slot.slotId;
          const isDisabled = slot.status === 'full' || slot.isClosed;

          let statusText = `${slot.onlineRemaining} ${spCopy.left || 'left'}`;
          if (slot.isClosed) statusText = spCopy.closed || 'CLOSED';
          else if (slot.onlineRemaining <= 0) statusText = spCopy.full || 'FULL';

          return (
            <button
              key={slot.slotId}
              type="button"
              className={`slotCard ${slot.status} ${isSelected ? 'selected' : ''}`}
              data-disabled={isDisabled ? 'true' : undefined}
              disabled={isDisabled}
              onClick={() => {
                if (!isDisabled) onSelectSlot(slot);
              }}
            >
              <p className="slotLabel">
                <span
                  className={`busynessDot ${slot.busynessColor}`}
                  title={`Crowd index: ${slot.busynessVal}`}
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
