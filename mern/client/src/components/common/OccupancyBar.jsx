import React, { useState, useEffect } from 'react';
import { occupancyService } from '../../services/occupancyService';
import StatusBadge from './StatusBadge';

/**
 * Reusable Live Temple Occupancy & Cloakroom Availability Panel.
 * Subscribes via lightweight SSE with automatic exponential-backoff reconnect & polling fallback,
 * displays stale data warnings if updates stop, and keeps predicted daily footfall strictly distinct.
 */
export default function OccupancyBar({ compact = false, showPredictionComparison = false }) {
  const [data, setData] = useState(null);
  const [connStatus, setConnStatus] = useState('connecting');

  useEffect(() => {
    const unsubscribe = occupancyService.subscribeLiveOccupancy({
      onData: (snap) => setData(snap),
      onConnectionChange: (status) => setConnStatus(status)
    });
    return () => unsubscribe();
  }, []);

  if (!data) {
    return (
      <div className="occupancy-strip" aria-live="polite">
        <span style={{ fontSize: '0.84rem', color: 'var(--ink-soft)' }}>
          Loading recorded gate occupancy...
        </span>
      </div>
    );
  }

  const lastTimeStr = data.lastUpdatedAt
    ? new Date(data.lastUpdatedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })
    : '—';
  const isStale = connStatus === 'stale' || connStatus === 'reconnecting';

  return (
    <div className={`occupancy-panel ${compact ? 'compact' : ''}`} aria-live="polite">
      <div className="occupancy-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <strong style={{ color: 'var(--navy-900)', fontSize: '0.95rem' }}>
            Live Temple Occupancy (Recorded Scans)
          </strong>
          <StatusBadge
            tone={isStale ? 'yellow' : 'green'}
            label={isStale ? `Reconnecting (${connStatus})` : connStatus === 'polling' ? 'Synced (Polling)' : 'Live Stream'}
          />
        </div>
        <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
          Updated {lastTimeStr} IST · Service Date {data.serviceDate}
        </span>
      </div>

      {isStale && (
        <div className="stale-warning" role="status">
          Real-time stream temporarily interrupted — showing last recorded values while reconnecting.
        </div>
      )}

      <div className="occupancy-metrics-grid">
        <div className="occupancy-metric">
          <span className="summary-label">Current Recorded Occupancy</span>
          <strong className="metric-num">{data.recordedOccupancy ?? 0}</strong>
        </div>
        <div className="occupancy-metric">
          <span className="summary-label">Entries Today</span>
          <strong className="metric-num">{data.todayEntries ?? 0}</strong>
        </div>
        <div className="occupancy-metric">
          <span className="summary-label">Exits Today</span>
          <strong className="metric-num">{data.todayExits ?? 0}</strong>
        </div>
        <div className="occupancy-metric">
          <span className="summary-label">Available Lockers</span>
          <strong className="metric-num">
            {data.lockers?.available ?? 0} / {data.lockers?.total ?? 0}
          </strong>
        </div>
        <div className="occupancy-metric">
          <span className="summary-label">Active / Overdue Deposits</span>
          <strong className="metric-num">
            {data.cloakroom?.activeDeposits ?? 0} ({data.cloakroom?.overdueCollections ?? 0} overdue)
          </strong>
        </div>
      </div>

      {showPredictionComparison && data.dailyPredictionSummary && (
        <div className="occupancy-footnote">
          <strong>Note:</strong> Recorded gate occupancy ({data.recordedOccupancy ?? 0} currently scanned inside) is distinct from daily turnout estimate (~{(data.dailyPredictionSummary.expectedDailyFootfall || 0).toLocaleString('en-IN')} expected full-day devotees, {String(data.dailyPredictionSummary.level || '').toUpperCase()}). {data.dataCompletenessNote}
        </div>
      )}
    </div>
  );
}
