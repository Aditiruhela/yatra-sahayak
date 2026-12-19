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

  const rawAdminEmail = (process.env.ADMIN_EMAIL || 'admin.local@yatrasahayak.test').toLowerCase().trim();
  const adminPassword = (process.env.ADMIN_PASSWORD || '').trim();

  const rawStaffEmail = (process.env.STAFF_EMAIL || 'staff.local@yatrasahayak.test').toLowerCase().trim();
  const staffPassword = (process.env.STAFF_PASSWORD || '').trim();

  const isLocalPlaceholder = (e) => !e || e.endsWith('.test') || e.includes('example.com') || e.startsWith('your_');
  const isPlaceholderPw = (p) => !p || p.toLowerCase().startsWith('your_') || p.toLowerCase().startsWith('paste_');

  if (isPlaceholderPw(adminPassword) || isPlaceholderPw(staffPassword)) {
    console.error('[seed] ADMIN_PASSWORD and STAFF_PASSWORD must be set to non-placeholder secrets in mern/server/.env. Use `npm run setup-admin` for custom admin creation.');
    await disconnectDB();
    process.exit(1);
  }

  // 1. Seed Admin (idempotent — never overwrites an existing account password)
  const existingAdmin = await User.findOne({ username: 'admin' });
  if (!existingAdmin) {
    const adminHash = await bcrypt.hash(adminPassword, 10);
    await User.create({
      ...(isLocalPlaceholder(rawAdminEmail) ? {} : { email: rawAdminEmail }),
      username: 'admin',
      passwordHash: adminHash,
      mustChangePassword: true,
      name: 'Mandir Prabandhak (Admin)',
      role: 'admin',
      authProviders: ['local']
    });
    console.log('[seed] Admin user initialized (role: admin).');
  } else {
    console.log('[seed] Existing admin user preserved without resetting password.');
  }

  // 2. Seed Staff (idempotent — never overwrites an existing account password)
  const existingStaff = await User.findOne({ username: 'staff' });
  if (!existingStaff) {
    const staffHash = await bcrypt.hash(staffPassword, 10);
    await User.create({
      ...(isLocalPlaceholder(rawStaffEmail) ? {} : { email: rawStaffEmail }),
      username: 'staff',
      passwordHash: staffHash,
      mustChangePassword: true,
      name: 'Gate Sevadar (Staff)',
      role: 'staff',
      authProviders: ['local']
    });
    console.log('[seed] Staff user initialized (role: staff).');
  } else {
    console.log('[seed] Existing staff user preserved without resetting password.');
  }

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
