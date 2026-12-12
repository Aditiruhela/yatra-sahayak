/**
 * roadmapService.js — Client-side API service for Roadmaps and GitHub Project Audits.
 *
 * WHY: Provides typed wrapper functions for fetching roadmaps, updating task completion,
 *      submitting GitHub repositories for automated audit, querying audit status,
 *      and filing review issue dispute reports.
 */

import { apiRequest } from './apiClient';
import { API_ENDPOINTS } from '../constants/appConfig';

export const roadmapService = {
  /**
   * Fetch all published learning roadmaps.
   */
  getRoadmaps(token) {
    const options = token ? { headers: { Authorization: `Bearer ${token}` } } : {};
    return apiRequest(API_ENDPOINTS.ROADMAPS, options);
  },

  /**
   * Fetch a single roadmap by slug with tasks, rubrics, and user progress.
   */
  getRoadmapBySlug(slug, token) {
    const options = token ? { headers: { Authorization: `Bearer ${token}` } } : {};
    return apiRequest(`${API_ENDPOINTS.ROADMAPS}/${encodeURIComponent(slug)}`, options);
  },

  /**
   * Complete a non-project roadmap task (manual progression).
   */
  completeManualTask(roadmapId, taskId, token) {
    return apiRequest(`${API_ENDPOINTS.ROADMAPS}/${roadmapId}/tasks/${taskId}/complete`, {
      method: 'POST',
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {})
    });
  },

  /**
   * Submit a GitHub repository URL for automated code audit.
   */
  submitProjectAudit(roadmapId, taskId, repoUrl, token) {
    return apiRequest(API_ENDPOINTS.AUDIT_SUBMIT, {
      method: 'POST',
      body: JSON.stringify({ roadmapId, taskId, repoUrl }),
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {})
    });
  },

  /**
   * Get the latest audit status and results for a project task.
   */
  getLatestAuditStatus(taskId, token) {
    const options = token ? { headers: { Authorization: `Bearer ${token}` } } : {};
    return apiRequest(`${API_ENDPOINTS.AUDIT_STATUS}/${taskId}`, options);
  },

  /**
   * Get full audit attempt history for a task.
   */
  getAuditHistory(taskId, token) {
    const options = token ? { headers: { Authorization: `Bearer ${token}` } } : {};
    return apiRequest(`${API_ENDPOINTS.AUDIT_HISTORY}/${taskId}`, options);
  },

  /**
   * File a review report disputing an automated audit result.
   */
  fileReviewReport(auditId, reason, disputedChecks = [], token) {
    return apiRequest(API_ENDPOINTS.AUDIT_REPORTS, {
      method: 'POST',
      body: JSON.stringify({ auditId, reason, disputedChecks }),
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {})
    });
  },

  /**
   * Get all reports filed by the current user.
   */
  getUserReports(token) {
    const options = token ? { headers: { Authorization: `Bearer ${token}` } } : {};
    return apiRequest(API_ENDPOINTS.AUDIT_REPORTS, options);
  }
};
