import React, { useState, useEffect, useCallback } from 'react';
import { insightsService } from '../services/insightsService';
import { formatIndianNumber, getTodayLocalIso } from '../utils/formatters';
import PageContainer from '../components/layout/PageContainer';
import StatusBadge from '../components/common/StatusBadge';
import Loader from '../components/common/Loader';

export default function AdminInsightsPage() {
  const [selectedDate, setSelectedDate] = useState(getTodayLocalIso);
  const [crowdData, setCrowdData] = useState(null);
  const [fairnessData, setFairnessData] = useState(null);
  const [privacyData, setPrivacyData] = useState(null);
  const [bookingsData, setBookingsData] = useState(null);
  const [integrationsData, setIntegrationsData] = useState(null);
  const [syncingFestivals, setSyncingFestivals] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadAllInsights = useCallback(async (dateStr) => {
    setLoading(true);
    setError('');
    try {
      const [crowd, fairness, privacy, bookings, integrations] = await Promise.all([
        insightsService.getCrowdInsight(dateStr).catch(err => ({ _err: err })),
        insightsService.getFairnessInsight().catch(() => null),
        insightsService.getPrivacyInsight(dateStr).catch(() => null),
        insightsService.getBookingsInsight(dateStr).catch(() => null),
        insightsService.getIntegrationsStatus().catch(() => null)
      ]);

      if (crowd?._err && (crowd._err.status === 401 || crowd._err.status === 403)) {
        setError('Access denied. Please sign in with a Staff or Admin account.');
        return;
      }

      if (crowd && !crowd._err) setCrowdData(crowd);
      if (fairness) setFairnessData(fairness);
      if (privacy) setPrivacyData(privacy);
      if (bookings) setBookingsData(bookings);
      if (integrations?.integrations) setIntegrationsData(integrations.integrations);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAllInsights(selectedDate);
  }, [loadAllInsights, selectedDate]);

  const handleSyncFestivals = async () => {
    setSyncingFestivals(true);
    setSyncMessage('');
    try {
      const res = await insightsService.syncFestivals();
      setSyncMessage(res.message || 'Festival calendar synced successfully.');
      loadAllInsights(selectedDate);
    } catch (err) {
      setSyncMessage(`Sync error: ${err.message}`);
    } finally {
      setSyncingFestivals(false);
    }
  };

  const dateFilterControls = (
    <form
      onSubmit={e => {
        e.preventDefault();
        loadAllInsights(selectedDate);
      }}
      style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap' }}
    >
      <label style={{ margin: 0 }}>
        <span style={{ fontSize: '0.8rem' }}>Select Date</span>
        <input
          type="date"
          value={selectedDate}
          onChange={e => setSelectedDate(e.target.value)}
          style={{ padding: '8px 12px', marginTop: '4px' }}
        />
      </label>
      <button type="submit" className="primary" style={{ width: 'auto', padding: '9px 16px' }} disabled={loading}>
        {loading ? 'Refreshing...' : 'Refresh'}
      </button>
    </form>
  );

  return (
    <PageContainer
      title="Admin Insights Dashboard"
      intro="Temple capacity analytics, fairness quota enforcement, external integrations, and privacy reporting."
      width="wide"
      headerRight={dateFilterControls}
    >
      {error && <div className="error-banner">{error}</div>}
      {syncMessage && <div className="success-banner">{syncMessage}</div>}

      <section className={`hero ${crowdData?.level || 'green'}`}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ margin: '0 0 8px', fontSize: '1.18rem' }}>Crowd Forecast (Anumanit Bheed)</h2>
            {crowdData ? (
              <div className="hero-body">
                <p>
                  Expected crowd: <strong>{formatIndianNumber(crowdData.expected_crowd)}</strong> devotees
                </p>
                <p style={{ marginTop: '6px' }}>
                  Crowd Level: <StatusBadge tone={crowdData.level} label={crowdData.level.toUpperCase()} />
                  {crowdData.weather_multiplier && (
                    <span style={{ fontSize: '0.85rem', color: 'var(--ink-soft)', marginLeft: '12px' }}>
                      (Weather factor: {crowdData.weather_multiplier}x)
                    </span>
                  )}
                </p>
              </div>
            ) : (
              <Loader message="Loading crowd prediction..." />
            )}
          </div>

          <StatusBadge
            tone={integrationsData?.weather?.status === 'LIVE' ? 'green' : 'yellow'}
            label={integrationsData?.weather?.status === 'LIVE' ? 'OpenWeather LIVE' : 'Weather Fallback (1.0x)'}
          />
        </div>
      </section>

      <div className="grid-two">
        <section className="panel">
          <h2 style={{ margin: '0 0 12px', fontSize: '1.15rem' }}>Integrations Health Monitor</h2>
          {integrationsData ? (
            <div className="insight-stat-grid">
              {[
                ['Weather API', integrationsData.weather?.status],
                ['Festivals API', integrationsData.festivals?.status],
                ['AI Assistant', integrationsData.assistant?.status],
                ['AI Safety', integrationsData.safety?.status]
              ].map(([name, status]) => (
                <div key={name} className="insight-stat-tile">
                  <div style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>{name}</div>
                  <div style={{ fontWeight: 700, marginTop: '2px', color: status === 'LIVE' ? 'var(--green)' : 'var(--amber)' }}>
                    {status || 'UNKNOWN'}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Loader message="Loading integrations..." />
          )}
        </section>

        <section className="panel">
          <h2 style={{ margin: '0 0 10px', fontSize: '1.15rem' }}>Festival Calendar Manager</h2>
          <p style={{ fontSize: '0.88rem', color: 'var(--ink-soft)', margin: '0 0 14px' }}>
            Sync upcoming temple festivals from Panchang provider. Festival days automatically expand slot capacity to 784 seats.
          </p>
          <button type="button" className="btn-secondary" disabled={syncingFestivals} onClick={handleSyncFestivals}>
            {syncingFestivals ? 'Syncing...' : 'Sync Festival Calendar'}
          </button>
        </section>
      </div>

      <div className="grid-two">
        <section className="panel">
          <h2 style={{ margin: '0 0 10px', fontSize: '1.15rem' }}>Fairness Audit (65% / 35% Quota)</h2>
          {fairnessData ? (
            <div style={{ fontSize: '0.92rem' }}>
              <p>Total Capacity: <strong>{formatIndianNumber(fairnessData.total_capacity)}</strong></p>
              <p>Online Quota (65%): {formatIndianNumber(fairnessData.total_online_capacity)} | Booked: {formatIndianNumber(fairnessData.online_booked)}</p>
              <p>Counter Reserved (35%): <strong>{formatIndianNumber(fairnessData.reserved_for_counter)}</strong> ({fairnessData.reserved_pct}%) | Booked: {formatIndianNumber(fairnessData.counter_booked)}</p>
              <p style={{ borderTop: '1px solid var(--border)', paddingTop: '8px' }}>
                Violations:{' '}
                <StatusBadge
                  tone={fairnessData.violations.length === 0 ? 'green' : 'red'}
                  label={fairnessData.violations.length === 0 ? 'Zero Violations' : `${fairnessData.violations.length} Violations`}
                />
              </p>
            </div>
          ) : (
            <Loader message="Loading fairness audit..." />
          )}
        </section>

        <section className="panel">
          <h2 style={{ margin: '0 0 10px', fontSize: '1.15rem' }}>Differential Privacy (Laplace Mechanism)</h2>
          {privacyData ? (
            <div style={{ fontSize: '0.92rem' }}>
              <p>Real Count (Admin Only): <strong>{privacyData.real_count}</strong></p>
              <p>High Privacy (ε=1): <strong>{privacyData.noisy_high_privacy}</strong></p>
              <p>Low Privacy (ε=5): {privacyData.noisy_low_privacy}</p>
              <p style={{ fontSize: '0.8rem', color: 'var(--ink-soft)', borderTop: '1px solid var(--border)', paddingTop: '8px' }}>
                Calibrated Laplace noise protects group headcounts while retaining planner utility.
              </p>
            </div>
          ) : (
            <Loader message="Loading privacy metrics..." />
          )}
        </section>
      </div>

      <section className="panel panel-wide">
        <h2 style={{ margin: '0 0 14px', fontSize: '1.15rem' }}>
          Slot-wise Bookings Breakdown ({selectedDate})
        </h2>
        {bookingsData ? (
          bookingsData.slots.length === 0 ? (
            <p style={{ color: 'var(--ink-soft)' }}>No bookings recorded for this date.</p>
          ) : (
            bookingsData.slots.map(slot => (
              <div key={slot.slot_id} style={{ borderBottom: '1px solid var(--border)', padding: '10px 0' }}>
                <div style={{ fontWeight: 700, color: 'var(--navy-900)', marginBottom: '6px' }}>
                  Slot {slot.slot_id} ({slot.families.length} groups)
                </div>
                <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '0.88rem', color: 'var(--ink-soft)' }}>
                  {slot.families.map(fam => (
                    <li key={fam.code}>
                      <strong>{fam.family_name}</strong> ({fam.code}) — {fam.member_count} members · {fam.status} · [{fam.channel || 'online'}]
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )
        ) : (
          <Loader message="Loading bookings breakdown..." />
        )}
      </section>
    </PageContainer>
  );
}
