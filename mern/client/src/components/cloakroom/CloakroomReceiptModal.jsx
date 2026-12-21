import React, { useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import Modal from '../common/Modal';
import StatusBadge from '../common/StatusBadge';

function formatInr(paise) {
  return `INR ${(Number(paise || 0) / 100).toFixed(2)}`;
}

function formatIst(iso) {
  if (!iso) return '—';
  try {
    return `${new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`;
  } catch {
    return String(iso);
  }
}

export default function CloakroomReceiptModal({ receipt, onClose }) {
  const qrRef = useRef(null);

  useEffect(() => {
    if (qrRef.current && receipt?.collectionQrOnce) {
      QRCode.toCanvas(qrRef.current, receipt.collectionQrOnce, {
        width: 190,
        margin: 1.5,
        color: { dark: '#0b2b53', light: '#ffffff' }
      }).catch(() => {});
    }
  }, [receipt]);

  if (!receipt) return null;

  return (
    <Modal isOpen={Boolean(receipt)} onClose={onClose} title="Cloakroom Deposit & Settlement Receipt">
      <div className="printable-receipt">
        <div className="demo-payment-banner">
          {receipt.isDemoSimulatedNotice || 'DEMO / SIMULATED PAYMENT MODE — NO REAL GATEWAY OR MONEY'}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
          <div>
            <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>Deposit Reference</div>
            <strong style={{ fontSize: '1.15rem', color: 'var(--navy-900)' }}>{receipt.depositId}</strong>
          </div>
          <StatusBadge
            tone={receipt.status === 'returned' ? 'green' : receipt.finalPayablePaise > 0 ? 'red' : 'confirmed'}
            label={String(receipt.status || 'active').toUpperCase()}
          />
        </div>

        {receipt.collectionQrOnce && (
          <div style={{ textAlign: 'center', background: '#fff8e1', border: '1px solid #d4af37', borderRadius: '8px', padding: '12px', marginBottom: '12px' }}>
            <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--navy-900)', marginBottom: '6px' }}>
              Dedicated Collection QR & PIN (Keep Separate From Deposited Phone!)
            </div>
            <canvas ref={qrRef} style={{ maxWidth: '100%' }} />
            {receipt.collectionPinOnce && (
              <div style={{ marginTop: '8px', fontSize: '1rem' }}>
                One-Time Collection PIN:{' '}
                <strong style={{ letterSpacing: '3px', fontSize: '1.25rem', color: 'var(--navy-900)' }}>
                  {receipt.collectionPinOnce}
                </strong>
              </div>
            )}
            <div style={{ fontSize: '0.76rem', color: 'var(--ink-soft)', marginTop: '4px' }}>
              {receipt.securityNotice || 'Shown once for printing/handover. A Booking QR alone will NOT release items.'}
            </div>
          </div>
        )}

        <div className="receipt-grid">
          <div><strong>Booking Ref:</strong> {receipt.familyCode} · {receipt.bookingId}</div>
          <div><strong>Slot / Date:</strong> {receipt.visitDate} ({receipt.slotLabel || receipt.slotId})</div>
          <div><strong>Lockers Assigned:</strong> {(receipt.assignedLockers || []).map(l => l.lockerNumber).join(', ') || '—'}</div>
          <div><strong>Original Deadline:</strong> {formatIst(receipt.originalDeadlineUtc)}</div>
          <div><strong>Extended Deadline:</strong> {formatIst(receipt.effectiveDeadlineUtc)}</div>
          <div><strong>Free Grace Period:</strong> {receipt.gracePeriodMinutes ?? 15} mins (until {formatIst(receipt.graceEndUtc)})</div>
          <div><strong>Queue Cutoff / Eval:</strong> {formatIst(receipt.effectiveCollectionTimeUtc)}</div>
          <div><strong>Chargeable Overdue:</strong> {receipt.chargeableDelayMinutes || 0} mins ({receipt.chargeableIntervals || 0} interval(s))</div>
        </div>

        <table className="receipt-table" aria-label="Itemized Overstay Breakdown">
          <thead>
            <tr>
              <th>Category</th>
              <th>Dep</th>
              <th>Ret</th>
              <th>Pending</th>
              <th>Rate/Int</th>
              <th>Gross</th>
            </tr>
          </thead>
          <tbody>
            {(receipt.itemBreakdown || []).map((row) => (
              <tr key={row.itemId || row.category}>
                <td>{row.label || row.category}</td>
                <td>{row.depositedQty}</td>
                <td>{row.returnedQty}</td>
                <td>{row.pendingQty}</td>
                <td>{formatInr(row.ratePaisePerInterval)}</td>
                <td>{formatInr(row.grossPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="receipt-totals">
          <div><span>Gross Overstay Amount:</span> <strong>{formatInr(receipt.grossChargePaise)}</strong></div>
          <div><span>Maximum Cap ({formatInr(receipt.maxChargeCapPaise)}):</span> <strong>{receipt.capApplied ? `Applied -> ${formatInr(receipt.cappedChargePaise)}` : formatInr(receipt.cappedChargePaise)}</strong></div>
          <div><span>Waived Total:</span> <strong>- {formatInr(receipt.totalWaivedPaise)}</strong></div>
          <div><span>Simulated Paid Total:</span> <strong>- {formatInr(receipt.totalPaidPaise)}</strong></div>
          <div className="receipt-final-due"><span>Final Payable Balance:</span> <strong>{formatInr(receipt.finalPayablePaise)}</strong></div>
        </div>

        {(receipt.payments || []).length > 0 && (
          <div style={{ marginTop: '10px', fontSize: '0.8rem', color: 'var(--ink-soft)' }}>
            <strong>Simulated Payment Transactions:</strong>
            {receipt.payments.map(p => (
              <div key={p.paymentId}>
                [{p.mode}] {p.receiptNumber} · {p.reference} · {formatInr(p.amountPaise)} · {formatIst(p.settledAt)}
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginTop: '14px', flexWrap: 'wrap' }}>
          <button type="button" className="btn-secondary" onClick={() => window.print()}>
            Print Physical Receipt
          </button>
          <button type="button" className="modal-close-btn" style={{ marginTop: 0 }} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
