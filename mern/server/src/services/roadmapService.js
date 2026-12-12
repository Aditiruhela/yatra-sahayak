/**
 * roadmapService.js — Business logic for roadmap progression and task unlocking.
 *
 * WHY: Task unlocking must be enforced server-side. The client can display
 *      lock/unlock states but cannot bypass progression rules.
 *      This service handles:
 *      1. Initializing a user's progress when they start a roadmap
 *      2. Marking non-project tasks as complete (manual progression)
 *      3. Unlocking the next task after a project audit passes
 *      4. Checking whether a user has access to a specific task
 */

const Roadmap = require('../models/Roadmap');
const UserProgress = require('../models/UserProgress');

/**
 * Initialize or retrieve a user's progress for a roadmap.
 * On first access, the first task is unlocked and all others are locked.
 *
 * @param {string} userId - The user's ObjectId
 * @param {string} roadmapId - The roadmap's ObjectId
 * @returns {Promise<object>} The UserProgress document
 */
async function getOrCreateProgress(userId, roadmapId) {
  let progress = await UserProgress.findOne({ userId, roadmapId });

  if (!progress) {
    // First time: build initial task progress from the roadmap definition
    const roadmap = await Roadmap.findById(roadmapId);
    if (!roadmap) throw new Error('Roadmap not found');

    // Sort tasks by order to determine which is first
    const sortedTasks = [...roadmap.tasks].sort((a, b) => a.order - b.order);

    const taskProgress = sortedTasks.map((task, index) => ({
      taskId: task._id,
      status: index === 0 ? 'unlocked' : 'locked', // Only first task is unlocked
      completedAt: null
    }));

    progress = await UserProgress.create({
      userId,
      roadmapId,
      taskProgress,
      completedCount: 0,
      isComplete: false
    });
  }

  return progress;
}

/**
 * Mark a non-project task as complete and unlock the next task.
 * Project tasks can only be completed through the audit system.
 *
 * @param {string} userId
 * @param {string} roadmapId
 * @param {string} taskId - The task to mark as complete
 * @returns {Promise<object>} Updated UserProgress
 */
async function completeTask(userId, roadmapId, taskId) {
  const roadmap = await Roadmap.findById(roadmapId);
  if (!roadmap) throw new Error('Roadmap not found');

  // Find the task in the roadmap definition
  const task = roadmap.tasks.id(taskId);
  if (!task) throw new Error('Task not found in roadmap');

  // Project tasks cannot be manually completed — they must go through audit
  if (task.requiresProject) {
    throw new Error('Project tasks must be completed through the audit system');
  }

  const progress = await getOrCreateProgress(userId, roadmapId);

  // Find this task's progress entry
  const taskEntry = progress.taskProgress.find(
    tp => tp.taskId.toString() === taskId.toString()
  );
  if (!taskEntry) throw new Error('Task progress entry not found');

  // Cannot complete a locked task (server-side enforcement)
  if (taskEntry.status === 'locked') {
    throw new Error('This task is locked. Complete previous tasks first.');
  }

  // Already completed — idempotent, just return current state
  if (taskEntry.status === 'completed') {
    return progress;
  }

  // Mark as completed
  taskEntry.status = 'completed';
  taskEntry.completedAt = new Date();

  // Unlock the next task in order
  unlockNextTask(progress, roadmap);

  // Update denormalized count
  progress.completedCount = progress.taskProgress.filter(tp => tp.status === 'completed').length;
  progress.isComplete = progress.completedCount === progress.taskProgress.length;

  await progress.save();
  return progress;
}

/**
 * Complete a project task after successful audit.
 * Called by the audit controller when a submission is ACCEPTED.
 *
 * @param {string} userId
 * @param {string} roadmapId
 * @param {string} taskId
 * @returns {Promise<object>} Updated UserProgress
 */
async function completeProjectTask(userId, roadmapId, taskId) {
  const roadmap = await Roadmap.findById(roadmapId);
  if (!roadmap) throw new Error('Roadmap not found');

  const progress = await getOrCreateProgress(userId, roadmapId);

  const taskEntry = progress.taskProgress.find(
    tp => tp.taskId.toString() === taskId.toString()
  );
  if (!taskEntry) throw new Error('Task progress entry not found');

  // Mark as completed
  taskEntry.status = 'completed';
  taskEntry.completedAt = new Date();

  // Unlock the next task
  unlockNextTask(progress, roadmap);

  // Update denormalized count
  progress.completedCount = progress.taskProgress.filter(tp => tp.status === 'completed').length;
  progress.isComplete = progress.completedCount === progress.taskProgress.length;

  await progress.save();
  return progress;
}

/**
 * Unlock the next locked task after the latest completed task.
 * Internal helper — not exported.
 *
 * @param {object} progress - UserProgress document
 * @param {object} roadmap - Roadmap document
 */
function unlockNextTask(progress, roadmap) {
  // Sort roadmap tasks by order
  const sortedTasks = [...roadmap.tasks].sort((a, b) => a.order - b.order);

  // Find the first locked task whose predecessor is completed
  for (let i = 0; i < sortedTasks.length; i++) {
    const taskId = sortedTasks[i]._id.toString();
    const entry = progress.taskProgress.find(tp => tp.taskId.toString() === taskId);

    if (entry && entry.status === 'locked') {
      // Check if the previous task (i-1) is completed
      if (i === 0) {
        // First task should always be unlocked
        entry.status = 'unlocked';
      } else {
        const prevTaskId = sortedTasks[i - 1]._id.toString();
        const prevEntry = progress.taskProgress.find(tp => tp.taskId.toString() === prevTaskId);
        if (prevEntry && prevEntry.status === 'completed') {
          entry.status = 'unlocked';
        }
      }
      break; // Only unlock one task at a time
    }
  }
}

/**
 * Check whether a user has access (unlocked or completed) to a specific task.
 *
 * @param {string} userId
 * @param {string} roadmapId
 * @param {string} taskId
 * @returns {Promise<boolean>}
 */
async function isTaskAccessible(userId, roadmapId, taskId) {
  const progress = await UserProgress.findOne({ userId, roadmapId });
  if (!progress) return false;

  const entry = progress.taskProgress.find(
    tp => tp.taskId.toString() === taskId.toString()
  );

  return entry && (entry.status === 'unlocked' || entry.status === 'completed');
}

module.exports = {
  getOrCreateProgress,
  completeTask,
  completeProjectTask,
  isTaskAccessible
};
