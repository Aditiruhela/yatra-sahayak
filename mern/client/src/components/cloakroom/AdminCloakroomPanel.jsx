import React, { useState, useEffect, useCallback } from 'react';
import { cloakroomService } from '../../services/cloakroomService';
import { occupancyService } from '../../services/occupancyService';
import StatusBadge from '../common/StatusBadge';
import Loader from '../common/Loader';

function formatInr(paise) {
  return `INR ${(Number(paise || 0) / 100).toFixed(2)}`;
}

export default function AdminCloakroomPanel() {
  const [analytics, setAnalytics] = useState(null);
  const [movementsData, setMovementsData] = useState(null);
  const [policy, setPolicy] = useState(null);
  const [lockers, setLockers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState(null);

  // Editable policy form state (INR values for clarity)
  const [graceMins, setGraceMins] = useState('15');
  const [intervalMins, setIntervalMins] = useState('15');
  const [phoneRateInr, setPhoneRateInr] = useState('5');
  const [backpackRateInr, setBackpackRateInr] = useState('10');
  const [luggageRateInr, setLuggageRateInr] = useState('10');
  const [suitcaseRateInr, setSuitcaseRateInr] = useState('15');
  const [capInr, setCapInr] = useState('500');
  const [policyReason, setPolicyReason] = useState('Festival schedule policy adjustment');

  // Locker creation form
  const [newLockerNumber, setNewLockerNumber] = useState('');
  const [newCounter, setNewCounter] = useState('Gate 1 Cloakroom');
  const [newSize, setNewSize] = useState('medium');
  const [newMaxItems, setNewMaxItems] = useState('6');

  const loadAdminCloakroom = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, pRes, lRes, mRes] = await Promise.all([
        cloakroomService.getAdminAnalytics(1, 15),
        cloakroomService.getAdminPolicy(),
        cloakroomService.listLockers({}),
        occupancyService.getMovements({ limit: 15 })
      ]);
      setAnalytics(aRes);
      setMovementsData(mRes);
      if (pRes?.policy) {
        const p = pRes.policy;
        setPolicy(p);
        setGraceMins(String(p.gracePeriodMinutes ?? 15));
        setIntervalMins(String(p.intervalMinutes ?? 15));
        setPhoneRateInr(String((p.ratesPaise?.phone ?? 500) / 100));
        setBackpackRateInr(String((p.ratesPaise?.backpack ?? 1000) / 100));
        setLuggageRateInr(String((p.ratesPaise?.luggage ?? 1000) / 100));
        setSuitcaseRateInr(String((p.ratesPaise?.suitcase ?? 1500) / 100));
        setCapInr(String((p.maxChargeCapPaise ?? 50000) / 100));
      }
      setLockers(lRes?.lockers || []);
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAdminCloakroom();
  }, [loadAdminCloakroom]);

  const handleSavePolicy = async (e) => {
    e.preventDefault();
    setMsg(null);
    try {
      const res = await cloakroomService.updateAdminPolicy({
        gracePeriodMinutes: parseInt(graceMins, 10),
        intervalMinutes: parseInt(intervalMins, 10),
        ratesPaise: {
          phone: Math.round(Number(phoneRateInr) * 100),
          backpack: Math.round(Number(backpackRateInr) * 100),
          luggage: Math.round(Number(luggageRateInr) * 100),
          suitcase: Math.round(Number(suitcaseRateInr) * 100)
        },
        maxChargeCapPaise: Math.round(Number(capInr) * 100),
        reason: policyReason.trim()
      });
      setPolicy(res.policy);
      setMsg({ type: 'success', text: `Storage Policy updated to Version ${res.policy.version}. Existing active deposits retain their snapshot.` });
      await loadAdminCloakroom();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const handleCreateLocker = async (e) => {
    e.preventDefault();
    if (!newLockerNumber.trim()) return;
    setMsg(null);
    try {
      await cloakroomService.createLockers({
        lockerNumber: newLockerNumber.trim().toUpperCase(),
        counterLocation: newCounter.trim(),
        sizeCategory: newSize,
        maxItems: parseInt(newMaxItems, 10)
      });
      setMsg({ type: 'success', text: `Locker ${newLockerNumber.trim().toUpperCase()} added to inventory.` });
      setNewLockerNumber('');
      await loadAdminCloakroom();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const handleToggleMaintenance = async (lk) => {
    setMsg(null);
    const nextStatus = lk.status === 'maintenance' ? 'available' : 'maintenance';
    try {
      await cloakroomService.updateLocker(lk._id, {
        status: nextStatus,
        maintenanceNote: nextStatus === 'maintenance' ? 'Admin scheduled maintenance' : ''
      });
      setMsg({ type: 'success', text: `Locker ${lk.lockerNumber} updated to ${nextStatus}.` });
      await loadAdminCloakroom();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  return (
    <div style={{ marginTop: '20px' }}>
      {msg && (
        <div className={msg.type === 'success' ? 'success-banner' : 'error-banner'}>
          {msg.text}
        </div>
      )}

      <section className="panel" style={{ marginBottom: '18px' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: '1.15rem' }}>
          Smart Cloakroom & Settlement Analytics (Simulated Demo Ledger)
        </h2>

        {loading && !analytics ? (
          <Loader message="Loading cloakroom analytics..." />
        ) : analytics ? (
          <>
            <div className="insight-stat-grid">
              <div className="insight-stat-tile">
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>Locker Inventory &amp; Utilization</div>
                <strong>
                  {analytics.lockerSummary.utilizationPct}% · Available: {analytics.lockerSummary.available} · Occupied: {analytics.lockerSummary.occupied} / Total: {analytics.lockerSummary.total}
                </strong>
              </div>
              <div className="insight-stat-tile">
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>Recorded Gate Occupancy</div>
                <strong>
                  {movementsData?.snapshot?.recordedOccupancy ?? 0} inside ({movementsData?.snapshot?.todayEntries ?? 0} in / {movementsData?.snapshot?.todayExits ?? 0} out)
                </strong>
              </div>
              <div className="insight-stat-tile">
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>Active / Overdue Deposits</div>
                <strong>{analytics.depositSummary.activeDeposits} active ({analytics.depositSummary.overdueDeposits} overdue)</strong>
              </div>
              <div className="insight-stat-tile">
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>Pending Collection Queue</div>
                <strong>{analytics.depositSummary.pendingCollections} · Avg {analytics.depositSummary.averageStorageMinutes}m</strong>
              </div>
              <div className="insight-stat-tile">
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>Simulated Collected</div>
                <strong>{formatInr(analytics.financialSummary.totalSimulatedCollectedPaise)}</strong>
              </div>
              <div className="insight-stat-tile">
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>Total Waived</div>
                <strong>{formatInr(analytics.financialSummary.totalWaivedPaise)}</strong>
              </div>
              <div className="insight-stat-tile">
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-soft)' }}>Outstanding Simulated Dues</div>
                <strong>{formatInr(analytics.financialSummary.outstandingSimulatedBalancePaise)}</strong>
              </div>
            </div>

            <div style={{ marginTop: '12px', fontSize: '0.84rem', color: 'var(--ink-soft)' }}>
              <strong>Deposited Items by Category (Pending / Total):</strong>{' '}
              Phones: {analytics.pendingItemsByCategory.phone}/{analytics.itemsByCategory.phone} ·{' '}
              Backpacks: {analytics.pendingItemsByCategory.backpack}/{analytics.itemsByCategory.backpack} ·{' '}
              Other Luggage: {analytics.pendingItemsByCategory.luggage}/{analytics.itemsByCategory.luggage} ·{' '}
              Suitcases: {analytics.pendingItemsByCategory.suitcase}/{analytics.itemsByCategory.suitcase}
            </div>
          </>
        ) : (
          <p style={{ color: 'var(--ink-soft)' }}>Unable to load cloakroom analytics.</p>
        )}
      </section>

      <div className="grid-two">
        <section className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>Configurable Overstay Policy</h2>
            {policy && <StatusBadge tone="confirmed" label={`Version ${policy.version || 1}`} />}
          </div>

          <form onSubmit={handleSavePolicy} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
              <label style={{ margin: 0 }}>
                <span style={{ fontSize: '0.78rem' }}>Grace Period (min)</span>
                <input type="number" min="0" max="1440" value={graceMins} onChange={e => setGraceMins(e.target.value)} />
              </label>
              <label style={{ margin: 0 }}>
                <span style={{ fontSize: '0.78rem' }}>Interval (min)</span>
                <input type="number" min="1" max="1440" value={intervalMins} onChange={e => setIntervalMins(e.target.value)} />
              </label>
              <label style={{ margin: 0 }}>
                <span style={{ fontSize: '0.78rem' }}>Max Cap (INR)</span>
                <input type="number" min="0" value={capInr} onChange={e => setCapInr(e.target.value)} />
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '8px' }}>
              <label style={{ margin: 0 }}>
                <span style={{ fontSize: '0.78rem' }}>Phone INR/int</span>
                <input type="number" min="0" value={phoneRateInr} onChange={e => setPhoneRateInr(e.target.value)} />
              </label>
              <label style={{ margin: 0 }}>
                <span style={{ fontSize: '0.78rem' }}>Backpack INR/int</span>
                <input type="number" min="0" value={backpackRateInr} onChange={e => setBackpackRateInr(e.target.value)} />
              </label>
              <label style={{ margin: 0 }}>
                <span style={{ fontSize: '0.78rem' }}>Luggage INR/int</span>
                <input type="number" min="0" value={luggageRateInr} onChange={e => setLuggageRateInr(e.target.value)} />
              </label>
              <label style={{ margin: 0 }}>
                <span style={{ fontSize: '0.78rem' }}>Suitcase INR/int</span>
                <input type="number" min="0" value={suitcaseRateInr} onChange={e => setSuitcaseRateInr(e.target.value)} />
              </label>
            </div>

            <input
              type="text"
              placeholder="Audit reason for policy update"
              value={policyReason}
              onChange={e => setPolicyReason(e.target.value)}
            />
            <button type="submit" className="primary">
              Save Policy (New Deposits Use Latest Version)
            </button>
          </form>
        </section>

        <section className="panel">
          <h2 style={{ margin: '0 0 10px', fontSize: '1.12rem' }}>Locker Creation & Maintenance</h2>
          <form onSubmit={handleCreateLocker} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
            <input
              type="text"
              placeholder="Locker # (e.g. G1-S10)"
              value={newLockerNumber}
              onChange={e => setNewLockerNumber(e.target.value.toUpperCase())}
              style={{ width: '130px', padding: '6px 8px' }}
              required
            />
            <input
              type="text"
              placeholder="Counter"
              value={newCounter}
              onChange={e => setNewCounter(e.target.value)}
              style={{ flex: 1, minWidth: '130px', padding: '6px 8px' }}
            />
            <select value={newSize} onChange={e => setNewSize(e.target.value)} style={{ width: 'auto', padding: '6px' }}>
              <option value="small">small</option>
              <option value="medium">medium</option>
              <option value="large">large</option>
              <option value="xl">xl</option>
            </select>
            <input
              type="number"
              min="1"
              max="50"
              value={newMaxItems}
              onChange={e => setNewMaxItems(e.target.value)}
              style={{ width: '70px', padding: '6px' }}
              title="Max items"
            />
            <button type="submit" className="btn-secondary">Add Locker</button>
          </form>

          <div style={{ maxHeight: '210px', overflowY: 'auto', fontSize: '0.82rem', borderTop: '1px solid var(--border)', paddingTop: '8px' }}>
            {lockers.length === 0 ? (
              <p style={{ color: 'var(--ink-soft)', margin: 0 }}>No lockers created yet.</p>
            ) : (
              lockers.map(lk => (
                <div key={lk._id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span>
                    <strong>{lk.lockerNumber}</strong> ({lk.sizeCategory}, cap {lk.maxItems}) · {lk.counterLocation} ·{' '}
                    <strong>{lk.status.toUpperCase()}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '3px 8px', fontSize: '0.74rem' }}
                    disabled={lk.status === 'occupied'}
                    onClick={() => handleToggleMaintenance(lk)}
                  >
                    {lk.status === 'maintenance' ? 'Mark Available' : 'Maintenance'}
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {((analytics && ((analytics.recentPayments || []).length > 0 || (analytics.auditEvents || []).length > 0)) ||
        (movementsData && (movementsData.movements || []).length > 0)) && (
        <div className="grid-two" style={{ marginTop: '16px' }}>
          <section className="panel">
            <h3 style={{ margin: '0 0 8px', fontSize: '1.02rem' }}>Recent Simulated Payments</h3>
            <div style={{ maxHeight: '180px', overflowY: 'auto', fontSize: '0.82rem' }}>
              {(analytics?.recentPayments || []).length === 0 ? (
                <p style={{ color: 'var(--ink-soft)' }}>No simulated settlements recorded yet.</p>
              ) : (
                analytics.recentPayments.map(p => (
                  <div key={p.paymentId} style={{ padding: '4px 0', borderBottom: '1px solid var(--border-subtle)' }}>
                    <strong>{p.receiptNumber}</strong> · {p.depositId} · {formatInr(p.amountPaise)} [{p.method}]
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="panel">
            <h3 style={{ margin: '0 0 8px', fontSize: '1.02rem' }}>Staff &amp; Audit Trail</h3>
            <div style={{ maxHeight: '180px', overflowY: 'auto', fontSize: '0.82rem' }}>
              {(analytics?.auditEvents || []).length === 0 ? (
                <p style={{ color: 'var(--ink-soft)' }}>No cloakroom/gate audit actions yet.</p>
              ) : (
                analytics.auditEvents.map(ev => (
                  <div key={ev._id} style={{ padding: '4px 0', borderBottom: '1px solid var(--border-subtle)' }}>
                    <strong>{ev.action}</strong> · {ev.targetId} · by {ev.actorRole} ({ev.actorId})
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="panel" style={{ gridColumn: '1 / -1' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '1.02rem' }}>Gate Entry &amp; Exit Movement History</h3>
            <div style={{ maxHeight: '200px', overflowY: 'auto', fontSize: '0.82rem' }}>
              {(movementsData?.movements || []).length === 0 ? (
                <p style={{ color: 'var(--ink-soft)' }}>No gate movements recorded yet.</p>
              ) : (
                movementsData.movements.map(mv => (
                  <div key={mv.eventId} style={{ padding: '4px 0', borderBottom: '1px solid var(--border-subtle)' }}>
                    <strong>{String(mv.action || '').toUpperCase()}</strong> ({mv.headcountDelta >= 0 ? `+${mv.headcountDelta}` : mv.headcountDelta}) · Code:{' '}
                    <strong>{mv.familyCode}</strong> · {mv.scope} · {(mv.memberNames || []).join(', ') || 'Family'}
                    {mv.reason ? ` · Note: ${mv.reason}` : ''}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
