/**
 * itemValidationService.js — Centralized validation & normalization for visitor belongings.
 *
 * Enforces:
 * - Integer, non-negative, bounded quantities per visitor and aggregate deposit.
 * - Strict synchronization with `hasPhone`:
 *     * If `hasPhone === true`: defaults `phoneCount` to 1 when omitted; rejects 0/negative if explicit.
 *     * If `hasPhone === false`: forces `phoneCount` to 0 and rejects explicit `phoneCount > 0`.
 * - Safe defaults for backward-compatible legacy bookings missing item fields.
 */

const ITEM_LIMITS = Object.freeze({
  MAX_PHONE_PER_VISITOR: 5,
  MAX_BACKPACK_PER_VISITOR: 5,
  MAX_LUGGAGE_PER_VISITOR: 5,
  MAX_SUITCASE_PER_VISITOR: 4,
  MAX_DEPOSIT_PER_CATEGORY: 50
});

function parseNonNegativeInt(rawValue, fieldLabel, maxLimit) {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return { valid: true, value: 0 };
  }
  const num = Number(rawValue);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
    return {
      valid: false,
      error: `${fieldLabel} must be a whole non-negative number (0 or greater).`
    };
  }
  if (maxLimit != null && num > maxLimit) {
    return {
      valid: false,
      error: `${fieldLabel} cannot exceed ${maxLimit} per visitor.`
    };
  }
  return { valid: true, value: num };
}

/**
 * Validate and normalize `members` array during booking creation.
 * Returns normalized member objects + aggregate `declaredItems`.
 */
function normalizeAndValidateBookingMembers(rawMembers) {
  if (!Array.isArray(rawMembers) || rawMembers.length === 0) {
    return { valid: false, error: 'Kam se kam 1 member zaroori hai.' };
  }
  if (rawMembers.length > 15) {
    return { valid: false, error: 'Ek family me maximum 15 members allowed hain.' };
  }

  const normalizedMembers = [];
  const totals = {
    phoneCount: 0,
    backpackCount: 0,
    otherLuggageCount: 0,
    suitcaseCount: 0
  };

  for (let i = 0; i < rawMembers.length; i += 1) {
    const m = rawMembers[i];
    if (!m || !m.name || !String(m.name).trim()) {
      return { valid: false, error: `Member ${i + 1} ka naam zaroori hai.` };
    }

    const hasPhone = Boolean(m.hasPhone);
    let phoneCount = 0;

    if (hasPhone) {
      if (m.phoneCount === undefined || m.phoneCount === null || m.phoneCount === '') {
        phoneCount = 1;
      } else {
        const parsed = parseNonNegativeInt(
          m.phoneCount,
          `Mobile phones count for ${String(m.name).trim()}`,
          ITEM_LIMITS.MAX_PHONE_PER_VISITOR
        );
        if (!parsed.valid) return parsed;
        if (parsed.value < 1) {
          return {
            valid: false,
            error: `When "Has a Phone" is enabled for ${String(m.name).trim()}, mobile phone quantity must be at least 1.`
          };
        }
        phoneCount = parsed.value;
      }
    } else {
      const parsed = parseNonNegativeInt(
        m.phoneCount,
        `Mobile phones count for ${String(m.name).trim()}`,
        ITEM_LIMITS.MAX_PHONE_PER_VISITOR
      );
      if (!parsed.valid) return parsed;
      if (parsed.value > 0) {
        return {
          valid: false,
          error: `Mobile phone quantity must be 0 when "Has a Phone" is unchecked for ${String(m.name).trim()}.`
        };
      }
      phoneCount = 0;
    }

    const backpackRes = parseNonNegativeInt(
      m.backpackCount,
      `Backpack count for ${String(m.name).trim()}`,
      ITEM_LIMITS.MAX_BACKPACK_PER_VISITOR
    );
    if (!backpackRes.valid) return backpackRes;

    const luggageRes = parseNonNegativeInt(
      m.otherLuggageCount,
      `Other luggage count for ${String(m.name).trim()}`,
      ITEM_LIMITS.MAX_LUGGAGE_PER_VISITOR
    );
    if (!luggageRes.valid) return luggageRes;

    const suitcaseRes = parseNonNegativeInt(
      m.suitcaseCount,
      `Large suitcase count for ${String(m.name).trim()}`,
      ITEM_LIMITS.MAX_SUITCASE_PER_VISITOR
    );
    if (!suitcaseRes.valid) return suitcaseRes;

    normalizedMembers.push({
      name: String(m.name).trim(),
      hasPhone,
      phoneCount,
      backpackCount: backpackRes.value,
      otherLuggageCount: luggageRes.value,
      suitcaseCount: suitcaseRes.value
    });

    totals.phoneCount += phoneCount;
    totals.backpackCount += backpackRes.value;
    totals.otherLuggageCount += luggageRes.value;
    totals.suitcaseCount += suitcaseRes.value;
  }

  return {
    valid: true,
    members: normalizedMembers,
    declaredItems: totals
  };
}

/**
 * Safely compute declared items summary even on legacy families missing item counts.
 */
function summarizeFamilyDeclaredItems(family, booking = null) {
  if (booking && booking.declaredItems) {
    return {
      phone: Number(booking.declaredItems.phoneCount || 0),
      backpack: Number(booking.declaredItems.backpackCount || 0),
      luggage: Number(booking.declaredItems.otherLuggageCount || 0),
      suitcase: Number(booking.declaredItems.suitcaseCount || 0)
    };
  }
  const members = Array.isArray(family?.members) ? family.members : [];
  return members.reduce(
    (acc, m) => {
      const hasPhone = Boolean(m?.hasPhone);
      const phone = hasPhone ? Math.max(1, Number(m?.phoneCount || 0)) : 0;
      acc.phone += phone;
      acc.backpack += Math.max(0, Number(m?.backpackCount || 0));
      acc.luggage += Math.max(0, Number(m?.otherLuggageCount || 0));
      acc.suitcase += Math.max(0, Number(m?.suitcaseCount || 0));
      return acc;
    },
    { phone: 0, backpack: 0, luggage: 0, suitcase: 0 }
  );
}

/**
 * Validate physical item quantities submitted by cloakroom staff during deposit intake.
 */
function validateVerifiedDepositItems(rawCounts = {}) {
  const categories = ['phone', 'backpack', 'luggage', 'suitcase'];
  const normalized = {};
  let totalItems = 0;

  for (const cat of categories) {
    const parsed = parseNonNegativeInt(
      rawCounts[cat],
      `${cat} quantity`,
      ITEM_LIMITS.MAX_DEPOSIT_PER_CATEGORY
    );
    if (!parsed.valid) return parsed;
    normalized[cat] = parsed.value;
    totalItems += parsed.value;
  }

  if (totalItems <= 0) {
    return {
      valid: false,
      error: 'At least 1 physical item must be confirmed before creating a cloakroom deposit.'
    };
  }

  return { valid: true, counts: normalized, totalItems };
}

module.exports = {
  ITEM_LIMITS,
  parseNonNegativeInt,
  normalizeAndValidateBookingMembers,
  summarizeFamilyDeclaredItems,
  validateVerifiedDepositItems
};
