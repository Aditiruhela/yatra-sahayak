/**
 * reportController.js — Controller for Help / Report Review Issue system.
 *
 * WHY: When a learner believes an automated audit result was incorrect (e.g.,
 *      disputing a failed check), they can open a report ticket with reasoning
 *      and specific disputed checks. Admins can review, respond, and if appropriate,
 *      resolve and override-accept the submission to unlock the next task.
 */

const ReviewReport = require('../models/ReviewReport');
const ProjectAudit = require('../models/ProjectAudit');
const { completeProjectTask } = require('../services/roadmapService');

/**
 * File a review report disputing an audit result.
 * POST /api/audit/reports
 * Body: { auditId, reason, disputedChecks }
 */
async function createReport(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    if (!userId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const { auditId, reason, disputedChecks } = req.body;

    if (!auditId || !reason || !reason.trim()) {
      return res.status(400).json({ error: 'auditId and reason are required.' });
    }

    const audit = await ProjectAudit.findById(auditId);
    if (!audit) {
      return res.status(404).json({ error: 'Audit record not found.' });
    }

    // Verify ownership
    if (String(audit.userId) !== String(userId) && req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Cannot report an audit that belongs to another user.' });
    }

    const report = await ReviewReport.create({
      userId,
      auditId,
      reason: reason.trim(),
      disputedChecks: Array.isArray(disputedChecks) ? disputedChecks : [],
      status: 'open'
    });

    return res.status(201).json({
      success: true,
      message: 'Review issue reported successfully. Our team will inspect your repository.',
      report
    });
  } catch (err) {
    console.error('[Create Report Error]', err);
    return res.status(500).json({ error: 'Failed to create review report.' });
  }
}

/**
 * Get reports filed by the current user.
 * GET /api/audit/reports
 */
async function getUserReports(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    if (!userId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const reports = await ReviewReport.find({ userId })
      .populate('auditId', 'repoUrl status summaryFeedback taskId commitSha')
      .sort({ createdAt: -1 });

    return res.json({ reports });
  } catch (err) {
    console.error('[Get User Reports Error]', err);
    return res.status(500).json({ error: 'Failed to retrieve reports.' });
  }
}

/**
 * Admin: List all review reports.
 * GET /api/admin/audit-reports
 */
async function getAdminReports(req, res) {
  try {
    const statusFilter = req.query.status ? { status: req.query.status } : {};
    const reports = await ReviewReport.find(statusFilter)
      .populate('userId', 'name email username phone')
      .populate('auditId')
      .sort({ createdAt: -1 });

    return res.json({ reports });
  } catch (err) {
    console.error('[Get Admin Reports Error]', err);
    return res.status(500).json({ error: 'Failed to fetch admin reports.' });
  }
}

/**
 * Admin: Resolve or dismiss a review report.
 * POST /api/admin/audit-reports/:reportId/resolve
 * Body: { status: 'resolved'|'dismissed', adminNotes, overrideAccept: boolean }
 */
async function resolveReport(req, res) {
  try {
    const adminId = req.user?.id || req.user?.userId;
    const { reportId } = req.params;
    const { status, adminNotes, overrideAccept } = req.body;

    if (!['resolved', 'dismissed', 'reviewed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status. Must be resolved, dismissed, or reviewed.' });
    }

    const report = await ReviewReport.findById(reportId);
    if (!report) {
      return res.status(404).json({ error: 'Report not found.' });
    }

    report.status = status;
    report.adminNotes = adminNotes || '';
    report.resolvedBy = adminId;
    report.resolvedAt = new Date();
    await report.save();

    // If admin explicitly overrides the audit to ACCEPTED:
    if (overrideAccept) {
      const audit = await ProjectAudit.findById(report.auditId);
      if (audit) {
        audit.status = 'ACCEPTED';
        audit.summaryFeedback += `\n[Admin Override]: Accepted after review on ${new Date().toLocaleDateString()}. Notes: ${adminNotes || 'None'}`;
        await audit.save();

        // Unlock next task server-side
        await completeProjectTask(audit.userId, audit.roadmapId, audit.taskId);
      }
    }

    return res.json({
      success: true,
      message: 'Report updated successfully.',
      report
    });
  } catch (err) {
    console.error('[Resolve Report Error]', err);
    return res.status(500).json({ error: 'Failed to resolve report.' });
  }
}

module.exports = {
  createReport,
  getUserReports,
  getAdminReports,
  resolveReport
};
