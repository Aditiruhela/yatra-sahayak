import React, { useEffect, useState } from 'react';
import { availabilityService } from '../../services/availabilityService';
import { formatIndianNumber } from '../../utils/formatters';
import { useLanguage } from '../../hooks/useLanguage';
import Loader from '../common/Loader';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function BookingCalendar({ selectedDate, onSelectDate }) {
  const { copy } = useLanguage();
  const calCopy = copy.booking?.calendar || {};
  const today = new Date();
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(today.getMonth() + 1);
  const [calendarData, setCalendarData] = useState(null);
  const [loading, setLoading] = useState(false);

  const isCurrentMonth =
    currentYear === today.getFullYear() && currentMonth === today.getMonth() + 1;

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    availabilityService
      .getMonthCalendar(currentYear, currentMonth)
      .then(data => {
        if (mounted) setCalendarData(data);
      })
      .catch(() => {
        if (mounted) setCalendarData(null);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [currentYear, currentMonth]);

  const handlePrevMonth = () => {
    if (isCurrentMonth) return;
    if (currentMonth === 1) {
      setCurrentMonth(12);
      setCurrentYear(prev => prev - 1);
    } else {
      setCurrentMonth(prev => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 12) {
      setCurrentMonth(1);
      setCurrentYear(prev => prev + 1);
    } else {
      setCurrentMonth(prev => prev + 1);
    }
  };

  const firstDayOfWeek = new Date(currentYear, currentMonth - 1, 1).getDay();

  return (
    <div>
      <div id="calendarNav">
        <button type="button" onClick={handlePrevMonth} disabled={isCurrentMonth} aria-label="Previous month">
          ◀
        </button>
        <span>
          {MONTHS[currentMonth - 1]} {currentYear}
        </span>
        <button type="button" onClick={handleNextMonth} aria-label="Next month">
          ▶
        </button>
      </div>

      <div className="calendar-legend">
        <div className="legend-item">
          <span className="legend-box green" /> {calCopy.legendCalm || 'Shanti Darshan (<1.3x)'}
        </div>
        <div className="legend-item">
          <span className="legend-box yellow" /> {calCopy.legendModerate || 'Madhyam Bheed (1.3-2.5x)'}
        </div>
        <div className="legend-item">
          <span className="legend-box red" /> {calCopy.legendRush || 'Bhaari Bheed (>2.5x)'}
        </div>
      </div>

      {loading ? (
        <Loader message="Calendar load ho raha hai..." />
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', textAlign: 'center', fontWeight: 700, fontSize: '0.8rem', color: 'var(--ink-soft)', marginBottom: '4px' }}>
            {WEEKDAYS.map(day => (
              <div key={day}>{day}</div>
            ))}
          </div>

          <div id="calendarGrid">
            {Array.from({ length: firstDayOfWeek }).map((_, idx) => (
              <div key={`blank-${idx}`} aria-hidden="true" />
            ))}

            {(calendarData?.days || []).map(dayItem => {
              const isSelected = selectedDate === dayItem.dateStr;
              const classList = [
                'calendarDay',
                dayItem.level,
                dayItem.isPast ? 'disabled' : '',
                isSelected ? 'selected' : '',
                dayItem.isFestival ? 'festival' : ''
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <button
                  key={dayItem.dateStr}
                  type="button"
                  disabled={dayItem.isPast}
                  className={classList}
                  title={`${dayItem.dateStr}: ~${formatIndianNumber(dayItem.expectedCrowd)} devotees${dayItem.isFestival ? ' (Festival Day)' : ''}`}
                  onClick={() => {
                    if (!dayItem.isPast) onSelectDate(dayItem.dateStr);
                  }}
                >
                  {dayItem.day}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
