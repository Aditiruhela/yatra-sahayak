const mongoose = require('mongoose');

/**
 * Ensures MongoDB indexes on the users collection match the modern schema:
 * - Drops legacy non-sparse username_1 index (fixes E11000 duplicate key error { username: null })
 * - Ensures sparse unique indexes on username, phone, email, and googleId.
 * - Preserves existing user documents and roles.
 */
async function ensureUserIndexes() {
  try {
    const collection = mongoose.connection.db.collection('users');
    const existing = await collection.indexes();

    for (const idx of existing) {
      if (idx.name === '_id_') continue;

      // Drop non-sparse username index if present
      if (idx.name === 'username_1' && !idx.sparse) {
        console.log('[Migration] Dropping legacy non-sparse username_1 index...');
        await collection.dropIndex('username_1');
      }

      // Drop non-unique phone index if present
      if (idx.name === 'phone_1' && !idx.unique) {
        console.log('[Migration] Dropping legacy non-unique phone_1 index...');
        await collection.dropIndex('phone_1');
      }
    }

    // Re-create sparse unique indexes
    await collection.createIndex({ username: 1 }, { unique: true, sparse: true, background: true });
    await collection.createIndex({ phone: 1 }, { unique: true, sparse: true, background: true });
    await collection.createIndex({ email: 1 }, { unique: true, sparse: true, background: true });
    await collection.createIndex({ googleId: 1 }, { unique: true, sparse: true, background: true });

    console.log('[Migration] User collection sparse unique indexes verified successfully.');
  } catch (err) {
    console.error('[Migration] Failed to verify user indexes:', err.message);
  }
}

module.exports = { ensureUserIndexes };
