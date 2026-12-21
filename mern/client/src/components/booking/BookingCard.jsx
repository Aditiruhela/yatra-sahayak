import React from 'react';
import { BOOKING_STATUS } from '../../constants/appConfig';
import { formatReadableDate } from '../../utils/formatters';
import { useLanguage } from '../../hooks/useLanguage';
import StatusBadge from '../common/StatusBadge';

export default function BookingCard({
  booking,
  membersCount,
  isUpcoming,
  onViewQr,
  onDownloadQr,
  onCancel,
  cancellingId
}) {
  const { copy } = useLanguage();
  const mb = copy.myBookings || {};

  const isCancelled = booking.status === BOOKING_STATUS.CANCELLED;
  const isCheckedIn = booking.checkStatus === BOOKING_STATUS.CHECKED_IN;
  const isCheckedOut = booking.checkStatus === BOOKING_STATUS.CHECKED_OUT;
  const count = booking.membersCount || membersCount || 1;

  const badgeTone = isCancelled ? 'cancelled' : isCheckedOut ? 'green' : 'confirmed';
  const badgeLabel = isCancelled
    ? (mb.statusCancelled || 'Cancelled')
    : isCheckedOut
    ? (mb.statusCompleted || 'Completed')
    : isCheckedIn
    ? (mb.statusCheckedIn || 'Checked In')
    : (mb.statusConfirmed || 'Confirmed');

  const allowQr = Boolean(booking.canViewQr !== false && !isCancelled && onViewQr);
  const allowCancel = Boolean(
    onCancel &&
    (booking.canCancel !== undefined ? booking.canCancel : (isUpcoming && !isCancelled && !isCheckedIn && !isCheckedOut))
  );

  return (
    <div className={`bookingCard ${isCancelled ? 'cancelled' : 'confirmed'}`}>
      <div className="card-info">
        <p>
          <strong>{mb.visitDateLabel || 'Visit Date'}:</strong> {formatReadableDate(booking.visitDate)} ({booking.visitDate})
        </p>
        <p>
          <strong>{mb.slotLabel || 'Time Slot'}:</strong> {booking.slotLabel || booking.slotId}
        </p>
        <p>
          <strong>{mb.visitorsCountLabel || 'Visitors'}:</strong> {count} {mb.personsUnit || 'member(s)'}
          {booking.familyCode ? ` · Code: ${booking.familyCode}` : ''}
        </p>
        <p>
          <strong>{mb.channelLabel || 'Channel'}:</strong> {booking.channel || 'online'} ·{' '}
          <strong>{mb.statusLabel || 'Status'}:</strong> <StatusBadge tone={badgeTone} label={badgeLabel} />
        </p>
      </div>

      {!isCancelled && (allowQr || allowCancel) && (
        <div className="card-actions">
          {allowQr && (
            <button type="button" className="qrBtn" onClick={() => onViewQr(booking)}>
              {mb.viewQrBtn || 'View QR Pass'}
            </button>
          )}
          {allowQr && onDownloadQr && (
            <button type="button" className="btn-secondary" style={{ fontSize: '0.84rem', padding: '7px 12px' }} onClick={() => onDownloadQr(booking)}>
              {mb.downloadQrBtn || 'Download Pass'}
            </button>
          )}
          {allowCancel && (
            <button
              type="button"
              className="cancelBtn"
              disabled={cancellingId === booking.bookingId}
              onClick={() => onCancel(booking)}
            >
              {cancellingId === booking.bookingId ? (mb.cancelling || 'Cancelling...') : (mb.cancelBtn || 'Cancel Booking')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
