import React, { useState, useEffect, useCallback } from 'react';
import { BOOKING_STATUS, VALIDATION_RULES } from '../constants/appConfig';
import { authService } from '../services/authService';
import { bookingService } from '../services/bookingService';
import { validateAccessPin, validateFamilyCode, validatePhone } from '../utils/validation';
import { getTodayLocalIso, sanitizeDigits } from '../utils/formatters';
import { useLanguage } from '../hooks/useLanguage';
import PageContainer from '../components/layout/PageContainer';
import FormField from '../components/common/FormField';
import StatusBadge from '../components/common/StatusBadge';
import BookingCard from '../components/booking/BookingCard';
import QrModal from '../components/booking/QrModal';
import AuthStatusBanner from '../components/common/AuthStatusBanner';

export default function MyBookingsPage({ authUser, onNavigate, onLoginClick }) {
  const [phone, setPhone] = useState('');
  const [accessPin, setAccessPin] = useState(VALIDATION_RULES.DEFAULT_ACCESS_PIN);
  const [familyCodeInput, setFamilyCodeInput] = useState('');
  const [visitorToken, setVisitorToken] = useState(null);
  const [familyData, setFamilyData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [qrModalData, setQrModalData] = useState(null);

  const todayStr = getTodayLocalIso();

  const fetchBookingsWithToken = useCallback(async (familyCode, token) => {
    if (!familyCode || !token) return;
    setLoading(true);
    try {
      const data = await bookingService.getBooking(familyCode, token);
      setFamilyData(data);
      setVisitorToken(token);
    } catch {
      // Allow manual PIN verification fallback if auto-fetch fails
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authUser?.phone) setPhone(authUser.phone);
    if (authUser?.familyCode && authUser?.token) {
      setFamilyCodeInput(authUser.familyCode);
      fetchBookingsWithToken(authUser.familyCode, authUser.token);
    }
  }, [authUser, fetchBookingsWithToken]);

  const handleVerifyAndFetch = async (e) => {
    e.preventDefault();
    setError('');
    setActionMessage('');

    const pinToUse = accessPin.trim() || VALIDATION_RULES.DEFAULT_ACCESS_PIN;
    const pinCheck = validateAccessPin(pinToUse);
    if (!pinCheck.valid) {
      setError(pinCheck.error);
      return;
    }

    const cleanCode = familyCodeInput.trim().toUpperCase();
    const cleanPhone = phone.trim();

    if (!cleanCode && !cleanPhone) {
      setError('Enter either your registered Mobile Number or 6-character Family Code.');
      return;
    }

    if (cleanCode) {
      const codeCheck = validateFamilyCode(cleanCode, true);
      if (!codeCheck.valid) {
        setError(codeCheck.error);
        return;
      }
    } else {
      const phoneCheck = validatePhone(cleanPhone, true);
      if (!phoneCheck.valid) {
        setError(phoneCheck.error);
        return;
      }
    }

    setLoading(true);
    try {
      const payload = cleanCode
        ? { familyCode: cleanCode, accessPin: pinToUse }
        : { phone: cleanPhone, accessPin: pinToUse };

      const verified = await authService.verifyVisitor(payload);
      setVisitorToken(verified.token);

      const bookings = await bookingService.getBooking(verified.family.familyCode, verified.token);
      setFamilyData(bookings);
    } catch (err) {
      setError(err.message);
      setFamilyData(null);
      setVisitorToken(null);
    } finally {
      setLoading(false);
    }
  };

  const handleCancelBooking = async (bookingId) => {
    if (!window.confirm('Are you sure you want to cancel this darshan booking?')) return;
    setError('');
    setActionMessage('');

    const activeToken = visitorToken || authUser?.token;
    try {
      const result = await bookingService.cancelBooking(familyData.familyCode, bookingId, activeToken);
      setActionMessage(`Booking cancelled. ${result.releasedSeats} seat(s) returned to the online quota.`);
      const refreshed = await bookingService.getBooking(familyData.familyCode, activeToken);
      setFamilyData(refreshed);
    } catch (err) {
      setError(err.message);
    }
  };

  const openQrForBooking = (booking) => {
    setQrModalData({
      familyCode: familyData.familyCode,
      bookingId: booking.bookingId,
      visitDate: booking.visitDate,
      slotId: booking.slotId,
      headcount: familyData.members.length,
      qrPayload: JSON.stringify({
        familyCode: familyData.familyCode,
        bookingId: booking.bookingId,
        visitDate: booking.visitDate,
        slotId: booking.slotId
      })
    });
  };

  const upcomingBookings = (familyData?.bookings || []).filter(
    b => b.visitDate >= todayStr && b.status !== BOOKING_STATUS.CANCELLED
  );
  const previousBookings = (familyData?.bookings || []).filter(
    b => b.visitDate < todayStr || b.status === BOOKING_STATUS.CANCELLED
  );

  const { copy } = useLanguage();
  const mb = copy.myBookings || {};

  return (
    <PageContainer
      title={mb.pageTitle || 'My Bookings & Darshan Pass'}
      intro={mb.pageIntro || 'View your confirmed darshan bookings and download Digital QR Pass using registered phone & PIN or Family Code.'}
      width="narrow"
    >
      <AuthStatusBanner
        authUser={authUser}
        guestMessage={mb.guestBanner || 'Sign in with Family Code or OTP to load bookings automatically.'}
        signedInMeta={authUser?.familyCode ? `· Code: ${authUser.familyCode}` : null}
        onLoginClick={onLoginClick}
        onNavigate={onNavigate}
        actionSlot={
          authUser?.familyCode ? (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => fetchBookingsWithToken(authUser.familyCode, authUser.token)}
            >
              {mb.refreshBtn || 'Refresh Bookings'}
            </button>
          ) : null
        }
      />

      {error && <div className="error-banner">{error}</div>}
      {actionMessage && <div className="success-banner">{actionMessage}</div>}

      <div className="panel" style={{ marginBottom: '24px' }}>
        <form onSubmit={handleVerifyAndFetch}>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <FormField label="Lead Phone Number" style={{ flex: 1, minWidth: '170px' }}>
              <input
                type="tel"
                maxLength={10}
                value={phone}
                placeholder="e.g. 9876543210"
                onChange={e => {
                  setPhone(sanitizeDigits(e.target.value, 10));
                  setFamilyCodeInput('');
                }}
              />
            </FormField>

            <FormField label="Access PIN (Default: 1234)" style={{ width: '165px' }}>
              <input
                type="text"
                maxLength={VALIDATION_RULES.PIN_MAX_LENGTH}
                value={accessPin}
                placeholder="1234"
                onChange={e => setAccessPin(sanitizeDigits(e.target.value, VALIDATION_RULES.PIN_MAX_LENGTH))}
              />
            </FormField>
          </div>

          <div style={{ textAlign: 'center', margin: '6px 0 12px', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
            — OR enter Family Code directly —
          </div>

          <FormField label="Family Code">
            <input
              type="text"
              maxLength={VALIDATION_RULES.FAMILY_CODE_LENGTH}
              value={familyCodeInput}
              placeholder="e.g. 44TJ2M"
              style={{ textTransform: 'uppercase' }}
              onChange={e => {
                setFamilyCodeInput(e.target.value.toUpperCase());
                setPhone('');
              }}
            />
          </FormField>

          <button type="submit" className="primary" disabled={loading}>
            {loading ? (mb.searching || 'Verifying...') : (mb.findBtn || 'View My Bookings')}
          </button>
        </form>
      </div>

      {familyData && (
        <div>
          <div
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              padding: '14px 18px',
              borderRadius: 'var(--radius)',
              marginBottom: '20px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px'
            }}
          >
            <div>
              <h3 style={{ margin: 0 }}>{familyData.familyName}</h3>
              <p style={{ margin: '3px 0 0', fontSize: '0.88rem', color: 'var(--ink-soft)' }}>
                Mobile: {familyData.leadPhone} · Total Members: {familyData.members.length}
              </p>
            </div>
            <StatusBadge tone="confirmed" label={`Code: ${familyData.familyCode}`} />
          </div>

          <h2>{mb.upcomingHeading || 'Upcoming Bookings'}</h2>
          {upcomingBookings.length === 0 ? (
            <p style={{ color: 'var(--ink-soft)' }}>{mb.noBookings || 'No upcoming confirmed bookings found.'}</p>
          ) : (
            upcomingBookings.map(booking => (
              <BookingCard
                key={booking.bookingId}
                booking={booking}
                isUpcoming
                onViewQr={openQrForBooking}
                onCancel={handleCancelBooking}
              />
            ))
          )}

          <h2>{mb.previousHeading || 'Past / Cancelled Bookings'}</h2>
          {previousBookings.length === 0 ? (
            <p style={{ color: 'var(--ink-soft)' }}>{mb.noBookings || 'No previous or cancelled bookings.'}</p>
          ) : (
            previousBookings.map(booking => (
              <BookingCard
                key={booking.bookingId}
                booking={booking}
                isUpcoming={false}
              />
            ))
          )}
        </div>
      )}

      {qrModalData && <QrModal data={qrModalData} onClose={() => setQrModalData(null)} />}
    </PageContainer>
  );
}
