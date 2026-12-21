const mongoose = require('mongoose');

let memoryServer = null;
let memoryServerIsReplicaSet = false;

function redactMongoUri(uri) {
  if (!uri || typeof uri !== 'string') return '(empty)';
  return uri.replace(/(mongodb(?:\+srv)?:\/\/)([^:@\s]+):([^@\s]+)@/i, '$1***:***@');
}

function inspectMongoUri(uri) {
  if (!uri || typeof uri !== 'string') {
    return { valid: false, reason: 'MONGODB_URI is empty.' };
  }
  const clean = uri.trim();
  const isSrv = clean.startsWith('mongodb+srv://');
  const isStd = clean.startsWith('mongodb://');
  if (!isSrv && !isStd) {
    return { valid: false, reason: 'MONGODB_URI must start with mongodb:// or mongodb+srv://.' };
  }
  if (/<[^>]+>/.test(clean)) {
    return { valid: false, reason: 'MONGODB_URI still contains unreplaced <placeholder> brackets.' };
  }
  const afterScheme = clean.split('://', 2)[1] || '';
  const atIdx = afterScheme.lastIndexOf('@');
  if (atIdx !== -1) {
    const creds = afterScheme.slice(0, atIdx);
    const colonIdx = creds.indexOf(':');
    if (colonIdx !== -1) {
      const pass = creds.slice(colonIdx + 1);
      if (/[\/?#\[\]]/.test(pass) || pass.includes('@')) {
        return {
          valid: false,
          reason: 'MONGODB_URI password contains unencoded special characters (encode via encodeURIComponent).'
        };
      }
    }
  }
  const hostPart = (atIdx !== -1 ? afterScheme.slice(atIdx + 1) : afterScheme).split('?')[0];
  const dbName = hostPart.includes('/') ? hostPart.split('/').slice(1).join('/').trim() : '';
  const isLocalhost = /\b(127\.0\.0\.1|localhost)\b/i.test(hostPart);
  return { valid: true, isSrv, isLocalhost, dbName: dbName || '(default)' };
}

/**
 * Connect to MongoDB.
 *
 * Production/normal mode (NODE_ENV !== 'test' && MONGODB_MEMORY !== 'true'):
 *   Validates MONGODB_URI without printing credentials and fails loudly if unreachable.
 *
 * Test mode (NODE_ENV === 'test' || MONGODB_MEMORY === 'true'):
 *   Falls back to MongoMemoryServer using local mongod binary so automated
 *   tests run on a clean, disposable database without touching production data.
 */
async function connectDB(customUri) {
  const isTestMode =
    process.env.NODE_ENV === 'test' || process.env.MONGODB_MEMORY === 'true';

  const uri =
    customUri ||
    process.env.MONGODB_URI ||
    'mongodb://127.0.0.1:27017/yatra_sahayak';

  const check = inspectMongoUri(uri);
  if (!check.valid) {
    throw new Error(`[MongoDB] Invalid connection string configuration: ${check.reason}`);
  }
  if (!isTestMode && process.env.NODE_ENV === 'production' && check.isLocalhost) {
    console.warn('[MongoDB] WARNING: NODE_ENV=production is pointing at a local MongoDB host. Set MONGODB_URI to MongoDB Atlas for cloud deployments.');
  }

  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000
    });
    console.log(
      `[MongoDB] Connected to: ${conn.connection.host}/${conn.connection.name}`
    );
    return conn;
  } catch (err) {
    if (!isTestMode) {
      console.error(
        `\n[MongoDB] CRITICAL: Cannot connect to ${redactMongoUri(uri)}\n` +
          `  Error: ${err.message}\n`
      );
      throw err;
    }

    // ── Test / dev mode only: use isolated in-memory MongoDB ───────────────
    console.warn(
      `[MongoDB] Direct connection failed. ` +
        `Starting MongoMemoryServer for isolated test run...`
    );
    try {
      const { MongoMemoryServer, MongoMemoryReplSet } = require('mongodb-memory-server');
      const useReplicaSet = process.env.MONGODB_REPLICA_SET === 'true';
      if (!memoryServer) {
        const binaryPath =
          'C:\\Program Files\\MongoDB\\Server\\8.2\\bin\\mongod.exe';
        const fs = require('fs');
        const binaryOpts = fs.existsSync(binaryPath)
          ? { binary: { systemBinary: binaryPath } }
          : {};

        if (useReplicaSet && MongoMemoryReplSet) {
          memoryServer = await MongoMemoryReplSet.create({
            ...binaryOpts,
            replSet: { count: 1, storageEngine: 'wiredTiger' }
          });
          memoryServerIsReplicaSet = true;
        } else {
          memoryServer = await MongoMemoryServer.create(binaryOpts);
          memoryServerIsReplicaSet = false;
        }
      }
      const memUri = memoryServer.getUri();
      const conn = await mongoose.connect(memUri);
      console.log(`[MongoDB] In-memory ${memoryServerIsReplicaSet ? 'ReplicaSet ' : ''}test DB at: ${memUri}`);
      return conn;
    } catch (memErr) {
      console.error('[MongoDB] Failed to start in-memory fallback:', memErr.message);
      throw memErr;
    }
  }
}

async function supportsTransactions() {
  try {
    if (memoryServerIsReplicaSet) return true;
    const db = mongoose.connection?.db;
    if (!db) return false;
    const hello = await db.admin().command({ hello: 1 }).catch(() => null);
    return Boolean(hello && (hello.setName || hello.msg === 'isdbgrid'));
  } catch {
    return false;
  }
}

/**
 * Execute `fn(session)` inside a true MongoDB multi-document ACID transaction when
 * connected to a replica set (MongoDB Atlas or MongoMemoryReplSet), or pass `null`
 * session gracefully on standalone instances.
 */
async function runWithOptionalTransaction(fn) {
  const canTx = await supportsTransactions();
  if (!canTx) {
    return fn(null);
  }
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

async function disconnectDB() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
    memoryServerIsReplicaSet = false;
  }
}

module.exports = {
  connectDB,
  disconnectDB,
  redactMongoUri,
  inspectMongoUri,
  supportsTransactions,
  runWithOptionalTransaction
};
