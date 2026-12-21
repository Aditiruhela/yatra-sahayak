import React, { useState, useEffect, useCallback } from 'react';
import { ROUTES, VALIDATION_RULES } from '../constants/appConfig';
import { authService } from '../services/authService';
import { bookingService } from '../services/bookingService';
import { cloakroomService } from '../services/cloakroomService';
import { validateAccessPin, validateFamilyCode, validatePhone } from '../utils/validation';
import { getTodayLocalIso, sanitizeDigits } from '../utils/formatters';
import { downloadDarshanPassPng } from '../utils/qrDownload';
import { useLanguage } from '../hooks/useLanguage';
import PageContainer from '../components/layout/PageContainer';
import FormField from '../components/common/FormField';
import StatusBadge from '../components/common/StatusBadge';
import BookingCard from '../components/booking/BookingCard';
import QrModal from '../components/booking/QrModal';
import CloakroomReceiptModal from '../components/cloakroom/CloakroomReceiptModal';
import AuthStatusBanner from '../components/common/AuthStatusBanner';
import Loader from '../components/common/Loader';

export default function MyBookingsPage({ authUser, onNavigate, onLoginClick }) {
  const { copy } = useLanguage();
  const mb = copy.myBookings || {};
  const isAuthenticated = Boolean(authUser && authUser.token);

  // Authenticated account bookings & cloakroom deposits state
  const [accountBookings, setAccountBookings] = useState(null);
  const [myDeposits, setMyDeposits] = useState([]);
  const [accountLoading, setAccountLoading] = useState(false);

  // Legacy / PIN booking recovery ("Find an existing booking")
  const [showLegacySearch, setShowLegacySearch] = useState(!isAuthenticated);
  const [phone, setPhone] = useState('');
  const [accessPin, setAccessPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [familyCodeInput, setFamilyCodeInput] = useState('');
  const [requiresAdditionalProof, setRequiresAdditionalProof] = useState(false);
  const [proofPhone, setProofPhone] = useState('');
  const [proofFamilyCode, setProofFamilyCode] = useState('');
  const [proofBookingId, setProofBookingId] = useState('');
  const [proofVisitDate, setProofVisitDate] = useState('');
  const [proofVisitorName, setProofVisitorName] = useState('');

  // Verified scoped legacy booking state (uses explicit bookingAccessToken)
  const [retrievedRecords, setRetrievedRecords] = useState([]);
  const [searchingLegacy, setSearchingLegacy] = useState(false);
  const [linkingCode, setLinkingCode] = useState(null);

  const [cancellingId, setCancellingId] = useState(null);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [qrModalData, setQrModalData] = useState(null);
  const [cloakroomReceipt, setCloakroomReceipt] = useState(null);

  const todayStr = getTodayLocalIso();
  const authAccountKey = authUser?.token
    ? (authUser.id || authUser.visitorId || authUser.email || authUser.phone || authUser.username || 'authenticated')
    : null;

  const loadAccountBookings = useCallback(async () => {
    if (!authAccountKey) return;
    setAccountLoading(true);
    setError('');
    try {
      const [data, depRes] = await Promise.all([
        bookingService.getAccountBookings(),
        cloakroomService.getMyDeposits().catch(() => ({ deposits: [] }))
      ]);
      setAccountBookings(data);
      setMyDeposits(depRes?.deposits || []);
    } catch (err) {
      setAccountBookings(null);
      if (err.status === 401) {
        setError(mb.sessionExpired || 'Your login session has expired. Please sign in again or verify a booking with PIN below.');
      } else {
        setError(err.message || 'Unable to load bookings right now.');
      }
    } finally {
      setAccountLoading(false);
    }
  }, [authAccountKey, mb.sessionExpired]);

  useEffect(() => {
    if (authAccountKey) {
      setShowLegacySearch(false);
      loadAccountBookings();
    } else {
      setAccountBookings(null);
      setMyDeposits([]);
      setShowLegacySearch(true);
    }
  }, [authAccountKey, loadAccountBookings]);

  const handleVerifyAndFetch = async (e) => {
    e.preventDefault();
    setError('');
    setActionMessage('');

    const pinCheck = validateAccessPin(accessPin, { required: true, disallowWeak: false });
    if (!pinCheck.valid) {
      setError(pinCheck.error);
      return;
    }

    const cleanCode = familyCodeInput.trim().toUpperCase();
    const cleanPhone = phone.trim();

    if (!cleanCode && !cleanPhone) {
      setError('Enter either your registered 10-digit Mobile Number or 6-character Family Code.');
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

    setSearchingLegacy(true);
    try {
      const payload = cleanCode
        ? { familyCode: cleanCode, accessPin: accessPin.trim() }
        : { phone: cleanPhone, accessPin: accessPin.trim() };

      if (requiresAdditionalProof) {
        const effectiveCode = (proofFamilyCode || cleanCode || '').trim().toUpperCase();
        const effectivePhone = (proofPhone || cleanPhone || '').trim();
        const effectiveBookingId = proofBookingId.trim();
        const effectiveVisitDate = proofVisitDate.trim();
        const effectiveVisitorName = proofVisitorName.trim();
        if (!effectiveCode || !effectivePhone || !effectiveBookingId || !effectiveVisitDate || !effectiveVisitorName) {
          setError('Please complete all five reservation receipt verification fields (Family Code, Mobile Number, Booking ID, Visit Date, and Lead Visitor Name).');
          setSearchingLegacy(false);
          return;
        }
        payload.recoveryProof = {
          familyCode: effectiveCode,
          phone: effectivePhone,
          bookingId: effectiveBookingId,
          visitDate: effectiveVisitDate,
          visitorName: effectiveVisitorName
        };
      }

      const verified = await authService.verifyVisitor(payload);
      const matches = Array.isArray(verified.matchedFamilies) && verified.matchedFamilies.length > 0
        ? verified.matchedFamilies
        : [{
            familyCode: verified.family.familyCode,
            familyName: verified.family.familyName,
            leadPhone: verified.family.leadPhone,
            membersCount: verified.family.membersCount,
            members: verified.family.members || [],
            bookings: verified.family.bookings || [],
            bookingAccessToken: verified.bookingAccessToken || verified.token,
            isLinkedToAccount: verified.family.isLinkedToAccount
          }];

      const loaded = await Promise.all(
        matches.map(async m => {
          const scopedToken = m.bookingAccessToken || verified.bookingAccessToken || verified.token;
          const [details, depRes] = await Promise.all([
            bookingService.getBooking(m.familyCode, scopedToken),
            cloakroomService.getMyDeposits(scopedToken).catch(() => ({ deposits: [] }))
          ]);
          return {
            ...details,
            scopedToken,
            cloakroomDeposits: depRes?.deposits || []
          };
        })
      );

      setRetrievedRecords(loaded);
      setAccessPin('');
      setRequiresAdditionalProof(false);
      setProofPhone('');
      setProofFamilyCode('');
      setProofBookingId('');
      setProofVisitDate('');
      setProofVisitorName('');
    } catch (err) {
      if (err?.data?.requiresAdditionalVerification || err?.data?.code === 'LEGACY_DEFAULT_PIN_REQUIRES_VERIFICATION') {
        setRequiresAdditionalProof(true);
        if (!proofPhone && cleanPhone) setProofPhone(cleanPhone);
        if (!proofFamilyCode && cleanCode) setProofFamilyCode(cleanCode);
      }
      setError(err.message || 'No matching booking could be verified with those details.');
      setRetrievedRecords([]);
    } finally {
      setSearchingLegacy(false);
    }
  };

  const handleLinkLegacyBooking = async (record) => {
    setError('');
    setActionMessage('');
    setLinkingCode(record.familyCode);
    try {
      await bookingService.linkLegacyBooking({
        familyCode: record.familyCode,
        bookingAccessToken: record.scopedToken
      });
      setActionMessage(`Booking ${record.familyCode} is now linked to your account.`);
      await loadAccountBookings();
      setRetrievedRecords(prev =>
        prev.map(r => (r.familyCode === record.familyCode ? { ...r, isLinkedToAccount: true, canLinkToAccount: false } : r))
      );
    } catch (err) {
      setError(err.message || 'Unable to link this booking to your account.');
    } finally {
      setLinkingCode(null);
    }
  };

  const handleCancelBooking = async (booking, explicitScopedToken = null) => {
    if (!window.confirm(mb.cancelConfirmPrompt || 'Are you sure you want to cancel this darshan booking?')) {
      return;
    }
    setError('');
    setActionMessage('');
    setCancellingId(booking.bookingId);

    const famCode = booking.familyCode;
    try {
      const result = await bookingService.cancelBooking(famCode, booking.bookingId, explicitScopedToken || undefined);
      setActionMessage(
        `${mb.cancelSuccessPrefix || 'Booking cancelled.'} ${result.releasedSeats} ${mb.seatsReturnedText || 'seat(s) returned to online quota.'}`
      );

      if (isAuthenticated && !explicitScopedToken) {
        await loadAccountBookings();
      }
      if (explicitScopedToken) {
        const refreshed = await bookingService.getBooking(famCode, explicitScopedToken);
        setRetrievedRecords(prev =>
          prev.map(rec => (rec.familyCode === famCode ? { ...refreshed, scopedToken: explicitScopedToken } : rec))
        );
        if (isAuthenticated) {
          await loadAccountBookings();
        }
      }
    } catch (err) {
      setError(err.message || 'Unable to cancel booking.');
    } finally {
      setCancellingId(null);
    }
  };

  const resolveBookingWithQr = async (booking, fallbackFamily) => {
    let qrPayload = booking.qrPayload;
    if (!qrPayload && booking.bookingId) {
      const res = await bookingService.getSignedQr(booking.bookingId, fallbackFamily?.scopedToken).catch(() => null);
      qrPayload = res?.qrPayload || null;
    }
    return {
      familyCode: booking.familyCode || fallbackFamily?.familyCode,
      bookingId: booking.bookingId,
      visitDate: booking.visitDate,
      slotId: booking.slotId,
      slotLabel: booking.slotLabel || booking.slotId,
      headcount: booking.membersCount || fallbackFamily?.members?.length || 1,
      qrPayload
    };
  };

  const handleViewQr = async (booking, fallbackFamily = null) => {
    try {
      const modalData = await resolveBookingWithQr(booking, fallbackFamily);
      setQrModalData(modalData);
    } catch (err) {
      setError(err.message || 'Unable to load Digital QR Pass.');
    }
  };

  const handleDownloadQr = async (booking, fallbackFamily = null) => {
    try {
      const modalData = await resolveBookingWithQr(booking, fallbackFamily);
      await downloadDarshanPassPng(modalData);
    } catch (err) {
      setError(err.message || 'Unable to download Digital QR Pass.');
    }
  };

  const upcomingAccount = accountBookings?.upcoming || [];
  const completedAccount = accountBookings?.completed || [];
  const cancelledAccount = accountBookings?.cancelled || [];
  const hasAnyAccountBooking = (accountBookings?.totalBookings || 0) > 0;

  return (
    <PageContainer
      title={mb.pageTitle || 'My Bookings & Darshan Pass'}
      intro={mb.pageIntro || 'View bookings linked to your account or securely verify an existing booking using Phone / Family Code and personal Access PIN.'}
      width="narrow"
    >
      <AuthStatusBanner
        authUser={authUser}
        guestMessage={mb.guestBanner || 'Sign in with Email OTP, Mobile OTP, or Family Code to load your bookings automatically.'}
        signedInMeta={authUser?.familyCode ? `· Code: ${authUser.familyCode}` : null}
        onLoginClick={onLoginClick}
        onNavigate={onNavigate}
        actionSlot={
          isAuthenticated ? (
            <button
              type="button"
              className="btn-secondary"
              disabled={accountLoading}
              onClick={loadAccountBookings}
            >
              {accountLoading ? (mb.refreshingBtn || 'Refreshing...') : (mb.refreshBtn || 'Refresh Bookings')}
            </button>
          ) : null
        }
      />

      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}
      {actionMessage && (
        <div className="success-banner" role="status">
          {actionMessage}
        </div>
      )}

      {/* ── SECTION A: AUTHENTICATED USER BOOKINGS ────────────────────────── */}
      {isAuthenticated && (
        <section style={{ marginBottom: '26px' }}>
          {accountLoading && !accountBookings ? (
            <div className="panel">
              <Loader message={mb.loadingAccount || 'Loading your darshan bookings...'} />
            </div>
          ) : !hasAnyAccountBooking ? (
            <div className="panel" style={{ textAlign: 'center', padding: '28px 20px' }}>
              <h2 style={{ margin: '0 0 8px', fontSize: '1.12rem' }}>
                {mb.emptyTitle || 'No Bookings on Your Account Yet'}
              </h2>
              <p style={{ margin: '0 0 16px', color: 'var(--ink-soft)', fontSize: '0.9rem' }}>
                {mb.emptyDesc || 'Book a new darshan slot now or use "Find an existing booking" below to retrieve an older reservation.'}
              </p>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="primary"
                  style={{ width: 'auto', minWidth: '170px' }}
                  onClick={() => onNavigate && onNavigate(ROUTES.BOOK)}
                >
                  {mb.bookNowCta || 'Book Darshan Now'}
                </button>
                {!showLegacySearch && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setShowLegacySearch(true)}
                  >
                    {mb.findExistingToggle || 'Find an existing booking'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div>
              <h2>
                {mb.upcomingHeading || 'Upcoming Bookings'} ({upcomingAccount.length})
              </h2>
              {upcomingAccount.length === 0 ? (
                <p style={{ color: 'var(--ink-soft)', marginBottom: '18px' }}>
                  {mb.noUpcoming || 'No upcoming confirmed bookings.'}
                </p>
              ) : (
                upcomingAccount.map(booking => (
                  <BookingCard
                    key={`${booking.familyCode}-${booking.bookingId}`}
                    booking={booking}
                    isUpcoming
                    cancellingId={cancellingId}
                    onViewQr={bk => handleViewQr(bk)}
                    onDownloadQr={bk => handleDownloadQr(bk)}
                    onCancel={bk => handleCancelBooking(bk)}
                  />
                ))
              )}

              {completedAccount.length > 0 && (
                <>
                  <h2 style={{ marginTop: '22px' }}>
                    {mb.completedHeading || 'Completed Visits'} ({completedAccount.length})
                  </h2>
                  {completedAccount.map(booking => (
                    <BookingCard
                      key={`${booking.familyCode}-${booking.bookingId}`}
                      booking={booking}
                      isUpcoming={false}
                      onViewQr={bk => handleViewQr(bk)}
                      onDownloadQr={bk => handleDownloadQr(bk)}
                    />
                  ))}
                </>
              )}

              {cancelledAccount.length > 0 && (
                <>
                  <h2 style={{ marginTop: '22px' }}>
                    {mb.cancelledHeading || 'Cancelled Bookings'} ({cancelledAccount.length})
                  </h2>
                  {cancelledAccount.map(booking => (
                    <BookingCard
                      key={`${booking.familyCode}-${booking.bookingId}`}
                      booking={booking}
                      isUpcoming={false}
                    />
                  ))}
                </>
              )}
            </div>
          )}
        </section>
      )}

      {/* ── SECTION B: SEPARATE SECURE LEGACY / PIN LOOKUP ────────────────── */}
      <section className="panel" style={{ marginBottom: '24px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap',
            marginBottom: showLegacySearch ? '14px' : 0
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>
              {mb.findExistingTitle || 'Find an existing booking'}
            </h2>
            <p style={{ margin: '3px 0 0', fontSize: '0.84rem', color: 'var(--ink-soft)' }}>
              {mb.findExistingSub || 'Retrieve a booking created earlier using your mobile number or Family Code and personal Access PIN.'}
            </p>
          </div>
          {isAuthenticated && (
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '0.82rem', padding: '6px 12px' }}
              onClick={() => setShowLegacySearch(prev => !prev)}
            >
              {showLegacySearch ? (mb.hideSearchBtn || 'Hide Lookup') : (mb.openSearchBtn || 'Find Existing Booking')}
            </button>
          )}
        </div>

        {showLegacySearch && (
          <form onSubmit={handleVerifyAndFetch}>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              <FormField label={mb.phoneLabel || 'Registered Mobile Number'} style={{ flex: 1, minWidth: '175px' }}>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={phone}
                  placeholder="e.g. 9876543210"
                  onChange={e => {
                    setPhone(sanitizeDigits(e.target.value, 10));
                    setFamilyCodeInput('');
                  }}
                />
              </FormField>

              <FormField label={mb.pinLabel || 'Access PIN (4-6 digits)'} style={{ flex: '0 1 220px', minWidth: '175px' }}>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <input
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={VALIDATION_RULES.PIN_MAX_LENGTH}
                    value={accessPin}
                    placeholder={mb.pinPlaceholder || 'Enter your Access PIN'}
                    onChange={e => setAccessPin(sanitizeDigits(e.target.value, VALIDATION_RULES.PIN_MAX_LENGTH))}
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ marginTop: '6px', padding: '10px 10px', fontSize: '0.78rem' }}
                    onClick={() => setShowPin(prev => !prev)}
                  >
                    {showPin ? 'Hide' : 'Show'}
                  </button>
                </div>
              </FormField>
            </div>

            <div style={{ textAlign: 'center', margin: '6px 0 12px', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              {mb.orFamilyCodeDivider || '— OR enter Family Code directly with PIN —'}
            </div>

            <FormField label={mb.familyCodeLabel || 'Family Code (6 Characters)'}>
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

            {requiresAdditionalProof && (
              <div
                data-testid="legacy-proof-panel"
                style={{
                  background: '#fdf7e7',
                  border: '1px solid #d4af37',
                  borderRadius: 'var(--radius)',
                  padding: '14px',
                  marginBottom: '14px'
                }}
              >
                <p style={{ margin: '0 0 10px', fontWeight: 600, fontSize: '0.9rem', color: 'var(--ink)' }}>
                  Additional Ownership Verification Required
                </p>
                <p style={{ margin: '0 0 12px', fontSize: '0.83rem', color: 'var(--ink-soft)' }}>
                  To protect bookings created with older default PINs, enter your exact reservation receipt details below (or sign in using Mobile OTP on the Login page).
                </p>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <FormField label="Confirm Family Code" style={{ flex: '1 1 160px' }}>
                    <input
                      type="text"
                      maxLength={VALIDATION_RULES.FAMILY_CODE_LENGTH}
                      value={proofFamilyCode}
                      placeholder="e.g. 44TJ2M"
                      style={{ textTransform: 'uppercase' }}
                      onChange={e => setProofFamilyCode(e.target.value.toUpperCase())}
                    />
                  </FormField>
                  <FormField label="Confirm Mobile Number" style={{ flex: '1 1 160px' }}>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={proofPhone}
                      placeholder="10-digit mobile"
                      onChange={e => setProofPhone(sanitizeDigits(e.target.value, 10))}
                    />
                  </FormField>
                </div>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <FormField label="Booking ID" style={{ flex: '1 1 160px' }}>
                    <input
                      type="text"
                      value={proofBookingId}
                      placeholder="e.g. BK-..."
                      onChange={e => setProofBookingId(e.target.value)}
                    />
                  </FormField>
                  <FormField label="Visit Date (YYYY-MM-DD)" style={{ flex: '1 1 160px' }}>
                    <input
                      type="date"
                      value={proofVisitDate}
                      onChange={e => setProofVisitDate(e.target.value)}
                    />
                  </FormField>
                </div>
                <FormField label="Lead Visitor Full Name">
                  <input
                    type="text"
                    value={proofVisitorName}
                    placeholder="Exact visitor name on booking"
                    onChange={e => setProofVisitorName(e.target.value)}
                  />
                </FormField>
              </div>
            )}

            <button type="submit" className="primary" disabled={searchingLegacy}>
              {searchingLegacy ? (mb.searching || 'Verifying booking...') : (mb.findBtn || 'Verify & View Booking')}
            </button>
          </form>
        )}
      </section>

      {/* ── VERIFIED LEGACY RETRIEVAL RESULTS ────────────────────────────── */}
      {retrievedRecords.map(rec => {
        const famBookings = rec.bookings || [];
        return (
          <section key={rec.familyCode} style={{ marginBottom: '26px' }}>
            <div
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                padding: '14px 18px',
                borderRadius: 'var(--radius)',
                marginBottom: '14px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '10px'
              }}
            >
              <div>
                <h3 style={{ margin: 0 }}>{rec.familyName}</h3>
                <p style={{ margin: '3px 0 0', fontSize: '0.88rem', color: 'var(--ink-soft)' }}>
                  Mobile: {rec.leadPhone} · Visitors: {rec.membersCount || rec.members?.length || 1}
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <StatusBadge tone="confirmed" label={`Code: ${rec.familyCode}`} />
                {isAuthenticated && !rec.isLinkedToAccount && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ fontSize: '0.8rem', padding: '6px 12px' }}
                    disabled={linkingCode === rec.familyCode}
                    onClick={() => handleLinkLegacyBooking(rec)}
                  >
                    {linkingCode === rec.familyCode ? 'Linking...' : (mb.linkBookingBtn || 'Save to My Account')}
                  </button>
                )}
              </div>
            </div>

            {famBookings.length === 0 ? (
              <p style={{ color: 'var(--ink-soft)' }}>{mb.noBookings || 'No bookings found under this Family Code.'}</p>
            ) : (
              famBookings.map(booking => {
                const isUpcoming = booking.visitDate >= todayStr && booking.status !== 'cancelled';
                return (
                  <BookingCard
                    key={booking.bookingId}
                    booking={booking}
                    membersCount={rec.membersCount || rec.members?.length || 1}
                    isUpcoming={isUpcoming}
                    cancellingId={cancellingId}
                    onViewQr={bk => handleViewQr(bk, rec)}
                    onDownloadQr={bk => handleDownloadQr(bk, rec)}
                    onCancel={bk => handleCancelBooking(bk, rec.scopedToken)}
                  />
                );
              })
            )}

            {Array.isArray(rec.cloakroomDeposits) && rec.cloakroomDeposits.length > 0 && (
              <div style={{ marginTop: '12px' }}>
                <h4 style={{ margin: '0 0 8px', color: 'var(--navy-900)' }}>Cloakroom Storage Receipts</h4>
                {rec.cloakroomDeposits.map(dep => (
                  <div key={dep.depositId} className="bookingCard">
                    <div>
                      <strong>{dep.depositId}</strong> · Lockers: {(dep.assignedLockers || []).map(l => l.lockerNumber).join(', ')}
                      <div style={{ fontSize: '0.82rem', color: 'var(--ink-soft)' }}>
                        Pending Items: {dep.billing?.totalPendingQty ?? 0}/{dep.billing?.totalDepositedQty ?? 0} ·{' '}
                        Balance Due (Demo): INR {((dep.billing?.finalPayablePaise || 0) / 100).toFixed(2)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        const r = await cloakroomService.getDepositReceipt(dep.depositId, rec.scopedToken);
                        setCloakroomReceipt(r.receipt);
                      }}
                    >
                      View Cloakroom Receipt
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}

      {isAuthenticated && myDeposits.length > 0 && (
        <section className="panel" style={{ marginBottom: '24px' }}>
          <h2 style={{ margin: '0 0 10px', fontSize: '1.12rem' }}>My Cloakroom Deposits & Overstay Status</h2>
          {myDeposits.map(dep => (
            <div key={dep.depositId} className="bookingCard">
              <div>
                <strong>{dep.depositId}</strong> · {dep.familyCode} · Lockers: {(dep.assignedLockers || []).map(l => l.lockerNumber).join(', ')}
                <div style={{ fontSize: '0.82rem', color: 'var(--ink-soft)' }}>
                  Status: {dep.status.toUpperCase()} · Pending: {dep.billing?.totalPendingQty ?? 0}/{dep.billing?.totalDepositedQty ?? 0} ·{' '}
                  Due (Demo): INR {((dep.billing?.finalPayablePaise || 0) / 100).toFixed(2)}
                </div>
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={async () => {
                  const r = await cloakroomService.getDepositReceipt(dep.depositId);
                  setCloakroomReceipt(r.receipt);
                }}
              >
                View Receipt
              </button>
            </div>
          ))}
        </section>
      )}

      {qrModalData && <QrModal data={qrModalData} onClose={() => setQrModalData(null)} />}
      {cloakroomReceipt && <CloakroomReceiptModal receipt={cloakroomReceipt} onClose={() => setCloakroomReceipt(null)} />}
    </PageContainer>
  );
}
