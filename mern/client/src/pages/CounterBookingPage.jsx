import React, { useState, useEffect, useCallback } from 'react';
import { ROLES, VALIDATION_RULES } from '../constants/appConfig';
import { availabilityService } from '../services/availabilityService';
import { bookingService } from '../services/bookingService';
import { getTodayLocalIso, sanitizeDigits } from '../utils/formatters';
import PageContainer from '../components/layout/PageContainer';
import FormField from '../components/common/FormField';
import QrModal from '../components/booking/QrModal';

export default function CounterBookingPage({ authUser }) {
  const [visitDate, setVisitDate] = useState(getTodayLocalIso);
  const [slots, setSlots] = useState([]);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [memberCount, setMemberCount] = useState(1);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [confirmedPass, setConfirmedPass] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `cnt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );

  const loadSlots = useCallback(async (dateStr) => {
    try {
      const data = await availabilityService.getAvailableSlots(dateStr);
      const list = data.slots || [];
      setSlots(list);
      const firstOpen = list.find(s => !s.isCounterClosed && s.counterRemaining > 0);
      if (firstOpen) setSelectedSlotId(firstOpen.slotId);
      else if (list.length > 0) setSelectedSlotId(list[0].slotId);
    } catch {
      setSlots([]);
    }
  }, []);

  useEffect(() => {
    loadSlots(visitDate);
  }, [visitDate, loadSlots]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setLoading(true);
    try {
      const data = await bookingService.bookAtCounter({
        familyName: familyName.trim(),
        leadPhone: leadPhone.trim() || 'Counter-WalkIn',
        visitDate,
        slotId: selectedSlotId,
        memberCount: parseInt(memberCount, 10),
        idempotencyKey
      });
      setConfirmedPass(data);
      setIdempotencyKey(`cnt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      setFamilyName('');
      setLeadPhone('');
      setMemberCount(1);
      loadSlots(visitDate);
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (!authUser || ![ROLES.STAFF, ROLES.ADMIN].includes(authUser.role)) {
    return (
      <PageContainer title="Walk-in Counter Booking" width="narrow">
        <div className="error-banner">Authorised staff access required. Please sign in as Staff.</div>
      </PageContainer>
    );
  }

  return (
    <PageContainer
      title="Walk-in Counter Booking"
      intro="Issue instant darshan passes from the reserved 35% temple counter quota without affecting online capacity."
      width="narrow"
    >
      {errorMessage && <div className="error-banner">{errorMessage}</div>}

      <form onSubmit={handleSubmit} className="panel">
        <FormField label="Darshan Date">
          <input type="date" required value={visitDate} onChange={e => setVisitDate(e.target.value)} />
        </FormField>

        <FormField label="Select Slot (Counter Quota Remaining)">
          <select value={selectedSlotId} onChange={e => setSelectedSlotId(e.target.value)}>
            {slots.map(slot => (
              <option key={slot.slotId} value={slot.slotId} disabled={slot.counterRemaining <= 0 || slot.isCounterClosed}>
                {slot.label}{slot.isActiveVisit ? ' [Active]' : ''}{slot.isCounterClosed ? ' [Expired]' : ` — (${slot.counterRemaining} Counter Left / ${slot.counterCapacity})`}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label="Family / Lead Name">
          <input
            type="text"
            required
            placeholder="e.g. Mishra Ji"
            value={familyName}
            onChange={e => setFamilyName(e.target.value)}
          />
        </FormField>

        <FormField label="Mobile Number (Optional)">
          <input
            type="tel"
            maxLength={10}
            placeholder="e.g. 9811223344"
            value={leadPhone}
            onChange={e => setLeadPhone(sanitizeDigits(e.target.value, 10))}
          />
        </FormField>

        <FormField label={`Number of Pilgrims (1 - ${VALIDATION_RULES.MAX_MEMBERS})`}>
          <input
            type="number"
            min={1}
            max={VALIDATION_RULES.MAX_MEMBERS}
            required
            value={memberCount}
            onChange={e => setMemberCount(e.target.value)}
          />
        </FormField>

        <button type="submit" className="primary" disabled={loading}>
          {loading ? 'Processing...' : 'Issue Counter Pass'}
        </button>
      </form>

      {confirmedPass && <QrModal data={confirmedPass} onClose={() => setConfirmedPass(null)} />}
    </PageContainer>
  );
}
