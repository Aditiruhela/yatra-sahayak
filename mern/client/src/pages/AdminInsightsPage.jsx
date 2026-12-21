import React, { useState, useEffect, useCallback } from 'react';
import { insightsService } from '../services/insightsService';
import { formatIndianNumber, getTodayLocalIso } from '../utils/formatters';
import PageContainer from '../components/layout/PageContainer';
import StatusBadge from '../components/common/StatusBadge';
import Loader from '../components/common/Loader';
import OccupancyBar from '../components/common/OccupancyBar';
import AdminCloakroomPanel from '../components/cloakroom/AdminCloakroomPanel';

function formatTimestamp(ts) {
  if (!ts) return 'Never';
  try {
    return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  } catch {
    return String(ts);
  }
}

export default function AdminInsightsPage() {
  const [selectedDate, setSelectedDate] = useState(getTodayLocalIso);
  const [crowdData, setCrowdData] = useState(null);
  const [fairnessData, setFairnessData] = useState(null);
  const [privacyData, setPrivacyData] = useState(null);
  const [bookingsData, setBookingsData] = useState(null);
  const [integrationsData, setIntegrationsData] = useState(null);
  const [festivalYear, setFestivalYear] = useState(() => new Date().getFullYear());
  const [festivalYearMeta, setFestivalYearMeta] = useState(null);
  const [festivalList, setFestivalList] = useState([]);
  const [newFestDate, setNewFestDate] = useState('');
  const [newFestName, setNewFestName] = useState('');
  const [newFestImpact, setNewFestImpact] = useState('major');
  const [newFestExtended, setNewFestExtended] = useState(false);
  const [newFestCapacity, setNewFestCapacity] = useState('');
  const [editingOldDate, setEditingOldDate] = useState(null);
  const [syncingFestivals, setSyncingFestivals] = useState(false);
  const [savingFestival, setSavingFestival] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadFestivalYear = useCallback(async (yr) => {
    try {
      const data = await insightsService.getFestivals(yr);
      setFestivalList(data?.festivals || []);
      setFestivalYearMeta(data || null);
    } catch {
      setFestivalList([]);
      setFestivalYearMeta(null);
    }
  }, []);

  const loadAllInsights = useCallback(async (dateStr) => {
    setLoading(true);
    setError('');
    try {
      const capture = (p) => p.catch(err => ({ _err: err }));
      const [crowd, fairness, privacy, bookings, integrations] = await Promise.all([
        capture(insightsService.getCrowdInsight(dateStr)),
        capture(insightsService.getFairnessInsight()),
        capture(insightsService.getPrivacyInsight(dateStr)),
        capture(insightsService.getBookingsInsight(dateStr)),
        capture(insightsService.getIntegrationsStatus())
      ]);

      const errors = [crowd, fairness, privacy, bookings, integrations]
        .filter(r => r && r._err)
        .map(r => r._err);

      const auth401 = errors.find(e => e.status === 401);
      const auth403 = errors.find(e => e.status === 403);

      if (auth403) {
        setError('Access denied. Please sign in with a Staff or Admin account.');
        return;
      }
      if (auth401) {
        setError(auth401.message || 'Your session has expired. Please sign in again.');
        return;
      }
      if (errors.length === 5) {
        setError(errors[0].message || 'Unable to load admin insights.');
        return;
      } else if (errors.length > 0) {
        setError(`Some metrics failed to load: ${errors[0].message}`);
      }

      if (crowd && !crowd._err) setCrowdData(crowd);
      if (fairness && !fairness._err) setFairnessData(fairness);
      if (privacy && !privacy._err) setPrivacyData(privacy);
      if (bookings && !bookings._err) setBookingsData(bookings);
      if (integrations && !integrations._err && integrations.integrations) {
        setIntegrationsData(integrations.integrations);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAllInsights(selectedDate);
  }, [loadAllInsights, selectedDate]);

  useEffect(() => {
    loadFestivalYear(festivalYear);
  }, [loadFestivalYear, festivalYear]);

  const handleSyncFestivals = async () => {
    setSyncingFestivals(true);
    setSyncMessage('');
    try {
      const res = await insightsService.syncFestivals(festivalYear);
      if (res.success) {
        const statusLabel = res.status ? ` [${res.status}]` : '';
        setSyncMessage(`Prepared ${res.count || 0} festival dates for ${festivalYear}${statusLabel}.`);
      } else {
        setSyncMessage(`Sync notice (${res.errorType || res.status || 'UNAVAILABLE'}): ${res.error || 'Preserved existing stored dates.'}`);
      }
      await Promise.all([loadAllInsights(selectedDate), loadFestivalYear(festivalYear)]);
    } catch (err) {
      setSyncMessage(`Sync error: ${err.message}`);
    } finally {
      setSyncingFestivals(false);
    }
  };

  const handleApproveFestival = async ({ date = null, approveAll = false }) => {
    setSavingFestival(true);
    setSyncMessage('');
    try {
      await insightsService.approveFestivalDate({ date, year: festivalYear, approveAll });
      setSyncMessage(
        approveAll
          ? `Approved all calculated festival dates for ${festivalYear}.`
          : `Approved calculated festival date ${date}.`
      );
      await Promise.all([loadFestivalYear(festivalYear), loadAllInsights(selectedDate)]);
    } catch (err) {
      setSyncMessage(`Approval error: ${err.message}`);
    } finally {
      setSavingFestival(false);
    }
  };

  const handleSaveFestivalDate = async (e) => {
    e.preventDefault();
    if (!newFestDate) return;
    setSavingFestival(true);
    setSyncMessage('');
    try {
      const targetYear = Number(newFestDate.slice(0, 4)) || festivalYear;
      const festOptions = {
        crowdImpact: newFestImpact,
        extendedHours: Boolean(newFestExtended),
        slotCapacity: newFestCapacity ? Number(newFestCapacity) : null
      };
      if (editingOldDate) {
        await insightsService.updateFestivalDate(editingOldDate, newFestDate, newFestName, targetYear, festOptions);
        setSyncMessage(`Updated festival ${newFestDate}. Existing bookings were preserved.`);
      } else {
        await insightsService.addFestivalDate(newFestDate, newFestName, targetYear, festOptions);
        setSyncMessage(`Added festival ${newFestDate}. Existing bookings were preserved.`);
      }
      setNewFestDate('');
      setNewFestName('');
      setNewFestImpact('major');
      setNewFestExtended(false);
      setNewFestCapacity('');
      setEditingOldDate(null);
      setFestivalYear(targetYear);
      await Promise.all([loadFestivalYear(targetYear), loadAllInsights(selectedDate)]);
    } catch (err) {
      setSyncMessage(`Festival update error: ${err.message}`);
    } finally {
      setSavingFestival(false);
    }
  };

  const handleRemoveFestivalDate = async (dateStr) => {
    setSavingFestival(true);
    setSyncMessage('');
    try {
      await insightsService.removeFestivalDate(dateStr, festivalYear);
      setSyncMessage(`Removed festival ${dateStr}.`);
      await Promise.all([loadFestivalYear(festivalYear), loadAllInsights(selectedDate)]);
    } catch (err) {
      setSyncMessage(`Remove error: ${err.message}`);
    } finally {
      setSavingFestival(false);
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

  const festHealth = integrationsData?.festivals;
  const weatherHealth = integrationsData?.weather;
  const smsHealth = integrationsData?.sms;
  const emailHealth = integrationsData?.email;
  const pendingReviewList = festivalList.filter(item => item.needsReview && item.source !== 'admin');

  const getStatusColor = (st) => {
    if (st === 'LIVE' || st === 'LIVE API' || st === 'OFFLINE VERIFIED') return 'var(--green)';
    if (st === 'UNAVAILABLE' || st === 'ERROR') return 'var(--red, #b91c1c)';
    return 'var(--amber)';
  };

  const getStatusBadgeTone = (st) => {
    if (st === 'LIVE' || st === 'LIVE API' || st === 'OFFLINE VERIFIED') return 'green';
    if (st === 'UNAVAILABLE') return 'red';
    return 'yellow';
  };

  return (
    <PageContainer
      title="Admin Insights Dashboard"
      intro="Temple capacity analytics, fairness quota enforcement, external integrations, and privacy reporting."
      width="wide"
      headerRight={dateFilterControls}
    >
      {error && <div className="error-banner">{error}</div>}
      {syncMessage && <div className="success-banner">{syncMessage}</div>}

      <OccupancyBar showPredictionComparison />

      <section className={`hero ${crowdData?.level || 'green'}`}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ margin: '0 0 8px', fontSize: '1.18rem' }}>Estimated Crowd Forecast (Model Projection Only)</h2>
            {crowdData ? (
              <div className="hero-body">
                <p>
                  Estimated crowd: <strong>{formatIndianNumber(crowdData.expected_crowd)}</strong> devotees
                  <span style={{ fontSize: '0.82rem', color: 'var(--ink-soft)', marginLeft: '6px' }}>(model estimate, not live gate census)</span>
                  {crowdData.festival_name ? ` · ${crowdData.festival_name}` : ''}
                </p>
                <p style={{ marginTop: '6px' }}>
                  Crowd Level: <StatusBadge tone={crowdData.level} label={crowdData.level.toUpperCase()} />
                  {crowdData.weather_multiplier && (
                    <span style={{ fontSize: '0.85rem', color: 'var(--ink-soft)', marginLeft: '12px' }}>
                      (Weather: {crowdData.weather_multiplier}x · {crowdData.data_status || 'estimated'})
                    </span>
                  )}
                </p>
                {crowdData.reason && (
                  <p style={{ marginTop: '6px', fontSize: '0.84rem', color: 'var(--ink-soft)' }}>
                    Reason: {crowdData.reason}
                  </p>
                )}
              </div>
            ) : loading ? (
              <Loader message="Loading crowd prediction..." />
            ) : (
              <p style={{ color: 'var(--ink-soft)', margin: 0 }}>Crowd prediction unavailable.</p>
            )}
          </div>

          <StatusBadge
            tone={weatherHealth?.status === 'LIVE' ? 'green' : 'yellow'}
            label={weatherHealth?.status === 'LIVE' ? 'OpenWeather LIVE' : 'Weather Fallback (1.0x)'}
          />
        </div>
      </section>

      <div className="grid-two">
        <section className="panel">
          <h2 style={{ margin: '0 0 12px', fontSize: '1.15rem' }}>Integrations Health Monitor</h2>
          {integrationsData ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="insight-stat-grid">
                {[
                  ['Weather API', weatherHealth?.status],
                  ['Festivals Calendar', festHealth?.status],
                  ['Mobile SMS (Phone.Email)', smsHealth?.status],
                  ['Email OTP (Brevo)', emailHealth?.status],
                  ['AI Assistant', integrationsData.assistant?.status],
                  ['AI Safety', integrationsData.safety?.status]
                ].map(([name, status]) => (
                  <div key={name} className="insight-stat-tile">
                    <div style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>{name}</div>
                    <div style={{ fontWeight: 700, marginTop: '2px', color: getStatusColor(status) }}>
                      {status || 'UNKNOWN'}
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ fontSize: '0.82rem', color: 'var(--ink-soft)', borderTop: '1px solid var(--border)', paddingTop: '10px', lineHeight: 1.55 }}>
                <div>
                  <strong>Festival Years:</strong> {(festHealth?.availableYears || []).join(', ') || 'None'} ·
                  Total Dates: <strong>{festHealth?.totalFestivalDates ?? festHealth?.festivalCount ?? 0}</strong>
                  {typeof festHealth?.verifiedCount === 'number' && (
                    <span> · Verified: {festHealth.verifiedCount} · Calculated: {festHealth.calculatedCount || 0}</span>
                  )}
                  {(festHealth?.reviewRequiredCount || 0) > 0 && (
                    <span style={{ color: 'var(--amber)', fontWeight: 600 }}> · Review Needed: {festHealth.reviewRequiredCount}</span>
                  )}
                </div>
                {festHealth?.calculationSource && (
                  <div>
                    <strong>Calculation Source:</strong> {festHealth.calculationSource} ·{' '}
                    <strong>External API:</strong> {festHealth.externalApiStatus || 'DISABLED'}
                  </div>
                )}
                <div>
                  <strong>Last Festival Update:</strong> {formatTimestamp(festHealth?.lastSuccessAt)} ·
                  <strong> Next Refresh:</strong> {formatTimestamp(festHealth?.nextScheduledRefresh)}
                </div>
                {festHealth?.errorType && festHealth.errorType !== 'NONE' && (
                  <div style={{ color: 'var(--amber)' }}>
                    <strong>External API Warning:</strong> {festHealth.errorType}
                    {festHealth.errorMessage ? ` (${festHealth.errorMessage})` : ''}
                  </div>
                )}
                <div style={{ marginTop: '4px' }}>
                  <strong>Last Weather Sync:</strong> {formatTimestamp(weatherHealth?.lastSuccessAt)} ·
                  <strong> Next Refresh:</strong> {formatTimestamp(weatherHealth?.nextScheduledRefresh)}
                </div>
                {weatherHealth?.errorType && weatherHealth.errorType !== 'NONE' && (
                  <div style={{ color: 'var(--amber)' }}>
                    <strong>Weather Error Status:</strong> {weatherHealth.errorType}
                    {weatherHealth.errorMessage ? ` (${weatherHealth.errorMessage})` : ''}
                  </div>
                )}
                {smsHealth && (
                  <div style={{ marginTop: '4px' }}>
                    <strong>Mobile SMS Usage (Phone.Email):</strong> Daily {smsHealth.dailyUsed ?? 0}/{smsHealth.dailyCap ?? 40} · Monthly {smsHealth.monthlyUsed ?? 0}/{smsHealth.monthlyCap ?? 1000}
                    {smsHealth.freeExpiresAt ? ` · Free until ${smsHealth.freeExpiresAt}` : ''}
                  </div>
                )}
                {emailHealth && (
                  <div style={{ marginTop: '4px' }}>
                    <strong>Email OTP Usage (Brevo):</strong> Daily {emailHealth.dailyUsed ?? 0}/{emailHealth.dailyCap ?? 290} · Monthly {emailHealth.monthlyUsed ?? 0}/{emailHealth.monthlyCap ?? 8700}
                  </div>
                )}
              </div>
            </div>
          ) : loading ? (
            <Loader message="Loading integrations..." />
          ) : (
            <p style={{ color: 'var(--ink-soft)', margin: 0 }}>Integration health data unavailable.</p>
          )}
        </section>

        <section className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Festival Calendar Manager</h2>
              {festivalYearMeta?.status && (
                <StatusBadge
                  tone={getStatusBadgeTone(festivalYearMeta.status)}
                  label={festivalYearMeta.status}
                />
              )}
            </div>
            <select
              aria-label="Festival year"
              value={festivalYear}
              onChange={e => setFestivalYear(Number(e.target.value))}
              style={{ padding: '5px 10px', width: 'auto' }}
            >
              {Array.from({ length: 10 }, (_, idx) => 2026 + idx).map(yr => (
                <option key={yr} value={yr}>{yr}</option>
              ))}
            </select>
          </div>
          <p style={{ fontSize: '0.84rem', color: 'var(--ink-soft)', margin: '0 0 10px' }}>
            Sync or configure festival dates for {festivalYear}. Admin entries survive future external syncs; extended 2 AM hours & special capacities are configured separately.
            {festivalYearMeta?.source ? ` Source: ${festivalYearMeta.source}.` : ''}
          </p>

          {pendingReviewList.length > 0 && (
            <div
              style={{
                marginBottom: '12px',
                padding: '8px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--amber-bg, #fef3c7)',
                border: '1px solid var(--border)',
                fontSize: '0.8rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap'
              }}
            >
              <span>
                <strong>Review Required ({pendingReviewList.length}):</strong> Boundary / Adhik Maas / Purnima-overlap calculations awaiting Admin confirmation.
              </span>
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                disabled={savingFestival}
                onClick={() => handleApproveFestival({ approveAll: true })}
              >
                Approve All Pending ({festivalYear})
              </button>
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
            <button type="button" className="btn-secondary" disabled={syncingFestivals} onClick={handleSyncFestivals}>
              {syncingFestivals ? 'Syncing...' : `Sync ${festivalYear} Calendar`}
            </button>
          </div>

          <form onSubmit={handleSaveFestivalDate} style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <input
                type="date"
                value={newFestDate}
                onChange={e => setNewFestDate(e.target.value)}
                required
                style={{ padding: '6px 10px', width: 'auto' }}
              />
              <input
                type="text"
                placeholder="Festival name (e.g. Janmashtami)"
                value={newFestName}
                onChange={e => setNewFestName(e.target.value)}
                style={{ flex: 1, minWidth: '150px', padding: '6px 10px' }}
              />
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', fontSize: '0.82rem' }}>
              <select
                aria-label="Crowd impact tier"
                value={newFestImpact}
                onChange={e => setNewFestImpact(e.target.value)}
                style={{ padding: '5px 8px', width: 'auto' }}
              >
                <option value="major">Major Rush (5x)</option>
                <option value="moderate">Moderate Parv (1.85x)</option>
                <option value="observance">General Observance (1.18x)</option>
              </select>
              <label style={{ display: 'flex', alignItems: 'center', gap: '5px', margin: 0, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={newFestExtended}
                  onChange={e => setNewFestExtended(e.target.checked)}
                />
                Extended Hours (7 AM – 2 AM)
              </label>
              <input
                type="number"
                min="100"
                max="3000"
                placeholder={newFestExtended ? 'Cap (default 784)' : 'Cap (default 370)'}
                value={newFestCapacity}
                onChange={e => setNewFestCapacity(e.target.value)}
                style={{ padding: '5px 8px', width: '140px' }}
              />
              <button type="submit" className="primary" style={{ width: 'auto', padding: '7px 14px' }} disabled={savingFestival}>
                {editingOldDate ? 'Update Date' : 'Add Date'}
              </button>
              {editingOldDate && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setEditingOldDate(null);
                    setNewFestDate('');
                    setNewFestName('');
                    setNewFestImpact('major');
                    setNewFestExtended(false);
                    setNewFestCapacity('');
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div style={{ maxHeight: '160px', overflowY: 'auto', fontSize: '0.82rem', borderTop: '1px solid var(--border)', paddingTop: '8px' }}>
            {festivalList.length === 0 ? (
              <p style={{ color: 'var(--ink-soft)', margin: 0 }}>No festival dates stored for {festivalYear}.</p>
            ) : (
              festivalList.map(item => (
                <div
                  key={item.date}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '4px 0',
                    borderBottom: '1px solid var(--border-subtle)',
                    gap: '8px'
                  }}
                >
                  <span>
                    <strong>{item.date}</strong> —{' '}
                    {Array.isArray(item.festivalNames) && item.festivalNames.length > 1
                      ? item.festivalNames.join(' / ')
                      : item.name}{' '}
                    <span style={{ color: 'var(--ink-soft)', fontSize: '0.75rem' }}>
                      [{item.crowdImpact || 'observance'}
                      {item.extendedHours ? ' · 7AM-2AM' : ''}
                      {!item.extendedHours && item.suggestedExtendedHours ? ' · Rec: 7AM-2AM (Needs Approval)' : ''}
                      {item.slotCapacity ? ` · ${item.slotCapacity}/hr` : (item.suggestedSlotCapacity ? ` · Rec: ${item.suggestedSlotCapacity}/hr` : '')}
                      {item.source === 'admin'
                        ? ' · Admin Approved'
                        : item.source === 'calculated'
                          ? ' · Calculated'
                          : item.source === 'verified_regional'
                            ? ' · Verified Regional'
                            : item.source === 'verified_baseline'
                              ? ' · Verified'
                              : ''}
                      ]
                    </span>
                    {item.needsReview && item.source !== 'admin' && (
                      <span
                        title={item.reviewReason || 'Boundary calculation flagged for Admin review'}
                        style={{ color: 'var(--amber)', fontSize: '0.74rem', marginLeft: '6px', fontWeight: 600 }}
                      >
                        (Review Required{item.reviewReason ? `: ${item.reviewReason}` : ''})
                      </span>
                    )}
                  </span>
                  <span style={{ display: 'flex', gap: '6px' }}>
                    {item.needsReview && item.source !== 'admin' && (
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '2px 8px', fontSize: '0.75rem', borderColor: 'var(--amber)' }}
                        disabled={savingFestival}
                        onClick={() => handleApproveFestival({ date: item.date })}
                      >
                        Approve
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                      onClick={() => {
                        setEditingOldDate(item.date);
                        setNewFestDate(item.date);
                        setNewFestName(item.name || '');
                        setNewFestImpact(item.crowdImpact || 'major');
                        setNewFestExtended(Boolean(item.extendedHours));
                        setNewFestCapacity(item.slotCapacity ? String(item.slotCapacity) : '');
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                      disabled={savingFestival}
                      onClick={() => handleRemoveFestivalDate(item.date)}
                    >
                      Remove
                    </button>
                  </span>
                </div>
              ))
            )}
          </div>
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
          ) : loading ? (
            <Loader message="Loading fairness audit..." />
          ) : (
            <p style={{ color: 'var(--ink-soft)', margin: 0 }}>Fairness audit data unavailable.</p>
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
          ) : loading ? (
            <Loader message="Loading privacy metrics..." />
          ) : (
            <p style={{ color: 'var(--ink-soft)', margin: 0 }}>Privacy metrics unavailable.</p>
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
        ) : loading ? (
          <Loader message="Loading bookings breakdown..." />
        ) : (
          <p style={{ color: 'var(--ink-soft)', margin: 0 }}>Bookings breakdown unavailable.</p>
        )}
      </section>

      <AdminCloakroomPanel />
    </PageContainer>
  );
}
