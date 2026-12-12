/**
 * test-roadmap-api-endpoints.js — Verifies API endpoints for Roadmap & Audit flows.
 */

const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { connectDB, disconnectDB } = require('../src/config/db');
const { env } = require('../src/config/env');
const User = require('../src/models/User');
const Roadmap = require('../src/models/Roadmap');
const ProjectRubric = require('../src/models/ProjectRubric');
const UserProgress = require('../src/models/UserProgress');
const ProjectAudit = require('../src/models/ProjectAudit');
const ReviewReport = require('../src/models/ReviewReport');
const { app } = require('../src/index');

function makeRequest(server, options, body = null) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const reqOptions = {
      hostname: '127.0.0.1',
      port,
      path: options.path,
      method: options.method || 'GET',
      headers: options.headers || {}
    };

    if (body) {
      reqOptions.headers['Content-Type'] = 'application/json';
    }

    const req = http.request(reqOptions, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(data);
        } catch {
          json = data;
        }
        resolve({ status: res.statusCode, body: json });
      });
    });

    req.on('error', reject);

    if (body) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

async function runApiTests() {
  console.log('════════════════════════════════════════════════════════════');
  console.log('   ROADMAP & AUDIT API ENDPOINTS VERIFICATION              ');
  console.log('════════════════════════════════════════════════════════════\n');

  await connectDB();

  const testServer = http.createServer(app);
  await new Promise((resolve) => testServer.listen(0, resolve));

  try {
    // 1. Create a test user and issue JWT
    const testUser = await User.create({
      name: 'API Test Dev',
      email: `api_test_${Date.now()}@example.com`,
      role: 'pilgrim'
    });

    const token = jwt.sign(
      { id: testUser._id.toString(), role: 'pilgrim', email: testUser.email },
      env.JWT_ACCESS_SECRET,
      { expiresIn: '1h' }
    );
    const authHeaders = { Authorization: `Bearer ${token}` };

    // 2. Test GET /api/roadmaps
    console.log('[API Test 1] Testing GET /api/roadmaps...');
    const roadmapsRes = await makeRequest(testServer, { path: '/api/roadmaps' });
    assert.strictEqual(roadmapsRes.status, 200);
    assert(Array.isArray(roadmapsRes.body.roadmaps));
    assert(roadmapsRes.body.roadmaps.length > 0);
    console.log('  ✔ GET /api/roadmaps returned published roadmaps.');

    const roadmap = await Roadmap.findOne({ slug: 'fullstack-web-developer' });
    assert(roadmap, 'Fullstack roadmap must exist');

    // 3. Test GET /api/roadmaps/:slug (authenticated)
    console.log('[API Test 2] Testing GET /api/roadmaps/:slug with user progress...');
    const detailRes = await makeRequest(testServer, {
      path: `/api/roadmaps/${roadmap.slug}`,
      headers: authHeaders
    });
    assert.strictEqual(detailRes.status, 200);
    assert(detailRes.body.roadmap);
    assert(detailRes.body.progress);
    assert.strictEqual(detailRes.body.progress.completedCount, 0);
    console.log('  ✔ GET /api/roadmaps/:slug initialized and returned user progress.');

    // 4. Test POST /api/roadmaps/:roadmapId/tasks/:taskId/complete (Task 1)
    console.log('[API Test 3] Testing manual task completion via API...');
    const task1 = roadmap.tasks[0];
    const compRes = await makeRequest(testServer, {
      path: `/api/roadmaps/${roadmap._id}/tasks/${task1._id}/complete`,
      method: 'POST',
      headers: authHeaders
    });
    assert.strictEqual(compRes.status, 200);
    assert(compRes.body.success);
    assert.strictEqual(compRes.body.progress.completedCount, 1);
    console.log('  ✔ POST completeTask succeeded and unlocked task 2.');

    // 5. Test Server Security: Attempting to submit audit for locked task 3 (Project)
    console.log('[API Test 4] Testing security: submitting audit for locked task...');
    const task3Project = roadmap.tasks[2];
    const lockedSubmitRes = await makeRequest(testServer, {
      path: '/api/audit/submit',
      method: 'POST',
      headers: authHeaders
    }, {
      roadmapId: roadmap._id,
      taskId: task3Project._id,
      repoUrl: 'https://github.com/octocat/Hello-World'
    });
    assert.strictEqual(lockedSubmitRes.status, 403, 'Must reject with 403 Forbidden for locked task');
    assert(lockedSubmitRes.body.error.includes('locked'));
    console.log('  ✔ Forbidden (403) returned when submitting for a locked task.');

    // 6. Test Input Validation: Submitting invalid GitHub URL
    console.log('[API Test 5] Testing validation: invalid GitHub URL...');
    const invalidUrlRes = await makeRequest(testServer, {
      path: '/api/audit/submit',
      method: 'POST',
      headers: authHeaders
    }, {
      roadmapId: roadmap._id,
      taskId: task1._id,
      repoUrl: 'https://evil.com/not-github'
    });
    assert.strictEqual(invalidUrlRes.status, 400);
    assert(invalidUrlRes.body.error.includes('Invalid GitHub URL'));
    console.log('  ✔ Bad Request (400) returned for invalid GitHub URL format.');

    // 7. Test Filing Review Issue Report
    console.log('[API Test 6] Testing POST /api/audit/reports...');
    const sampleAudit = await ProjectAudit.create({
      userId: testUser._id,
      roadmapId: roadmap._id,
      taskId: task3Project._id,
      repoUrl: 'https://github.com/test/repo',
      status: 'CHANGES_REQUIRED',
      summaryFeedback: 'Missing README'
    });

    const reportRes = await makeRequest(testServer, {
      path: '/api/audit/reports',
      method: 'POST',
      headers: authHeaders
    }, {
      auditId: sampleAudit._id,
      reason: 'The README is located in doc/README.md',
      disputedChecks: ['has_readme']
    });
    assert.strictEqual(reportRes.status, 201);
    assert(reportRes.body.report);
    assert.strictEqual(reportRes.body.report.status, 'open');
    console.log('  ✔ Review dispute report successfully created (201).');

    // Clean up test data
    await User.deleteOne({ _id: testUser._id });
    await UserProgress.deleteMany({ userId: testUser._id });
    await ProjectAudit.deleteMany({ userId: testUser._id });
    await ReviewReport.deleteMany({ userId: testUser._id });

    console.log('════════════════════════════════════════════════════════════');
    console.log('   ALL API ENDPOINT TESTS PASSED CONFIDENTLY!              ');
    console.log('════════════════════════════════════════════════════════════\n');

  } finally {
    testServer.close();
    await disconnectDB();
  }
}

if (require.main === module) {
  runApiTests().catch(err => {
    console.error('API Tests failed:', err);
    process.exit(1);
  });
}

module.exports = { runApiTests };
