import { apiRequest } from './apiClient';
import { API_ENDPOINTS } from '../constants/appConfig';

export const authService = {
  loginStaff(username, password) {
    return apiRequest(API_ENDPOINTS.AUTH_LOGIN, {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });
  },

  interimLogin(familyCode, phone) {
    return apiRequest(API_ENDPOINTS.AUTH_INTERIM_LOGIN, {
      method: 'POST',
      body: JSON.stringify({ familyCode, phone })
    });
  },

  sendOTP(phone) {
    return apiRequest(API_ENDPOINTS.AUTH_OTP_SEND, {
      method: 'POST',
      body: JSON.stringify({ phone })
    });
  },

  verifyOTP(phone, otp) {
    return apiRequest(API_ENDPOINTS.AUTH_OTP_VERIFY, {
      method: 'POST',
      body: JSON.stringify({ phone, otp })
    });
  },

  verifyVisitor(payload) {
    return apiRequest(API_ENDPOINTS.AUTH_VISITOR_VERIFY, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  changePassword(currentPassword, newPassword) {
    return apiRequest(API_ENDPOINTS.AUTH_CHANGE_PASSWORD, {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    });
  },

  logout() {
    return apiRequest(API_ENDPOINTS.AUTH_LOGOUT, { method: 'POST' }).catch(() => {});
  }
};
