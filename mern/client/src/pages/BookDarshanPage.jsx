import React, { useState } from 'react';
import { VALIDATION_RULES } from '../constants/appConfig';
import { bookingService } from '../services/bookingService';
import { validateBookingSubmission } from '../utils/validation';
import { getTodayLocalIso } from '../utils/formatters';
import { useLanguage } from '../hooks/useLanguage';
import PageContainer from '../components/layout/PageContainer';
import BookingStepper from '../components/booking/BookingStepper';
import BookingCalendar from '../components/booking/BookingCalendar';
import SlotPicker from '../components/booking/SlotPicker';
import VisitorForm from '../components/booking/VisitorForm';
import BookingReview from '../components/booking/BookingReview';
import QrModal from '../components/booking/QrModal';
import AuthStatusBanner from '../components/common/AuthStatusBanner';

function createIdempotencyKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function BookDarshanPage({ authUser, onNavigate, onLoginClick, initialDate = '' }) {
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [familyName, setFamilyName] = useState(() => (authUser?.name ? `${authUser.name} Parivar` : ''));
  const [leadPhone, setLeadPhone] = useState(() => authUser?.phone || '');
  const [accessPin, setAccessPin] = useState(VALIDATION_RULES.DEFAULT_ACCESS_PIN);
  const [memberCount, setMemberCount] = useState(1);
  const [members, setMembers] = useState(() => [{ name: authUser?.name || '', hasPhone: true }]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [confirmedBooking, setConfirmedBooking] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState(createIdempotencyKey);

  React.useEffect(() => {
    if (initialDate) {
      setSelectedDate(initialDate);
      setSelectedSlot(null);
    }
  }, [initialDate]);

  const syncMemberRows = (count) => {
    setMemberCount(count);
    setMembers(prev =>
      Array.from({ length: count }, (_, idx) => prev[idx] || { name: '', hasPhone: idx === 0 })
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
    setMembers(prev => prev.map((m, idx) => (idx === index ? { ...m, [field]: value } : m)));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setFieldErrors({});

    const validation = validateBookingSubmission({
      familyName,
      leadPhone,
      accessPin,
      selectedDate,
      selectedSlot,
      members,
      todayStr: getTodayLocalIso()
    });

    if (!validation.valid) {
      setFieldErrors(validation.errors);
      setErrorMessage(validation.firstError);
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        familyName: familyName.trim(),
        leadPhone: leadPhone.trim(),
        accessPin: (accessPin || VALIDATION_RULES.DEFAULT_ACCESS_PIN).trim(),
        visitDate: selectedDate,
        slotId: selectedSlot.slotId,
        members: members.map(m => ({ name: m.name.trim(), hasPhone: Boolean(m.hasPhone) })),
        idempotencyKey
      };

      const bookingResult = await bookingService.createBooking(payload);
      setConfirmedBooking({
        ...bookingResult,
        accessPin: bookingResult.accessPin || payload.accessPin
      });

      // Issue a fresh idempotency key only after confirmed booking completion
      setIdempotencyKey(createIdempotencyKey());
      setFamilyName('');
      setLeadPhone('');
      setSelectedSlot(null);
      setMembers([{ name: '', hasPhone: true }]);
      setMemberCount(1);
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const { copy } = useLanguage();
  const bp = copy.booking || {};

  const currentStep = selectedDate && selectedSlot ? (familyName && leadPhone ? 3 : 2) : 1;

  return (
    <div className="booking-page-wrap">
      <PageContainer
        title={bp.pageTitle || 'Book Your Darshan'}
        intro={bp.pageIntro || 'Select date and slot for Shri Krishna Janmabhoomi darshan, register family members, and receive instant Digital QR Pass.'}
        width="narrow"
      >
      <BookingStepper currentStep={currentStep} />

      {errorMessage && <div className="error-banner">{errorMessage}</div>}

      <AuthStatusBanner
        authUser={authUser}
        guestMessage={bp.guestBanner || 'Sign in to auto-fill member details and access bookings.'}
        onLoginClick={onLoginClick}
        onNavigate={onNavigate}
      />

      <form onSubmit={handleSubmit} className="panel">
        <div style={{ marginBottom: '18px' }}>
          <span style={{ display: 'block', fontSize: '0.88rem', fontWeight: 600, color: 'var(--ink-soft)', marginBottom: '8px' }}>
            1. Visit Date (Darshan ki Taarikh)
          </span>
          <BookingCalendar
            selectedDate={selectedDate}
            onSelectDate={(date) => {
              setSelectedDate(date);
              setSelectedSlot(null);
            }}
          />
        </div>

        <div style={{ marginBottom: '18px' }}>
          <span style={{ display: 'block', fontSize: '0.88rem', fontWeight: 600, color: 'var(--ink-soft)', marginBottom: '8px' }}>
            {bp.timeSlotSection || '2. Visit Time Slot'}
          </span>
          <SlotPicker
            selectedDate={selectedDate}
            selectedSlot={selectedSlot ? selectedSlot.slotId : ''}
            onSelectSlot={setSelectedSlot}
          />
        </div>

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
          fieldErrors={fieldErrors}
        />

        <BookingReview
          selectedDate={selectedDate}
          selectedSlot={selectedSlot}
          familyName={familyName}
          leadPhone={leadPhone}
          members={members}
        />

        <button type="submit" className="primary" disabled={submitting}>
          {submitting ? (bp.confirmingCta || 'Confirming Reservation...') : (bp.confirmCta || 'Confirm Booking & Generate QR Pass')}
        </button>
      </form>

      {confirmedBooking && (
        <QrModal data={confirmedBooking} onClose={() => setConfirmedBooking(null)} />
      )}
    </PageContainer>
    </div>
  );
}
