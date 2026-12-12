import { apiRequest } from './apiClient';
import { API_ENDPOINTS } from '../constants/appConfig';

export const crowdService = {
  getForecast() {
    return apiRequest(API_ENDPOINTS.CROWD_FORECAST);
  }
};
