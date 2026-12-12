/**
 * roadmapController.js — Controller for roadmap exploration, task retrieval,
 *                          and manual task completion.
 *
 * WHY: Provides:
 *      1. Listing available roadmaps.
 *      2. Getting full roadmap details + current user's progress.
 *      3. Marking non-project tasks complete (server-side enforced).
 *      4. Automatic seeding of default learning roadmaps and project rubrics.
 */

const Roadmap = require('../models/Roadmap');
const ProjectRubric = require('../models/ProjectRubric');
const {
  getOrCreateProgress,
  completeTask
} = require('../services/roadmapService');

/**
 * Get all published roadmaps.
 * GET /api/roadmaps
 */
async function getRoadmaps(req, res) {
  try {
    const filter = req.user?.role === 'admin' ? {} : { isPublished: true };
    const roadmaps = await Roadmap.find(filter).select('-tasks.rubricId');
    return res.json({ roadmaps });
  } catch (err) {
    console.error('[Get Roadmaps Error]', err);
    return res.status(500).json({ error: 'Failed to retrieve roadmaps.' });
  }
}

/**
 * Get a single roadmap by slug with tasks, rubrics, and user progress.
 * GET /api/roadmaps/:slug
 */
async function getRoadmapBySlug(req, res) {
  try {
    const { slug } = req.params;
    const userId = req.user?.id || req.user?.userId;

    const roadmap = await Roadmap.findOne({ slug }).populate('tasks.rubricId');
    if (!roadmap) {
      return res.status(404).json({ error: 'Roadmap not found.' });
    }

    let progress = null;
    if (userId) {
      progress = await getOrCreateProgress(userId, roadmap._id);
    }

    return res.json({
      roadmap,
      progress
    });
  } catch (err) {
    console.error('[Get Roadmap By Slug Error]', err);
    return res.status(500).json({ error: 'Failed to retrieve roadmap details.' });
  }
}

/**
 * Mark a non-project task as complete (manual progression).
 * POST /api/roadmaps/:roadmapId/tasks/:taskId/complete
 */
async function completeManualTask(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    if (!userId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const { roadmapId, taskId } = req.params;

    const updatedProgress = await completeTask(userId, roadmapId, taskId);
    return res.json({
      success: true,
      progress: updatedProgress
    });
  } catch (err) {
    console.error('[Complete Task Error]', err);
    const statusCode = err.message.includes('locked') ? 403 :
      err.message.includes('Project tasks') ? 400 : 500;
    return res.status(statusCode).json({ error: err.message });
  }
}

/**
 * Seed default roadmaps and rubrics if none exist in the database.
 * Invoked on startup or via admin seed endpoint.
 */
async function ensureSeedRoadmaps() {
  try {
    const existingCount = await Roadmap.countDocuments();
    if (existingCount > 0) {
      return; // Already seeded
    }

    console.log('[Roadmap Seed] Seeding default project rubrics and learning roadmaps...');

    // 1. Create Rubric 1: MERN Todo Application Project
    const todoRubric = await ProjectRubric.findOneAndUpdate(
      { slug: 'mern-todo-project' },
      {
        slug: 'mern-todo-project',
        title: 'MERN Full-Stack Todo / Task App Rubric',
        description: 'Automated evaluation criteria for the full-stack MERN todo application project.',
        passThreshold: 80,
        checks: [
          {
            checkKey: 'has_package_json',
            label: 'package.json exists at repository root',
            checkType: 'file_exists',
            target: 'package.json',
            required: true,
            weight: 2
          },
          {
            checkKey: 'has_readme',
            label: 'README.md exists with project instructions',
            checkType: 'file_exists',
            target: 'README.md',
            required: true,
            weight: 1
          },
          {
            checkKey: 'has_gitignore',
            label: '.gitignore exists to prevent committing node_modules',
            checkType: 'file_exists',
            target: '.gitignore',
            required: true,
            weight: 1
          },
          {
            checkKey: 'has_src_dir',
            label: 'Source directory (src/ or client/ or server/) exists',
            checkType: 'dir_exists',
            target: 'src',
            required: false,
            weight: 2
          },
          {
            checkKey: 'has_javascript_files',
            label: 'At least 2 JavaScript/TypeScript/JSX files present',
            checkType: 'file_count_min',
            target: '**/*.js',
            minCount: 2,
            required: true,
            weight: 2
          }
        ]
      },
      { upsert: true, new: true }
    );

    // 2. Create Rubric 2: Authentication & Security Project
    const authRubric = await ProjectRubric.findOneAndUpdate(
      { slug: 'auth-security-project' },
      {
        slug: 'auth-security-project',
        title: 'Authentication & Security Implementation Rubric',
        description: 'Verification of token generation, password hashing, and secure routing.',
        passThreshold: 80,
        checks: [
          {
            checkKey: 'has_package_json',
            label: 'package.json exists at root',
            checkType: 'file_exists',
            target: 'package.json',
            required: true,
            weight: 2
          },
          {
            checkKey: 'has_readme',
            label: 'README.md exists',
            checkType: 'file_exists',
            target: 'README.md',
            required: true,
            weight: 1
          },
          {
            checkKey: 'has_auth_token_dep',
            label: 'JWT or bcrypt package referenced in package.json',
            checkType: 'file_contains',
            target: 'package.json',
            expected: 'jwt',
            required: false,
            weight: 2
          },
          {
            checkKey: 'has_multiple_files',
            label: 'Substantive project structure (at least 3 source files)',
            checkType: 'file_count_min',
            target: '**/*.js',
            minCount: 3,
            required: true,
            weight: 2
          }
        ]
      },
      { upsert: true, new: true }
    );

    // 3. Create Sample Learning Roadmap
    await Roadmap.findOneAndUpdate(
      { slug: 'fullstack-web-developer' },
      {
        slug: 'fullstack-web-developer',
        title: 'Full-Stack Web Development Roadmap',
        description: 'Comprehensive guided learning path from fundamentals to full-stack project deployment. Complete milestone projects with automated GitHub code audits to unlock advanced modules.',
        isPublished: true,
        tasks: [
          {
            taskSlug: 'web-fundamentals',
            title: '1. Web Architecture & Modern JavaScript',
            description: 'Learn modern ES6+ JavaScript concepts, async/await, and RESTful API consumption patterns.',
            order: 1,
            requiresProject: false,
            estimatedMinutes: 45
          },
          {
            taskSlug: 'react-foundations',
            title: '2. React Components, Hooks & State Flow',
            description: 'Master component composition, useEffect lifecycle, controlled forms, and custom hooks.',
            order: 2,
            requiresProject: false,
            estimatedMinutes: 60
          },
          {
            taskSlug: 'milestone-todo-project',
            title: '3. MILESTONE PROJECT: Full-Stack Task Manager',
            description: 'Build and deploy a full-stack CRUD task application. Push your project to a public GitHub repository and submit the URL for automated verification against the rubric.',
            order: 3,
            requiresProject: true,
            rubricId: todoRubric._id,
            estimatedMinutes: 180
          },
          {
            taskSlug: 'backend-architecture',
            title: '4. Node.js, Express & MongoDB Data Modeling',
            description: 'Build resilient server APIs, Mongoose schemas, compound indexes, and ACID transactions.',
            order: 4,
            requiresProject: false,
            estimatedMinutes: 90
          },
          {
            taskSlug: 'milestone-auth-project',
            title: '5. MILESTONE PROJECT: Secure Auth & RBAC Microservice',
            description: 'Implement JWT authentication, password hashing, and role-based route guards. Submit your GitHub repository for automated code audit.',
            order: 5,
            requiresProject: true,
            rubricId: authRubric._id,
            estimatedMinutes: 150
          },
          {
            taskSlug: 'production-devops',
            title: '6. CI/CD, Containerization & Production Deployment',
            description: 'Configure automated testing pipelines, Docker containers, and zero-downtime deployment.',
            order: 6,
            requiresProject: false,
            estimatedMinutes: 75
          }
        ]
      },
      { upsert: true, new: true }
    );

    console.log('[Roadmap Seed] Default roadmaps and rubrics created successfully.');
  } catch (err) {
    console.error('[Roadmap Seed Error]', err);
  }
}

module.exports = {
  getRoadmaps,
  getRoadmapBySlug,
  completeManualTask,
  ensureSeedRoadmaps
};
