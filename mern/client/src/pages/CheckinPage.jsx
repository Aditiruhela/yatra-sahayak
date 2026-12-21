import React, { useState, useEffect, useRef } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { BOOKING_STATUS, ROLES } from '../constants/appConfig';
import { checkinService } from '../services/checkinService';
import { getTodayLocalIso } from '../utils/formatters';
import PageContainer from '../components/layout/PageContainer';
import FormField from '../components/common/FormField';
import StatusBadge from '../components/common/StatusBadge';
import OccupancyBar from '../components/common/OccupancyBar';
import StaffCloakroomSection from '../components/cloakroom/StaffCloakroomSection';

export default function CheckinPage({ authUser }) {
  const [staffTab, setStaffTab] = useState('gate'); // 'gate' | 'cloakroom'
  const [codeInput, setCodeInput] = useState('');
  const [dateInput, setDateInput] = useState(getTodayLocalIso);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [lookupResult, setLookupResult] = useState(null);
  const [selectedMembersByBooking, setSelectedMembersByBooking] = useState({});
  const [auditReason, setAuditReason] = useState('');
  const [actionMessage, setActionMessage] = useState(null);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const html5QrCodeRef = useRef(null);
  const lastScannedCodeRef = useRef('');

  const doLookup = async (rawCode, targetDate) => {
    if (!rawCode || !rawCode.trim()) return;
    setActionMessage(null);
    setLoading(true);
    try {
      const data = await checkinService.lookupPass(rawCode.trim(), targetDate || dateInput);
      setLookupResult(data);
      const initSel = {};
      for (const bk of data.bookings || []) {
        initSel[bk.bookingId] = (bk.memberStates || []).map(m => m.memberIndex);
      }
      setSelectedMembersByBooking(initSel);
      setCodeInput('');
    } catch (err) {
      setLookupResult(null);
      setActionMessage({ type: 'error', text: err.message || 'Lookup failed' });
    } finally {
      setLoading(false);
    }
  };

  const toggleMemberCheck = (bookingId, idx) => {
    setSelectedMembersByBooking(prev => {
      const cur = prev[bookingId] || [];
      const next = cur.includes(idx) ? cur.filter(x => x !== idx) : [...cur, idx];
      return { ...prev, [bookingId]: next };
    });
  };

  const doGateAction = async (booking, action, extra = {}) => {
    if (!lookupResult) return;
    setActionMessage(null);
    setLoading(true);
    try {
      const res = await checkinService.recordGateAction(
        lookupResult.family.familyCode,
        booking.bookingId,
        action,
        extra
      );
      setActionMessage({
        type: 'success',
        text: res.message || (action === 'record_entry' ? 'Entry recorded' : 'Action recorded')
      });
      setAuditReason('');
      await doLookup(lookupResult.family.familyCode, dateInput);
    } catch (err) {
      setActionMessage({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setActionMessage(null);
    try {
      const data = await checkinService.searchFamilies(searchQuery.trim());
      setSearchResults(data.matches || []);
      if (!data.matches || data.matches.length === 0) {
        setActionMessage({ type: 'error', text: 'No matching families found.' });
      }
    } catch (err) {
      setActionMessage({ type: 'error', text: err.message });
    }
  };

  const toggleScanner = async () => {
    if (scanning) {
      if (html5QrCodeRef.current) {
        try { await html5QrCodeRef.current.stop(); } catch {}
      }
      setScanning(false);
      return;
    }

    setCameraError('');
    setScanning(true);
    setTimeout(async () => {
      try {
        const qrScanner = new Html5Qrcode('qr-reader');
        html5QrCodeRef.current = qrScanner;
        await qrScanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: 240 },
          (decodedText) => {
            if (decodedText !== lastScannedCodeRef.current) {
              lastScannedCodeRef.current = decodedText;
              doLookup(decodedText, dateInput);
            }
          },
          () => {}
        );
      } catch {
        setCameraError('Camera access unavailable. Use manual family code entry below.');
        setScanning(false);
      }
    }, 200);
  };

  useEffect(() => {
    return () => {
      if (html5QrCodeRef.current) {
        html5QrCodeRef.current.stop().catch(() => {});
      }
    };
  }, []);

  if (!authUser || ![ROLES.STAFF, ROLES.ADMIN].includes(authUser.role)) {
    return (
      <PageContainer title="Gate Check-in" width="narrow">
        <div className="error-banner">Authorised staff access required. Please sign in as Staff.</div>
      </PageContainer>
    );
  }

  return (
    <PageContainer
      title="Staff Gate & Cloakroom Operations"
      intro="Verify passes for entry/exit (including individual visitors & emergency egress) and manage physical cloakroom lockers."
      width="wide"
    >
      <OccupancyBar compact showPredictionComparison />

      <div className="tab-bar" role="tablist" aria-label="Staff Operations Views" style={{ marginBottom: '16px' }}>
        <button
          type="button"
          role="tab"
          aria-selected={staffTab === 'gate'}
          className={`segmented-btn ${staffTab === 'gate' ? 'active' : ''}`}
          onClick={() => setStaffTab('gate')}
        >
          Gate Entry & Exit
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={staffTab === 'cloakroom'}
          className={`segmented-btn ${staffTab === 'cloakroom' ? 'active' : ''}`}
          onClick={() => setStaffTab('cloakroom')}
        >
          Smart Cloakroom & Lockers
        </button>
      </div>

      {staffTab === 'cloakroom' ? (
        <StaffCloakroomSection />
      ) : (
        <>
      {actionMessage && (
        <div className={actionMessage.type === 'success' ? 'success-banner' : 'error-banner'}>
          {actionMessage.text}
        </div>
      )}
      {cameraError && <div className="error-banner">{cameraError}</div>}

      <div className="panel" style={{ marginBottom: '14px' }}>
        <FormField label="Lookup Date">
          <input type="date" value={dateInput} onChange={e => setDateInput(e.target.value)} />
        </FormField>

        <button
          type="button"
          className="btn-secondary"
          style={{ width: '100%' }}
          onClick={toggleScanner}
        >
          {scanning ? 'Stop Camera Scanner' : 'Start Camera QR Scanner'}
        </button>
      </div>

      <div id="qr-reader" style={{ display: scanning ? 'block' : 'none', marginBottom: '14px' }} />

      <div className="panel" style={{ marginBottom: '14px' }}>
        <form onSubmit={(e) => { e.preventDefault(); doLookup(codeInput, dateInput); }}>
          <FormField label="Family Code or QR Payload">
            <input
              type="text"
              placeholder="e.g. 44TJ2M"
              value={codeInput}
              style={{ textTransform: 'uppercase' }}
              onChange={e => setCodeInput(e.target.value)}
            />
          </FormField>
          <button type="submit" className="primary" disabled={loading}>
            {loading ? 'Searching...' : 'Lookup Pass'}
          </button>
        </form>
      </div>

      {lookupResult && (
        <div style={{ marginBottom: '20px' }}>
          <div className="panel" style={{ background: '#eef4fb', marginBottom: '10px', padding: '12px 16px' }}>
            <strong>{lookupResult.family.familyName}</strong>
            <span style={{ marginLeft: '10px', fontSize: '0.85rem', color: 'var(--ink-soft)' }}>
              Code: {lookupResult.family.familyCode} · {lookupResult.family.membersCount} members · {lookupResult.targetDate}
            </span>
          </div>

          {lookupResult.bookings.map(booking => {
            const isCancelled = booking.status === BOOKING_STATUS.CANCELLED;
            const memberStates = booking.memberStates || [];
            const selectedIndices = selectedMembersByBooking[booking.bookingId] || [];
            const canEntry = booking.status === BOOKING_STATUS.CONFIRMED && (!booking.checkStatus || memberStates.some(m => m.gateStatus === null));
            const canExit =
              booking.status === BOOKING_STATUS.CONFIRMED &&
              (booking.checkStatus === BOOKING_STATUS.CHECKED_IN || memberStates.some(m => m.gateStatus === 'checked_in'));

            const badgeTone = isCancelled
              ? 'red'
              : booking.checkStatus === BOOKING_STATUS.CHECKED_OUT
                ? 'cancelled'
                : 'confirmed';

            const badgeLabel = isCancelled
              ? 'CANCELLED'
              : booking.checkStatus === BOOKING_STATUS.CHECKED_OUT
                ? 'EXITED'
                : booking.checkStatus === BOOKING_STATUS.CHECKED_IN
                  ? 'INSIDE'
                  : 'NOT ARRIVED';

            return (
              <div key={booking.bookingId} className="bookingCard">
                <div style={{ width: '100%' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '8px' }}>
                    <strong>
                      {booking.slotId} · {booking.visitDate}
                    </strong>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      {booking.activeDeposit && (
                        <StatusBadge tone="yellow" label={`Cloakroom: ${booking.activeDeposit.depositId}`} />
                      )}
                      <StatusBadge tone={badgeTone} label={badgeLabel} />
                    </div>
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--ink-soft)', marginBottom: '10px' }}>
                    ID: {booking.bookingId} · Channel: {booking.channel || 'online'}
                    {booking.declaredItems ? ` · Declared items: ${(booking.declaredItems.phone || 0)}p / ${(booking.declaredItems.backpack || 0)}b / ${(booking.declaredItems.luggage || 0)}l / ${(booking.declaredItems.suitcase || 0)}s` : ''}
                  </div>

                  {memberStates.length > 0 && (
                    <div style={{ background: 'var(--surface-muted)', padding: '8px 10px', borderRadius: '6px', marginBottom: '10px', fontSize: '0.84rem' }}>
                      <div style={{ fontWeight: 600, marginBottom: '6px' }}>Individual Visitor Tracking (select members for partial actions):</div>
                      {memberStates.map(m => (
                        <label key={m.memberIndex} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '3px 0', cursor: 'pointer', margin: 0 }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <input
                              type="checkbox"
                              style={{ width: 'auto' }}
                              checked={selectedIndices.includes(m.memberIndex)}
                              onChange={() => toggleMemberCheck(booking.bookingId, m.memberIndex)}
                            />
                            {m.name}
                          </span>
                          <StatusBadge
                            tone={m.gateStatus === 'checked_in' ? 'confirmed' : m.gateStatus === 'checked_out' ? 'green' : 'yellow'}
                            label={m.gateStatus === 'checked_in' ? 'INSIDE' : m.gateStatus === 'checked_out' ? (m.emergencyExited ? 'EMERGENCY EXIT' : 'EXITED') : 'NOT ARRIVED'}
                          />
                        </label>
                      ))}
                    </div>
                  )}

                  {!isCancelled && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={!canEntry || loading}
                          style={{ flex: 1 }}
                          onClick={() => doGateAction(booking, 'record_entry')}
                        >
                          Record Entry
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={!canExit || loading}
                          style={{ flex: 1 }}
                          onClick={() => doGateAction(booking, 'record_exit')}
                        >
                          Record Exit
                        </button>
                      </div>

                      {memberStates.length > 0 && (
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn-secondary"
                            disabled={loading || selectedIndices.length === 0}
                            style={{ fontSize: '0.78rem', padding: '5px 10px' }}
                            onClick={() => doGateAction(booking, 'record_member_entry', { memberIndices: selectedIndices })}
                          >
                            Entry Selected ({selectedIndices.length})
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            disabled={loading || selectedIndices.length === 0}
                            style={{ fontSize: '0.78rem', padding: '5px 10px' }}
                            onClick={() => doGateAction(booking, 'record_member_exit', { memberIndices: selectedIndices })}
                          >
                            Exit Selected ({selectedIndices.length})
                          </button>
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginTop: '4px', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)' }}>
                        <input
                          type="text"
                          placeholder="Audit reason (for Re-entry / Manual Correction / Emergency)"
                          value={auditReason}
                          onChange={e => setAuditReason(e.target.value)}
                          style={{ flex: 1, minWidth: '190px', padding: '5px 8px', fontSize: '0.8rem' }}
                        />
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={loading}
                          style={{ fontSize: '0.76rem', padding: '5px 9px' }}
                          onClick={() => doGateAction(booking, 'record_reentry', { memberIndices: selectedIndices, reason: auditReason })}
                        >
                          Audited Re-entry
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={loading}
                          style={{ fontSize: '0.76rem', padding: '5px 9px' }}
                          onClick={() => doGateAction(booking, 'manual_correction', { correctionType: 'exit_correction', memberIndices: selectedIndices, reason: auditReason })}
                        >
                          Manual Exit Fix
                        </button>
                        <button
                          type="button"
                          className="cancelBtn"
                          disabled={loading}
                          style={{ fontSize: '0.76rem', padding: '5px 10px' }}
                          onClick={() => doGateAction(booking, 'emergency_exit', { memberIndices: selectedIndices, reason: auditReason || 'Emergency egress override (never blocked)' })}
                        >
                          Emergency Exit
                        </button>
                      </div>
                    </div>
                  )}

                  {isCancelled && (
                    <button
                      type="button"
                      className="cancelBtn"
                      disabled={loading}
                      style={{ fontSize: '0.78rem', padding: '6px 10px' }}
                      onClick={() => doGateAction(booking, 'emergency_exit', { reason: 'Emergency physical egress' })}
                    >
                      Emergency Exit Override
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="panel">
        <form onSubmit={handleSearch}>
          <FormField label="Search Family by Name or Phone (Lost Pass Recovery)">
            <input
              type="text"
              placeholder="e.g. Sharma or 987654..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </FormField>
          <button type="submit" className="btn-secondary" style={{ width: '100%' }}>
            Search Records
          </button>
        </form>

        {searchResults.length > 0 && (
          <div style={{ marginTop: '12px' }}>
            {searchResults.map(fam => (
              <div
                key={fam.familyCode}
                className="bookingCard"
                style={{ cursor: 'pointer' }}
                onClick={() => doLookup(fam.familyCode, dateInput)}
              >
                <div>
                  <strong>{fam.familyName}</strong> — {fam.leadPhone} ({fam.membersCount} members)
                </div>
                <StatusBadge tone="confirmed" label={fam.familyCode} />
              </div>
            ))}
          </div>
        )}
      </div>
        </>
      )}
    </PageContainer>
  );
}
