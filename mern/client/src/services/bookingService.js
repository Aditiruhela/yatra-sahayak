import { apiRequest } from './apiClient';
import { API_ENDPOINTS } from '../constants/appConfig';

export const bookingService = {
  createBooking(payload) {
    return apiRequest(API_ENDPOINTS.BOOKINGS, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  getAccountBookings() {
    return apiRequest(API_ENDPOINTS.BOOKINGS_ACCOUNT);
  },

  getBooking(familyCode, scopedToken) {
    const options = scopedToken
      ? {
          headers: {
            Authorization: `Bearer ${scopedToken}`,
            'X-Booking-Token': scopedToken
          }
        }
      : {};
    return apiRequest(`${API_ENDPOINTS.BOOKINGS_FAMILY}/${encodeURIComponent(familyCode)}`, options);
  },

  getBookingsByPhone(phone) {
    return apiRequest(`${API_ENDPOINTS.BOOKINGS_MY}?phone=${encodeURIComponent(phone)}`);
  },

  getSignedQr(bookingId, scopedToken) {
    const options = scopedToken
      ? {
          headers: {
            Authorization: `Bearer ${scopedToken}`,
            'X-Booking-Token': scopedToken
          }
        }
      : {};
    return apiRequest(`${API_ENDPOINTS.BOOKINGS}/${encodeURIComponent(bookingId)}/qr`, options);
  },

  linkLegacyBooking({ familyCode, accessPin, bookingAccessToken, recoveryProof, newAccessPin }) {
    const headers = bookingAccessToken ? { 'X-Booking-Token': bookingAccessToken } : {};
    return apiRequest(API_ENDPOINTS.BOOKINGS_LINK_LEGACY, {
      method: 'POST',
      headers,
      body: JSON.stringify({ familyCode, accessPin, bookingAccessToken, recoveryProof, newAccessPin })
    });
  },

  cancelBooking(familyCode, bookingId, scopedToken) {
    const options = {
      method: 'POST',
      body: JSON.stringify({ familyCode, bookingId })
    };
    if (scopedToken) {
      options.headers = {
        Authorization: `Bearer ${scopedToken}`,
        'X-Booking-Token': scopedToken
      };
    }
    return apiRequest(API_ENDPOINTS.BOOKINGS_CANCEL, options);
  },

  bookAtCounter(payload) {
    return apiRequest(API_ENDPOINTS.COUNTER_BOOK, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }
};
