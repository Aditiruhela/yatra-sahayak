import { apiRequest } from './apiClient';
import { API_ENDPOINTS } from '../constants/appConfig';

export const bookingService = {
  createBooking(payload) {
    return apiRequest(API_ENDPOINTS.BOOKINGS, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  getBooking(familyCode, token) {
    const options = token ? { headers: { Authorization: `Bearer ${token}` } } : {};
    return apiRequest(`${API_ENDPOINTS.BOOKINGS_FAMILY}/${encodeURIComponent(familyCode)}`, options);
  },

  getBookingsByPhone(phone) {
    return apiRequest(`${API_ENDPOINTS.BOOKINGS_MY}?phone=${encodeURIComponent(phone)}`);
  },

  cancelBooking(familyCode, bookingId, token) {
    const options = {
      method: 'POST',
      body: JSON.stringify({ familyCode, bookingId })
    };
    if (token) {
      options.headers = { Authorization: `Bearer ${token}` };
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
