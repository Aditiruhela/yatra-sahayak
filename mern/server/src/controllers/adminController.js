/**
 * adminController.js — Administration, Fairness Audit, Differential Privacy & Slot Reconciliation.
 *
 * WHY:
 * 1. Fairness Audit (GET /api/admin/fairness):
 *    Ensures compliance with temple quota rules: 65% onlineLimit vs 35% counter quota.
 *    Flags any slot where bookedCount > onlineLimit.
 * 2. Differential Privacy (GET /api/admin/privacy-count vs GET /api/public/privacy-count):
 *    Admin route returns real count and noisy estimates (eps=1 and eps=5).
 *    Public route NEVER returns the real count (privacy guarantee).
 * 3. Slot Reconciliation (GET /api/admin/reconcile):
 *    Compares stored slot.bookedCount with the sum of members in confirmed bookings.
 *    Detects drift (e.g. from server crash between reserve and family creation),
 *    and repairs slot counts when ?repair=true is specified, logging every repair to AuditLog.
 */

const Slot = require('../models/Slot');
const Family = require('../models/Family');
const AuditLog = require('../models/AuditLog');
const { getFairnessReport } = require('../services/fairnessService');
const { addLaplaceNoise, getTotalBookingsForDate, releaseCount } = require('../services/privacyService');
const { getKolkataTime } = require('../services/slotsEngine');

/**
 * GET /api/admin/fairness
 * Admin only — analyzes all slots for 65% online quota compliance and violations.
 */
async function getAdminFairness(req, res) {
  try {
    const report = await getFairnessReport();
    return res.json(report);
  } catch (err) {
    console.error('[getAdminFairness] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/admin/privacy-count
 * Admin only — exposes true count alongside Laplace-noised estimates (ε=1 high privacy, ε=5 low privacy).
 */
async function getAdminPrivacyCount(req, res) {
  try {
    const { todayStr } = getKolkataTime();
    const dateStr = req.query.date || req.query.date_str || todayStr;
    const realCount = await getTotalBookingsForDate(dateStr);

    const noisyHigh = addLaplaceNoise(realCount, 1.0, 1.0);
    const noisyLow = addLaplaceNoise(realCount, 5.0, 1.0);

    return res.json({
      date: dateStr,
      real_count: realCount,
      noisy_high_privacy: noisyHigh,
      noisy_low_privacy: noisyLow,
      epsilon_1: noisyHigh,
      epsilon_5: noisyLow
    });
  } catch (err) {
    console.error('[getAdminPrivacyCount] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/privacy-count & GET /api/public/privacy-count
 * Public route — NEVER returns true count.
 * Guaranteed Differential Privacy using Laplace noise.
 */
async function getPublicPrivacyCount(req, res) {
  try {
    const { todayStr } = getKolkataTime();
    const dateStr = req.query.date || req.query.date_str || todayStr;
    const realCount = await getTotalBookingsForDate(dateStr);

    // Windowed differential privacy release limits repeated-query averaging within one release window; privacy budget still composes across windows
    const publicNoisyCount = releaseCount(dateStr, realCount, 1.0);

    return res.json({
      date: dateStr,
      public_count: publicNoisyCount,
      label: 'estimate',
      privacy_protected: true
    });
  } catch (err) {
    console.error('[getPublicPrivacyCount] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/admin/reconcile
 * Admin only — compares stored slot bookedCount with confirmed booking headcount.
 * If ?repair=true, automatically repairs drifted slots and logs to AuditLog.
 */
async function reconcileSlotBookings(req, res) {
  try {
    const shouldRepair = req.query.repair === 'true';
    const targetDate = req.query.date || req.query.date_str;

    const slotQuery = targetDate ? { date: targetDate } : {};
    const slots = await Slot.find(slotQuery);

    const discrepancies = [];
    let repairedCount = 0;

    for (const slot of slots) {
      const date = slot.date;
      const slotCode = slot.slotCode || slot.slotId;

      // Find all confirmed bookings for this specific slot
      const families = await Family.find({
        bookings: {
          $elemMatch: {
            visitDate: date,
            slotId: slotCode,
            status: 'confirmed'
          }
        }
      });

      let actualConfirmedMembers = 0;
      for (const fam of families) {
        for (const b of fam.bookings || []) {
          if (b.visitDate === date && b.slotId === slotCode && b.status === 'confirmed') {
            actualConfirmedMembers += (fam.members || []).length;
          }
        }
      }

      const storedCount = slot.bookedCount || 0;
      if (storedCount !== actualConfirmedMembers) {
        const drift = storedCount - actualConfirmedMembers;
        discrepancies.push({
          slotId: slot.slotKey || `${date}_${slotCode}`,
          date,
          slotCode,
          storedBookedCount: storedCount,
          actualConfirmedMembers,
          drift
        });

        if (shouldRepair) {
          slot.bookedCount = actualConfirmedMembers;
          slot.updatedAt = new Date();
          await slot.save();
          repairedCount++;

          // Write audit trail entry for each repaired slot
          await AuditLog.create({
            actorId: req.user?.id || req.user?.userId || 'admin',
            actorEmail: req.user?.email || req.user?.username || 'admin@yatrasahayak.in',
            actorRole: req.user?.role || 'admin',
            action: 'RECONCILE_REPAIR',
            targetType: 'Slot',
            targetId: slot.slotKey || `${date}_${slotCode}`,
            details: {
              date,
              slotCode,
              previousBookedCount: storedCount,
              repairedBookedCount: actualConfirmedMembers,
              drift
            },
            timestamp: new Date()
          }).catch(err => console.warn('[AuditLog] Reconcile repair log failed:', err.message));
        }
      }
    }

    return res.json({
      reconciledAt: new Date().toISOString(),
      slotsAudited: slots.length,
      discrepanciesCount: discrepancies.length,
      discrepancies,
      repaired: shouldRepair,
      repairedCount
    });
  } catch (err) {
    console.error('[reconcileSlotBookings] Error:', err);
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  getAdminFairness,
  getAdminPrivacyCount,
  getPublicPrivacyCount,
  reconcileSlotBookings
};
