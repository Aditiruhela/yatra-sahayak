import { apiRequest } from './apiClient';
import { API_ENDPOINTS } from '../constants/appConfig';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export const occupancyService = {
  getLiveOccupancy(forceRefresh = false) {
    const q = forceRefresh ? '?refresh=1' : '';
    return apiRequest(`${API_ENDPOINTS.OCCUPANCY_LIVE}${q}`);
  },

  getMovements(params = {}) {
    const qs = new URLSearchParams();
    if (params.visitDate) qs.set('visitDate', params.visitDate);
    if (params.familyCode) qs.set('familyCode', params.familyCode);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    const q = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest(`${API_ENDPOINTS.OCCUPANCY_MOVEMENTS}${q}`);
  },

  /**
   * Opens a lightweight EventSource stream with exponential backoff reconnect and
   * silent fallback polling when SSE is unavailable or interrupted.
   */
  subscribeLiveOccupancy({ onData, onConnectionChange }) {
    let closed = false;
    let unloading = false;
    let source = null;
    let reconnectTimer = null;
    let pollTimer = null;
    let backoffMs = 2000;

    const handleBeforeUnload = () => {
      unloading = true;
      closed = true;
      if (source) source.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pollTimer) clearInterval(pollTimer);
    };

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('beforeunload', handleBeforeUnload);
    }

    const triggerPoll = async () => {
      if (closed || unloading) return;
      try {
        const res = await this.getLiveOccupancy(false);
        if (!closed && onData) onData(res);
        if (!closed && onConnectionChange) onConnectionChange('polling');
      } catch {
        if (!closed && onConnectionChange) onConnectionChange('stale');
      }
    };

    const startPolling = () => {
      if (pollTimer || closed || unloading) return;
      triggerPoll();
      pollTimer = setInterval(triggerPoll, 15000);
    };

    const connectSse = () => {
      if (closed || unloading || typeof window === 'undefined' || typeof window.EventSource === 'undefined') {
        startPolling();
        return;
      }

      const streamUrl = `${API_BASE}${API_ENDPOINTS.OCCUPANCY_STREAM}`;
      try {
        source = new window.EventSource(streamUrl, { withCredentials: true });
      } catch {
        startPolling();
        return;
      }

      source.addEventListener('occupancy', (ev) => {
        if (closed || unloading) return;
        backoffMs = 2000;
        if (onConnectionChange) onConnectionChange('live');
        try {
          const parsed = JSON.parse(ev.data);
          if (onData) onData(parsed);
        } catch {}
      });

      source.onerror = () => {
        if (closed || unloading) return;
        if (source) {
          source.close();
          source = null;
        }
        if (onConnectionChange) onConnectionChange('reconnecting');
        reconnectTimer = setTimeout(() => {
          if (closed || unloading) return;
          startPolling();
          backoffMs = Math.min(30000, backoffMs * 2);
          connectSse();
        }, Math.min(backoffMs, 400));
      };
    };

    connectSse();

    return () => {
      closed = true;
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('beforeunload', handleBeforeUnload);
      }
      if (source) source.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pollTimer) clearInterval(pollTimer);
    };
  }
};
