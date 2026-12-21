export const ROUTES = Object.freeze({
  HOME: 'home',
  BOOK: 'book',
  GUIDELINES: 'guidelines',
  MY_BOOKINGS: 'my-bookings',
  HELP: 'help',
  ASSISTANT: 'assistant',
  CHECKIN: 'checkin',
  COUNTER: 'counter',
  INSIGHTS: 'insights',
  LOGIN: 'login'
});

export const STORAGE_KEYS = Object.freeze({
  AUTH: 'yatra_auth',
  LANGUAGE: 'yatra_language'
});

export const API_ENDPOINTS = Object.freeze({
  AUTH_LOGIN: '/auth/login',
  AUTH_PROVIDERS: '/auth/providers',
  AUTH_INTERIM_LOGIN: '/auth/interim-login',
  AUTH_OTP_SEND: '/auth/otp/send',
  AUTH_OTP_VERIFY: '/auth/otp/verify',
  AUTH_PHONE_VERIFY_WIDGET: '/auth/phone/verify-widget',
  AUTH_EMAIL_OTP_SEND: '/auth/email/send-otp',
  AUTH_EMAIL_OTP_VERIFY: '/auth/email/verify-otp',
  AUTH_LINK_PHONE: '/auth/link/phone',
  AUTH_LINK_EMAIL_SEND_OTP: '/auth/link/email/send-otp',
  AUTH_LINK_EMAIL: '/auth/link/email',
  AUTH_VISITOR_VERIFY: '/auth/visitor-verify',
  AUTH_CHANGE_PASSWORD: '/auth/change-password',
  AUTH_REFRESH: '/auth/refresh',
  AUTH_ME: '/auth/me',
  AUTH_LOGOUT: '/auth/logout',
  CALENDAR_MONTH: '/calendar/month',
  CALENDAR_SLOTS: '/calendar/slots',
  BOOKINGS: '/bookings',
  BOOKINGS_ACCOUNT: '/bookings/account',
  BOOKINGS_LINK_LEGACY: '/bookings/link-legacy',
  BOOKINGS_CANCEL: '/bookings/cancel',
  BOOKINGS_FAMILY: '/bookings/family',
  BOOKINGS_MY: '/bookings/my',
  COUNTER_BOOK: '/counter/book',
  CROWD_FORECAST: '/crowd/forecast',
  CHECKIN_LOOKUP: '/checkin/lookup',
  CHECKIN_ACTION: '/checkin/action',
  CHECKIN_SEARCH: '/checkin/search',
  CHAT: '/chat',
  ADMIN_INTEGRATIONS: '/admin/integrations',
  INSIGHTS_CROWD: '/insights/crowd',
  INSIGHTS_FAIRNESS: '/insights/fairness',
  INSIGHTS_PRIVACY: '/insights/privacy',
  INSIGHTS_BOOKINGS: '/insights/bookings',
  FESTIVALS: '/festivals',
  FESTIVALS_SYNC: '/festivals/sync',
  FESTIVALS_DATE: '/festivals/date',
  FESTIVALS_APPROVE: '/festivals/approve',
  OCCUPANCY_LIVE: '/occupancy/live',
  OCCUPANCY_STREAM: '/occupancy/stream',
  OCCUPANCY_MOVEMENTS: '/occupancy/movements',
  CLOAKROOM_POLICY_PUBLIC: '/cloakroom/policy/public',
  CLOAKROOM_MY_DEPOSITS: '/cloakroom/my-deposits',
  CLOAKROOM_LOOKUP_BOOKING: '/cloakroom/lookup-booking',
  CLOAKROOM_LOCKERS: '/cloakroom/lockers',
  CLOAKROOM_DEPOSITS: '/cloakroom/deposits',
  ADMIN_CLOAKROOM_POLICY: '/admin/cloakroom/policy',
  ADMIN_CLOAKROOM_LOCKERS: '/admin/cloakroom/lockers',
  ADMIN_CLOAKROOM_ANALYTICS: '/admin/cloakroom/analytics'
});

export const SUPPORTED_LANGUAGES = Object.freeze([
  { code: 'en', label: 'English', shortLabel: 'English' },
  { code: 'hi', label: 'हिन्दी (Hindi)', shortLabel: 'हिन्दी' },
  { code: 'sa', label: 'संस्कृतम् (Sanskrit)', shortLabel: 'संस्कृतम्' },
  { code: 'bn', label: 'বাংলা (Bengali)', shortLabel: 'বাংলা' },
  { code: 'te', label: 'తెలుగు (Telugu)', shortLabel: 'తెలుగు' },
  { code: 'mr', label: 'मराठी (Marathi)', shortLabel: 'मराठी' },
  { code: 'ta', label: 'தமிழ் (Tamil)', shortLabel: 'தமிழ்' },
  { code: 'gu', label: 'ગુજરાતી (Gujarati)', shortLabel: 'ગુજરાતી' },
  { code: 'kn', label: 'ಕನ್ನಡ (Kannada)', shortLabel: 'ಕನ್ನಡ' },
  { code: 'ml', label: 'മലയാളം (Malayalam)', shortLabel: 'മലയാളം' },
  { code: 'pa', label: 'ਪੰਜਾਬੀ (Punjabi)', shortLabel: 'ਪੰਜਾਬੀ' },
  { code: 'or', label: 'ଓଡ଼ିଆ (Odia)', shortLabel: 'ଓଡ଼ିଆ' },
  { code: 'as', label: 'অসমীয়া (Assamese)', shortLabel: 'অসমীয়া' },
  { code: 'ma', label: 'मैथिली (Maithili)', shortLabel: 'मैथिली' },
  { code: 'ur', label: 'اردو (Urdu)', shortLabel: 'اردو' },
  { code: 'ne', label: 'नेपाली (Nepali)', shortLabel: 'नेपाली' },
  { code: 'kok', label: 'कोंकणी (Konkani)', shortLabel: 'कोंकणी' },
  { code: 'ks', label: 'कॉशुर (Kashmiri)', shortLabel: 'कॉशुर' },
  { code: 'sd', label: 'सिन्धी (Sindhi)', shortLabel: 'सिन्धी' },
  { code: 'doi', label: 'डोगरी (Dogri)', shortLabel: 'डोगरी' },
  { code: 'mni', label: 'মৈতৈলোন্ (Manipuri)', shortLabel: 'মৈতৈলোন্' },
  { code: 'sat', label: 'ᱥᱟᱱᱛᱟᱲᱤ (Santali)', shortLabel: 'ᱥᱟᱱᱛᱟᱲᱤ' },
  { code: 'brx', label: 'बर\' (Bodo)', shortLabel: 'बर\'' }
]);

export const DEFAULT_LANGUAGE = 'en';

export const BOOKING_STATUS = Object.freeze({
  CONFIRMED: 'confirmed',
  CANCELLED: 'cancelled',
  CHECKED_IN: 'checked_in',
  CHECKED_OUT: 'checked_out'
});

export const CROWD_LEVELS = Object.freeze({
  GREEN: 'green',
  YELLOW: 'yellow',
  RED: 'red'
});

export const DARSHAN_SLOT_TYPES = Object.freeze({
  MORNING: 'morning',
  EVENING: 'evening',
  FESTIVAL: 'festival',
  FORECAST: 'forecast'
});

export const VALIDATION_RULES = Object.freeze({
  PHONE_REGEX: /^\d{10}$/,
  EMAIL_REGEX: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  OTP_REGEX: /^\d{6}$/,
  FAMILY_CODE_REGEX: /^[A-Z0-9]{6}$/,
  PIN_MIN_LENGTH: 4,
  PIN_MAX_LENGTH: 6,
  MIN_AGE: 0,
  MAX_AGE: 120,
  MAX_MEMBERS: 15
});

export const ITEM_LIMITS = Object.freeze({
  MAX_PHONE_PER_VISITOR: 5,
  MAX_BACKPACK_PER_VISITOR: 5,
  MAX_LUGGAGE_PER_VISITOR: 5,
  MAX_SUITCASE_PER_VISITOR: 4
});

export const ROLES = Object.freeze({
  PILGRIM: 'pilgrim',
  VISITOR: 'visitor',
  STAFF: 'staff',
  ADMIN: 'admin'
});
