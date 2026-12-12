/**
 * test-roadmap-github-audit.js — Comprehensive Test Suite for Automated GitHub
 *                                 Project Audit & Roadmap Unlock System.
 *
 * Verifies:
 *   1. GitHub URL Parsing, Validation & Sanitization
 *   2. Rubric Evaluator Engine (file_exists, file_contains, file_count_min, dir_exists)
 *   3. Score calculation and required check enforcement
 *   4. Server-Side Progression & Unlocking Security (cannot bypass locked tasks, cannot fake complete project)
 *   5. Full Audit Lifecycle (SUBMIT -> AUDITING -> ACCEPTED/CHANGES_REQUIRED -> Next Task Unlocked)
 *   6. Review Issue Dispute Reports & Admin Resolution Flow
 */

const assert = require('assert');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const Roadmap = require('../src/models/Roadmap');
const ProjectRubric = require('../src/models/ProjectRubric');
const UserProgress = require('../src/models/UserProgress');
const ProjectAudit = require('../src/models/ProjectAudit');
const ReviewReport = require('../src/models/ReviewReport');

const { parseGitHubUrl, matchGlob } = require('../src/services/githubService');
const { evaluateCheck, evaluateRepository } = require('../src/services/rubricEvaluator');
const {
  getOrCreateProgress,
  completeTask,
  completeProjectTask,
  isTaskAccessible
} = require('../src/services/roadmapService');
const { ensureSeedRoadmaps } = require('../src/controllers/roadmapController');

async function runTests() {
  console.log('════════════════════════════════════════════════════════════');
  console.log('   AUTOMATED GITHUB PROJECT AUDIT & ROADMAP TEST SUITE      ');
  console.log('════════════════════════════════════════════════════════════\n');

  await connectDB();

  try {
    // ── SUITE 1: GitHub URL Validation & Sanitization ─────────────────────
    console.log('[Suite 1] Testing GitHub URL parsing & sanitization...');

    const validUrls = [
      'https://github.com/octocat/Hello-World',
      'https://github.com/octocat/Hello-World.git',
      'https://github.com/octocat/Hello-World/',
      'http://github.com/user_123/my-repo-name',
      'github.com/developer/fullstack-app'
    ];

    for (const url of validUrls) {
      const parsed = parseGitHubUrl(url);
      assert(parsed, `Should parse valid URL: ${url}`);
      assert(parsed.owner, `Owner should be extracted from: ${url}`);
      assert(parsed.repo, `Repo should be extracted from: ${url}`);
    }

    const invalidUrls = [
      '',
      null,
      undefined,
      'not-a-url',
      'https://gitlab.com/user/repo',
      'https://bitbucket.org/user/repo',
      'https://evil-site.com?q=github.com/user/repo',
      '<script>alert(1)</script>'
    ];

    for (const url of invalidUrls) {
      const parsed = parseGitHubUrl(url);
      assert.strictEqual(parsed, null, `Should reject invalid URL: ${url}`);
    }
    console.log('  ✔ GitHub URL parsing passed (valid formats accepted, invalid/malicious rejected).\n');

    // ── SUITE 2: Glob Matching Utility ────────────────────────────────────
    console.log('[Suite 2] Testing glob pattern matching...');

    assert(matchGlob('package.json', 'package.json'), 'Exact file match');
    assert(!matchGlob('package.json', 'server/package.json'), 'Root file does not match nested');
    assert(matchGlob('**/*.js', 'src/controllers/userController.js'), '** matches nested folders');
    assert(matchGlob('**/*.js', 'index.js'), '** matches root files');
    assert(matchGlob('*.md', 'README.md'), '* matches single segment filename');
    assert(!matchGlob('*.md', 'docs/README.md'), '* does not cross directory boundaries');
    console.log('  ✔ Glob pattern matching passed.\n');

    // ── SUITE 3: Rubric Check Evaluation Engine ───────────────────────────
    console.log('[Suite 3] Testing deterministic rubric check evaluation...');

    const mockFileTree = [
      'package.json',
      'README.md',
      '.gitignore',
      'src/index.js',
      'src/controllers/authController.js',
      'src/models/User.js',
      'tests/unit.test.js'
    ];

    const mockFiles = {
      'package.json': JSON.stringify({ name: 'my-mern-app', dependencies: { jsonwebtoken: '^9.0.0', express: '^4.18.0' } }),
      'README.md': '# Full Stack Project\n\n## Getting Started\nRun npm install and npm start.'
    };

    const mockReadFile = async (path) => mockFiles[path] || '';

    // Check: file_exists (exact)
    const checkFileExists = await evaluateCheck(
      { checkKey: 'c1', label: 'package.json exists', checkType: 'file_exists', target: 'package.json' },
      mockFileTree, mockReadFile, 'octo', 'repo', 'sha123'
    );
    assert.strictEqual(checkFileExists.passed, true);
    assert(checkFileExists.evidence.includes('exists'));

    // Check: file_exists (missing file)
    const checkMissingFile = await evaluateCheck(
      { checkKey: 'c2', label: 'Dockerfile exists', checkType: 'file_exists', target: 'Dockerfile' },
      mockFileTree, mockReadFile, 'octo', 'repo', 'sha123'
    );
    assert.strictEqual(checkMissingFile.passed, false);
    assert(checkMissingFile.feedback.includes('Dockerfile'));

    // Check: file_contains (string)
    const checkFileContains = await evaluateCheck(
      { checkKey: 'c3', label: 'JWT in package.json', checkType: 'file_contains', target: 'package.json', expected: 'jsonwebtoken' },
      mockFileTree, mockReadFile, 'octo', 'repo', 'sha123'
    );
    assert.strictEqual(checkFileContains.passed, true);

    // Check: file_count_min
    const checkCountMin = await evaluateCheck(
      { checkKey: 'c4', label: 'At least 3 JS files', checkType: 'file_count_min', target: '**/*.js', minCount: 3 },
      mockFileTree, mockReadFile, 'octo', 'repo', 'sha123'
    );
    assert.strictEqual(checkCountMin.passed, true);

    // Check: dir_exists
    const checkDirExists = await evaluateCheck(
      { checkKey: 'c5', label: 'src directory exists', checkType: 'dir_exists', target: 'src' },
      mockFileTree, mockReadFile, 'octo', 'repo', 'sha123'
    );
    assert.strictEqual(checkDirExists.passed, true);

    console.log('  ✔ Rubric check evaluation passed (file_exists, file_contains, file_count_min, dir_exists).\n');

    // ── SUITE 4: Roadmap Seeding & Progression Security ───────────────────
    console.log('[Suite 4] Testing roadmap progression & server-side security...');

    await ensureSeedRoadmaps();
    const roadmap = await Roadmap.findOne({ slug: 'fullstack-web-developer' }).populate('tasks.rubricId');
    assert(roadmap, 'Default roadmap must exist');
    assert(roadmap.tasks.length >= 4, 'Roadmap must have multiple tasks');

    // Create a temporary test user
    const testEmail = `test_learner_${Date.now()}@yatrasahayak.org`;
    const testUser = await User.create({
      name: 'Test Learner',
      email: testEmail,
      role: 'pilgrim'
    });

    // 1. Initial user progress: only Task 1 is unlocked!
    const progress = await getOrCreateProgress(testUser._id, roadmap._id);
    assert.strictEqual(progress.completedCount, 0);

    const task1 = roadmap.tasks[0];
    const task2 = roadmap.tasks[1];
    const task3Project = roadmap.tasks[2]; // requiresProject: true

    const t1Entry = progress.taskProgress.find(tp => String(tp.taskId) === String(task1._id));
    const t2Entry = progress.taskProgress.find(tp => String(tp.taskId) === String(task2._id));
    const t3Entry = progress.taskProgress.find(tp => String(tp.taskId) === String(task3Project._id));

    assert.strictEqual(t1Entry.status, 'unlocked', 'Task 1 must be unlocked initially');
    assert.strictEqual(t2Entry.status, 'locked', 'Task 2 must be locked initially');
    assert.strictEqual(t3Entry.status, 'locked', 'Task 3 must be locked initially');

    // 2. Server-side security: cannot complete a locked task directly
    let lockedErrorCaught = false;
    try {
      await completeTask(testUser._id, roadmap._id, task2._id);
    } catch (err) {
      lockedErrorCaught = true;
      assert(err.message.includes('locked'), 'Must reject completion of locked task');
    }
    assert(lockedErrorCaught, 'Attempting to complete a locked task must throw');

    // 3. Complete Task 1 (non-project manual completion)
    const progressAfterT1 = await completeTask(testUser._id, roadmap._id, task1._id);
    const updatedT1 = progressAfterT1.taskProgress.find(tp => String(tp.taskId) === String(task1._id));
    const updatedT2 = progressAfterT1.taskProgress.find(tp => String(tp.taskId) === String(task2._id));

    assert.strictEqual(updatedT1.status, 'completed', 'Task 1 should be marked completed');
    assert.strictEqual(updatedT2.status, 'unlocked', 'Task 2 should now be unlocked!');

    // 4. Server-side security: cannot manually complete a project task!
    let projectManualErrorCaught = false;
    try {
      await completeTask(testUser._id, roadmap._id, task3Project._id);
    } catch (err) {
      projectManualErrorCaught = true;
      assert(err.message.includes('audit'), 'Must reject manual completion of project task');
    }
    assert(projectManualErrorCaught, 'Attempting to manually complete a project task must throw');

    console.log('  ✔ Server-side progression security passed (locked tasks protected, projects require audit).\n');

    // ── SUITE 5: Project Audit Lifecycle & Auto-Unlock ────────────────────
    console.log('[Suite 5] Testing project audit evaluation & roadmap auto-unlock...');

    // Complete Task 2 so Task 3 (Project) unlocks
    await completeTask(testUser._id, roadmap._id, task2._id);
    const progressBeforeAudit = await getOrCreateProgress(testUser._id, roadmap._id);
    const t3Unlocked = progressBeforeAudit.taskProgress.find(tp => String(tp.taskId) === String(task3Project._id));
    assert.strictEqual(t3Unlocked.status, 'unlocked', 'Task 3 Project must now be unlocked');

    // Create an audit record simulating CHANGES_REQUIRED
    const auditRejected = await ProjectAudit.create({
      userId: testUser._id,
      roadmapId: roadmap._id,
      taskId: task3Project._id,
      repoUrl: 'https://github.com/test-user/incomplete-app',
      commitSha: 'commit_failed_123',
      status: 'CHANGES_REQUIRED',
      passedChecks: 1,
      totalChecks: 3,
      summaryFeedback: 'Missing required files: .gitignore, src/'
    });

    // Check that next task (Task 4) is STILL locked
    const progressAfterReject = await getOrCreateProgress(testUser._id, roadmap._id);
    const task4 = roadmap.tasks[3];
    const t4Entry = progressAfterReject.taskProgress.find(tp => String(tp.taskId) === String(task4._id));
    assert.strictEqual(t4Entry.status, 'locked', 'Task 4 must remain locked when project has CHANGES_REQUIRED');

    // Now simulate an ACCEPTED audit via completeProjectTask
    const auditAccepted = await ProjectAudit.create({
      userId: testUser._id,
      roadmapId: roadmap._id,
      taskId: task3Project._id,
      repoUrl: 'https://github.com/test-user/complete-todo-app',
      commitSha: 'commit_passed_456',
      status: 'ACCEPTED',
      attemptNumber: 2,
      passedChecks: 3,
      totalChecks: 3,
      summaryFeedback: 'All checks passed (3/3). Great work!'
    });

    const progressAfterAccept = await completeProjectTask(testUser._id, roadmap._id, task3Project._id);
    const t3Final = progressAfterAccept.taskProgress.find(tp => String(tp.taskId) === String(task3Project._id));
    const t4Final = progressAfterAccept.taskProgress.find(tp => String(tp.taskId) === String(task4._id));

    assert.strictEqual(t3Final.status, 'completed', 'Project task must now be completed');
    assert.strictEqual(t4Final.status, 'unlocked', 'Task 4 MUST be automatically unlocked!');

    console.log('  ✔ Project audit lifecycle passed (rejected keeps locked, accepted unlocks next task).\n');

    // ── SUITE 6: Review Issue Report & Admin Resolution ───────────────────
    console.log('[Suite 6] Testing review issue dispute reports...');

    const report = await ReviewReport.create({
      userId: testUser._id,
      auditId: auditRejected._id,
      reason: 'My source files are in app/ instead of src/. The rubric should accept this.',
      disputedChecks: ['has_src_dir'],
      status: 'open'
    });

    assert.strictEqual(report.status, 'open');
    assert.strictEqual(report.disputedChecks.length, 1);

    // Admin resolves report
    report.status = 'resolved';
    report.adminNotes = 'Reviewed code structure: app/ directory contains full application source. Approved.';
    report.resolvedAt = new Date();
    await report.save();

    const fetchedReport = await ReviewReport.findById(report._id);
    assert.strictEqual(fetchedReport.status, 'resolved');
    assert(fetchedReport.adminNotes.includes('Approved'));

    console.log('  ✔ Review dispute report creation and admin resolution passed.\n');

    // Clean up test data
    await User.deleteOne({ _id: testUser._id });
    await UserProgress.deleteMany({ userId: testUser._id });
    await ProjectAudit.deleteMany({ userId: testUser._id });
    await ReviewReport.deleteMany({ userId: testUser._id });

    console.log('════════════════════════════════════════════════════════════');
    console.log('   ALL 6 TEST SUITES PASSED CONFIDENTLY (100% SUCCESS)    ');
    console.log('════════════════════════════════════════════════════════════\n');

  } finally {
    await disconnectDB();
  }
}

if (require.main === module) {
  runTests().catch(err => {
    console.error('Test suite failed:', err);
    process.exit(1);
  });
}

module.exports = { runTests };
