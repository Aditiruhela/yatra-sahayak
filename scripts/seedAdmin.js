/**
 * scripts/seedAdmin.js — Root helper to seed initial Staff and Admin accounts.
 *
 * WHY: Master spec defines scripts/seedAdmin.js for seeding staff & admin without public signup.
 */

const { seedAdminAndStaff } = require('../mern/server/src/scripts/seedAdmin');

seedAdminAndStaff()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[seedAdmin] Error:', err.message);
    process.exit(1);
  });
