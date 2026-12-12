import React from 'react';
import { BOOKING_STATUS } from '../../constants/appConfig';
import { formatReadableDate } from '../../utils/formatters';
import { useLanguage } from '../../hooks/useLanguage';
import StatusBadge from '../common/StatusBadge';

export default function BookingCard({ booking, isUpcoming, onViewQr, onCancel }) {
  const { copy } = useLanguage();
  const mb = copy.myBookings || {};

  const isCancelled = booking.status === BOOKING_STATUS.CANCELLED;
  const isCheckedIn = booking.checkStatus === BOOKING_STATUS.CHECKED_IN;

  const badgeTone = isCancelled ? 'cancelled' : 'confirmed';
  const badgeLabel = isCancelled
    ? (mb.statusCancelled || 'Cancelled')
    : isCheckedIn
    ? (mb.statusCheckedIn || 'Checked In')
    : (mb.statusConfirmed || 'Confirmed');

  return (
    <div className={`bookingCard ${isCancelled ? 'cancelled' : 'confirmed'}`}>
      <div className="card-info">
        <p>
          <strong>{mb.visitDateLabel || 'Visit Date'}:</strong> {formatReadableDate(booking.visitDate)} ({booking.visitDate})
        </p>
        <p>
          <strong>{mb.slotLabel || 'Slot'}:</strong> {booking.slotId}
        </p>
        <p>
          <strong>{mb.channelLabel || 'Channel'}:</strong> {booking.channel || 'online'}
        </p>
        <p>
          <strong>{mb.statusLabel || 'Status'}:</strong> <StatusBadge tone={badgeTone} label={badgeLabel} />
        </p>
      </div>

      {isUpcoming && !isCancelled && (
        <div className="card-actions">
          <button type="button" className="qrBtn" onClick={() => onViewQr(booking)}>
            {mb.viewQrBtn || 'View QR Pass'}
          </button>
          <button type="button" className="cancelBtn" onClick={() => onCancel(booking.bookingId)}>
            {mb.cancelBtn || 'Cancel'}
          </button>
        </div>
      )}
    </div>
  );
}
