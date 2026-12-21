import { apiRequest } from './apiClient';
import { API_ENDPOINTS } from '../constants/appConfig';

export const checkinService = {
  lookupPass(rawCode, visitDateOverride) {
    return apiRequest(API_ENDPOINTS.CHECKIN_LOOKUP, {
      method: 'POST',
      body: JSON.stringify({ rawCode, visitDateOverride })
    });
  },

  recordGateAction(familyCode, bookingId, action, extra = {}) {
    return apiRequest(API_ENDPOINTS.CHECKIN_ACTION, {
      method: 'POST',
      body: JSON.stringify({ familyCode, bookingId, action, ...extra })
    });
  },

  searchFamilies(query) {
    return apiRequest(`${API_ENDPOINTS.CHECKIN_SEARCH}?q=${encodeURIComponent(query)}`);
  }
};
