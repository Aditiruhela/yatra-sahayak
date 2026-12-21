import { apiRequest } from './apiClient';
import { API_ENDPOINTS } from '../constants/appConfig';

export const insightsService = {
  getIntegrationsStatus() {
    return apiRequest(API_ENDPOINTS.ADMIN_INTEGRATIONS);
  },

  getCrowdInsight(dateStr) {
    return apiRequest(`${API_ENDPOINTS.INSIGHTS_CROWD}?date_str=${encodeURIComponent(dateStr)}`);
  },

  getFairnessInsight() {
    return apiRequest(API_ENDPOINTS.INSIGHTS_FAIRNESS);
  },

  getPrivacyInsight(dateStr) {
    return apiRequest(`${API_ENDPOINTS.INSIGHTS_PRIVACY}?date_str=${encodeURIComponent(dateStr)}`);
  },

  getBookingsInsight(dateStr) {
    return apiRequest(`${API_ENDPOINTS.INSIGHTS_BOOKINGS}?date_str=${encodeURIComponent(dateStr)}`);
  },

  getFestivals(year) {
    const query = year ? `?year=${encodeURIComponent(year)}` : '';
    return apiRequest(`${API_ENDPOINTS.FESTIVALS}${query}`);
  },

  syncFestivals(year) {
    return apiRequest(API_ENDPOINTS.FESTIVALS_SYNC, {
      method: 'POST',
      body: JSON.stringify(year ? { year } : {})
    });
  },

  addFestivalDate(date, name, year, options = {}) {
    return apiRequest(API_ENDPOINTS.FESTIVALS_DATE, {
      method: 'POST',
      body: JSON.stringify({ date, name, year, ...options })
    });
  },

  updateFestivalDate(oldDate, date, name, year, options = {}) {
    return apiRequest(API_ENDPOINTS.FESTIVALS_DATE, {
      method: 'PUT',
      body: JSON.stringify({ oldDate, date, name, year, ...options })
    });
  },

  removeFestivalDate(date, year) {
    return apiRequest(API_ENDPOINTS.FESTIVALS_DATE, {
      method: 'DELETE',
      body: JSON.stringify({ date, year })
    });
  },

  approveFestivalDate({ date, year, approveAll = false }) {
    return apiRequest(API_ENDPOINTS.FESTIVALS_APPROVE, {
      method: 'POST',
      body: JSON.stringify({ date, year, approveAll })
    });
  }
};
