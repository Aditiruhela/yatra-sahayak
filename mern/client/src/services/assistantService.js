import { apiRequest } from './apiClient';
import { API_ENDPOINTS } from '../constants/appConfig';

export const assistantService = {
  sendMessage(message, history = [], signal) {
    return apiRequest(API_ENDPOINTS.CHAT, {
      method: 'POST',
      body: JSON.stringify({ message, history }),
      signal
    });
  }
};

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

  syncFestivals() {
    return apiRequest(API_ENDPOINTS.FESTIVALS_SYNC, { method: 'POST' });
  }
};
