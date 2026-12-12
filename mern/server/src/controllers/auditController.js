/**
 * auditController.js — Handles GitHub project submissions and automated auditing.
 *
 * WHY: Provides endpoints for:
 *      1. Submitting a GitHub repository URL for a project task.
 *      2. Performing automated audit against the project rubric.
 *      3. Marking the task complete & unlocking the next task if accepted.
 *      4. Returning actionable feedback and check evidence if changes required.
 *      5. Querying audit status, details, and submission history.
 *
 * SECURITY:
 *   - Enforces authentication: user can only submit for themselves.
 *   - Server-side access check: cannot submit for locked tasks.
 *   - Server-side task completion: client cannot arbitrarily unlock tasks.
 *   - Sanitizes and validates GitHub URL format.
 */

const mongoose = require('mongoose');
const Roadmap = require('../models/Roadmap');
const ProjectRubric = require('../models/ProjectRubric');
const ProjectAudit = require('../models/ProjectAudit');
const { parseGitHubUrl } = require('../services/githubService');
const { evaluateRepository } = require('../services/rubricEvaluator');
const {
  getOrCreateProgress,
  completeProjectTask,
  isTaskAccessible
} = require('../services/roadmapService');

/**
 * Submit a project repository for automated audit.
 * POST /api/audit/submit
 * Body: { roadmapId, taskId, repoUrl }
 */
async function submitProject(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    if (!userId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const { roadmapId, taskId, repoUrl } = req.body;

    if (!roadmapId || !taskId || !repoUrl) {
      return res.status(400).json({
        error: 'Missing required fields: roadmapId, taskId, and repoUrl are required.'
      });
    }

    // 1. Sanitize & validate GitHub repository URL
    const parsedRepo = parseGitHubUrl(repoUrl);
    if (!parsedRepo) {
      return res.status(400).json({
        error: 'Invalid GitHub URL. Must be in format https://github.com/owner/repository'
      });
    }

    // 2. Fetch roadmap and task
    const roadmap = await Roadmap.findById(roadmapId);
    if (!roadmap) {
      return res.status(404).json({ error: 'Roadmap not found.' });
    }

    const task = roadmap.tasks.id(taskId);
    if (!task) {
      return res.status(404).json({ error: 'Task not found in specified roadmap.' });
    }

    if (!task.requiresProject) {
      return res.status(400).json({
        error: 'This task does not require a project submission.'
      });
    }

    // 3. Verify task is unlocked for user (Server-side enforcement)
    const accessible = await isTaskAccessible(userId, roadmapId, taskId);
    if (!accessible) {
      return res.status(403).json({
        error: 'Forbidden: This task is locked. Complete previous roadmap tasks first.'
      });
    }

    // 4. Retrieve rubric
    let rubric = null;
    if (task.rubricId) {
      rubric = await ProjectRubric.findById(task.rubricId);
    } else {
      // Fallback: look up rubric by taskSlug
      rubric = await ProjectRubric.findOne({ slug: task.taskSlug });
    }

    if (!rubric) {
      return res.status(400).json({
        error: 'No evaluation rubric configured for this project task. Please contact support.'
      });
    }

    // 5. Calculate attempt count
    const previousAttempts = await ProjectAudit.countDocuments({ userId, taskId });
    const attemptNumber = previousAttempts + 1;

    // 6. Create initial Audit record in AUDITING state
    const cleanUrl = `https://github.com/${parsedRepo.owner}/${parsedRepo.repo}`;
    const auditRecord = await ProjectAudit.create({
      userId,
      roadmapId,
      taskId,
      repoUrl: cleanUrl,
      status: 'AUDITING',
      attemptNumber,
      auditStartedAt: new Date()
    });

    // 7. Execute evaluation engine
    let evalResult;
    try {
      evalResult = await evaluateRepository(cleanUrl, rubric);
    } catch (evalErr) {
      // Repository unreachable, empty, private, or GitHub API rate limit
      auditRecord.status = 'AUDIT_FAILED';
      auditRecord.systemError = evalErr.message || 'Audit evaluation failed.';
      auditRecord.auditCompletedAt = new Date();
      auditRecord.summaryFeedback = `Audit could not be completed: ${evalErr.message}. Ensure the repository is public and accessible.`;
      await auditRecord.save();

      return res.status(200).json({
        success: false,
        status: 'AUDIT_FAILED',
        audit: auditRecord,
        message: auditRecord.summaryFeedback
      });
    }

    // 8. Update audit record with detailed check results
    auditRecord.commitSha = evalResult.commitSha;
    auditRecord.checkResults = evalResult.checkResults;
    auditRecord.passedChecks = evalResult.passedChecks;
    auditRecord.totalChecks = evalResult.totalChecks;
    auditRecord.summaryFeedback = evalResult.summaryFeedback;
    auditRecord.auditCompletedAt = new Date();

    let updatedProgress = null;

    if (evalResult.passed) {
      // ACCEPTED: mark task complete and unlock next task server-side
      auditRecord.status = 'ACCEPTED';
      await auditRecord.save();

      updatedProgress = await completeProjectTask(userId, roadmapId, taskId);
    } else {
      // CHANGES_REQUIRED: next task remains locked, actionable feedback provided
      auditRecord.status = 'CHANGES_REQUIRED';
      await auditRecord.save();

      updatedProgress = await getOrCreateProgress(userId, roadmapId);
    }

    return res.status(200).json({
      success: true,
      status: auditRecord.status,
      audit: auditRecord,
      progress: updatedProgress
    });

  } catch (err) {
    console.error('[Audit Submit Error]', err);
    return res.status(500).json({ error: 'Internal server error while processing audit.' });
  }
}

/**
 * Get the latest audit status for a specific task.
 * GET /api/audit/status/:taskId
 */
async function getLatestAuditStatus(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { taskId } = req.params;

    if (!userId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const latestAudit = await ProjectAudit.findOne({ userId, taskId })
      .sort({ submittedAt: -1 });

    if (!latestAudit) {
      return res.json({
        status: 'NOT_SUBMITTED',
        audit: null
      });
    }

    return res.json({
      status: latestAudit.status,
      audit: latestAudit
    });
  } catch (err) {
    console.error('[Get Audit Status Error]', err);
    return res.status(500).json({ error: 'Failed to retrieve audit status.' });
  }
}

/**
 * Get full submission & audit history for a task.
 * GET /api/audit/history/:taskId
 */
async function getAuditHistory(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { taskId } = req.params;

    if (!userId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const history = await ProjectAudit.find({ userId, taskId })
      .sort({ submittedAt: -1 });

    return res.json({ history });
  } catch (err) {
    console.error('[Get Audit History Error]', err);
    return res.status(500).json({ error: 'Failed to retrieve audit history.' });
  }
}

/**
 * Get details of a single audit document by ID.
 * GET /api/audit/details/:auditId
 */
async function getAuditDetails(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    const { auditId } = req.params;

    const audit = await ProjectAudit.findById(auditId);
    if (!audit) {
      return res.status(404).json({ error: 'Audit record not found.' });
    }

    // Only creator or admin can view details
    if (String(audit.userId) !== String(userId) && req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden: Access denied.' });
    }

    return res.json({ audit });
  } catch (err) {
    console.error('[Get Audit Details Error]', err);
    return res.status(500).json({ error: 'Failed to retrieve audit details.' });
  }
}

module.exports = {
  submitProject,
  getLatestAuditStatus,
  getAuditHistory,
  getAuditDetails
};
