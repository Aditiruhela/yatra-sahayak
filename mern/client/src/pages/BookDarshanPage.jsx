import React, { useState, useEffect, useRef, useCallback } from 'react';
import QRCode from 'qrcode';
import { ROUTES, VALIDATION_RULES } from '../constants/appConfig';
import { bookingService } from '../services/bookingService';
import { cloakroomService } from '../services/cloakroomService';
import {
  validateBookingStep1,
  validateBookingStep2,
  validateBookingSubmission
} from '../utils/validation';
import { formatReadableDate, getTodayLocalIso } from '../utils/formatters';
import { downloadDarshanPassPng } from '../utils/qrDownload';
import { useLanguage } from '../hooks/useLanguage';
import PageContainer from '../components/layout/PageContainer';
import BookingStepper from '../components/booking/BookingStepper';
import BookingCalendar from '../components/booking/BookingCalendar';
import SlotPicker from '../components/booking/SlotPicker';
import VisitorForm from '../components/booking/VisitorForm';
import BookingReview from '../components/booking/BookingReview';
import AuthStatusBanner from '../components/common/AuthStatusBanner';
import StatusBadge from '../components/common/StatusBadge';

function createIdempotencyKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function BookDarshanPage({ authUser, onNavigate, onLoginClick, initialDate = '' }) {
  const { copy } = useLanguage();
  const bp = copy.booking || {};
  const isAuthenticated = Boolean(authUser && (authUser.id || authUser.userId || authUser.token));

  const wizardTopRef = useRef(null);
  const qrCanvasRef = useRef(null);
  const submittingRef = useRef(false);

  const [wizardStep, setWizardStep] = useState(1);
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [selectedDayInfo, setSelectedDayInfo] = useState(null);

  const [familyName, setFamilyName] = useState(() => (authUser?.name ? `${authUser.name} Parivar` : ''));
  const [leadPhone, setLeadPhone] = useState(() =>
    authUser?.isPhoneVerified && /^\d{10}$/.test(authUser?.phone || '') ? authUser.phone : ''
  );
  const [accessPin, setAccessPin] = useState('');
  const [memberCount, setMemberCount] = useState(1);
  const [members, setMembers] = useState(() => [{
    name: authUser?.name || '',
    hasPhone: true,
    phoneCount: 1,
    backpackCount: 0,
    otherLuggageCount: 0,
    suitcaseCount: 0
  }]);
  const [storagePolicy, setStoragePolicy] = useState(null);
  const [storageTermsAccepted, setStorageTermsAccepted] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [downloadingPass, setDownloadingPass] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [confirmedBooking, setConfirmedBooking] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState(createIdempotencyKey);

  useEffect(() => {
    cloakroomService.getPublicPolicy()
      .then(res => {
        if (res?.policy) setStoragePolicy(res.policy);
      })
      .catch(() => {});
  }, []);

  // Autofill verified account details cleanly without overwriting user edits
  useEffect(() => {
    if (!authUser) return;
    setFamilyName(prev => (prev ? prev : (authUser.name ? `${authUser.name} Parivar` : '')));
    if (authUser.isPhoneVerified && /^\d{10}$/.test(authUser.phone || '')) {
      setLeadPhone(prev => (prev ? prev : authUser.phone));
    }
    setMembers(prev => {
      if (prev.length === 1 && !prev[0].name && authUser.name) {
        return [{ ...prev[0], name: authUser.name }];
      }
      return prev;
    });
  }, [authUser]);

  useEffect(() => {
    if (initialDate) {
      setSelectedDate(initialDate);
      setSelectedSlot(null);
      setConfirmedBooking(null);
      setWizardStep(1);
    }
  }, [initialDate]);

  useEffect(() => {
    if (confirmedBooking && qrCanvasRef.current) {
      const qrPayload =
        confirmedBooking.qrPayload ||
        JSON.stringify({
          familyCode: confirmedBooking.familyCode,
          bookingId: confirmedBooking.bookingId,
          visitDate: confirmedBooking.visitDate,
          slotId: confirmedBooking.slotCode || confirmedBooking.slotId
        });
      QRCode.toCanvas(qrCanvasRef.current, qrPayload, {
        width: 220,
        margin: 1.5,
        color: { dark: '#0b2b53', light: '#ffffff' }
      }).catch(() => {});
    }
  }, [confirmedBooking]);

  const scrollToActiveSection = useCallback(() => {
    if (wizardTopRef.current && typeof wizardTopRef.current.scrollIntoView === 'function') {
      wizardTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, []);

  const todayStr = getTodayLocalIso();
  const step1Check = validateBookingStep1({ selectedDate, selectedSlot, todayStr });
  const step2Check = validateBookingStep2({
    familyName,
    leadPhone,
    accessPin,
    members,
    isAuthenticated
  });

  const unlockedSteps = [1];
  if (step1Check.valid) unlockedSteps.push(2);
  if (step1Check.valid && step2Check.valid) unlockedSteps.push(3);

  const completedSteps = [];
  if (step1Check.valid) completedSteps.push(1);
  if (step1Check.valid && step2Check.valid) completedSteps.push(2);
  if (confirmedBooking) completedSteps.push(3);

  const handleStepSelect = (targetStep) => {
    if (confirmedBooking && targetStep !== 3) {
      return;
    }
    setErrorMessage('');
    setFieldErrors({});

    if (targetStep === 1) {
      setWizardStep(1);
      scrollToActiveSection();
      return;
    }

    if (targetStep === 2) {
      if (!step1Check.valid) {
        setFieldErrors(step1Check.errors);
        setErrorMessage(
          bp.step1LockMsg ||
            `Complete Step 1 first: ${step1Check.firstError}`
        );
        setWizardStep(1);
        scrollToActiveSection();
        return;
      }
      setWizardStep(2);
      scrollToActiveSection();
      return;
    }

    if (targetStep === 3) {
      if (!step1Check.valid) {
        setFieldErrors(step1Check.errors);
        setErrorMessage(
          bp.step1LockMsg ||
            `Complete Step 1 first: ${step1Check.firstError}`
        );
        setWizardStep(1);
        scrollToActiveSection();
        return;
      }
      if (!step2Check.valid) {
        setFieldErrors(step2Check.errors);
        setErrorMessage(
          bp.step2LockMsg ||
            `Complete Step 2 Visitor Details first: ${step2Check.firstError}`
        );
        setWizardStep(2);
        scrollToActiveSection();
        return;
      }
      setWizardStep(3);
      scrollToActiveSection();
    }
  };

  const handleStep1Continue = () => {
    setErrorMessage('');
    setFieldErrors({});
    const check = validateBookingStep1({ selectedDate, selectedSlot, todayStr });
    if (!check.valid) {
      setFieldErrors(check.errors);
      setErrorMessage(check.firstError);
      return;
    }
    setWizardStep(2);
    scrollToActiveSection();
  };

  const handleStep2Previous = () => {
    setErrorMessage('');
    setFieldErrors({});
    setWizardStep(1);
    scrollToActiveSection();
  };

  const handleStep2Continue = () => {
    setErrorMessage('');
    setFieldErrors({});
    const check = validateBookingStep2({
      familyName,
      leadPhone,
      accessPin,
      members,
      isAuthenticated
    });
    if (!check.valid) {
      setFieldErrors(check.errors);
      setErrorMessage(check.firstError);
      return;
    }
    setWizardStep(3);
    scrollToActiveSection();
  };

  const syncMemberRows = (count) => {
    setMemberCount(count);
    setMembers(prev =>
      Array.from({ length: count }, (_, idx) =>
        prev[idx] || {
          name: '',
          hasPhone: idx === 0,
          phoneCount: idx === 0 ? 1 : 0,
          backpackCount: 0,
          otherLuggageCount: 0,
          suitcaseCount: 0
        }
      )
    );
  };

  const handleMemberCountChange = (e) => {
    const raw = e.target.value;
    if (raw === '') {
      setMemberCount('');
      return;
    }
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) return;
    const clamped = Math.min(VALIDATION_RULES.MAX_MEMBERS, Math.max(1, parsed));
    syncMemberRows(clamped);
  };

  const handleMemberCountBlur = () => {
    const parsed = parseInt(memberCount, 10);
    const clamped = !parsed || parsed < 1 ? 1 : Math.min(VALIDATION_RULES.MAX_MEMBERS, parsed);
    syncMemberRows(clamped);
  };

  const handleMemberChange = (index, field, value) => {
    setMembers(prev =>
      prev.map((m, idx) => {
        if (idx !== index) return m;
        if (field === '__clearItems') {
          return {
            ...m,
            hasPhone: false,
            phoneCount: 0,
            backpackCount: 0,
            otherLuggageCount: 0,
            suitcaseCount: 0
          };
        }
        if (field === 'hasPhone') {
          const checked = Boolean(value);
          return {
            ...m,
            hasPhone: checked,
            phoneCount: checked ? Math.max(1, Number(m.phoneCount || 0)) : 0
          };
        }
        return { ...m, [field]: value };
      })
    );
  };

  const handleAddMember = () => {
    if (members.length >= VALIDATION_RULES.MAX_MEMBERS) return;
    setMembers(prev => {
      const next = [
        ...prev,
        {
          name: '',
          hasPhone: false,
          phoneCount: 0,
          backpackCount: 0,
          otherLuggageCount: 0,
          suitcaseCount: 0
        }
      ];
      setMemberCount(next.length);
      return next;
    });
  };

  const handleRemoveMember = (index) => {
    if (members.length <= 1) return;
    setMembers(prev => {
      const next = prev.filter((_, idx) => idx !== index);
      setMemberCount(next.length);
      return next;
    });
  };

  const handleConfirmBooking = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (submittingRef.current || confirmedBooking) return;

    setErrorMessage('');
    setFieldErrors({});

    const validation = validateBookingSubmission({
      familyName,
      leadPhone,
      accessPin,
      selectedDate,
      selectedSlot,
      members,
      todayStr,
      isAuthenticated
    });

    if (!validation.valid) {
      setFieldErrors(validation.errors);
      setErrorMessage(validation.firstError);
      if (validation.errors.visitDate || validation.errors.slot) {
        setWizardStep(1);
      } else {
        setWizardStep(2);
      }
      scrollToActiveSection();
      return;
    }

    if (!storageTermsAccepted) {
      setErrorMessage('Please acknowledge the cloakroom storage terms & item estimate notice before confirming.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const trimmedPin = accessPin.trim();
      const payload = {
        familyName: familyName.trim(),
        leadPhone: leadPhone.trim(),
        ...(trimmedPin ? { accessPin: trimmedPin } : {}),
        visitDate: selectedDate,
        slotId: selectedSlot.slotId,
        members: members.map(m => ({
          name: m.name.trim(),
          hasPhone: Boolean(m.hasPhone),
          phoneCount: Boolean(m.hasPhone) ? Number(m.phoneCount ?? 1) : 0,
          backpackCount: Number(m.backpackCount || 0),
          otherLuggageCount: Number(m.otherLuggageCount || 0),
          suitcaseCount: Number(m.suitcaseCount || 0)
        })),
        storageTermsAccepted: Boolean(storageTermsAccepted),
        idempotencyKey
      };

      const bookingResult = await bookingService.createBooking(payload);
      setConfirmedBooking({
        ...bookingResult,
        familyName: payload.familyName,
        slotLabel: bookingResult.slotLabel || selectedSlot.label,
        headcount: bookingResult.headcount || payload.members.length
      });

      setIdempotencyKey(createIdempotencyKey());
      scrollToActiveSection();
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleDownloadConfirmedPass = async () => {
    if (!confirmedBooking) return;
    setDownloadingPass(true);
    try {
      await downloadDarshanPassPng({
        qrPayload: confirmedBooking.qrPayload,
        familyCode: confirmedBooking.familyCode,
        bookingId: confirmedBooking.bookingId,
        visitDate: confirmedBooking.visitDate,
        slotLabel: confirmedBooking.slotLabel,
        slotId: confirmedBooking.slotCode,
        headcount: confirmedBooking.headcount
      });
    } finally {
      setDownloadingPass(false);
    }
  };

  const handleStartAnotherBooking = () => {
    setConfirmedBooking(null);
    setSelectedSlot(null);
    setAccessPin('');
    setFieldErrors({});
    setErrorMessage('');
    setIdempotencyKey(createIdempotencyKey());
    setWizardStep(1);
    scrollToActiveSection();
  };

  return (
    <div className="booking-page-wrap">
      <PageContainer
        title={bp.pageTitle || 'Book Your Darshan'}
        intro={bp.pageIntro || 'Select date and slot for Shri Krishna Janmabhoomi darshan, register family members, and receive instant Digital QR Pass.'}
        width="narrow"
      >
        <div ref={wizardTopRef} />

        <BookingStepper
          currentStep={wizardStep}
          completedSteps={completedSteps}
          unlockedSteps={unlockedSteps}
          onStepSelect={handleStepSelect}
        />

        {errorMessage && (
          <div className="error-banner" role="alert">
            {errorMessage}
          </div>
        )}

        <AuthStatusBanner
          authUser={authUser}
          guestMessage={bp.guestBanner || 'Sign in to auto-fill member details and access bookings.'}
          onLoginClick={onLoginClick}
          onNavigate={onNavigate}
        />

        {wizardStep === 1 && !confirmedBooking && (
          <section
            className="panel"
            role="tabpanel"
            aria-labelledby="booking-step-tab-1"
          >
            <h2 style={{ margin: '0 0 14px', fontSize: '1.14rem' }}>
              {bp.stepDateSlot || '1. Date & Slot'}
            </h2>

            <div style={{ marginBottom: '18px' }}>
              <span style={{ display: 'block', fontSize: '0.88rem', fontWeight: 600, color: 'var(--ink-soft)', marginBottom: '8px' }}>
                {bp.visitDateHeading || 'Visit Date (Darshan ki Taarikh)'}
              </span>
              <BookingCalendar
                selectedDate={selectedDate}
                onSelectDate={(date) => {
                  setSelectedDate(date);
                  setSelectedSlot(null);
                  setErrorMessage('');
                  setFieldErrors({});
                }}
                onSelectedDayInfo={setSelectedDayInfo}
              />
            </div>

            <div style={{ marginBottom: '18px' }}>
              <span style={{ display: 'block', fontSize: '0.88rem', fontWeight: 600, color: 'var(--ink-soft)', marginBottom: '8px' }}>
                {bp.timeSlotSection || '2. Visit Time Slot'}
              </span>
              <SlotPicker
                selectedDate={selectedDate}
                selectedSlot={selectedSlot ? selectedSlot.slotId : ''}
                onSelectSlot={(slot) => {
                  setSelectedSlot(slot);
                  setErrorMessage('');
                  setFieldErrors({});
                }}
              />
            </div>

            <div className="wizard-footer">
              <div className="wizard-selection-note">
                {selectedDate && selectedSlot ? (
                  <>
                    <strong>{formatReadableDate(selectedDate)}</strong> · {selectedSlot.label} ({selectedSlot.onlineRemaining}{' '}
                    {bp.slotPicker?.left || 'left'})
                  </>
                ) : (
                  bp.selectStep1Hint || 'Select a valid date and open time slot to continue.'
                )}
              </div>
              <button
                type="button"
                className="primary"
                style={{ width: 'auto', minWidth: '170px' }}
                disabled={!step1Check.valid}
                onClick={handleStep1Continue}
              >
                {bp.continueBtn || 'Continue'} →
              </button>
            </div>
          </section>
        )}

        {wizardStep === 2 && !confirmedBooking && (
          <section
            className="panel"
            role="tabpanel"
            aria-labelledby="booking-step-tab-2"
          >
            <h2 style={{ margin: '0 0 14px', fontSize: '1.14rem' }}>
              {bp.stepVisitors || '2. Visitor Details'}
            </h2>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleStep2Continue();
              }}
            >
              <VisitorForm
                familyName={familyName}
                onFamilyNameChange={setFamilyName}
                leadPhone={leadPhone}
                onLeadPhoneChange={setLeadPhone}
                accessPin={accessPin}
                onAccessPinChange={setAccessPin}
                memberCount={memberCount}
                onMemberCountChange={handleMemberCountChange}
                onExactCount={syncMemberRows}
                onMemberCountBlur={handleMemberCountBlur}
                members={members}
                onMemberChange={handleMemberChange}
                onAddMember={handleAddMember}
                onRemoveMember={handleRemoveMember}
                isAuthenticated={isAuthenticated}
                fieldErrors={fieldErrors}
              />

              <div className="wizard-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleStep2Previous}
                >
                  ← {bp.previousBtn || 'Previous'}
                </button>
                <button
                  type="submit"
                  className="primary"
                  style={{ width: 'auto', minWidth: '190px' }}
                >
                  {bp.continueToReviewBtn || 'Continue to Review'} →
                </button>
              </div>
            </form>
          </section>
        )}

        {wizardStep === 3 && !confirmedBooking && (
          <section
            className="panel"
            role="tabpanel"
            aria-labelledby="booking-step-tab-3"
          >
            <h2 style={{ margin: '0 0 14px', fontSize: '1.14rem' }}>
              {bp.stepReview || '3. Review & Pass'}
            </h2>

            <BookingReview
              selectedDate={selectedDate}
              selectedSlot={selectedSlot}
              dayInfo={selectedDayInfo}
              familyName={familyName}
              leadPhone={leadPhone}
              members={members}
              storagePolicy={storagePolicy}
              storageTermsAccepted={storageTermsAccepted}
              onToggleStorageTerms={setStorageTermsAccepted}
              onEditDateSlot={() => {
                setErrorMessage('');
                setWizardStep(1);
                scrollToActiveSection();
              }}
              onEditVisitors={() => {
                setErrorMessage('');
                setWizardStep(2);
                scrollToActiveSection();
              }}
            />

            <div className="wizard-footer">
              <button
                type="button"
                className="btn-secondary"
                disabled={submitting}
                onClick={() => {
                  setErrorMessage('');
                  setWizardStep(2);
                  scrollToActiveSection();
                }}
              >
                ← {bp.previousBtn || 'Previous'}
              </button>
              <button
                type="button"
                className="primary"
                style={{ width: 'auto', minWidth: '240px' }}
                disabled={submitting}
                onClick={handleConfirmBooking}
              >
                {submitting
                  ? (bp.confirmingCta || 'Confirming Reservation...')
                  : (bp.confirmCta || 'Confirm Booking & Generate QR Pass')}
              </button>
            </div>
          </section>
        )}

        {confirmedBooking && (
          <section className="panel" aria-live="polite" style={{ textAlign: 'center' }}>
            <StatusBadge tone="confirmed" label={bp.bookingConfirmedBadge || 'Booking Confirmed'} />
            <h2 style={{ margin: '12px 0 6px', fontSize: '1.25rem' }}>
              {bp.passReadyHeading || 'Your Digital Darshan QR Pass is Ready'}
            </h2>
            <p style={{ margin: '0 0 16px', fontSize: '0.9rem', color: 'var(--ink-soft)' }}>
              {bp.passReadySub || 'Present this QR code or your Family Code at the temple entry gate 15 minutes before your slot.'}
            </p>

            <div className="modal-qr" style={{ marginBottom: '16px' }}>
              <canvas ref={qrCanvasRef} />
            </div>

            <div
              style={{
                maxWidth: '420px',
                margin: '0 auto 18px',
                textAlign: 'left',
                background: 'var(--surface-muted)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)',
                padding: '14px 16px',
                fontSize: '0.9rem',
                lineHeight: 1.65
              }}
            >
              <div>
                <strong>Family Code:</strong>{' '}
                <span style={{ color: 'var(--marigold)', fontWeight: 700, fontSize: '1.08rem' }}>
                  {confirmedBooking.familyCode}
                </span>
              </div>
              <div>
                <strong>Booking ID:</strong> {confirmedBooking.bookingId}
              </div>
              <div>
                <strong>Visit Date:</strong> {formatReadableDate(confirmedBooking.visitDate)} ({confirmedBooking.visitDate})
              </div>
              <div>
                <strong>Time Slot:</strong> {confirmedBooking.slotLabel}
              </div>
              <div>
                <strong>Total Visitors:</strong> {confirmedBooking.headcount}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="primary"
                style={{ width: 'auto', minWidth: '170px' }}
                disabled={downloadingPass}
                onClick={handleDownloadConfirmedPass}
              >
                {downloadingPass ? (bp.preparingPass || 'Preparing Pass...') : (bp.downloadPassBtn || 'Download Pass')}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onNavigate && onNavigate(ROUTES.MY_BOOKINGS)}
              >
                {bp.viewMyBookingsBtn || 'View My Bookings'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={handleStartAnotherBooking}
              >
                {bp.bookAnotherBtn || 'Book Another Darshan'}
              </button>
            </div>
          </section>
        )}
      </PageContainer>
    </div>
  );
}
