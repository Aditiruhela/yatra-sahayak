/**
 * cloakroomBillingService.js — Authoritative Server-Side Integer-Paise Penalty Engine.
 *
 * Design guarantees:
 * - Pure & deterministic UTC millisecond math; immune to client clocks & OS timezones.
 * - Uses frozen `policySnapshot` stored at deposit creation time.
 * - Honors operational deadline extensions (queue delays, temple delays, medical, closures).
 * - Respects queue-arrival cutoff (`queuePausedAt`) so visitors are never billed for
 *   staff processing delays after arriving at the collection counter.
 * - Does not charge already-returned items for intervals occurring after their return timestamp.
 * - Computes all monetary amounts strictly in integer paise.
 */

const CATEGORY_LABELS = Object.freeze({
  phone: 'Mobile Phone',
  backpack: 'Backpack',
  luggage: 'Other Luggage',
  suitcase: 'Large Suitcase'
});

function toMs(val) {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : null;
}

function computeIntervalsOverdue(effectiveTimeMs, graceEndMs, intervalMs) {
  if (effectiveTimeMs === null || graceEndMs === null || intervalMs <= 0) {
    return { chargeableDelayMs: 0, intervals: 0 };
  }
  const chargeableDelayMs = Math.max(0, effectiveTimeMs - graceEndMs);
  const intervals = chargeableDelayMs > 0 ? Math.ceil(chargeableDelayMs / intervalMs) : 0;
  return { chargeableDelayMs, intervals };
}

/**
 * Compute complete server-authoritative financial breakdown for a CloakroomDeposit.
 * Accepts an explicit `nowInput` (Date or epoch ms) ONLY from server clock or unit tests.
 */
function calculateDepositCharges(deposit, nowInput = new Date()) {
  if (!deposit) return null;

  const nowMs = toMs(nowInput) ?? Date.now();
  const snapshot = deposit.policySnapshot || {};
  const graceMinutes = Number(snapshot.gracePeriodMinutes ?? 15);
  const intervalMinutes = Math.max(1, Number(snapshot.intervalMinutes ?? 15));
  const intervalMs = intervalMinutes * 60 * 1000;
  const ratesPaise = snapshot.ratesPaise || {
    phone: 500,
    backpack: 1000,
    luggage: 1000,
    suitcase: 1500
  };
  const maxCapPaise = Math.max(0, Number(snapshot.maxChargeCapPaise ?? 0));

  const originalDeadlineMs = toMs(deposit.scheduledDeadlineUtc);
  const extensionMinutes = Array.isArray(deposit.extensions)
    ? deposit.extensions.reduce((sum, ext) => sum + Math.max(0, Number(ext?.minutesAdded || 0)), 0)
    : 0;
  const effectiveDeadlineMs = originalDeadlineMs !== null
    ? originalDeadlineMs + extensionMinutes * 60 * 1000
    : null;
  const graceEndMs = effectiveDeadlineMs !== null
    ? effectiveDeadlineMs + graceMinutes * 60 * 1000
    : null;

  const queuePausedMs = toMs(deposit.queuePausedAt);
  const returnedMs = toMs(deposit.returnedAt);

  let effectiveCollectionTimeMs = nowMs;
  if (deposit.status === 'returned' && returnedMs !== null) {
    effectiveCollectionTimeMs = queuePausedMs !== null ? Math.min(queuePausedMs, returnedMs) : returnedMs;
  } else if (queuePausedMs !== null) {
    effectiveCollectionTimeMs = Math.min(nowMs, queuePausedMs);
  }

  const { chargeableDelayMs, intervals: currentIntervals } = computeIntervalsOverdue(
    effectiveCollectionTimeMs,
    graceEndMs,
    intervalMs
  );

  const items = Array.isArray(deposit.items) ? deposit.items : [];
  let grossChargePaise = 0;
  let totalDepositedQty = 0;
  let totalReturnedQty = 0;
  let totalPendingQty = 0;

  const itemBreakdown = items.map((item) => {
    const category = item.category;
    const ratePaise = Math.max(0, Number(ratesPaise[category] ?? 0));
    const depositedQty = Math.max(0, Number(item.depositedQty || 0));
    const returnedQty = Math.max(0, Number(item.returnedQty || 0));
    const pendingQty = Math.max(0, item.pendingQty !== undefined ? Number(item.pendingQty) : (depositedQty - returnedQty));

    totalDepositedQty += depositedQty;
    totalReturnedQty += returnedQty;
    totalPendingQty += pendingQty;

    let itemGrossPaise = 0;
    let recordedReturnedViaEvents = 0;

    if (Array.isArray(item.returnEvents) && item.returnEvents.length > 0) {
      for (const ev of item.returnEvents) {
        const qty = Math.max(0, Number(ev?.qty || 0));
        if (qty === 0) continue;
        recordedReturnedViaEvents += qty;
        const evTimeMs = toMs(ev.returnedAt) ?? effectiveCollectionTimeMs;
        const clampedReturnMs = queuePausedMs !== null ? Math.min(evTimeMs, queuePausedMs) : evTimeMs;
        const { intervals: evIntervals } = computeIntervalsOverdue(clampedReturnMs, graceEndMs, intervalMs);
        itemGrossPaise += qty * ratePaise * evIntervals;
      }
    }

    // Legacy / fallback safety if returnedQty exceeded returnEvents sum without timestamps
    const unrecordedReturned = Math.max(0, returnedQty - recordedReturnedViaEvents);
    if (unrecordedReturned > 0) {
      itemGrossPaise += unrecordedReturned * ratePaise * currentIntervals;
    }

    const pendingGrossPaise = pendingQty * ratePaise * currentIntervals;
    itemGrossPaise += pendingGrossPaise;
    grossChargePaise += itemGrossPaise;

    return {
      itemId: item.itemId,
      category,
      label: CATEGORY_LABELS[category] || category,
      depositedQty,
      returnedQty,
      pendingQty,
      ratePaisePerInterval: ratePaise,
      activeOverstayIntervals: pendingQty > 0 ? currentIntervals : 0,
      grossPaise: itemGrossPaise
    };
  });

  const cappedChargePaise = maxCapPaise > 0
    ? Math.min(grossChargePaise, maxCapPaise)
    : grossChargePaise;

  const totalWaivedPaise = Array.isArray(deposit.waivers)
    ? deposit.waivers.reduce((sum, w) => sum + Math.max(0, Number(w?.amountPaise || 0)), 0)
    : 0;

  const totalPaidPaise = Array.isArray(deposit.payments)
    ? deposit.payments.reduce((sum, p) => sum + Math.max(0, Number(p?.amountPaise || 0)), 0)
    : 0;

  const netAfterWaiverPaise = Math.max(0, cappedChargePaise - totalWaivedPaise);
  const finalPayablePaise = Math.max(0, netAfterWaiverPaise - totalPaidPaise);
  const remainingGraceSeconds = graceEndMs !== null && effectiveCollectionTimeMs < graceEndMs
    ? Math.max(0, Math.ceil((graceEndMs - effectiveCollectionTimeMs) / 1000))
    : 0;

  const isOverdue = totalPendingQty > 0 && graceEndMs !== null && effectiveCollectionTimeMs > graceEndMs;

  return {
    depositId: deposit.depositId,
    originalDeadlineUtc: originalDeadlineMs !== null ? new Date(originalDeadlineMs).toISOString() : null,
    extensionMinutes,
    effectiveDeadlineUtc: effectiveDeadlineMs !== null ? new Date(effectiveDeadlineMs).toISOString() : null,
    gracePeriodMinutes: graceMinutes,
    graceEndUtc: graceEndMs !== null ? new Date(graceEndMs).toISOString() : null,
    intervalMinutes,
    queuePausedAtUtc: queuePausedMs !== null ? new Date(queuePausedMs).toISOString() : null,
    isQueuePaused: queuePausedMs !== null,
    effectiveCollectionTimeUtc: new Date(effectiveCollectionTimeMs).toISOString(),
    remainingGraceSeconds,
    chargeableDelayMs,
    chargeableDelayMinutes: Math.ceil(chargeableDelayMs / 60000),
    chargeableIntervals: currentIntervals,
    isOverdue,
    totalDepositedQty,
    totalReturnedQty,
    totalPendingQty,
    itemBreakdown,
    grossChargePaise,
    maxChargeCapPaise: maxCapPaise,
    capApplied: maxCapPaise > 0 && grossChargePaise > maxCapPaise,
    cappedChargePaise,
    totalWaivedPaise,
    totalPaidPaise,
    finalPayablePaise
  };
}

/**
 * Preview potential overstay fee rates from declared quantities during booking review.
 * Never persisted as real debt — marked clearly as estimate-only.
 */
function estimatePotentialOverstaySchedule(declaredItems = {}, policy = {}) {
  const snapshot = {
    gracePeriodMinutes: Number(policy.gracePeriodMinutes ?? 15),
    intervalMinutes: Math.max(1, Number(policy.intervalMinutes ?? 15)),
    ratesPaise: policy.ratesPaise || {
      phone: 500,
      backpack: 1000,
      luggage: 1000,
      suitcase: 1500
    },
    maxChargeCapPaise: Number(policy.maxChargeCapPaise ?? 50000)
  };

  const counts = {
    phone: Number(declaredItems.phoneCount ?? declaredItems.phone ?? 0),
    backpack: Number(declaredItems.backpackCount ?? declaredItems.backpack ?? 0),
    luggage: Number(declaredItems.otherLuggageCount ?? declaredItems.luggage ?? 0),
    suitcase: Number(declaredItems.suitcaseCount ?? declaredItems.suitcase ?? 0)
  };

  let perIntervalTotalPaise = 0;
  const categories = ['phone', 'backpack', 'luggage', 'suitcase'].map((cat) => {
    const qty = Math.max(0, counts[cat] || 0);
    const ratePaise = Math.max(0, Number(snapshot.ratesPaise[cat] || 0));
    const linePerIntervalPaise = qty * ratePaise;
    perIntervalTotalPaise += linePerIntervalPaise;
    return {
      category: cat,
      label: CATEGORY_LABELS[cat],
      declaredQty: qty,
      ratePaisePerInterval: ratePaise,
      perIntervalPaise: linePerIntervalPaise
    };
  });

  return {
    isEstimateOnly: true,
    freeUntilSlotEnd: policy.freeUntilSlotEnd !== false,
    gracePeriodMinutes: snapshot.gracePeriodMinutes,
    intervalMinutes: snapshot.intervalMinutes,
    maxChargeCapPaise: snapshot.maxChargeCapPaise,
    perIntervalTotalPaise,
    categories
  };
}

module.exports = {
  CATEGORY_LABELS,
  calculateDepositCharges,
  estimatePotentialOverstaySchedule
};
