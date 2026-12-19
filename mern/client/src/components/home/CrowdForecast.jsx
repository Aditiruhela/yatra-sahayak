import React from 'react';
import { CROWD_LEVELS, ROUTES } from '../../constants/appConfig';
import { useLanguage } from '../../hooks/useLanguage';
import { formatIndianNumber, formatReadableDate, formatWeekday } from '../../utils/formatters';
import SectionHeading from '../common/SectionHeading';
import StatusBadge from '../common/StatusBadge';
import Loader from '../common/Loader';

function getCrowdMetadata(count, rawLevel, sectionCopy) {
  if (rawLevel === CROWD_LEVELS.RED || count >= 120000) {
    return {
      tone: 'red',
      dot: '🔴',
      label: sectionCopy.levelVeryHigh,
      suggestedTiming: sectionCopy.suggestedRush
    };
  }
  if (count >= 95000) {
    return {
      tone: 'yellow',
      dot: '🟠',
      label: sectionCopy.levelHigh,
      suggestedTiming: sectionCopy.suggestedRush
    };
  }
  if (rawLevel === CROWD_LEVELS.YELLOW || count >= 75000) {
    return {
      tone: 'yellow',
      dot: '🟡',
      label: sectionCopy.levelModerate,
      suggestedTiming: sectionCopy.suggestedModerate
    };
  }
  return {
    tone: 'green',
    dot: '🟢',
    label: sectionCopy.levelLow,
    suggestedTiming: sectionCopy.suggestedCalm
  };
}

export default function CrowdForecast({
  forecast = [],
  weatherSource = 'fallback',
  loading = false,
  onSelectDateForBooking,
  onNavigate
}) {
  const { copy } = useLanguage();
  const fcCopy = copy.forecastSection;

  const handleDayClick = (dateStr) => {
    if (onSelectDateForBooking) {
      onSelectDateForBooking(dateStr);
    } else if (onNavigate) {
      onNavigate(ROUTES.BOOK);
    }
  };

  return (
    <section className="home-section forecast-band" id="crowd-forecast-section">
      <div className="container">
        <SectionHeading title={fcCopy.heading} />

        <div className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '18px' }}>
            <p style={{ margin: 0, color: 'var(--ink-soft)', fontSize: '0.9rem' }}>
              {fcCopy.subheading}
            </p>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <StatusBadge tone="yellow" label="Model Estimate" />
              <StatusBadge
                tone={weatherSource === 'live' || weatherSource === 'cache' ? CROWD_LEVELS.GREEN : CROWD_LEVELS.YELLOW}
                label={
                  weatherSource === 'live'
                    ? fcCopy.liveWeather
                    : weatherSource === 'cache'
                      ? 'Cached Weather (IST)'
                      : fcCopy.fallbackWeather
                }
              />
            </div>
          </div>

          {loading ? (
            <Loader message={fcCopy.loading} />
          ) : forecast.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--ink-soft)', padding: '20px 0' }}>
              {fcCopy.empty}
            </p>
          ) : (
            <div className="forecast-grid">
              {forecast.map((item, idx) => {
                const count = item.expected_crowd ?? item.estimate ?? 0;
                const rawLevel = item.level || item.trafficLevel || CROWD_LEVELS.GREEN;
                const weekday = item.weekday || formatWeekday(item.date);
                const meta = getCrowdMetadata(count, rawLevel, fcCopy);

                return (
                  <button
                    key={item.date || idx}
                    type="button"
                    className="forecast-day-card"
                    title={item.reason || ''}
                    onClick={() => handleDayClick(item.date)}
                  >
                    <div className="forecast-weekday">{weekday}</div>
                    <div className="forecast-date">{formatReadableDate(item.date)}</div>
                    <div className="forecast-count">{formatIndianNumber(count)}</div>
                    <div className="forecast-unit">{fcCopy.devoteesUnit}</div>
                    <div style={{ marginBottom: '8px' }}>
                      <StatusBadge tone={meta.tone} label={`${meta.dot} ${meta.label}`} />
                    </div>
                    <div className="forecast-timing">
                      <span>{fcCopy.suggestedLabel}</span> {meta.suggestedTiming}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
