import { apiRequest } from './apiClient';
import { API_ENDPOINTS } from '../constants/appConfig';

export const availabilityService = {
  getMonthCalendar(year, month) {
    return apiRequest(`${API_ENDPOINTS.CALENDAR_MONTH}?year=${year}&month=${month}`);
  },

  getAvailableSlots(date) {
    return apiRequest(`${API_ENDPOINTS.CALENDAR_SLOTS}?date=${encodeURIComponent(date)}`);
  }
};
