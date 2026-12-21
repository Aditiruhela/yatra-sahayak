import { apiRequest } from './apiClient';
import { API_ENDPOINTS } from '../constants/appConfig';

export const authService = {
  getAuthProviders() {
    return apiRequest(API_ENDPOINTS.AUTH_PROVIDERS);
  },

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

  verifyPhoneWidget(payload) {
    return apiRequest(API_ENDPOINTS.AUTH_PHONE_VERIFY_WIDGET, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  sendEmailOTP(email) {
    return apiRequest(API_ENDPOINTS.AUTH_EMAIL_OTP_SEND, {
      method: 'POST',
      body: JSON.stringify({ email })
    });
  },

  verifyEmailOTP(email, code) {
    return apiRequest(API_ENDPOINTS.AUTH_EMAIL_OTP_VERIFY, {
      method: 'POST',
      body: JSON.stringify({ email, code })
    });
  },

  linkPhone(payload) {
    return apiRequest(API_ENDPOINTS.AUTH_LINK_PHONE, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  sendLinkEmailOTP(email) {
    return apiRequest(API_ENDPOINTS.AUTH_LINK_EMAIL_SEND_OTP, {
      method: 'POST',
      body: JSON.stringify({ email })
    });
  },

  linkEmail(email, code) {
    return apiRequest(API_ENDPOINTS.AUTH_LINK_EMAIL, {
      method: 'POST',
      body: JSON.stringify({ email, code })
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

  refreshSession() {
    return apiRequest(API_ENDPOINTS.AUTH_REFRESH, {
      method: 'POST',
      skipAuthRefresh: true
    });
  },

  getMe() {
    return apiRequest(API_ENDPOINTS.AUTH_ME);
  },

  logout() {
    return apiRequest(API_ENDPOINTS.AUTH_LOGOUT, {
      method: 'POST',
      skipAuthRefresh: true
    }).catch(() => {});
  }
};
