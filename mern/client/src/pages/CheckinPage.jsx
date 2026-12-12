import React, { useState, useEffect, useRef } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { BOOKING_STATUS, ROLES } from '../constants/appConfig';
import { checkinService } from '../services/checkinService';
import { getTodayLocalIso } from '../utils/formatters';
import PageContainer from '../components/layout/PageContainer';
import FormField from '../components/common/FormField';
import StatusBadge from '../components/common/StatusBadge';

export default function CheckinPage({ authUser }) {
  const [codeInput, setCodeInput] = useState('');
  const [dateInput, setDateInput] = useState(getTodayLocalIso);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [lookupResult, setLookupResult] = useState(null);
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
      setCodeInput('');
    } catch (err) {
      setLookupResult(null);
      setActionMessage({ type: 'error', text: err.message || 'Lookup failed' });
    } finally {
      setLoading(false);
    }
  };

  const doGateAction = async (booking, action) => {
    if (!lookupResult) return;
    setActionMessage(null);
    setLoading(true);
    try {
      const data = await checkinService.recordGateAction(
        lookupResult.family.familyCode,
        booking.bookingId,
        action
      );
      setActionMessage({
        type: 'success',
        text: data.message || (action === 'record_entry' ? 'Entry recorded' : 'Exit recorded')
      });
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
      title="Gate Check-in (Pravesh Dwar)"
      intro="Scan QR or enter Family Code to inspect the booking pass, then explicitly record entry or exit."
      width="narrow"
    >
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
            const canEntry = booking.status === BOOKING_STATUS.CONFIRMED && !booking.checkStatus;
            const canExit =
              booking.status === BOOKING_STATUS.CONFIRMED &&
              booking.checkStatus === BOOKING_STATUS.CHECKED_IN;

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
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <strong>
                      {booking.slotId} · {booking.visitDate}
                    </strong>
                    <StatusBadge tone={badgeTone} label={badgeLabel} />
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--ink-soft)', marginBottom: '10px' }}>
                    ID: {booking.bookingId} · Channel: {booking.channel || 'online'}
                  </div>

                  {!isCancelled && (
                    <div style={{ display: 'flex', gap: '10px' }}>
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
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="panel">
        <form onSubmit={handleSearch}>
          <FormField label="Search Family by Name or Phone">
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
    </PageContainer>
  );
}
