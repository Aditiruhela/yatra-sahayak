const mongoose = require('mongoose');

let memoryServer = null;

/**
 * Connect to MongoDB.
 *
 * Production/normal mode (NODE_ENV !== 'test' && MONGODB_MEMORY !== 'true'):
 *   Connects to MONGODB_URI. If the connection fails, throws an error.
 *   The caller (startServer) exits the process — NO silent in-memory fallback.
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
      // In production, fail loudly — do NOT silently switch to empty storage.
      console.error(
        `\n[MongoDB] CRITICAL: Cannot connect to ${uri}\n` +
          `  Error: ${err.message}\n` +
          `  Ensure MongoDB is running:\n` +
          `    & "C:\\Program Files\\MongoDB\\Server\\8.2\\bin\\mongod.exe" ` +
          `--dbpath "C:\\Users\\Dell\\Desktop\\yatra-sahayak\\.mongo_data" ` +
          `--port 27017 --bind_ip 127.0.0.1\n`
      );
      throw err; // startServer() will catch this and call process.exit(1)
    }

    // ── Test / dev mode only: use isolated in-memory MongoDB ───────────────
    console.warn(
      `[MongoDB] Direct connection failed. ` +
        `Starting MongoMemoryServer for isolated test run...`
    );
    try {
      const { MongoMemoryServer } = require('mongodb-memory-server');
      if (!memoryServer) {
        const binaryPath =
          'C:\\Program Files\\MongoDB\\Server\\8.2\\bin\\mongod.exe';
        const fs = require('fs');
        const options = fs.existsSync(binaryPath)
          ? { binary: { systemBinary: binaryPath } }
          : {};
        memoryServer = await MongoMemoryServer.create(options);
      }
      const memUri = memoryServer.getUri();
      const conn = await mongoose.connect(memUri);
      console.log(`[MongoDB] In-memory test DB at: ${memUri}`);
      return conn;
    } catch (memErr) {
      console.error('[MongoDB] Failed to start in-memory fallback:', memErr.message);
      throw memErr;
    }
  }
}

async function disconnectDB() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

module.exports = { connectDB, disconnectDB };
