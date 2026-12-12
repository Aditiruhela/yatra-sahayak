/**
 * rubricEvaluator.js — Evaluates a GitHub repository against a project rubric.
 *
 * WHY: This is the core audit engine. It takes a rubric (set of checks)
 *      and evaluates a GitHub repo against each check, producing a
 *      pass/fail result with evidence and actionable feedback.
 *
 * Check types supported:
 *   - file_exists: Does a specific file or glob pattern exist in the repo?
 *   - file_contains: Does a file contain a specific string or regex match?
 *   - file_count_min: Are there at least N files matching a glob pattern?
 *   - dir_exists: Does a specific directory exist?
 *   - custom: Evaluated via AI/LLM analysis (placeholder for future Groq integration)
 *
 * SECURITY: No code execution. All checks are static file analysis.
 *           File contents are treated as untrusted text.
 */

const {
  parseGitHubUrl,
  getRepoInfo,
  getLatestCommitSha,
  getFileTree,
  directoryExists,
  getFileContent,
  matchGlob
} = require('./githubService');

/**
 * Evaluate a single check against the repository file tree and content.
 *
 * @param {object} check - A check from the rubric (checkKey, checkType, target, etc.)
 * @param {string[]} fileTree - Flat list of file paths in the repo
 * @param {Function} readFile - Async function to read a file's content
 * @param {string} owner - Repo owner
 * @param {string} repo - Repo name
 * @param {string} commitSha - Commit SHA for pinned reads
 * @returns {Promise<{ checkKey: string, label: string, passed: boolean, evidence: string, feedback: string }>}
 */
async function evaluateCheck(check, fileTree, readFile, owner, repo, commitSha) {
  const result = {
    checkKey: check.checkKey,
    label: check.label,
    passed: false,
    evidence: '',
    feedback: ''
  };

  try {
    switch (check.checkType) {

      // ── file_exists: Check if a file or glob pattern exists ──────────────
      case 'file_exists': {
        const target = check.target || '';
        const hasGlob = target.includes('*');

        if (hasGlob) {
          // Match against glob pattern
          const matches = fileTree.filter(f => matchGlob(target, f));
          result.passed = matches.length > 0;
          result.evidence = result.passed
            ? `Found ${matches.length} file(s) matching "${target}": ${matches.slice(0, 5).join(', ')}`
            : `No files found matching pattern "${target}"`;
        } else {
          // Exact file path check
          result.passed = fileTree.includes(target);
          result.evidence = result.passed
            ? `File "${target}" exists in the repository`
            : `File "${target}" not found in the repository`;
        }

        if (!result.passed) {
          result.feedback = `Please add the required file: ${target}`;
        }
        break;
      }

      // ── file_contains: Check if a file contains expected content ────────
      case 'file_contains': {
        const target = check.target || '';
        const expected = check.expected || '';

        if (!fileTree.includes(target)) {
          result.passed = false;
          result.evidence = `File "${target}" does not exist`;
          result.feedback = `Create the file "${target}" and ensure it contains: ${expected}`;
          break;
        }

        const content = await readFile(target);

        // Try as regex first, fall back to string includes
        let matches = false;
        try {
          const regex = new RegExp(expected, 'i');
          matches = regex.test(content);
        } catch {
          // Not a valid regex, use string includes
          matches = content.toLowerCase().includes(expected.toLowerCase());
        }

        result.passed = matches;
        result.evidence = matches
          ? `File "${target}" contains the expected content`
          : `File "${target}" does not contain: "${expected}"`;

        if (!result.passed) {
          result.feedback = `Update "${target}" to include: ${expected}`;
        }
        break;
      }

      // ── file_count_min: Check minimum number of files matching pattern ──
      case 'file_count_min': {
        const target = check.target || '**/*';
        const minCount = check.minCount || 1;
        const matchingFiles = fileTree.filter(f => matchGlob(target, f));

        result.passed = matchingFiles.length >= minCount;
        result.evidence = `Found ${matchingFiles.length} file(s) matching "${target}" (need at least ${minCount})`;

        if (!result.passed) {
          result.feedback = `Add at least ${minCount - matchingFiles.length} more file(s) matching pattern "${target}"`;
        }
        break;
      }

      // ── dir_exists: Check if a directory exists ─────────────────────────
      case 'dir_exists': {
        const target = check.target || '';
        // Check if any file in the tree starts with this directory path
        const normalizedDir = target.replace(/^\/+|\/+$/g, '');
        result.passed = fileTree.some(f => f.startsWith(normalizedDir + '/') || f === normalizedDir);
        result.evidence = result.passed
          ? `Directory "${target}" exists in the repository`
          : `Directory "${target}" not found in the repository`;

        if (!result.passed) {
          result.feedback = `Create the required directory: ${target}/`;
        }
        break;
      }

      // ── custom: AI/LLM-assisted semantic check (basic implementation) ───
      case 'custom': {
        // For now, custom checks pass if the target file exists and is non-empty.
        // In production, this would call Groq/LLM for semantic analysis.
        const target = check.target || '';
        if (target && fileTree.includes(target)) {
          const content = await readFile(target);
          result.passed = content.trim().length > 50; // Minimal content check
          result.evidence = result.passed
            ? `File "${target}" exists with substantive content (${content.length} chars)`
            : `File "${target}" exists but appears empty or trivial`;
        } else if (!target) {
          // Custom check without a target file — mark as needing manual review
          result.passed = false;
          result.evidence = 'Custom check requires manual or AI review';
        } else {
          result.passed = false;
          result.evidence = `Required file "${target}" not found`;
        }

        if (!result.passed) {
          result.feedback = check.aiPrompt || `Ensure "${target}" contains meaningful implementation`;
        }
        break;
      }

      default:
        result.evidence = `Unknown check type: ${check.checkType}`;
        result.feedback = 'This check could not be evaluated — contact an admin.';
    }
  } catch (err) {
    // Individual check errors should not crash the entire audit
    result.passed = false;
    result.evidence = `Error evaluating check: ${err.message}`;
    result.feedback = 'This check encountered an error. Please try resubmitting.';
  }

  return result;
}

/**
 * Run the full audit of a GitHub repository against a rubric.
 *
 * @param {string} repoUrl - GitHub repository URL
 * @param {object} rubric - The ProjectRubric document with checks array
 * @returns {Promise<{
 *   commitSha: string,
 *   checkResults: Array,
 *   passedChecks: number,
 *   totalChecks: number,
 *   passed: boolean,
 *   summaryFeedback: string
 * }>}
 */
async function evaluateRepository(repoUrl, rubric) {
  // 1. Parse and validate the GitHub URL
  const parsed = parseGitHubUrl(repoUrl);
  if (!parsed) {
    throw new Error('Invalid GitHub URL. Expected format: https://github.com/owner/repo');
  }

  const { owner, repo } = parsed;

  // 2. Fetch repo info and pin to latest commit SHA
  const repoInfo = await getRepoInfo(owner, repo);
  const commitSha = await getLatestCommitSha(owner, repo, repoInfo.defaultBranch);

  if (!commitSha) {
    throw new Error('Could not determine the latest commit. Is the repository empty?');
  }

  // 3. Fetch the complete file tree at this commit
  const fileTree = await getFileTree(owner, repo, commitSha);

  // 4. Create a file reader function scoped to this repo+commit
  const readFile = (filePath) => getFileContent(owner, repo, filePath, commitSha);

  // 5. Evaluate every check in the rubric
  const checks = rubric.checks || [];
  const checkResults = [];
  for (const check of checks) {
    const result = await evaluateCheck(check, fileTree, readFile, owner, repo, commitSha);
    checkResults.push(result);
  }

  // 6. Calculate pass/fail based on rubric threshold
  const totalChecks = checkResults.length;
  const passedChecks = checkResults.filter(r => r.passed).length;

  // Calculate weighted score
  let totalWeight = 0;
  let passedWeight = 0;
  for (let i = 0; i < checks.length; i++) {
    const weight = checks[i].weight || 1;
    totalWeight += weight;
    if (checkResults[i].passed) {
      passedWeight += weight;
    }
  }

  const scorePercent = totalWeight > 0 ? (passedWeight / totalWeight) * 100 : 0;
  const passed = scorePercent >= (rubric.passThreshold || 100);

  // Check if any required check failed (required checks must all pass)
  const requiredFailed = checks.some((check, i) => check.required && !checkResults[i].passed);
  const finalPassed = passed && !requiredFailed;

  // 7. Generate summary feedback
  const failedResults = checkResults.filter(r => !r.passed);
  let summaryFeedback = '';

  if (finalPassed) {
    summaryFeedback = `All checks passed (${passedChecks}/${totalChecks}). Great work!`;
  } else {
    const failedList = failedResults.map(r => `• ${r.label}: ${r.feedback}`).join('\n');
    summaryFeedback = `${passedChecks} of ${totalChecks} checks passed. Please fix the following:\n${failedList}`;
  }

  return {
    commitSha,
    checkResults,
    passedChecks,
    totalChecks,
    passed: finalPassed,
    summaryFeedback
  };
}

module.exports = {
  evaluateCheck,
  evaluateRepository
};
