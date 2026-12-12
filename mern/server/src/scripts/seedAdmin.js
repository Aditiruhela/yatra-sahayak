/**
 * seedAdmin.js — Seed initial Staff and Admin accounts.
 *
 * WHY: No public registration is allowed for staff or admin roles.
 *      Accounts are created solely via this seed script.
 *
 * Usage:
 *   node src/scripts/seedAdmin.js
 */

const bcrypt = require('bcryptjs');
require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const User = require('../models/User');

async function seedAdminAndStaff() {
  console.log('[seed] Connecting to MongoDB...');
  await connectDB();

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@yatrasahayak.in').toLowerCase().trim();
  const adminPassword = (process.env.ADMIN_PASSWORD || '').trim();

  const staffEmail = (process.env.STAFF_EMAIL || 'staff@yatrasahayak.in').toLowerCase().trim();
  const staffPassword = (process.env.STAFF_PASSWORD || '').trim();

  if (!adminPassword || !staffPassword) {
    console.error('[seed] ADMIN_PASSWORD and STAFF_PASSWORD must be set in environment (.env). Use `npm run setup-admin` for custom admin creation.');
    await disconnectDB();
    process.exit(1);
  }

  // 1. Seed Admin
  const adminHash = await bcrypt.hash(adminPassword, 10);
  const adminUser = await User.findOneAndUpdate(
    { $or: [{ email: adminEmail }, { username: 'admin' }] },
    {
      $set: {
        email: adminEmail,
        username: 'admin',
        passwordHash: adminHash,
        name: 'Mandir Prabandhak (Admin)',
        role: 'admin',
        authProviders: ['local']
      }
    },
    { upsert: true, new: true }
  );
  console.log(`[seed] Admin user ensured: ${adminEmail} (role: ${adminUser.role})`);

  // 2. Seed Staff
  const staffHash = await bcrypt.hash(staffPassword, 10);
  const staffUser = await User.findOneAndUpdate(
    { $or: [{ email: staffEmail }, { username: 'staff' }] },
    {
      $set: {
        email: staffEmail,
        username: 'staff',
        passwordHash: staffHash,
        name: 'Gate Sevadar (Staff)',
        role: 'staff',
        authProviders: ['local']
      }
    },
    { upsert: true, new: true }
  );
  console.log(`[seed] Staff user ensured: ${staffEmail} (role: ${staffUser.role})`);

  await disconnectDB();
  console.log('[seed] Seeding completed.');
}

if (require.main === module) {
  seedAdminAndStaff()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[seed] Error:', err.message);
      process.exit(1);
    });
}

module.exports = { seedAdminAndStaff };
