import React, { useState, useEffect, useCallback } from 'react';
import { cloakroomService } from '../../services/cloakroomService';
import StatusBadge from '../common/StatusBadge';
import CloakroomReceiptModal from './CloakroomReceiptModal';
import { PhoneDeviceIcon, BackpackIcon, LuggageIcon, SuitcaseIcon, LockerIcon } from '../common/Icons';

function formatInr(paise) {
  return `INR ${(Number(paise || 0) / 100).toFixed(2)}`;
}

function formatGraceCountdown(graceEndUtc, nowMs, isPaused) {
  if (!graceEndUtc) return '—';
  if (isPaused) return 'Queue Timer Paused';
  const diffSec = Math.floor((new Date(graceEndUtc).getTime() - nowMs) / 1000);
  if (diffSec >= 0) {
    const mins = Math.floor(diffSec / 60);
    const secs = diffSec % 60;
    return `${mins}m ${String(secs).padStart(2, '0')}s free remaining`;
  }
  const overMins = Math.ceil(Math.abs(diffSec) / 60);
  return `Overdue by ${overMins} min(s)`;
}

export default function StaffCloakroomSection({ onOccupancyRefresh }) {
  const [lookupInput, setLookupInput] = useState('');
  const [lookupData, setLookupData] = useState(null);
  const [selectedBookingId, setSelectedBookingId] = useState('');
  const [actualItems, setActualItems] = useState({ phone: 0, backpack: 0, luggage: 0, suitcase: 0 });
  const [correctionReason, setCorrectionReason] = useState('');
  const [conditionNotes, setConditionNotes] = useState('');
  const [selectedLockers, setSelectedLockers] = useState([]);
  const [submittingDeposit, setSubmittingDeposit] = useState(false);

  const [queueView, setQueueView] = useState('active');
  const [searchQ, setSearchQ] = useState('');
  const [deposits, setDeposits] = useState([]);
  const [lockers, setLockers] = useState([]);
  const [loadingList, setLoadingList] = useState(false);

  const [activeDialog, setActiveDialog] = useState(null); // { type: 'collect'|'pay'|'waive'|'extend'|'regen', deposit }
  const [dialogSubmitting, setDialogSubmitting] = useState(false);
  const [dialogIdempotencyKey, setDialogIdempotencyKey] = useState('');
  const [receiptModal, setReceiptModal] = useState(null);
  const [banner, setBanner] = useState(null);
  const [nowTick, setNowTick] = useState(Date.now());

  // Dialog form fields
  const [collectMode, setCollectMode] = useState('full'); // full | partial
  const [partialQuantities, setPartialQuantities] = useState({});
  const [proofMode, setProofMode] = useState('pin'); // pin | qr | recovery
  const [collectPin, setCollectPin] = useState('');
  const [collectQr, setCollectQr] = useState('');
  const [recoveryNameOrPhone, setRecoveryNameOrPhone] = useState('');
  const [recoveryIdLast4, setRecoveryIdLast4] = useState('');
  const [recoveryReason, setRecoveryReason] = useState('');
  const [emergencyRelease, setEmergencyRelease] = useState(false);
  const [emergencyReason, setEmergencyReason] = useState('');

  const [payMethod, setPayMethod] = useState('simulated_upi');
  const [waiveType, setWaiveType] = useState('partial');
  const [waiveInr, setWaiveInr] = useState('');
  const [waiveReason, setWaiveReason] = useState('');
  const [extendMinutes, setExtendMinutes] = useState('30');
  const [extendCategory, setExtendCategory] = useState('excessive_queue');
  const [extendReason, setExtendReason] = useState('');
  const [regenReason, setRegenReason] = useState('Devotee lost physical receipt');

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  const loadQueueAndLockers = useCallback(async () => {
    setLoadingList(true);
    try {
      const [depRes, lkRes] = await Promise.all([
        cloakroomService.listDeposits({ view: queueView, q: searchQ.trim(), limit: 30 }),
        cloakroomService.listLockers({})
      ]);
      setDeposits(depRes.deposits || []);
      setLockers(lkRes.lockers || []);
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setLoadingList(false);
    }
  }, [queueView, searchQ]);

  useEffect(() => {
    loadQueueAndLockers();
  }, [loadQueueAndLockers]);

  const handleLookupBooking = async (e) => {
    e.preventDefault();
    if (!lookupInput.trim()) return;
    setBanner(null);
    try {
      const data = await cloakroomService.lookupBooking(lookupInput.trim());
      setLookupData(data);
      const firstEligible = (data.bookings || []).find(b => b.eligibleForNewDeposit) || (data.bookings || [])[0];
      if (firstEligible) {
        setSelectedBookingId(firstEligible.bookingId);
        const decl = firstEligible.declaredItems || { phone: 0, backpack: 0, luggage: 0, suitcase: 0 };
        setActualItems({
          phone: decl.phone || 0,
          backpack: decl.backpack || 0,
          luggage: decl.luggage || 0,
          suitcase: decl.suitcase || 0
        });
      }
      setSelectedLockers([]);
      setCorrectionReason('');
      setConditionNotes('');
    } catch (err) {
      setLookupData(null);
      setBanner({ type: 'error', text: err.message });
    }
  };

  const selectedBooking = lookupData?.bookings?.find(b => b.bookingId === selectedBookingId) || null;
  const declared = selectedBooking?.declaredItems || { phone: 0, backpack: 0, luggage: 0, suitcase: 0 };
  const hasCountDiff = selectedBooking && (
    Number(actualItems.phone) !== Number(declared.phone || 0) ||
    Number(actualItems.backpack) !== Number(declared.backpack || 0) ||
    Number(actualItems.luggage) !== Number(declared.luggage || 0) ||
    Number(actualItems.suitcase) !== Number(declared.suitcase || 0)
  );

  const handleConfirmDeposit = async (e) => {
    e.preventDefault();
    if (!lookupData?.family?.familyCode || !selectedBookingId) return;
    setBanner(null);
    setSubmittingDeposit(true);
    try {
      const res = await cloakroomService.createDeposit({
        familyCode: lookupData.family.familyCode,
        bookingId: selectedBookingId,
        actualItems,
        correctionReason: correctionReason.trim(),
        conditionNotes: conditionNotes.trim(),
        lockerNumbers: selectedLockers,
        idempotencyKey: `dep-${lookupData.family.familyCode}-${selectedBookingId}-${Date.now()}`
      });
      setReceiptModal(res.receipt);
      setBanner({
        type: 'success',
        text: `Deposit ${res.deposit.depositId} confirmed! Assigned lockers: ${(res.deposit.assignedLockers || []).map(l => l.lockerNumber).join(', ')}.`
      });
      setLookupData(null);
      setLookupInput('');
      setSelectedLockers([]);
      await loadQueueAndLockers();
      if (onOccupancyRefresh) onOccupancyRefresh();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setSubmittingDeposit(false);
    }
  };

  const openDialog = (type, deposit) => {
    setBanner(null);
    setDialogSubmitting(false);
    setDialogIdempotencyKey(`dlg-${type}-${deposit.depositId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    setActiveDialog({ type, deposit });
    setCollectMode('full');
    const initParts = {};
    for (const it of deposit.items || []) {
      initParts[it.itemId] = it.pendingQty || 0;
    }
    setPartialQuantities(initParts);
    setProofMode('pin');
    setCollectPin('');
    setCollectQr('');
    setRecoveryNameOrPhone('');
    setRecoveryIdLast4('');
    setRecoveryReason('');
    setEmergencyRelease(false);
    setEmergencyReason('');
    setWaiveType('partial');
    setWaiveInr('');
    setWaiveReason('');
    setExtendMinutes('30');
    setExtendReason('');
  };

  const handlePauseQueue = async (dep) => {
    setBanner(null);
    try {
      await cloakroomService.pauseQueue(dep.depositId);
      setBanner({ type: 'success', text: `Collection queue timer paused for ${dep.depositId}.` });
      await loadQueueAndLockers();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleDialogSubmit = async (e) => {
    e.preventDefault();
    if (!activeDialog || dialogSubmitting) return;
    const { type, deposit } = activeDialog;
    setBanner(null);
    setDialogSubmitting(true);

    try {
      if (type === 'extend') {
        await cloakroomService.grantExtension(deposit.depositId, {
          minutesAdded: parseInt(extendMinutes, 10),
          reasonCategory: extendCategory,
          reasonDetail: extendReason.trim()
        });
        setBanner({ type: 'success', text: `Granted ${extendMinutes} min operational extension on ${deposit.depositId}.` });
        setActiveDialog(null);
      } else if (type === 'waive') {
        const paise = waiveType === 'partial' ? Math.round(Number(waiveInr || 0) * 100) : undefined;
        await cloakroomService.applyWaiver(deposit.depositId, {
          waiverType: waiveType,
          ...(paise !== undefined ? { amountPaise: paise } : {}),
          reason: waiveReason.trim()
        });
        setBanner({ type: 'success', text: `Waiver recorded on ${deposit.depositId}.` });
        setActiveDialog(null);
      } else if (type === 'pay') {
        const res = await cloakroomService.paySimulated(deposit.depositId, {
          method: payMethod,
          idempotencyKey: dialogIdempotencyKey || `simpay-${deposit.depositId}-${Date.now()}`
        });
        setBanner({ type: 'success', text: `Simulated payment recorded: ${res.payment?.receiptNumber}.` });
        setActiveDialog(null);
        setReceiptModal(res.receipt);
      } else if (type === 'regen') {
        const res = await cloakroomService.regenerateReceipt(deposit.depositId, regenReason);
        setBanner({ type: 'success', text: `Previous credentials revoked; regenerated receipt v${res.deposit.collectionQrVersion}.` });
        setActiveDialog(null);
        setReceiptModal(res.receipt);
      } else if (type === 'collect') {
        const itemReturns = collectMode === 'partial'
          ? Object.entries(partialQuantities)
              .map(([itemId, qty]) => ({ itemId, qty: parseInt(qty, 10) || 0 }))
              .filter(x => x.qty > 0)
          : [];

        const payload = {
          returnAll: collectMode === 'full',
          ...(collectMode === 'partial' ? { itemReturns } : {}),
          ...(proofMode === 'pin' ? { collectionPin: collectPin.trim() } : {}),
          ...(proofMode === 'qr' ? { collectionQr: collectQr.trim() } : {}),
          ...(proofMode === 'recovery'
            ? {
                staffAssistedRecovery: {
                  verifiedPhoneOrLeadName: recoveryNameOrPhone.trim(),
                  governmentIdLast4: recoveryIdLast4.trim(),
                  recoveryReason: recoveryReason.trim()
                }
              }
            : {}),
          emergencyExceptionRelease: emergencyRelease,
          ...(emergencyRelease ? { emergencyReason: emergencyReason.trim() } : {})
        };

        const res = await cloakroomService.collectItems(deposit.depositId, payload);
        setBanner({
          type: 'success',
          text: res.isFinalReturn
            ? `Deposit ${deposit.depositId} fully returned and lockers released.`
            : `Partial return recorded on ${deposit.depositId}.${res.nextCollectionQrOnce ? ' Updated Collection QR generated on receipt.' : ''}`
        });
        setActiveDialog(null);
        if (res.nextCollectionQrOnce) {
          setReceiptModal({ ...res.receipt, collectionQrOnce: res.nextCollectionQrOnce });
        }
      }
      await loadQueueAndLockers();
      if (onOccupancyRefresh) onOccupancyRefresh();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setDialogSubmitting(false);
    }
  };

  const toggleLockerChoice = (lockerNumber) => {
    setSelectedLockers(prev =>
      prev.includes(lockerNumber) ? prev.filter(n => n !== lockerNumber) : [...prev, lockerNumber]
    );
  };

  return (
    <div>
      {banner && (
        <div className={banner.type === 'success' ? 'success-banner' : 'error-banner'} role="alert">
          {banner.text}
        </div>
      )}

      {/* ── SECTION 1: PHYSICAL DEPOSIT INTAKE ─────────────────────────────── */}
      <section className="panel" style={{ marginBottom: '16px' }}>
        <h2 style={{ margin: '0 0 10px', fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <LockerIcon size={18} /> New Physical Deposit Intake
        </h2>
        <form onSubmit={handleLookupBooking} style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
          <input
            type="text"
            placeholder="Scan Booking QR payload or enter 6-char Family Code (e.g. 44TJ2M)"
            value={lookupInput}
            onChange={e => setLookupInput(e.target.value)}
            style={{ flex: 1, minWidth: '220px' }}
          />
          <button type="submit" className="primary" style={{ width: 'auto' }}>
            Verify Booking for Deposit
          </button>
        </form>

        {lookupData && (
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
            <div style={{ marginBottom: '10px', fontSize: '0.9rem' }}>
              <strong>{lookupData.family.familyName}</strong> · Code: <strong>{lookupData.family.familyCode}</strong> · Phone: {lookupData.family.leadPhone}
            </div>

            {lookupData.bookings.length === 0 ? (
              <div className="error-banner">No matching confirmed or upcoming bookings found for this family.</div>
            ) : (
              <form onSubmit={handleConfirmDeposit}>
                <label style={{ display: 'block', marginBottom: '10px' }}>
                  <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>Select Booking</span>
                  <select
                    value={selectedBookingId}
                    onChange={e => setSelectedBookingId(e.target.value)}
                  >
                    {lookupData.bookings.map(b => (
                      <option key={b.bookingId} value={b.bookingId} disabled={!b.eligibleForNewDeposit}>
                        {b.bookingId} · {b.visitDate} ({b.slotLabel}) [{b.eligibleForNewDeposit ? 'Eligible' : `Deposit: ${b.depositStatus}`}]
                      </option>
                    ))}
                  </select>
                </label>

                {selectedBooking && !selectedBooking.eligibleForNewDeposit ? (
                  <div className="stale-warning">
                    This booking already has an active deposit ({selectedBooking.depositStatus}) or is not confirmed.
                  </div>
                ) : selectedBooking && (
                  <>
                    <div style={{ fontSize: '0.82rem', color: 'var(--ink-soft)', marginBottom: '8px' }}>
                      <strong>Visitor Declared Estimate:</strong> Phones: {declared.phone || 0}, Backpacks: {declared.backpack || 0}, Other Luggage: {declared.luggage || 0}, Suitcases: {declared.suitcase || 0}
                    </div>

                    <div className="memberItemsRow" style={{ marginBottom: '10px' }}>
                      {[
                        ['phone', 'Verified Phones', <PhoneDeviceIcon key="p" size={14} />],
                        ['backpack', 'Verified Backpacks', <BackpackIcon key="b" size={14} />],
                        ['luggage', 'Verified Luggage', <LuggageIcon key="l" size={14} />],
                        ['suitcase', 'Verified Suitcases', <SuitcaseIcon key="s" size={14} />]
                      ].map(([cat, label, icon]) => (
                        <label key={cat} className="itemQtyBox">
                          <span className="itemQtyLabel">{icon} {label}</span>
                          <input
                            type="number"
                            min={0}
                            max={50}
                            value={actualItems[cat]}
                            onChange={e => setActualItems(prev => ({ ...prev, [cat]: parseInt(e.target.value, 10) || 0 }))}
                          />
                        </label>
                      ))}
                    </div>

                    {hasCountDiff && (
                      <label style={{ display: 'block', marginBottom: '10px' }}>
                        <span style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--amber)' }}>
                          Audit Reason for Quantity Correction (Required)*
                        </span>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Visitor carried 1 extra backpack at counter check"
                          value={correctionReason}
                          onChange={e => setCorrectionReason(e.target.value)}
                        />
                      </label>
                    )}

                    <label style={{ display: 'block', marginBottom: '10px' }}>
                      <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>Item Condition Notes (Optional)</span>
                      <input
                        type="text"
                        placeholder="e.g. Red zipped bag intact, 1 power bank inside"
                        value={conditionNotes}
                        onChange={e => setConditionNotes(e.target.value)}
                      />
                    </label>

                    <div style={{ marginBottom: '12px' }}>
                      <div style={{ fontSize: '0.84rem', fontWeight: 600, marginBottom: '6px' }}>
                        Select Compatible Available Lockers (leave empty for automatic optimal assignment):
                      </div>
                      {(lookupData.availableLockers || []).length === 0 ? (
                        <div className="error-banner">
                          Cloakroom lockers are currently at full capacity (0 available).
                        </div>
                      ) : (
                        <div className="locker-grid">
                          {lookupData.availableLockers.map(lk => {
                            const picked = selectedLockers.includes(lk.lockerNumber);
                            return (
                              <button
                                key={lk._id}
                                type="button"
                                className={`locker-tile available ${picked ? 'selected' : ''}`}
                                onClick={() => toggleLockerChoice(lk.lockerNumber)}
                              >
                                <strong>{lk.lockerNumber}</strong>
                                <span>{lk.sizeCategory} · cap {lk.maxItems}</span>
                                <span style={{ fontSize: '0.7rem' }}>{lk.counterLocation}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <button type="submit" className="primary" disabled={submittingDeposit}>
                      {submittingDeposit ? 'Allocating Lockers...' : 'Confirm Deposit & Print Collection Receipt'}
                    </button>
                  </>
                )}
              </form>
            )}
          </div>
        )}
      </section>

      {/* ── SECTION 2: LOCKER AVAILABILITY OVERVIEW ────────────────────────── */}
      <section className="panel" style={{ marginBottom: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
          <h2 style={{ margin: 0, fontSize: '1.08rem' }}>
            Locker Status Grid ({lockers.length} total)
          </h2>
          <span style={{ fontSize: '0.8rem', color: 'var(--ink-soft)' }}>
            Available: {lockers.filter(l => l.status === 'available').length} · Occupied: {lockers.filter(l => l.status === 'occupied').length} · Maintenance: {lockers.filter(l => l.status === 'maintenance').length}
          </span>
        </div>
        {lockers.length === 0 ? (
          <p style={{ color: 'var(--ink-soft)', margin: 0, fontSize: '0.86rem' }}>
            No lockers configured yet. Admins can create lockers in Admin Insights or run the dev-only locker seed script.
          </p>
        ) : (
          <div className="locker-grid">
            {lockers.map(lk => (
              <div key={lk._id} className={`locker-tile ${lk.status}`}>
                <strong>{lk.lockerNumber}</strong>
                <span>{lk.sizeCategory} ({lk.status})</span>
                {lk.status === 'occupied' && lk.assignedFamilyCode && (
                  <span style={{ fontSize: '0.7rem' }}>Ref: {lk.assignedFamilyCode}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── SECTION 3: DEPOSITS QUEUE, SEARCH & ACTIONS ────────────────────── */}
      <section className="panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
          <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Cloakroom Deposits Queue</h2>
          <input
            type="search"
            placeholder="Search Locker #, Deposit ID, Code..."
            value={searchQ}
            onChange={e => setSearchQ(e.target.value)}
            style={{ width: '230px', padding: '7px 10px' }}
          />
        </div>

        <div className="tab-bar" style={{ marginBottom: '12px' }}>
          {[
            ['active', 'Active'],
            ['overdue', 'Overdue'],
            ['pending_collection', 'Pending Queue'],
            ['partial_return', 'Partial Return'],
            ['completed', 'Completed'],
            ['all', 'All']
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`segmented-btn ${queueView === id ? 'active' : ''}`}
              onClick={() => setQueueView(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {loadingList ? (
          <p style={{ color: 'var(--ink-soft)' }}>Loading cloakroom deposits...</p>
        ) : deposits.length === 0 ? (
          <p style={{ color: 'var(--ink-soft)' }}>No deposits match this filter.</p>
        ) : (
          deposits.map(dep => {
            const billing = dep.billing || {};
            const countdown = dep.status === 'returned'
              ? 'Returned'
              : formatGraceCountdown(billing.graceEndUtc, nowTick, billing.isQueuePaused);

            return (
              <div key={dep.depositId} className="bookingCard" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <strong>{dep.depositId}</strong> · Code: <strong>{dep.familyCode}</strong> ({dep.visitDate} · {dep.slotLabel || dep.slotId})
                    <div style={{ fontSize: '0.82rem', color: 'var(--ink-soft)' }}>
                      Lockers: {(dep.assignedLockers || []).map(l => l.lockerNumber).join(', ')} ·{' '}
                      Pending: {billing.totalPendingQty ?? 0}/{billing.totalDepositedQty ?? 0} ·{' '}
                      <strong>{countdown}</strong>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <StatusBadge
                      tone={dep.status === 'returned' ? 'green' : billing.isOverdue ? 'red' : 'confirmed'}
                      label={dep.status.toUpperCase()}
                    />
                    <StatusBadge
                      tone={billing.finalPayablePaise > 0 ? 'yellow' : 'green'}
                      label={`Due: ${formatInr(billing.finalPayablePaise)}`}
                    />
                  </div>
                </div>

                <div style={{ fontSize: '0.82rem', color: 'var(--ink-soft)' }}>
                  {(dep.items || []).map(it => (
                    <span key={it.itemId} style={{ marginRight: '12px' }}>
                      {it.category}: {it.pendingQty}/{it.depositedQty} pending
                    </span>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {dep.status !== 'returned' && (
                    <>
                      {!billing.isQueuePaused && (
                        <button type="button" className="btn-secondary" style={{ fontSize: '0.8rem', padding: '6px 10px' }} onClick={() => handlePauseQueue(dep)}>
                          Pause Billing (Queue Arrival)
                        </button>
                      )}
                      <button type="button" className="primary" style={{ width: 'auto', fontSize: '0.8rem', padding: '6px 12px' }} onClick={() => openDialog('collect', dep)}>
                        Collect / Return Items
                      </button>
                      {billing.finalPayablePaise > 0 && (
                        <>
                          <button type="button" className="btn-secondary" style={{ fontSize: '0.8rem', padding: '6px 10px' }} onClick={() => openDialog('pay', dep)}>
                            Record Simulated Payment
                          </button>
                          <button type="button" className="btn-secondary" style={{ fontSize: '0.8rem', padding: '6px 10px' }} onClick={() => openDialog('waive', dep)}>
                            Apply Waiver
                          </button>
                        </>
                      )}
                      <button type="button" className="btn-secondary" style={{ fontSize: '0.8rem', padding: '6px 10px' }} onClick={() => openDialog('extend', dep)}>
                        Extend Deadline
                      </button>
                      <button type="button" className="btn-secondary" style={{ fontSize: '0.8rem', padding: '6px 10px' }} onClick={() => openDialog('regen', dep)}>
                        Regenerate Lost Receipt
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ fontSize: '0.8rem', padding: '6px 10px' }}
                    onClick={async () => {
                      const res = await cloakroomService.getDepositReceipt(dep.depositId);
                      setReceiptModal(res.receipt);
                    }}
                  >
                    View Receipt
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* ── INLINE STAFF MODAL DIALOGS FOR ACTIONS ─────────────────────────── */}
      {activeDialog && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-box" style={{ textAlign: 'left', maxWidth: '520px' }}>
            <h3 style={{ marginTop: 0 }}>
              {activeDialog.type === 'collect' && `Verify & Collect Items (${activeDialog.deposit.depositId})`}
              {activeDialog.type === 'pay' && `Demo Simulated Payment (${activeDialog.deposit.depositId})`}
              {activeDialog.type === 'waive' && `Authorize Charge Waiver (${activeDialog.deposit.depositId})`}
              {activeDialog.type === 'extend' && `Operational Deadline Extension (${activeDialog.deposit.depositId})`}
              {activeDialog.type === 'regen' && `Regenerate Cloakroom Receipt (${activeDialog.deposit.depositId})`}
            </h3>

            <form onSubmit={handleDialogSubmit}>
              {activeDialog.type === 'pay' && (
                <>
                  <div className="demo-payment-banner">
                    DEMO / SIMULATED PAYMENT — NO REAL PAYMENT GATEWAY OR CARD COLLECTION
                  </div>
                  <p style={{ fontSize: '0.9rem' }}>
                    Outstanding Simulated Charge: <strong>{formatInr(activeDialog.deposit.billing?.finalPayablePaise)}</strong>
                  </p>
                  <label style={{ display: 'block', marginBottom: '12px' }}>
                    <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>Simulated Method</span>
                    <select value={payMethod} onChange={e => setPayMethod(e.target.value)}>
                      <option value="simulated_upi">Simulated UPI Demo</option>
                      <option value="simulated_cash">Simulated Counter Cash</option>
                      <option value="simulated_card_demo">Simulated Card Demo</option>
                    </select>
                  </label>
                </>
              )}

              {activeDialog.type === 'waive' && (
                <>
                  <p style={{ fontSize: '0.88rem' }}>
                    Current Payable Balance: <strong>{formatInr(activeDialog.deposit.billing?.finalPayablePaise)}</strong>
                  </p>
                  <label style={{ display: 'block', marginBottom: '8px' }}>
                    <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>Waiver Type</span>
                    <select value={waiveType} onChange={e => setWaiveType(e.target.value)}>
                      <option value="partial">Partial Waiver</option>
                      <option value="full">Full Waiver</option>
                      <option value="authorized_exception">Authorized Exception Release</option>
                    </select>
                  </label>
                  {waiveType === 'partial' && (
                    <label style={{ display: 'block', marginBottom: '8px' }}>
                      <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>Waiver Amount (INR)</span>
                      <input
                        type="number"
                        step="1"
                        min="1"
                        required
                        value={waiveInr}
                        onChange={e => setWaiveInr(e.target.value)}
                      />
                    </label>
                  )}
                  <label style={{ display: 'block', marginBottom: '12px' }}>
                    <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>Mandatory Audit Reason</span>
                    <input
                      type="text"
                      required
                      minLength={5}
                      placeholder="e.g. Temple darshan queue delayed exit"
                      value={waiveReason}
                      onChange={e => setWaiveReason(e.target.value)}
                    />
                  </label>
                </>
              )}

              {activeDialog.type === 'extend' && (
                <>
                  <label style={{ display: 'block', marginBottom: '8px' }}>
                    <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>Minutes to Add</span>
                    <input
                      type="number"
                      min="1"
                      max="1440"
                      required
                      value={extendMinutes}
                      onChange={e => setExtendMinutes(e.target.value)}
                    />
                  </label>
                  <label style={{ display: 'block', marginBottom: '8px' }}>
                    <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>Operational Category</span>
                    <select value={extendCategory} onChange={e => setExtendCategory(e.target.value)}>
                      <option value="excessive_queue">Excessive Temple Queue</option>
                      <option value="temple_delay">Temple-Side Ritual Delay</option>
                      <option value="medical_emergency">Medical Emergency</option>
                      <option value="exceptional_closure">Exceptional Gate Closure</option>
                    </select>
                  </label>
                  <label style={{ display: 'block', marginBottom: '12px' }}>
                    <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>Audit Justification</span>
                    <input
                      type="text"
                      required
                      minLength={5}
                      placeholder="Specify queue / delay details"
                      value={extendReason}
                      onChange={e => setExtendReason(e.target.value)}
                    />
                  </label>
                </>
              )}

              {activeDialog.type === 'regen' && (
                <label style={{ display: 'block', marginBottom: '12px' }}>
                  <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>Audit Reason (Prior PIN & QR will be revoked)</span>
                  <input
                    type="text"
                    required
                    value={regenReason}
                    onChange={e => setRegenReason(e.target.value)}
                  />
                </label>
              )}

              {activeDialog.type === 'collect' && (
                <>
                  <div className="tab-bar" style={{ marginBottom: '10px' }}>
                    <button type="button" className={`segmented-btn ${collectMode === 'full' ? 'active' : ''}`} onClick={() => setCollectMode('full')}>
                      Full Return (All Remaining)
                    </button>
                    <button type="button" className={`segmented-btn ${collectMode === 'partial' ? 'active' : ''}`} onClick={() => setCollectMode('partial')}>
                      Partial Return (Select Qty)
                    </button>
                  </div>

                  {collectMode === 'partial' && (
                    <div style={{ marginBottom: '10px', border: '1px solid var(--border)', padding: '8px', borderRadius: '6px' }}>
                      {(activeDialog.deposit.items || []).map(it => (
                        <div key={it.itemId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                          <span>{it.category} (pending: {it.pendingQty})</span>
                          <input
                            type="number"
                            min={0}
                            max={it.pendingQty}
                            style={{ width: '80px' }}
                            value={partialQuantities[it.itemId] ?? 0}
                            onChange={e => setPartialQuantities(prev => ({ ...prev, [it.itemId]: e.target.value }))}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="tab-bar" style={{ marginBottom: '10px' }}>
                    <button type="button" className={`segmented-btn ${proofMode === 'pin' ? 'active' : ''}`} onClick={() => setProofMode('pin')}>
                      Collection PIN
                    </button>
                    <button type="button" className={`segmented-btn ${proofMode === 'qr' ? 'active' : ''}`} onClick={() => setProofMode('qr')}>
                      Collection QR
                    </button>
                    <button type="button" className={`segmented-btn ${proofMode === 'recovery' ? 'active' : ''}`} onClick={() => setProofMode('recovery')}>
                      Staff Identity Recovery
                    </button>
                  </div>

                  {proofMode === 'pin' && (
                    <label style={{ display: 'block', marginBottom: '10px' }}>
                      <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>6-Digit Physical Receipt Collection PIN</span>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={collectPin}
                        onChange={e => setCollectPin(e.target.value)}
                      />
                    </label>
                  )}

                  {proofMode === 'qr' && (
                    <label style={{ display: 'block', marginBottom: '10px' }}>
                      <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>Paste Separate Collection QR Payload</span>
                      <input
                        type="text"
                        required
                        placeholder="Signed CLOAKROOM_COLLECTION QR JSON"
                        value={collectQr}
                        onChange={e => setCollectQr(e.target.value)}
                      />
                    </label>
                  )}

                  {proofMode === 'recovery' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '10px' }}>
                      <input
                        type="text"
                        required
                        placeholder="Verified Visitor Name or Phone"
                        value={recoveryNameOrPhone}
                        onChange={e => setRecoveryNameOrPhone(e.target.value)}
                      />
                      <input
                        type="text"
                        required
                        minLength={4}
                        placeholder="Govt ID Ref / Last 4 Digits"
                        value={recoveryIdLast4}
                        onChange={e => setRecoveryIdLast4(e.target.value)}
                      />
                      <input
                        type="text"
                        required
                        minLength={5}
                        placeholder="Recovery Audit Reason (e.g. phone inside locker & receipt torn)"
                        value={recoveryReason}
                        onChange={e => setRecoveryReason(e.target.value)}
                      />
                    </div>
                  )}

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', fontSize: '0.83rem' }}>
                    <input
                      type="checkbox"
                      checked={emergencyRelease}
                      onChange={e => setEmergencyRelease(e.target.checked)}
                      style={{ width: 'auto' }}
                    />
                    Authorize Emergency Egress Release (waive unpaid balance for urgent exit)
                  </label>
                  {emergencyRelease && (
                    <input
                      type="text"
                      required
                      minLength={5}
                      placeholder="Mandatory emergency exception reason"
                      value={emergencyReason}
                      onChange={e => setEmergencyReason(e.target.value)}
                      style={{ marginBottom: '10px' }}
                    />
                  )}
                </>
              )}

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '12px' }}>
                <button type="button" className="btn-secondary" onClick={() => setActiveDialog(null)} disabled={dialogSubmitting}>
                  Cancel
                </button>
                <button type="submit" className="primary" style={{ width: 'auto' }} disabled={dialogSubmitting}>
                  {dialogSubmitting ? 'Processing...' : 'Confirm Action'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {receiptModal && <CloakroomReceiptModal receipt={receiptModal} onClose={() => setReceiptModal(null)} />}
    </div>
  );
}
