import { VALIDATION_RULES } from '../constants/appConfig';

export function validatePhone(phone, isRequired = true) {
  const cleaned = String(phone || '').trim();
  if (!cleaned) {
    return isRequired
      ? { valid: false, error: 'Mobile number is required.' }
      : { valid: true, error: '' };
  }
  if (!VALIDATION_RULES.PHONE_REGEX.test(cleaned)) {
    return { valid: false, error: 'Enter a valid 10-digit mobile number.' };
  }
  return { valid: true, error: '' };
}

export function validateEmail(email, isRequired = false) {
  const cleaned = String(email || '').trim();
  if (!cleaned) {
    return isRequired
      ? { valid: false, error: 'Email address is required.' }
      : { valid: true, error: '' };
  }
  if (!VALIDATION_RULES.EMAIL_REGEX.test(cleaned)) {
    return { valid: false, error: 'Enter a valid email address.' };
  }
  return { valid: true, error: '' };
}

export function validateAccessPin(pin) {
  const cleaned = String(pin || '').trim();
  if (!cleaned) {
    return { valid: true, error: '' };
  }
  if (
    cleaned.length < VALIDATION_RULES.PIN_MIN_LENGTH ||
    cleaned.length > VALIDATION_RULES.PIN_MAX_LENGTH ||
    !/^\d+$/.test(cleaned)
  ) {
    return { valid: false, error: 'Access PIN must be 4 to 6 digits.' };
  }
  return { valid: true, error: '' };
}

export function validateFamilyCode(code, isRequired = true) {
  const cleaned = String(code || '').trim().toUpperCase();
  if (!cleaned) {
    return isRequired
      ? { valid: false, error: '6-character Family Code is required.' }
      : { valid: true, error: '' };
  }
  if (!VALIDATION_RULES.FAMILY_CODE_REGEX.test(cleaned)) {
    return { valid: false, error: 'Family Code must be 6 alphanumeric characters.' };
  }
  return { valid: true, error: '' };
}

export function validateVisitorAge(age, isRequired = false) {
  if (age === '' || age === null || age === undefined) {
    return isRequired
      ? { valid: false, error: 'Age is required.' }
      : { valid: true, error: '' };
  }
  const parsed = Number(age);
  if (!Number.isFinite(parsed) || parsed < VALIDATION_RULES.MIN_AGE || parsed > VALIDATION_RULES.MAX_AGE) {
    return { valid: false, error: 'Enter a valid age between 0 and 120.' };
  }
  return { valid: true, error: '' };
}

export function validateIdNumber(idNumber, isRequired = false) {
  const cleaned = String(idNumber || '').trim();
  if (!cleaned) {
    return isRequired
      ? { valid: false, error: 'ID number is required.' }
      : { valid: true, error: '' };
  }
  if (cleaned.length < 4 || cleaned.length > 24) {
    return { valid: false, error: 'ID number must be between 4 and 24 characters.' };
  }
  return { valid: true, error: '' };
}

export function validateBookingDate(dateStr, todayStr) {
  if (!dateStr) {
    return { valid: false, error: 'Please select a darshan visit date.' };
  }
  if (todayStr && dateStr < todayStr) {
    return { valid: false, error: 'Past dates cannot be selected for darshan.' };
  }
  return { valid: true, error: '' };
}

export function validateOtp(otp) {
  const cleaned = String(otp || '').trim();
  if (!VALIDATION_RULES.OTP_REGEX.test(cleaned)) {
    return { valid: false, error: 'Enter a valid 6-digit OTP code.' };
  }
  return { valid: true, error: '' };
}

export function validateBookingSubmission({
  familyName,
  leadPhone,
  accessPin,
  selectedDate,
  selectedSlot,
  members,
  todayStr
}) {
  const errors = {};

  if (!familyName || !familyName.trim()) {
    errors.familyName = 'Family / group lead name is required.';
  }

  const phoneCheck = validatePhone(leadPhone, true);
  if (!phoneCheck.valid) {
    errors.leadPhone = phoneCheck.error;
  }

  const pinCheck = validateAccessPin(accessPin);
  if (!pinCheck.valid) {
    errors.accessPin = pinCheck.error;
  }

  const dateCheck = validateBookingDate(selectedDate, todayStr);
  if (!dateCheck.valid) {
    errors.visitDate = dateCheck.error;
  }

  if (!selectedSlot) {
    errors.slot = 'Please select an available darshan time slot.';
  }

  if (!Array.isArray(members) || members.length === 0) {
    errors.members = 'At least 1 pilgrim must be added.';
  } else {
    const emptyIdx = members.findIndex(m => !m.name || !m.name.trim());
    if (emptyIdx !== -1) {
      errors.members = `Please enter the name for Pilgrim ${emptyIdx + 1}.`;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    firstError: Object.values(errors)[0] || ''
  };
}
