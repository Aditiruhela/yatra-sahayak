import { apiRequest } from './apiClient';
import { API_ENDPOINTS } from '../constants/appConfig';

function scopedHeaders(scopedToken) {
  return scopedToken
    ? {
        headers: {
          Authorization: `Bearer ${scopedToken}`,
          'X-Booking-Token': scopedToken
        }
      }
    : {};
}

export const cloakroomService = {
  getPublicPolicy() {
    return apiRequest(API_ENDPOINTS.CLOAKROOM_POLICY_PUBLIC);
  },

  getMyDeposits(scopedToken) {
    return apiRequest(API_ENDPOINTS.CLOAKROOM_MY_DEPOSITS, scopedHeaders(scopedToken));
  },

  getDepositReceipt(depositId, scopedToken) {
    return apiRequest(
      `${API_ENDPOINTS.CLOAKROOM_DEPOSITS}/${encodeURIComponent(depositId)}/receipt`,
      scopedHeaders(scopedToken)
    );
  },

  lookupBooking(rawCode, visitDateOverride) {
    return apiRequest(API_ENDPOINTS.CLOAKROOM_LOOKUP_BOOKING, {
      method: 'POST',
      body: JSON.stringify({ rawCode, visitDateOverride })
    });
  },

  listLockers(params = {}) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.sizeCategory) qs.set('sizeCategory', params.sizeCategory);
    if (params.counterLocation) qs.set('counterLocation', params.counterLocation);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest(`${API_ENDPOINTS.CLOAKROOM_LOCKERS}${query}`);
  },

  listDeposits(params = {}) {
    const qs = new URLSearchParams();
    if (params.view) qs.set('view', params.view);
    if (params.q) qs.set('q', params.q);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest(`${API_ENDPOINTS.CLOAKROOM_DEPOSITS}${query}`);
  },

  createDeposit(payload) {
    return apiRequest(API_ENDPOINTS.CLOAKROOM_DEPOSITS, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  regenerateReceipt(depositId, reason) {
    return apiRequest(`${API_ENDPOINTS.CLOAKROOM_DEPOSITS}/${encodeURIComponent(depositId)}/regenerate-receipt`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    });
  },

  pauseQueue(depositId) {
    return apiRequest(`${API_ENDPOINTS.CLOAKROOM_DEPOSITS}/${encodeURIComponent(depositId)}/pause-queue`, {
      method: 'POST',
      body: JSON.stringify({})
    });
  },

  grantExtension(depositId, payload) {
    return apiRequest(`${API_ENDPOINTS.CLOAKROOM_DEPOSITS}/${encodeURIComponent(depositId)}/extend`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  applyWaiver(depositId, payload) {
    return apiRequest(`${API_ENDPOINTS.CLOAKROOM_DEPOSITS}/${encodeURIComponent(depositId)}/waive`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  paySimulated(depositId, payload) {
    return apiRequest(`${API_ENDPOINTS.CLOAKROOM_DEPOSITS}/${encodeURIComponent(depositId)}/pay-simulated`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  collectItems(depositId, payload) {
    return apiRequest(`${API_ENDPOINTS.CLOAKROOM_DEPOSITS}/${encodeURIComponent(depositId)}/collect`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  getAdminPolicy() {
    return apiRequest(API_ENDPOINTS.ADMIN_CLOAKROOM_POLICY);
  },

  updateAdminPolicy(payload) {
    return apiRequest(API_ENDPOINTS.ADMIN_CLOAKROOM_POLICY, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
  },

  createLockers(payload) {
    return apiRequest(API_ENDPOINTS.ADMIN_CLOAKROOM_LOCKERS, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  updateLocker(lockerId, payload) {
    return apiRequest(`${API_ENDPOINTS.ADMIN_CLOAKROOM_LOCKERS}/${encodeURIComponent(lockerId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
  },

  getAdminAnalytics(page = 1, limit = 15) {
    return apiRequest(`${API_ENDPOINTS.ADMIN_CLOAKROOM_ANALYTICS}?page=${page}&limit=${limit}`);
  }
};
