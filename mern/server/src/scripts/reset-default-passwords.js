require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const User = require('../models/User');
const bcrypt = require('bcryptjs');

async function resetPasswords() {
  const adminPassword = (process.env.ADMIN_PASSWORD || '').trim();
  const staffPassword = (process.env.STAFF_PASSWORD || '').trim();

  if (!adminPassword || !staffPassword) {
    console.error('[ERROR] Set ADMIN_PASSWORD and STAFF_PASSWORD in .env before running reset-default-passwords, or run `npm run setup-admin`.');
    process.exit(1);
  }

  await connectDB();

  const adminHash = await bcrypt.hash(adminPassword, 10);
  await User.findOneAndUpdate(
    { username: 'admin' },
    { username: 'admin', passwordHash: adminHash, role: 'admin', name: 'Mandir Prabandhak (Admin)' },
    { upsert: true }
  );

  const staffHash = await bcrypt.hash(staffPassword, 10);
  await User.findOneAndUpdate(
    { username: 'staff' },
    { username: 'staff', passwordHash: staffHash, role: 'staff', name: 'Gate Sevadar (Staff)' },
    { upsert: true }
  );

  console.log('[SUCCESS] Admin and Staff passwords updated from environment configuration.');

  await disconnectDB();
}

resetPasswords().then(() => process.exit(0)).catch(err => {
  console.error(err);
  process.exit(1);
});
