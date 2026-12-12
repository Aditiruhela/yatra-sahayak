/**
 * Setup First Admin User (CLI Utility)
 *
 * Allows the temple administrator to create an admin account on an empty
 * or existing database without shipping any default hardcoded passwords.
 *
 * Usage:
 *   node src/scripts/setup-first-admin.js <username> <password> "<Full Name>"
 * Or via npm:
 *   npm run setup-admin -- <username> <password> "<Full Name>"
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const bcrypt = require('bcryptjs');
const { connectDB, disconnectDB } = require('../config/db');
const User = require('../models/User');

async function setupFirstAdmin() {
  const args = process.argv.slice(2);
  const username = args[0];
  const password = args[1];
  const fullName = args[2] || 'Temple Administrator';

  if (!username || !password) {
    console.log('\nUsage: npm run setup-admin -- <username> <password> "[Full Name]"\n');
    console.log('Example: npm run setup-admin -- mahant SecurePass2026! "Mahant Ji"\n');
    process.exit(1);
  }

  if (password.length < 8) {
    console.error('Error: Password must be at least 8 characters long.');
    process.exit(1);
  }

  try {
    await connectDB();

    const existing = await User.findOne({ username: username.toLowerCase().trim() });
    if (existing) {
      console.log(`\nUser "${username}" already exists. Updating password and ensuring admin role...`);
      existing.passwordHash = await bcrypt.hash(password, 12);
      existing.role = 'admin';
      existing.name = fullName;
      await existing.save();
      console.log(`✓ Admin user "${username}" successfully updated.\n`);
    } else {
      const hash = await bcrypt.hash(password, 12);
      await User.create({
        username: username.toLowerCase().trim(),
        passwordHash: hash,
        name: fullName,
        role: 'admin'
      });
      console.log(`\n✓ New Admin account "${username}" successfully created!\n`);
    }

    await disconnectDB();
    process.exit(0);
  } catch (err) {
    console.error('Setup failed:', err.message);
    process.exit(1);
  }
}

setupFirstAdmin();

