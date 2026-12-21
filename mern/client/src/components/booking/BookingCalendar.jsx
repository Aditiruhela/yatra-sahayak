import React, { useEffect, useState } from 'react';
import { availabilityService } from '../../services/availabilityService';
import { formatIndianNumber } from '../../utils/formatters';
import { useLanguage } from '../../hooks/useLanguage';
import Loader from '../common/Loader';
import StatusBadge from '../common/StatusBadge';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const DATA_STATUS_LABEL = {
  live: 'Weather Forecast + Model Estimate',
  cached: 'Cached Weather + Model Estimate',
  estimated: 'Calendar Model Estimate',
  incomplete: 'Incomplete Festival Estimate'
};

const FESTIVAL_STATUS_BADGE = {
  'LIVE API': { tone: 'green', label: 'Live API' },
  'OFFLINE VERIFIED': { tone: 'green', label: 'Offline Verified' },
  'CALCULATED': { tone: 'yellow', label: 'Calculated Panchang' },
  'PARTIAL COVERAGE': { tone: 'yellow', label: 'Verified + Calculated' },
  'REVIEW REQUIRED': { tone: 'yellow', label: 'Review Required' },
  'UNAVAILABLE': { tone: 'red', label: 'Festival Data Unavailable' },
  incomplete: { tone: 'yellow', label: 'Incomplete Data' }
};

export default function BookingCalendar({ selectedDate, onSelectDate, onSelectedDayInfo }) {
  const { copy } = useLanguage();
  const calCopy = copy.booking?.calendar || {};
  const today = new Date();
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(today.getMonth() + 1);
  const [calendarData, setCalendarData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isCurrentMonth =
    currentYear === today.getFullYear() && currentMonth === today.getMonth() + 1;

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError('');
    availabilityService
      .getMonthCalendar(currentYear, currentMonth)
      .then(data => {
        if (mounted) setCalendarData(data);
      })
      .catch(err => {
        if (mounted) {
          setCalendarData(null);
          setError(err.message || 'Unable to load calendar availability.');
        }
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
  const selectedDayInfo = (calendarData?.days || []).find(d => d.dateStr === selectedDate);

  useEffect(() => {
    if (onSelectedDayInfo) {
      onSelectedDayInfo(selectedDayInfo || null);
    }
  }, [selectedDayInfo, onSelectedDayInfo]);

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

      {calendarData?.dataCompletenessNote && (
        <div
          style={{
            marginBottom: '10px',
            padding: '7px 11px',
            borderRadius: 'var(--radius-sm)',
            background: (calendarData.festivalDataStatus === 'incomplete' || calendarData.festivalDataStatus === 'UNAVAILABLE' || calendarData.festivalDataStatus === 'REVIEW REQUIRED')
              ? 'var(--amber-bg)'
              : 'var(--surface-muted)',
            border: '1px solid var(--border)',
            fontSize: '0.78rem',
            color: 'var(--ink-soft)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap'
          }}
        >
          <span>{calendarData.dataCompletenessNote}</span>
          {(() => {
            const st = calendarData.festivalDataStatus;
            const cfg = FESTIVAL_STATUS_BADGE[st] || { tone: 'green', label: 'Offline Verified' };
            const label = st === 'OFFLINE VERIFIED' && calendarData.weatherStatus === 'LIVE'
              ? 'Offline Verified · Weather Live'
              : cfg.label;
            return <StatusBadge tone={cfg.tone} label={label} />;
          })()}
        </div>
      )}

      {error && <div className="error-banner">{error}</div>}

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

              const displayFestName = Array.isArray(dayItem.festivalNames) && dayItem.festivalNames.length > 1
                ? dayItem.festivalNames.join(' / ')
                : dayItem.festivalName;

              const tooltipText = [
                `${dayItem.dateStr}: ~${formatIndianNumber(dayItem.expectedCrowd)} devotees`,
                dayItem.isFestival && displayFestName ? `Festival: ${displayFestName}` : null,
                dayItem.reason ? `Reason: ${dayItem.reason}` : null
              ]
                .filter(Boolean)
                .join(' | ');

              return (
                <button
                  key={dayItem.dateStr}
                  type="button"
                  disabled={dayItem.isPast}
                  className={classList}
                  title={tooltipText}
                  onClick={() => {
                    if (!dayItem.isPast) onSelectDate(dayItem.dateStr);
                  }}
                >
                  {dayItem.day}
                </button>
              );
            })}
          </div>

          {selectedDayInfo && (
            <div
              style={{
                marginTop: '10px',
                padding: '9px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--surface-muted)',
                border: '1px solid var(--border)',
                fontSize: '0.82rem',
                color: 'var(--ink-soft)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '8px'
              }}
            >
              <div>
                <strong style={{ color: 'var(--navy-900)' }}>{selectedDayInfo.dateStr}</strong>
                {selectedDayInfo.festivalName
                  ? ` · ${Array.isArray(selectedDayInfo.festivalNames) && selectedDayInfo.festivalNames.length > 1
                    ? selectedDayInfo.festivalNames.join(' / ')
                    : selectedDayInfo.festivalName}`
                  : ''}
                {selectedDayInfo.hasExtendedHours ? ' (Extended 7 AM – 2 AM)' : ''}
                {selectedDayInfo.needsReview ? ' [Review Required]' : ''}
                {` — ~${formatIndianNumber(selectedDayInfo.expectedCrowd)} estimated devotees`}
                {selectedDayInfo.reason ? ` (${selectedDayInfo.reason})` : ''}
              </div>
              <StatusBadge
                tone={selectedDayInfo.level}
                label={DATA_STATUS_LABEL[selectedDayInfo.dataStatus] || 'Estimate'}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
