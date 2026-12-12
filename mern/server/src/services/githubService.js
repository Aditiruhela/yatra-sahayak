/**
 * githubService.js — Fetches GitHub repository metadata and file contents
 *                     using the public GitHub API (no token required for
 *                     public repos).
 *
 * WHY: The audit engine needs to inspect the actual files inside a user's
 *      submitted repository. This service handles:
 *      1. Validating and parsing GitHub URLs
 *      2. Fetching the repo's default branch and latest commit SHA
 *      3. Retrieving the full file tree at that commit
 *      4. Reading individual file contents
 *
 * SECURITY: Only public repos are supported. No code execution.
 *           All content is treated as untrusted text for static analysis.
 */

const https = require('https');

// GitHub API base URL for REST v3
const GITHUB_API = 'https://api.github.com';

// User-Agent required by GitHub API
const UA = 'YatraSahayak-AuditBot/1.0';

/**
 * Parse a GitHub URL into { owner, repo }.
 * Accepts formats like:
 *   https://github.com/user/repo
 *   https://github.com/user/repo.git
 *   github.com/user/repo
 *
 * @param {string} url - The GitHub repository URL
 * @returns {{ owner: string, repo: string } | null}
 */
function parseGitHubUrl(url) {
  if (!url || typeof url !== 'string') return null;

  // Sanitize: trim, strip trailing slashes and .git suffix
  const cleaned = url.trim().replace(/\/+$/, '').replace(/\.git$/, '');

  // Strictly match github.com/<owner>/<repo> with start-of-string anchor
  const match = cleaned.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/i);
  if (!match) return null;

  return { owner: match[1], repo: match[2] };
}

/**
 * Make an HTTPS GET request to the GitHub API.
 * Returns parsed JSON on success, throws on error.
 *
 * @param {string} path - API path (e.g. "/repos/owner/repo")
 * @returns {Promise<object>}
 */
function githubGet(path) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'api.github.com',
      path,
      method: 'GET',
      headers: {
        'User-Agent': UA,
        'Accept': 'application/vnd.github.v3+json'
      }
    };

    // Use GitHub token if available (higher rate limits)
    const token = process.env.GITHUB_TOKEN;
    if (token) {
      options.headers['Authorization'] = `Bearer ${token}`;
    }

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode === 200) {
          try {
            resolve(JSON.parse(data));
          } catch (err) {
            reject(new Error(`GitHub API returned invalid JSON: ${err.message}`));
          }
        } else if (res.statusCode === 404) {
          reject(new Error('Repository not found. Make sure the repo exists and is public.'));
        } else if (res.statusCode === 403) {
          reject(new Error('GitHub API rate limit reached. Try again later.'));
        } else {
          reject(new Error(`GitHub API returned status ${res.statusCode}`));
        }
      });
    });

    req.on('error', (err) => {
      reject(new Error(`GitHub API request failed: ${err.message}`));
    });

    // 15-second timeout to avoid hanging
    req.setTimeout(15000, () => {
      req.destroy();
      reject(new Error('GitHub API request timed out (15s).'));
    });

    req.end();
  });
}

/**
 * Fetch repository metadata including default branch.
 *
 * @param {string} owner - Repository owner
 * @param {string} repo - Repository name
 * @returns {Promise<{ defaultBranch: string, fullName: string }>}
 */
async function getRepoInfo(owner, repo) {
  const data = await githubGet(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
  return {
    defaultBranch: data.default_branch || 'main',
    fullName: data.full_name
  };
}

/**
 * Get the latest commit SHA on the default branch.
 * This pins the audit to a specific version of the code.
 *
 * @param {string} owner
 * @param {string} repo
 * @param {string} branch
 * @returns {Promise<string>} Commit SHA
 */
async function getLatestCommitSha(owner, repo, branch) {
  const data = await githubGet(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(branch)}`
  );
  return data.object?.sha || null;
}

/**
 * Fetch the full file tree of the repo at a given commit SHA.
 * Returns a flat list of file paths.
 *
 * @param {string} owner
 * @param {string} repo
 * @param {string} sha - Commit SHA to get tree for
 * @returns {Promise<string[]>} Array of file paths
 */
async function getFileTree(owner, repo, sha) {
  const data = await githubGet(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${sha}?recursive=1`
  );

  if (!data.tree || !Array.isArray(data.tree)) {
    return [];
  }

  // Only return blob entries (files), not tree entries (directories)
  return data.tree
    .filter(entry => entry.type === 'blob')
    .map(entry => entry.path);
}

/**
 * Check if a directory exists in the file tree.
 *
 * @param {string} owner
 * @param {string} repo
 * @param {string} sha
 * @param {string} dirPath - Directory path to check
 * @returns {Promise<boolean>}
 */
async function directoryExists(owner, repo, sha, dirPath) {
  const data = await githubGet(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${sha}?recursive=1`
  );

  if (!data.tree || !Array.isArray(data.tree)) return false;

  // Normalize path: remove leading/trailing slashes
  const normalized = dirPath.replace(/^\/+|\/+$/g, '');

  // Check if any entry starts with this directory path
  return data.tree.some(entry =>
    entry.path === normalized ||
    entry.path.startsWith(normalized + '/')
  );
}

/**
 * Fetch the content of a specific file from the repo.
 * GitHub API returns base64-encoded content for files under 1MB.
 *
 * @param {string} owner
 * @param {string} repo
 * @param {string} filePath - Path within the repo
 * @param {string} [ref] - Branch or commit SHA (defaults to default branch)
 * @returns {Promise<string>} Decoded file content
 */
async function getFileContent(owner, repo, filePath, ref) {
  const refParam = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  const data = await githubGet(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${filePath}${refParam}`
  );

  if (data.encoding === 'base64' && data.content) {
    return Buffer.from(data.content, 'base64').toString('utf-8');
  }

  // For files too large for the API, return a placeholder
  if (data.size > 1000000) {
    return '[FILE TOO LARGE FOR INLINE CONTENT]';
  }

  return data.content || '';
}

/**
 * Simple glob-like pattern matching for file paths.
 * Supports * (any chars except /) and ** (any chars including /).
 *
 * @param {string} pattern - Glob pattern (e.g. "src/*.js", "**\/*.test.js")
 * @param {string} filePath - File path to test
 * @returns {boolean}
 */
function matchGlob(pattern, filePath) {
  const normalized = filePath.replace(/\\/g, '/');

  let regexStr = '';
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i];
    if (char === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          regexStr += '(?:.+/)?';
          i += 2;
        } else {
          regexStr += '.*';
          i += 1;
        }
      } else {
        regexStr += '[^/]*';
      }
    } else if (char === '?') {
      regexStr += '[^/]';
    } else if (['.', '+', '^', '$', '(', ')', '[', ']', '{', '}', '|', '\\'].includes(char)) {
      regexStr += '\\' + char;
    } else {
      regexStr += char;
    }
  }

  const regex = new RegExp(`^${regexStr}$`);
  return regex.test(normalized);
}

module.exports = {
  parseGitHubUrl,
  getRepoInfo,
  getLatestCommitSha,
  getFileTree,
  directoryExists,
  getFileContent,
  matchGlob
};
