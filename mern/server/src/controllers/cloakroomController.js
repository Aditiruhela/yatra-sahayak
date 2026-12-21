/**
 * cloakroomController.js — Smart Cloakroom Locker Allocation, Deposits, Waivers,
 * Simulated Payments, Partial/Full Releases, and Admin Locker/Policy Management.
 *
 * All monetary amounts are handled in integer paise using server-authoritative UTC clocks.
 */

const crypto = require('crypto');
const Locker = require('../models/Locker');
const CloakroomDeposit = require('../models/CloakroomDeposit');
const Family = require('../models/Family');
const AuditLog = require('../models/AuditLog');
const { runWithOptionalTransaction } = require('../config/db');
const {
  getKolkataTime,
  addDaysToDateStr,
  resolveSlotDefById,
  getSlotTimeBounds
} = require('../services/slotsEngine');
const { verifyQr } = require('../services/qrService');
const {
  summarizeFamilyDeclaredItems,
  validateVerifiedDepositItems
} = require('../services/itemValidationService');
const {
  getActiveStoragePolicy,
  buildPolicySnapshot,
  updateActiveStoragePolicy
} = require('../services/cloakroomPolicyService');
const {
  calculateDepositCharges,
  estimatePotentialOverstaySchedule
} = require('../services/cloakroomBillingService');
const {
  generateStrongCollectionPin,
  hashCollectionPin,
  generateCollectionQr,
  verifyAndConsumeCollectionAuthorization,
  sanitizeDepositForDevotee
} = require('../services/cloakroomCredentialService');
const { notifyOccupancyChange } = require('../services/occupancyService');
const { isVerifiedAccountOwner } = require('../services/pinSecurityService');

const ITEM_CATEGORIES = ['phone', 'backpack', 'luggage', 'suitcase'];

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildDepositIdMatcher(depositId) {
  const id = String(depositId || '').trim();
  return new RegExp(`^${escapeRegex(id)}(?:#L\\d+)?$`);
}

/**
 * Read-only check for legacy pre-existing unique `activeDepositId` index on `lockers`.
 * Never mutates or drops live database indexes.
 */
async function inspectLockerActiveDepositIndex() {
  try {
    const indexes = await Locker.collection.indexes();
    const match = (indexes || []).find(
      idx => idx && idx.key && idx.key.activeDepositId === 1
    );
    return {
      exists: Boolean(match),
      isUnique: Boolean(match && match.unique),
      indexName: match?.name || 'activeDepositId_1'
    };
  } catch {
    return { exists: false, isUnique: false, indexName: 'activeDepositId_1' };
  }
}

function computeScheduledDeadlineUtc(visitDate, slotId) {
  const slotDef = resolveSlotDefById(visitDate, slotId);
  if (slotDef) {
    const bounds = getSlotTimeBounds(visitDate, slotDef);
    if (bounds && bounds.endMs) {
      return {
        deadlineDate: new Date(bounds.endMs),
        slotLabel: slotDef.label
      };
    }
  }
  const fallbackEndMs = Date.parse(`${visitDate}T23:59:59+05:30`);
  return {
    deadlineDate: new Date(Number.isFinite(fallbackEndMs) ? fallbackEndMs : Date.now() + 3600000),
    slotLabel: slotId
  };
}

function isBookingEligibleForCloakroom(family, booking) {
  return Boolean(family && booking && booking.status === 'confirmed' && booking.checkStatus !== 'checked_out');
}

function buildDepositReceiptPayload(depObj, billing, extras = {}) {
  return {
    isDemoSimulatedNotice: 'DEMO / SIMULATED PAYMENT MODE — NO REAL MONEY OR GATEWAY INVOLVED',
    depositId: depObj.depositId,
    familyCode: depObj.familyCode,
    bookingId: depObj.bookingId,
    visitDate: depObj.visitDate,
    slotId: depObj.slotId,
    slotLabel: depObj.slotLabel,
    status: depObj.status,
    paymentStatus: depObj.paymentStatus,
    depositedAt: depObj.depositedAt,
    originalDeadlineUtc: billing.originalDeadlineUtc,
    effectiveDeadlineUtc: billing.effectiveDeadlineUtc,
    gracePeriodMinutes: billing.gracePeriodMinutes,
    graceEndUtc: billing.graceEndUtc,
    queuePausedAtUtc: billing.queuePausedAtUtc,
    effectiveCollectionTimeUtc: billing.effectiveCollectionTimeUtc,
    chargeableDelayMinutes: billing.chargeableDelayMinutes,
    chargeableIntervals: billing.chargeableIntervals,
    assignedLockers: (depObj.assignedLockers || []).map(l => ({
      lockerNumber: l.lockerNumber,
      sizeCategory: l.sizeCategory,
      counterLocation: l.counterLocation,
      releasedAt: l.releasedAt || null
    })),
    itemBreakdown: billing.itemBreakdown,
    grossChargePaise: billing.grossChargePaise,
    maxChargeCapPaise: billing.maxChargeCapPaise,
    capApplied: billing.capApplied,
    cappedChargePaise: billing.cappedChargePaise,
    totalWaivedPaise: billing.totalWaivedPaise,
    totalPaidPaise: billing.totalPaidPaise,
    finalPayablePaise: billing.finalPayablePaise,
    extensions: depObj.extensions || [],
    waivers: depObj.waivers || [],
    payments: depObj.payments || [],
    collectionQrVersion: depObj.collectionQrVersion,
    ...extras
  };
}

/**
 * Resolve compatible available lockers either from explicit staff selection OR
 * automatic optimal selection covering item quantities and categories.
 */
async function selectLockersForItems({
  actualCounts,
  requestedLockerIds = [],
  requestedLockerNumbers = [],
  session = null
}) {
  const totalItems = ITEM_CATEGORIES.reduce((s, c) => s + (actualCounts[c] || 0), 0);
  const activeCategories = ITEM_CATEGORIES.filter(c => (actualCounts[c] || 0) > 0);
  const qOpts = session ? { session } : {};

  if (requestedLockerIds.length > 0 || requestedLockerNumbers.length > 0) {
    const filter = requestedLockerIds.length > 0
      ? { _id: { $in: requestedLockerIds } }
      : { lockerNumber: { $in: requestedLockerNumbers.map(n => String(n).toUpperCase().trim()) } };

    const chosen = await Locker.find(filter, null, qOpts);
    const expectedCount = requestedLockerIds.length || requestedLockerNumbers.length;
    if (chosen.length !== expectedCount) {
      return { ok: false, status: 404, error: 'One or more requested lockers were not found.' };
    }

    for (const lk of chosen) {
      if (lk.status === 'maintenance') {
        return { ok: false, status: 409, error: `Locker ${lk.lockerNumber} is currently under maintenance.` };
      }
      if (lk.status !== 'available') {
        return { ok: false, status: 409, error: `Locker ${lk.lockerNumber} is already occupied.` };
      }
    }

    const totalCapacity = chosen.reduce((s, lk) => s + (lk.maxItems || 0), 0);
    if (totalCapacity < totalItems) {
      return {
        ok: false,
        status: 400,
        error: `Selected lockers only hold ${totalCapacity} items, but ${totalItems} physical items require storage.`
      };
    }

    for (const cat of activeCategories) {
      const hasCompat = chosen.some(lk => Array.isArray(lk.compatibleCategories) && lk.compatibleCategories.includes(cat));
      if (!hasCompat) {
        return {
          ok: false,
          status: 400,
          error: `Selected lockers do not support item category "${cat}". Choose a compatible locker size.`
        };
      }
    }

    return { ok: true, lockers: chosen };
  }

  // Automatic optimal allocation: prefer smallest compatible available lockers
  const available = await Locker.find({ status: 'available' }, null, qOpts).sort({ maxItems: 1, lockerNumber: 1 });
  if (available.length === 0) {
    return {
      ok: false,
      status: 409,
      error: 'Cloakroom lockers are at full capacity. Please place lockers in service or await collection.'
    };
  }

  const sizeRank = { small: 1, medium: 2, large: 3, xl: 4 };
  const selected = [];
  const usedIds = new Set();

  // First ensure every active category (largest first: suitcase -> luggage -> backpack -> phone) has a compatible locker
  for (const cat of ['suitcase', 'luggage', 'backpack', 'phone']) {
    if (!actualCounts[cat] || actualCounts[cat] <= 0) continue;
    const alreadyCovered = selected.some(lk => lk.compatibleCategories.includes(cat));
    if (alreadyCovered) continue;

    const match = available
      .filter(lk => !usedIds.has(String(lk._id)) && lk.compatibleCategories.includes(cat))
      .sort((a, b) => (sizeRank[a.sizeCategory] || 2) - (sizeRank[b.sizeCategory] || 2))[0];

    if (!match) {
      return {
        ok: false,
        status: 409,
        error: `No available lockers compatible with "${cat}" storage remain at this time.`
      };
    }
    selected.push(match);
    usedIds.add(String(match._id));
  }

  let capSum = selected.reduce((s, lk) => s + (lk.maxItems || 0), 0);
  while (capSum < totalItems) {
    const nextLk = available.find(
      lk => !usedIds.has(String(lk._id)) && lk.compatibleCategories.some(c => activeCategories.includes(c))
    );
    if (!nextLk) {
      return {
        ok: false,
        status: 409,
        error: `Insufficient free locker capacity: ${capSum} slots available for ${totalItems} items.`
      };
    }
    selected.push(nextLk);
    usedIds.add(String(nextLk._id));
    capSum += nextLk.maxItems || 0;
  }

  return { ok: true, lockers: selected };
}

/**
 * GET /api/cloakroom/policy/public
 * Public view of active StoragePolicy rates and grace period (no sensitive data).
 */
async function getPublicStoragePolicy(req, res) {
  try {
    const policy = await getActiveStoragePolicy();
    const preview = estimatePotentialOverstaySchedule({}, policy);
    return res.json({
      success: true,
      policy: {
        version: policy.version || 1,
        freeUntilSlotEnd: policy.freeUntilSlotEnd !== false,
        gracePeriodMinutes: policy.gracePeriodMinutes ?? 15,
        intervalMinutes: policy.intervalMinutes ?? 15,
        ratesPaise: policy.ratesPaise,
        maxChargeCapPaise: policy.maxChargeCapPaise
      },
      preview
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/cloakroom/lookup-booking
 * Staff scans a Booking QR / enters Family Code before accepting physical items.
 */
async function lookupBookingForCloakroom(req, res) {
  try {
    const { rawCode, visitDateOverride } = req.body || {};
    const verification = verifyQr(rawCode, true);
    const parsedCode = verification.valid
      ? verification.familyCode
      : String(rawCode || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().trim().slice(0, 6);

    if (!parsedCode) {
      return res.status(400).json({ error: 'Valid booking QR or 6-character Family Code is required.' });
    }

    const family = await Family.findOne({ familyCode: parsedCode }).lean();
    if (!family) {
      return res.status(404).json({ error: `Booking family "${parsedCode}" not found.` });
    }

    const kolkata = getKolkataTime();
    const targetDate = visitDateOverride || verification.visitDate || kolkata.todayStr;
    const prevDate = addDaysToDateStr(kolkata.todayStr, -1);

    const todayAndSpillover = (family.bookings || []).filter(bk => {
      if (verification.bookingId && bk.bookingId === verification.bookingId) return true;
      if (bk.visitDate === targetDate) return true;
      if (!visitDateOverride && kolkata.currentHour < 7 && bk.visitDate === prevDate) return true;
      return false;
    });

    // If counter staff entered a manual Family Code without QR date and the family
    // has no slot today, surface confirmed upcoming bookings so counter intake and demos work.
    const eligibleBookings = todayAndSpillover.length > 0
      ? todayAndSpillover
      : (family.bookings || [])
          .filter(bk => !visitDateOverride && !verification.visitDate && bk.status === 'confirmed' && bk.visitDate >= prevDate)
          .sort((a, b) => a.visitDate.localeCompare(b.visitDate));

    const bookingIds = eligibleBookings.map(b => b.bookingId);
    const existingDeposits = await CloakroomDeposit.find({ bookingId: { $in: bookingIds } }).lean();
    const depositByBookingId = new Map();
    for (const dep of existingDeposits) {
      if (!depositByBookingId.has(dep.bookingId) || dep.status !== 'returned') {
        depositByBookingId.set(dep.bookingId, dep);
      }
    }

    const availableLockers = await Locker.find({ status: 'available' })
      .sort({ counterLocation: 1, lockerNumber: 1 })
      .lean();

    const now = new Date();
    return res.json({
      success: true,
      family: {
        familyCode: family.familyCode,
        familyName: family.familyName,
        leadPhone: family.leadPhone,
        members: family.members || []
      },
      bookings: eligibleBookings.map(bk => {
        const declared = summarizeFamilyDeclaredItems(family, bk);
        const deadlineInfo = computeScheduledDeadlineUtc(bk.visitDate, bk.slotId);
        const activeDeposit = depositByBookingId.get(bk.bookingId) || null;
        return {
          bookingId: bk.bookingId,
          visitDate: bk.visitDate,
          slotId: bk.slotId,
          slotLabel: deadlineInfo.slotLabel,
          scheduledDeadlineUtc: deadlineInfo.deadlineDate.toISOString(),
          status: bk.status,
          checkStatus: bk.checkStatus,
          depositStatus: bk.depositStatus || 'none',
          eligibleForNewDeposit: isBookingEligibleForCloakroom(family, bk) && (!activeDeposit || activeDeposit.status === 'returned'),
          declaredItems: declared,
          activeDeposit: activeDeposit
            ? sanitizeDepositForDevotee(activeDeposit, calculateDepositCharges(activeDeposit, now))
            : null
        };
      }),
      availableLockers
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/cloakroom/deposits
 * Atomic physical deposit confirmation, locker allocation, policy snapshot, & receipt issue.
 */
async function createDeposit(req, res) {
  try {
    const {
      familyCode: rawCode,
      bookingId,
      actualItems,
      correctionReason,
      conditionNotes = '',
      lockerIds = [],
      lockerNumbers = [],
      depositorMemberIndices = [],
      idempotencyKey
    } = req.body || {};

    if (!rawCode || !bookingId) {
      return res.status(400).json({ error: 'familyCode and bookingId are required.' });
    }

    const familyCode = String(rawCode).toUpperCase().trim();
    const cleanIdempotencyKey = idempotencyKey ? String(idempotencyKey).trim() : null;

    // 1. Pre-check idempotent replay
    if (cleanIdempotencyKey) {
      const existingByKey = await CloakroomDeposit.findOne({ idempotencyKey: cleanIdempotencyKey }).lean();
      if (existingByKey) {
        const billing = calculateDepositCharges(existingByKey, new Date());
        return res.status(200).json({
          success: true,
          idempotentReplay: true,
          deposit: sanitizeDepositForDevotee(existingByKey, billing),
          receipt: buildDepositReceiptPayload(existingByKey, billing),
          message: 'Deposit already recorded for this request.'
        });
      }
    }

    const family = await Family.findOne({ familyCode });
    if (!family) {
      return res.status(404).json({ error: `Family "${familyCode}" not found.` });
    }

    const booking = (family.bookings || []).find(b => b.bookingId === bookingId);
    if (!booking) {
      return res.status(404).json({ error: 'Booking not found under this family.' });
    }
    if (booking.status !== 'confirmed') {
      return res.status(400).json({ error: 'Cancelled bookings cannot open a cloakroom deposit.' });
    }

    const itemCheck = validateVerifiedDepositItems(actualItems || {});
    if (!itemCheck.valid) {
      return res.status(400).json({ error: itemCheck.error });
    }

    const declared = summarizeFamilyDeclaredItems(family, booking);
    const hasDiscrepancy = ITEM_CATEGORIES.some(c => (declared[c] || 0) !== (itemCheck.counts[c] || 0));
    if (hasDiscrepancy && (!correctionReason || String(correctionReason).trim().length < 3)) {
      return res.status(400).json({
        error: 'Physical quantities differ from visitor declaration; please provide an audit reason for the correction.'
      });
    }

    const existingActive = await CloakroomDeposit.findOne({
      bookingId: booking.bookingId,
      status: { $ne: 'returned' }
    }).lean();
    if (existingActive) {
      return res.status(409).json({
        error: `An active cloakroom deposit (${existingActive.depositId}) already exists for booking ${booking.bookingId}.`
      });
    }

    const policy = await getActiveStoragePolicy();
    const policySnapshot = buildPolicySnapshot(policy);
    const { deadlineDate, slotLabel } = computeScheduledDeadlineUtc(booking.visitDate, booking.slotId);
    const depositId = `DEP-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const plainCollectionPin = generateStrongCollectionPin();
    const pinHash = await hashCollectionPin(plainCollectionPin);
    const initialCollectionQr = generateCollectionQr({
      depositId,
      familyCode: family.familyCode,
      bookingId: booking.bookingId,
      credVersion: 1
    });

    const actorId = String(req.user?.id || req.user?.userId || 'staff');
    const actorRole = String(req.user?.role || 'staff');
    const actorName = String(req.user?.name || req.user?.username || 'Mandir Sevadar');

    let createdDepositDoc = null;
    const claimedLockerIds = [];

    try {
      await runWithOptionalTransaction(async (session) => {
        const sOpt = session ? { session } : {};
        const selection = await selectLockersForItems({
          actualCounts: itemCheck.counts,
          requestedLockerIds: Array.isArray(lockerIds) ? lockerIds : [],
          requestedLockerNumbers: Array.isArray(lockerNumbers) ? lockerNumbers : [],
          session
        });

        if (!selection.ok) {
          const err = new Error(selection.error);
          err.httpStatus = selection.status || 409;
          throw err;
        }

        // Read-only check so a pre-existing legacy unique `activeDepositId` index cannot break
        // multi-locker deposits even before manual index migration runs.
        const activeDepIndexInfo = await inspectLockerActiveDepositIndex();

        // Atomically reserve each locker
        const assignedLockers = [];
        for (let lkIdx = 0; lkIdx < selection.lockers.length; lkIdx += 1) {
          const lk = selection.lockers[lkIdx];
          const lockerActiveDepositTag = lkIdx > 0 && activeDepIndexInfo.isUnique
            ? `${depositId}#L${lkIdx + 1}`
            : depositId;
          const claimed = await Locker.findOneAndUpdate(
            { _id: lk._id, status: 'available' },
            {
              $set: {
                status: 'occupied',
                activeDepositId: lockerActiveDepositTag,
                assignedFamilyCode: family.familyCode,
                assignedBookingId: booking.bookingId,
                updatedBy: actorId,
                updatedAt: new Date()
              }
            },
            { new: true, ...(session ? { session } : {}) }
          );

          if (!claimed) {
            const err = new Error(`Locker ${lk.lockerNumber} was assigned concurrently. Please retry.`);
            err.httpStatus = 409;
            throw err;
          }
          claimedLockerIds.push(claimed._id);
          assignedLockers.push({
            lockerId: claimed._id,
            lockerNumber: claimed.lockerNumber,
            sizeCategory: claimed.sizeCategory,
            counterLocation: claimed.counterLocation,
            releasedAt: null
          });
        }

        // Map each category to a compatible assigned locker
        const lockerForCat = (cat) => {
          const matched = assignedLockers.find((a, idx) => {
            const lk = selection.lockers[idx];
            return Array.isArray(lk.compatibleCategories) && lk.compatibleCategories.includes(cat);
          });
          return matched ? matched.lockerNumber : assignedLockers[0].lockerNumber;
        };

        const storageItems = ITEM_CATEGORIES
          .filter(cat => itemCheck.counts[cat] > 0)
          .map((cat, idx) => ({
            itemId: `${depositId}-ITM-${idx + 1}`,
            category: cat,
            depositedQty: itemCheck.counts[cat],
            returnedQty: 0,
            pendingQty: itemCheck.counts[cat],
            conditionNote: String(conditionNotes || '').trim(),
            lockerNumber: lockerForCat(cat),
            returnEvents: []
          }));

        const depositorIndices = Array.isArray(depositorMemberIndices) && depositorMemberIndices.length > 0
          ? depositorMemberIndices.filter(n => Number.isInteger(n) && n >= 0 && family.members[n])
          : family.members.map((_, idx) => idx);
        const depositorNames = depositorIndices.map(i => family.members[i]?.name).filter(Boolean);

        const [created] = await CloakroomDeposit.create(
          [{
            depositId,
            familyCode: family.familyCode,
            bookingId: booking.bookingId,
            familyId: family._id,
            visitDate: booking.visitDate,
            slotId: booking.slotId,
            slotLabel,
            depositorNames,
            depositorMemberIndices: depositorIndices,
            declaredItemsSnapshot: declared,
            actualItemsSnapshot: itemCheck.counts,
            items: storageItems,
            assignedLockers,
            staffId: actorId,
            staffName: actorName,
            correctionReason: String(correctionReason || '').trim(),
            conditionNotes: String(conditionNotes || '').trim(),
            depositedAt: new Date(),
            scheduledDeadlineUtc: deadlineDate,
            policySnapshot,
            collectionPinHash: pinHash,
            collectionQrVersion: 1,
            credentialHistory: [{
              version: 1,
              issuedAt: new Date(),
              reason: 'Initial deposit creation',
              issuedBy: actorId
            }],
            status: 'active',
            paymentStatus: 'no_dues',
            auditEvents: [{
              action: 'DEPOSIT_CREATED',
              actorId,
              actorRole,
              reason: hasDiscrepancy ? String(correctionReason).trim() : 'Matched visitor declaration',
              details: {
                lockers: assignedLockers.map(l => l.lockerNumber),
                actualItems: itemCheck.counts
              },
              timestamp: new Date()
            }],
            activeBookingKey: booking.bookingId,
            ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey } : {})
          }],
          sOpt
        );

        await Family.updateOne(
          { _id: family._id, 'bookings.bookingId': booking.bookingId },
          { $set: { 'bookings.$.depositStatus': 'deposited' } },
          sOpt
        );

        createdDepositDoc = created;
      });
    } catch (txErr) {
      // Compensating release when running on standalone MongoDB without replica set session rollback
      if (claimedLockerIds.length > 0) {
        await Locker.updateMany(
          { _id: { $in: claimedLockerIds }, activeDepositId: buildDepositIdMatcher(depositId) },
          {
            $set: { status: 'available', assignedFamilyCode: null, assignedBookingId: null, updatedAt: new Date() },
            $unset: { activeDepositId: '' }
          }
        ).catch(() => {});
      }

      if (txErr.httpStatus) {
        return res.status(txErr.httpStatus).json({ error: txErr.message });
      }
      if (txErr.code === 11000) {
        if (cleanIdempotencyKey && String(txErr.message).includes('idempotencyKey')) {
          const replay = await CloakroomDeposit.findOne({ idempotencyKey: cleanIdempotencyKey }).lean();
          if (replay) {
            const billing = calculateDepositCharges(replay, new Date());
            return res.status(200).json({
              success: true,
              idempotentReplay: true,
              deposit: sanitizeDepositForDevotee(replay, billing),
              receipt: buildDepositReceiptPayload(replay, billing)
            });
          }
        }
        return res.status(409).json({ error: 'Concurrent locker or active booking deposit conflict. Please refresh and retry.' });
      }
      throw txErr;
    }

    await AuditLog.create({
      actorId,
      actorEmail: req.user?.email || req.user?.username || 'staff@yatrasahayak.in',
      actorRole,
      action: 'CLOAKROOM_DEPOSIT_CREATED',
      targetType: 'CloakroomDeposit',
      targetId: depositId,
      details: {
        familyCode: family.familyCode,
        bookingId: booking.bookingId,
        lockers: createdDepositDoc.assignedLockers.map(l => l.lockerNumber),
        totalItems: itemCheck.totalItems,
        hasDiscrepancy
      },
      timestamp: new Date()
    }).catch(() => {});

    notifyOccupancyChange();

    const depObj = createdDepositDoc.toObject();
    const billing = calculateDepositCharges(depObj, new Date());
    const safeDeposit = sanitizeDepositForDevotee(depObj, billing);

    return res.status(201).json({
      success: true,
      deposit: safeDeposit,
      receipt: buildDepositReceiptPayload(depObj, billing, {
        collectionPinOnce: plainCollectionPin,
        collectionQrOnce: initialCollectionQr.qrString,
        securityNotice: 'Print or hand over this Collection PIN & Collection QR safely. Do NOT lose this receipt inside a deposited phone.'
      })
    });
  } catch (err) {
    console.error('[createDeposit Error]', err);
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/cloakroom/lockers
 * Staff/Admin locker inventory filterable by status/size/counter.
 */
async function listLockers(req, res) {
  try {
    const filter = {};
    if (req.query.status && ['available', 'occupied', 'maintenance'].includes(req.query.status)) {
      filter.status = req.query.status;
    }
    if (req.query.sizeCategory && ['small', 'medium', 'large', 'xl'].includes(req.query.sizeCategory)) {
      filter.sizeCategory = req.query.sizeCategory;
    }
    if (req.query.counterLocation) {
      filter.counterLocation = String(req.query.counterLocation).trim();
    }

    const lockers = await Locker.find(filter).sort({ counterLocation: 1, lockerNumber: 1 }).lean();
    return res.json({ success: true, count: lockers.length, lockers });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/cloakroom/deposits
 * Staff/Admin queue views & paginated search (active | overdue | pending_collection | partial_return | completed | all).
 */
async function listDeposits(req, res) {
  try {
    const view = String(req.query.view || 'all').toLowerCase();
    const q = String(req.query.q || '').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const now = new Date();

    const filter = {};
    if (view === 'active') {
      filter.status = { $in: ['active', 'queued_for_collection', 'partial_return'] };
    } else if (view === 'pending_collection') {
      filter.status = { $in: ['queued_for_collection', 'partial_return'] };
    } else if (view === 'partial_return') {
      filter.status = 'partial_return';
    } else if (view === 'completed') {
      filter.status = 'returned';
    } else if (view === 'overdue') {
      filter.status = { $in: ['active', 'queued_for_collection', 'partial_return'] };
    }

    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { depositId: rx },
        { bookingId: rx },
        { familyCode: rx },
        { 'assignedLockers.lockerNumber': rx }
      ];
    }

    let docs = await CloakroomDeposit.find(filter)
      .sort({ createdAt: -1 })
      .skip(view === 'overdue' ? 0 : (page - 1) * limit)
      .limit(view === 'overdue' ? 300 : limit)
      .lean();

    let total = view === 'overdue' ? docs.length : await CloakroomDeposit.countDocuments(filter);

    let enriched = docs.map(d => sanitizeDepositForDevotee(d, calculateDepositCharges(d, now)));
    if (view === 'overdue') {
      const overdueOnly = enriched.filter(d => d.billing?.isOverdue);
      total = overdueOnly.length;
      enriched = overdueOnly.slice((page - 1) * limit, page * limit);
    }

    return res.json({
      success: true,
      page,
      limit,
      total,
      deposits: enriched
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/cloakroom/deposits/:depositId
 * Retrieve single deposit details (Staff/Admin OR verified owner).
 */
async function getDepositById(req, res) {
  try {
    const dep = await CloakroomDeposit.findOne({ depositId: String(req.params.depositId || '').trim() }).lean();
    if (!dep) {
      return res.status(404).json({ error: 'Cloakroom deposit not found.' });
    }

    const role = req.user?.role === 'visitor' ? 'pilgrim' : req.user?.role;
    if (!['staff', 'admin'].includes(role)) {
      if (req.user?.scope === 'booking_access') {
        if ((req.user.familyCode || '').toUpperCase() !== dep.familyCode) {
          return res.status(403).json({ error: 'Access denied: This deposit receipt belongs to another family pass.' });
        }
      } else {
        const fam = await Family.findById(dep.familyId).lean();
        const actorId = req.user?.id || req.user?.userId;
        if (!(await isVerifiedAccountOwner(actorId, fam))) {
          return res.status(403).json({ error: 'Access denied: You do not own this cloakroom deposit.' });
        }
      }
    }

    const billing = calculateDepositCharges(dep, new Date());
    return res.json({
      success: true,
      deposit: sanitizeDepositForDevotee(dep, billing),
      receipt: buildDepositReceiptPayload(dep, billing)
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/cloakroom/my-deposits
 * Devotee dashboard: automatically loads own verified deposits with live charge breakdown.
 */
async function getMyDeposits(req, res) {
  try {
    let filter = null;
    if (req.user?.scope === 'booking_access') {
      const code = (req.user.familyCode || '').toUpperCase().trim();
      if (!code) return res.status(403).json({ error: 'Access denied.' });
      filter = { familyCode: code };
    } else {
      const actorId = req.user?.id || req.user?.userId;
      if (!actorId) return res.status(401).json({ error: 'Sign-in required.' });
      const User = require('../models/User');
      const user = await User.findById(actorId).lean();
      if (!user) return res.status(401).json({ error: 'Account not found.' });

      const ownershipClauses = [{ userId: user._id }];
      if (user.familyCode) {
        ownershipClauses.push({
          familyCode: user.familyCode.toUpperCase().trim(),
          $or: [{ userId: null }, { userId: { $exists: false } }, { userId: user._id }]
        });
      }
      if (user.isPhoneVerified && user.phone && /^\d{10}$/.test(user.phone)) {
        ownershipClauses.push({
          leadPhone: user.phone.trim(),
          $or: [{ userId: null }, { userId: { $exists: false } }, { userId: user._id }]
        });
      }
      if (user.isEmailVerified && user.email) {
        ownershipClauses.push({
          ownerEmail: user.email.toLowerCase().trim(),
          $or: [{ userId: null }, { userId: { $exists: false } }, { userId: user._id }]
        });
      }

      const families = await Family.find({ $or: ownershipClauses }, { familyCode: 1 }).lean();
      const codes = families.map(f => f.familyCode);
      if (codes.length === 0) return res.json({ success: true, deposits: [] });
      filter = { familyCode: { $in: Array.from(new Set(codes)) } };
    }

    const now = new Date();
    const docs = await CloakroomDeposit.find(filter).sort({ createdAt: -1 }).limit(50).lean();
    const deposits = docs.map(d => sanitizeDepositForDevotee(d, calculateDepositCharges(d, now)));
    return res.json({ success: true, deposits });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/cloakroom/deposits/:depositId/regenerate-receipt
 * Rotates Collection PIN & increments Collection QR version, revoking replaced credentials.
 */
async function regenerateReceipt(req, res) {
  try {
    const { reason = 'Receipt lost or re-issued at counter' } = req.body || {};
    const dep = await CloakroomDeposit.findOne({ depositId: String(req.params.depositId || '').trim() });
    if (!dep) return res.status(404).json({ error: 'Deposit not found.' });
    if (dep.status === 'returned') {
      return res.status(400).json({ error: 'Cannot regenerate collection receipt for an already returned deposit.' });
    }

    const actorId = String(req.user?.id || req.user?.userId || 'staff');
    const actorRole = String(req.user?.role || 'staff');
    const nextVersion = (dep.collectionQrVersion || 1) + 1;
    const newPin = generateStrongCollectionPin();
    const newPinHash = await hashCollectionPin(newPin);
    const newQr = generateCollectionQr({
      depositId: dep.depositId,
      familyCode: dep.familyCode,
      bookingId: dep.bookingId,
      credVersion: nextVersion
    });

    const now = new Date();
    for (const h of dep.credentialHistory || []) {
      if (!h.revokedAt) h.revokedAt = now;
    }
    dep.credentialHistory.push({
      version: nextVersion,
      issuedAt: now,
      reason: String(reason).trim(),
      issuedBy: actorId
    });
    dep.collectionQrVersion = nextVersion;
    dep.collectionPinHash = newPinHash;
    dep.pinAttemptCount = 0;
    dep.pinLockedUntil = null;
    dep.auditEvents.push({
      action: 'RECEIPT_REGENERATED',
      actorId,
      actorRole,
      reason: String(reason).trim(),
      details: { newVersion: nextVersion },
      timestamp: now
    });

    await dep.save();

    await AuditLog.create({
      actorId,
      actorEmail: req.user?.email || req.user?.username || 'staff@yatrasahayak.in',
      actorRole,
      action: 'CLOAKROOM_RECEIPT_REGENERATED',
      targetType: 'CloakroomDeposit',
      targetId: dep.depositId,
      details: { newVersion: nextVersion, reason: String(reason).trim() },
      timestamp: now
    }).catch(() => {});

    const depObj = dep.toObject();
    const billing = calculateDepositCharges(depObj, now);
    return res.json({
      success: true,
      deposit: sanitizeDepositForDevotee(depObj, billing),
      receipt: buildDepositReceiptPayload(depObj, billing, {
        collectionPinOnce: newPin,
        collectionQrOnce: newQr.qrString,
        revokedPriorVersionsBefore: nextVersion
      })
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/cloakroom/deposits/:depositId/pause-queue
 * Records authoritative server queue arrival time so staff processing delays
 * never penalize pilgrims. Idempotent: preserves the earliest queue arrival time.
 */
async function pauseCollectionQueue(req, res) {
  try {
    const dep = await CloakroomDeposit.findOne({ depositId: String(req.params.depositId || '').trim() });
    if (!dep) return res.status(404).json({ error: 'Deposit not found.' });
    if (dep.status === 'returned') {
      return res.status(400).json({ error: 'Deposit has already been fully returned.' });
    }

    const now = new Date();
    const actorId = String(req.user?.id || req.user?.userId || 'staff');
    const actorRole = String(req.user?.role || 'staff');

    if (!dep.queuePausedAt) {
      dep.queuePausedAt = now;
      if (dep.status === 'active') dep.status = 'queued_for_collection';
      dep.auditEvents.push({
        action: 'COLLECTION_QUEUE_PAUSED',
        actorId,
        actorRole,
        reason: 'Visitor arrived at collection queue; billing clock paused',
        timestamp: now
      });
      await dep.save();
    }

    const depObj = dep.toObject();
    const billing = calculateDepositCharges(depObj, now);
    return res.json({
      success: true,
      deposit: sanitizeDepositForDevotee(depObj, billing),
      billing
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/cloakroom/deposits/:depositId/extend
 * Grants authorized operational deadline extension (queue/temple/medical/closure).
 */
async function grantOperationalExtension(req, res) {
  try {
    const { minutesAdded, reasonCategory, reasonDetail } = req.body || {};
    const mins = Number(minutesAdded);
    if (!Number.isFinite(mins) || !Number.isInteger(mins) || mins < 1 || mins > 1440) {
      return res.status(400).json({ error: 'minutesAdded must be an integer between 1 and 1440.' });
    }
    const validCategories = ['excessive_queue', 'temple_delay', 'medical_emergency', 'exceptional_closure'];
    if (!validCategories.includes(reasonCategory)) {
      return res.status(400).json({ error: 'Valid extension reasonCategory is required.' });
    }
    if (!reasonDetail || String(reasonDetail).trim().length < 5) {
      return res.status(400).json({ error: 'Operational extension requires an audit reasonDetail (min 5 characters).' });
    }

    const dep = await CloakroomDeposit.findOne({ depositId: String(req.params.depositId || '').trim() });
    if (!dep) return res.status(404).json({ error: 'Deposit not found.' });
    if (dep.status === 'returned') {
      return res.status(400).json({ error: 'Cannot extend an already returned deposit.' });
    }

    const actorId = String(req.user?.id || req.user?.userId || 'staff');
    const actorRole = String(req.user?.role || 'staff');
    const now = new Date();

    dep.extensions.push({
      extensionId: `EXT-${Date.now()}-${crypto.randomInt(10, 99)}`,
      minutesAdded: mins,
      reasonCategory,
      reasonDetail: String(reasonDetail).trim(),
      grantedBy: actorId,
      grantedRole: actorRole,
      grantedAt: now
    });
    dep.auditEvents.push({
      action: 'DEADLINE_EXTENDED',
      actorId,
      actorRole,
      reason: `${reasonCategory}: ${String(reasonDetail).trim()}`,
      details: { minutesAdded: mins },
      timestamp: now
    });

    await dep.save();

    await AuditLog.create({
      actorId,
      actorEmail: req.user?.email || req.user?.username || 'staff@yatrasahayak.in',
      actorRole,
      action: 'CLOAKROOM_EXTENSION_GRANTED',
      targetType: 'CloakroomDeposit',
      targetId: dep.depositId,
      details: { minutesAdded: mins, reasonCategory, reasonDetail: String(reasonDetail).trim() },
      timestamp: now
    }).catch(() => {});

    const depObj = dep.toObject();
    const billing = calculateDepositCharges(depObj, now);
    return res.json({
      success: true,
      deposit: sanitizeDepositForDevotee(depObj, billing),
      billing
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/cloakroom/deposits/:depositId/waive
 * Staff/Admin partial, full, or exception waiver with mandatory reason and policy cap check.
 */
async function applyWaiver(req, res) {
  try {
    const { waiverType = 'partial', amountPaise, reason } = req.body || {};
    if (!['partial', 'full', 'authorized_exception'].includes(waiverType)) {
      return res.status(400).json({ error: 'waiverType must be partial, full, or authorized_exception.' });
    }
    if (!reason || String(reason).trim().length < 5) {
      return res.status(400).json({ error: 'Waivers require a mandatory audit reason (min 5 characters).' });
    }

    const dep = await CloakroomDeposit.findOne({ depositId: String(req.params.depositId || '').trim() });
    if (!dep) return res.status(404).json({ error: 'Deposit not found.' });

    const policy = await getActiveStoragePolicy();
    const actorRole = String(req.user?.role || 'staff');
    const actorId = String(req.user?.id || req.user?.userId || 'staff');
    if (Array.isArray(policy.waiverAllowedRoles) && !policy.waiverAllowedRoles.includes(actorRole)) {
      return res.status(403).json({ error: 'Your role is not permitted to approve cloakroom waivers.' });
    }

    const now = new Date();
    const billing = calculateDepositCharges(dep.toObject(), now);
    if (billing.finalPayablePaise <= 0 && waiverType !== 'authorized_exception') {
      return res.status(400).json({ error: 'No payable balance remains to waive.' });
    }

    let waivePaise = waiverType === 'full' || waiverType === 'authorized_exception'
      ? billing.finalPayablePaise
      : Number(amountPaise);

    if (waiverType === 'partial') {
      if (!Number.isFinite(waivePaise) || !Number.isInteger(waivePaise) || waivePaise < 1) {
        return res.status(400).json({ error: 'Partial waiver amountPaise must be a positive integer.' });
      }
      if (waivePaise > billing.finalPayablePaise) {
        return res.status(400).json({ error: `Waiver (${waivePaise}p) cannot exceed payable balance (${billing.finalPayablePaise}p).` });
      }
    }

    if (actorRole === 'staff' && policy.staffMaxWaiverPaise != null && waivePaise > policy.staffMaxWaiverPaise) {
      return res.status(403).json({
        error: `Staff waiver limit (${policy.staffMaxWaiverPaise} paise) exceeded; admin approval required.`
      });
    }

    if (waivePaise > 0) {
      dep.waivers.push({
        waiverId: `WAV-${Date.now()}-${crypto.randomInt(10, 99)}`,
        amountPaise: waivePaise,
        waiverType,
        reason: String(reason).trim(),
        approvedBy: actorId,
        approvedRole: actorRole,
        approvedAt: now
      });
    }

    const remainingAfter = Math.max(0, billing.finalPayablePaise - waivePaise);
    dep.paymentStatus = waiverType === 'authorized_exception'
      ? 'exception_released'
      : (remainingAfter === 0 ? 'fully_waived' : 'partially_waived');

    dep.auditEvents.push({
      action: 'WAIVER_APPLIED',
      actorId,
      actorRole,
      reason: String(reason).trim(),
      details: { waiverType, amountPaise: waivePaise, remainingAfter },
      timestamp: now
    });

    await dep.save();

    await AuditLog.create({
      actorId,
      actorEmail: req.user?.email || req.user?.username || 'staff@yatrasahayak.in',
      actorRole,
      action: 'CLOAKROOM_WAIVER_APPLIED',
      targetType: 'CloakroomDeposit',
      targetId: dep.depositId,
      details: { waiverType, amountPaise: waivePaise, reason: String(reason).trim() },
      timestamp: now
    }).catch(() => {});

    const depObj = dep.toObject();
    const updatedBilling = calculateDepositCharges(depObj, now);
    return res.json({
      success: true,
      deposit: sanitizeDepositForDevotee(depObj, updatedBilling),
      receipt: buildDepositReceiptPayload(depObj, updatedBilling)
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/cloakroom/deposits/:depositId/pay-simulated
 * Academic demo settlement endpoint (DEMO / SIMULATED PAYMENT ONLY — idempotent).
 */
async function recordSimulatedPayment(req, res) {
  try {
    const { method = 'simulated_upi', idempotencyKey } = req.body || {};
    if (!['simulated_upi', 'simulated_cash', 'simulated_card_demo'].includes(method)) {
      return res.status(400).json({ error: 'Invalid simulated payment method.' });
    }

    const cleanIdem = idempotencyKey ? String(idempotencyKey).trim() : null;
    const dep = await CloakroomDeposit.findOne({ depositId: String(req.params.depositId || '').trim() });
    if (!dep) return res.status(404).json({ error: 'Deposit not found.' });

    const now = new Date();
    if (cleanIdem) {
      const existingPay = (dep.payments || []).find(p => p.idempotencyKey === cleanIdem);
      if (existingPay) {
        const depObj = dep.toObject();
        const billing = calculateDepositCharges(depObj, now);
        return res.status(200).json({
          success: true,
          idempotentReplay: true,
          payment: existingPay,
          deposit: sanitizeDepositForDevotee(depObj, billing),
          receipt: buildDepositReceiptPayload(depObj, billing)
        });
      }
    }

    const billing = calculateDepositCharges(dep.toObject(), now);
    if (billing.finalPayablePaise <= 0) {
      return res.status(409).json({
        error: 'No pending dues remain on this deposit (already settled, waived, or within grace period).'
      });
    }

    const actorId = String(req.user?.id || req.user?.userId || 'staff');
    const actorRole = String(req.user?.role || 'staff');
    const paymentEntry = {
      paymentId: `PAY-SIM-${Date.now()}-${crypto.randomInt(10, 99)}`,
      ...(cleanIdem ? { idempotencyKey: cleanIdem } : {}),
      mode: 'DEMO_SIMULATED',
      method,
      amountPaise: billing.finalPayablePaise,
      reference: `SIM-REF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      receiptNumber: `RCP-SIM-${Date.now().toString().slice(-6)}-${crypto.randomInt(10, 99)}`,
      settledBy: actorId,
      settledRole: actorRole,
      settledAt: now
    };

    const prevUpdatedMs = dep.updatedAt ? new Date(dep.updatedAt).getTime() : 0;
    const nextUpdatedAt = new Date(Math.max(now.getTime(), prevUpdatedMs + 1));

    const updated = await CloakroomDeposit.findOneAndUpdate(
      {
        _id: dep._id,
        updatedAt: dep.updatedAt,
        payments: { $size: (dep.payments || []).length },
        ...(cleanIdem ? { 'payments.idempotencyKey': { $ne: cleanIdem } } : {})
      },
      {
        $push: {
          payments: paymentEntry,
          auditEvents: {
            action: 'SIMULATED_PAYMENT_RECORDED',
            actorId,
            actorRole,
            reason: `Demo simulated settlement via ${method}`,
            details: { amountPaise: billing.finalPayablePaise, reference: paymentEntry.reference },
            timestamp: now
          }
        },
        $set: {
          paymentStatus: 'simulated_paid',
          updatedAt: nextUpdatedAt
        }
      },
      { new: true }
    );

    if (!updated) {
      const latestDep = await CloakroomDeposit.findById(dep._id).lean();
      if (!latestDep) {
        return res.status(404).json({ error: 'Deposit not found.' });
      }
      if (cleanIdem && (latestDep.payments || []).some(p => p.idempotencyKey === cleanIdem)) {
        const replayBilling = calculateDepositCharges(latestDep, now);
        return res.status(200).json({
          success: true,
          idempotentReplay: true,
          deposit: sanitizeDepositForDevotee(latestDep, replayBilling),
          receipt: buildDepositReceiptPayload(latestDep, replayBilling)
        });
      }
      const latestBilling = calculateDepositCharges(latestDep, now);
      if (latestBilling.finalPayablePaise <= 0) {
        return res.status(409).json({
          error: 'Duplicate payment prevented: deposit dues have already been settled or waived.'
        });
      }
      return res.status(409).json({
        error: 'Deposit state was modified concurrently. Please refresh dues and retry.'
      });
    }

    await AuditLog.create({
      actorId,
      actorEmail: req.user?.email || req.user?.username || 'staff@yatrasahayak.in',
      actorRole,
      action: 'CLOAKROOM_SIMULATED_PAYMENT',
      targetType: 'CloakroomDeposit',
      targetId: dep.depositId,
      details: { amountPaise: paymentEntry.amountPaise, reference: paymentEntry.reference, mode: 'DEMO_SIMULATED' },
      timestamp: now
    }).catch(() => {});

    const updatedObj = updated.toObject();
    const updatedBilling = calculateDepositCharges(updatedObj, now);
    return res.json({
      success: true,
      payment: paymentEntry,
      deposit: sanitizeDepositForDevotee(updatedObj, updatedBilling),
      receipt: buildDepositReceiptPayload(updatedObj, updatedBilling)
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * POST /api/cloakroom/deposits/:depositId/collect
 * Item-level partial OR full release with Collection QR/PIN/recovery verification,
 * settlement gate (bypassed only on authorized emergency exception), and atomic locker release.
 */
async function collectDepositItems(req, res) {
  try {
    const {
      returnAll = false,
      itemReturns = [],
      collectionPin,
      collectionQr,
      staffAssistedRecovery,
      emergencyExceptionRelease = false,
      emergencyReason = '',
      note = ''
    } = req.body || {};

    const dep = await CloakroomDeposit.findOne({ depositId: String(req.params.depositId || '').trim() });
    if (!dep) return res.status(404).json({ error: 'Deposit not found.' });
    if (dep.status === 'returned') {
      return res.status(409).json({ error: 'All items in this deposit have already been returned.' });
    }

    const family = await Family.findById(dep.familyId).lean();
    const now = new Date();
    const actorId = String(req.user?.id || req.user?.userId || 'staff');
    const actorRole = String(req.user?.role || 'staff');

    // 1. Validate requested return quantities before touching credentials or DB
    const plannedReturns = new Map();
    if (returnAll) {
      for (const item of dep.items) {
        if (item.pendingQty > 0) plannedReturns.set(item.itemId, item.pendingQty);
      }
    } else {
      if (!Array.isArray(itemReturns) || itemReturns.length === 0) {
        return res.status(400).json({ error: 'Specify items to return or pass returnAll: true.' });
      }
      for (const reqItem of itemReturns) {
        const qty = Number(reqItem.qty);
        if (!Number.isFinite(qty) || !Number.isInteger(qty) || qty < 1) {
          return res.status(400).json({ error: 'Return quantity must be a positive whole number.' });
        }
        const matched = dep.items.find(
          i => (reqItem.itemId && i.itemId === reqItem.itemId) || (!reqItem.itemId && reqItem.category && i.category === reqItem.category)
        );
        if (!matched) {
          return res.status(404).json({ error: `Item "${reqItem.itemId || reqItem.category}" not found in deposit.` });
        }
        const existingPlanned = plannedReturns.get(matched.itemId) || 0;
        if (existingPlanned + qty > matched.pendingQty) {
          return res.status(400).json({
            error: `Cannot return ${existingPlanned + qty} ${matched.category} items; only ${matched.pendingQty} pending.`
          });
        }
        plannedReturns.set(matched.itemId, existingPlanned + qty);
      }
    }

    if (plannedReturns.size === 0) {
      return res.status(400).json({ error: 'No pending items match the return request.' });
    }

    const totalPendingAfter = dep.items.reduce(
      (sum, item) => sum + (item.pendingQty - (plannedReturns.get(item.itemId) || 0)),
      0
    );
    const isFinalReturn = totalPendingAfter === 0;

    // 2. Check payment settlement BEFORE consuming single-use QR on final return
    const preBilling = calculateDepositCharges(dep.toObject(), now);
    if (isFinalReturn && preBilling.finalPayablePaise > 0) {
      if (emergencyExceptionRelease && String(emergencyReason).trim().length >= 5) {
        dep.waivers.push({
          waiverId: `EMG-${Date.now()}-${crypto.randomInt(10, 99)}`,
          amountPaise: preBilling.finalPayablePaise,
          waiverType: 'authorized_exception',
          reason: `Emergency exception release: ${String(emergencyReason).trim()}`,
          approvedBy: actorId,
          approvedRole: actorRole,
          approvedAt: now
        });
        dep.paymentStatus = 'exception_released';
      } else {
        return res.status(402).json({
          requiresSettlement: true,
          billing: preBilling,
          error: `Simulated overstay charge of INR ${(preBilling.finalPayablePaise / 100).toFixed(2)} must be settled or waived before releasing all remaining items.`
        });
      }
    }

    // 3. Verify collection authorization (Collection QR OR Collection PIN OR staff recovery)
    const authRes = await verifyAndConsumeCollectionAuthorization({
      deposit: dep,
      collectionPin,
      collectionQr,
      staffAssistedRecovery,
      actor: req.user,
      family
    });

    if (!authRes.authorized) {
      return res.status(authRes.status || 403).json({
        code: authRes.code,
        error: authRes.error
      });
    }

    // 4. Execute item updates + locker release inside atomic transaction (or compensating release)
    let nextCollectionQrOnce = null;
    let updatedDoc = null;

    await runWithOptionalTransaction(async (session) => {
      const sOpt = session ? { session } : {};
      const freshDep = await CloakroomDeposit.findOne({ _id: dep._id, status: { $ne: 'returned' } }, null, sOpt);
      if (!freshDep) {
        const err = new Error('Deposit was concurrently collected.');
        err.httpStatus = 409;
        throw err;
      }

      if (dep.waivers.length > freshDep.waivers.length) {
        freshDep.waivers = dep.waivers;
        freshDep.paymentStatus = dep.paymentStatus;
      }

      const returnedSummary = [];
      for (const item of freshDep.items) {
        const qty = plannedReturns.get(item.itemId) || 0;
        if (qty > 0) {
          item.returnedQty += qty;
          item.pendingQty -= qty;
          item.returnEvents.push({
            qty,
            returnedAt: now,
            staffId: actorId,
            note: String(note || '').trim()
          });
          returnedSummary.push({ itemId: item.itemId, category: item.category, qty });
        }
      }

      // Release lockers whose items now all have pendingQty === 0
      const lockersToReleaseIds = [];
      for (const lkRef of freshDep.assignedLockers) {
        if (lkRef.releasedAt) continue;
        const stillHeldInLocker = freshDep.items.some(
          it => it.lockerNumber === lkRef.lockerNumber && it.pendingQty > 0
        );
        if (isFinalReturn || !stillHeldInLocker) {
          lkRef.releasedAt = now;
          lockersToReleaseIds.push(lkRef.lockerId);
        }
      }

      if (isFinalReturn) {
        freshDep.status = 'returned';
        freshDep.returnedAt = now;
        freshDep.activeBookingKey = undefined;
      } else {
        freshDep.status = 'partial_return';
        if (authRes.method === 'collection_qr') {
          freshDep.collectionQrVersion += 1;
          nextCollectionQrOnce = generateCollectionQr({
            depositId: freshDep.depositId,
            familyCode: freshDep.familyCode,
            bookingId: freshDep.bookingId,
            credVersion: freshDep.collectionQrVersion
          }).qrString;
        }
      }

      freshDep.auditEvents.push({
        action: isFinalReturn ? 'DEPOSIT_FULLY_RETURNED' : 'DEPOSIT_PARTIAL_RETURN',
        actorId,
        actorRole,
        reason: authRes.recoveryNote || String(note || authRes.method).trim(),
        details: { method: authRes.method, returnedSummary, releasedLockers: lockersToReleaseIds.length },
        timestamp: now
      });

      await freshDep.save(sOpt);

      if (lockersToReleaseIds.length > 0) {
        await Locker.updateMany(
          { _id: { $in: lockersToReleaseIds }, activeDepositId: buildDepositIdMatcher(freshDep.depositId) },
          {
            $set: {
              status: 'available',
              assignedFamilyCode: null,
              assignedBookingId: null,
              updatedBy: actorId,
              updatedAt: now
            },
            $unset: { activeDepositId: '' }
          },
          sOpt
        );
      }

      await Family.updateOne(
        { _id: freshDep.familyId, 'bookings.bookingId': freshDep.bookingId },
        { $set: { 'bookings.$.depositStatus': isFinalReturn ? 'returned' : 'partial_return' } },
        sOpt
      );

      updatedDoc = freshDep;
    });

    await AuditLog.create({
      actorId,
      actorEmail: req.user?.email || req.user?.username || 'staff@yatrasahayak.in',
      actorRole,
      action: isFinalReturn ? 'CLOAKROOM_FULL_RELEASE' : 'CLOAKROOM_PARTIAL_RELEASE',
      targetType: 'CloakroomDeposit',
      targetId: dep.depositId,
      details: {
        authMethod: authRes.method,
        totalPendingAfter,
        emergencyExceptionRelease: Boolean(emergencyExceptionRelease)
      },
      timestamp: now
    }).catch(() => {});

    notifyOccupancyChange();

    const outObj = updatedDoc.toObject();
    const finalBilling = calculateDepositCharges(outObj, now);
    return res.json({
      success: true,
      isFinalReturn,
      nextCollectionQrOnce,
      deposit: sanitizeDepositForDevotee(outObj, finalBilling),
      receipt: buildDepositReceiptPayload(outObj, finalBilling)
    });
  } catch (err) {
    if (err.httpStatus) return res.status(err.httpStatus).json({ error: err.message });
    console.error('[collectDepositItems Error]', err);
    return res.status(500).json({ error: err.message });
  }
}

/**
 * ADMIN: Policy & Locker Management + Analytics
 */
async function getAdminPolicy(req, res) {
  try {
    const policy = await getActiveStoragePolicy();
    return res.json({ success: true, policy });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

async function updateAdminPolicy(req, res) {
  try {
    const resUpdate = await updateActiveStoragePolicy(req.body || {}, req.user || {});
    if (!resUpdate.valid) {
      return res.status(400).json({ error: resUpdate.error });
    }
    return res.json({ success: true, policy: resUpdate.policy });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

async function createAdminLockers(req, res) {
  try {
    const rawList = Array.isArray(req.body?.lockers) ? req.body.lockers : [req.body || {}];
    if (rawList.length === 0 || rawList.length > 100) {
      return res.status(400).json({ error: 'Provide between 1 and 100 locker definitions.' });
    }

    const sizeDefaults = {
      small: ['phone'],
      medium: ['phone', 'backpack', 'luggage'],
      large: ['phone', 'backpack', 'luggage', 'suitcase'],
      xl: ['backpack', 'luggage', 'suitcase']
    };
    const actorId = String(req.user?.id || req.user?.userId || 'admin');
    const created = [];

    for (const item of rawList) {
      const lockerNumber = String(item.lockerNumber || '').toUpperCase().trim();
      if (!lockerNumber || lockerNumber.length > 24) {
        return res.status(400).json({ error: 'Valid lockerNumber (max 24 chars) is required.' });
      }
      const sizeCategory = ['small', 'medium', 'large', 'xl'].includes(item.sizeCategory) ? item.sizeCategory : 'medium';
      const maxItems = item.maxItems !== undefined ? Number(item.maxItems) : 6;
      if (!Number.isInteger(maxItems) || maxItems < 1 || maxItems > 50) {
        return res.status(400).json({ error: 'maxItems must be an integer between 1 and 50.' });
      }
      const compatibleCategories = Array.isArray(item.compatibleCategories) && item.compatibleCategories.length > 0
        ? item.compatibleCategories.filter(c => ITEM_CATEGORIES.includes(c))
        : sizeDefaults[sizeCategory];

      try {
        const doc = await Locker.create({
          lockerNumber,
          counterLocation: String(item.counterLocation || 'Gate 1 Cloakroom').trim(),
          sizeCategory,
          compatibleCategories,
          maxItems,
          status: item.status === 'maintenance' ? 'maintenance' : 'available',
          maintenanceNote: String(item.maintenanceNote || '').trim(),
          updatedBy: actorId
        });
        created.push(doc.toObject());
      } catch (err) {
        if (err.code === 11000) {
          return res.status(409).json({ error: `Locker "${lockerNumber}" already exists.` });
        }
        throw err;
      }
    }

    notifyOccupancyChange();
    return res.status(201).json({ success: true, count: created.length, lockers: created });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

async function updateAdminLocker(req, res) {
  try {
    const locker = await Locker.findById(req.params.lockerId);
    if (!locker) return res.status(404).json({ error: 'Locker not found.' });

    const { status, counterLocation, sizeCategory, maxItems, maintenanceNote, compatibleCategories } = req.body || {};
    if (status !== undefined) {
      if (!['available', 'maintenance'].includes(status)) {
        return res.status(400).json({ error: 'Admin can toggle locker status between "available" and "maintenance" only when not occupied.' });
      }
      if (locker.status === 'occupied') {
        return res.status(409).json({ error: `Locker ${locker.lockerNumber} is currently occupied by deposit ${locker.activeDepositId}. Return items before changing maintenance state.` });
      }
      locker.status = status;
    }

    if (counterLocation) locker.counterLocation = String(counterLocation).trim();
    if (sizeCategory && ['small', 'medium', 'large', 'xl'].includes(sizeCategory)) locker.sizeCategory = sizeCategory;
    if (maxItems !== undefined) {
      const m = Number(maxItems);
      if (!Number.isInteger(m) || m < 1 || m > 50) return res.status(400).json({ error: 'Invalid maxItems.' });
      locker.maxItems = m;
    }
    if (Array.isArray(compatibleCategories)) {
      const validCats = compatibleCategories.filter(c => ITEM_CATEGORIES.includes(c));
      if (validCats.length > 0) locker.compatibleCategories = validCats;
    }
    if (maintenanceNote !== undefined) locker.maintenanceNote = String(maintenanceNote).trim();
    locker.updatedBy = String(req.user?.id || req.user?.userId || 'admin');

    await locker.save();
    notifyOccupancyChange();
    return res.json({ success: true, locker: locker.toObject() });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

/**
 * GET /api/admin/cloakroom/analytics
 * Operational analytics dashboard + paginated payment & audit history.
 */
async function getAdminCloakroomAnalytics(req, res) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const now = new Date();

    const [lockers, deposits, recentAuditLogs, activeDepIndexInfo] = await Promise.all([
      Locker.find({}).lean(),
      CloakroomDeposit.find({}).sort({ createdAt: -1 }).limit(300).lean(),
      AuditLog.find({ action: /^(CLOAKROOM|GATE)/ }).sort({ timestamp: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      inspectLockerActiveDepositIndex()
    ]);

    const lockerSummary = {
      total: lockers.length,
      available: 0,
      occupied: 0,
      maintenance: 0,
      indexCompatibility: {
        activeDepositIdUniqueLegacy: activeDepIndexInfo.isUnique,
        recommendedMigration: activeDepIndexInfo.isUnique
          ? `db.lockers.dropIndex("${activeDepIndexInfo.indexName}")`
          : null
      }
    };
    for (const lk of lockers) {
      if (lk.status === 'available') lockerSummary.available += 1;
      else if (lk.status === 'occupied') lockerSummary.occupied += 1;
      else if (lk.status === 'maintenance') lockerSummary.maintenance += 1;
    }
    const nonMaint = lockerSummary.total - lockerSummary.maintenance;
    lockerSummary.utilizationPct = nonMaint > 0 ? Math.round((lockerSummary.occupied / nonMaint) * 100) : 0;

    const itemsByCategory = { phone: 0, backpack: 0, luggage: 0, suitcase: 0 };
    const pendingItemsByCategory = { phone: 0, backpack: 0, luggage: 0, suitcase: 0 };

    let activeDeposits = 0;
    let overdueDeposits = 0;
    let pendingCollections = 0;
    let totalSimulatedCollectedPaise = 0;
    let totalWaivedPaise = 0;
    let outstandingSimulatedBalancePaise = 0;
    let returnedDurationSumMs = 0;
    let returnedCount = 0;
    const recentPayments = [];

    for (const dep of deposits) {
      const billing = calculateDepositCharges(dep, now);
      if (dep.status !== 'returned') {
        activeDeposits += 1;
        if (billing.isOverdue) overdueDeposits += 1;
        if (['queued_for_collection', 'partial_return'].includes(dep.status)) pendingCollections += 1;
        outstandingSimulatedBalancePaise += billing.finalPayablePaise;
      } else if (dep.depositedAt && dep.returnedAt) {
        returnedDurationSumMs += Math.max(0, new Date(dep.returnedAt).getTime() - new Date(dep.depositedAt).getTime());
        returnedCount += 1;
      }

      for (const it of dep.items || []) {
        itemsByCategory[it.category] = (itemsByCategory[it.category] || 0) + (it.depositedQty || 0);
        pendingItemsByCategory[it.category] = (pendingItemsByCategory[it.category] || 0) + (it.pendingQty || 0);
      }

      totalSimulatedCollectedPaise += billing.totalPaidPaise;
      totalWaivedPaise += billing.totalWaivedPaise;

      for (const p of dep.payments || []) {
        recentPayments.push({
          depositId: dep.depositId,
          familyCode: dep.familyCode,
          ...p
        });
      }
    }

    recentPayments.sort((a, b) => new Date(b.settledAt).getTime() - new Date(a.settledAt).getTime());

    return res.json({
      success: true,
      lockerSummary,
      depositSummary: {
        totalRecorded: deposits.length,
        activeDeposits,
        overdueDeposits,
        pendingCollections,
        averageStorageMinutes: returnedCount > 0 ? Math.round(returnedDurationSumMs / returnedCount / 60000) : 0
      },
      itemsByCategory,
      pendingItemsByCategory,
      financialSummary: {
        mode: 'DEMO_SIMULATED',
        totalSimulatedCollectedPaise,
        totalWaivedPaise,
        outstandingSimulatedBalancePaise
      },
      recentPayments: recentPayments.slice(0, 20),
      auditEvents: recentAuditLogs,
      page,
      limit
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

module.exports = {
  getPublicStoragePolicy,
  lookupBookingForCloakroom,
  createDeposit,
  listLockers,
  listDeposits,
  getDepositById,
  getMyDeposits,
  regenerateReceipt,
  pauseCollectionQueue,
  grantOperationalExtension,
  applyWaiver,
  recordSimulatedPayment,
  collectDepositItems,
  getAdminPolicy,
  updateAdminPolicy,
  createAdminLockers,
  updateAdminLocker,
  getAdminCloakroomAnalytics
};
