const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const UserSchema = new mongoose.Schema({
  // Unique identifiers
  username: { type: String, lowercase: true, trim: true, sparse: true, index: { unique: true, sparse: true } },
  phone: { type: String, trim: true, sparse: true, index: { unique: true, sparse: true } },
  countryCode: { type: String, default: '+91', trim: true },
  email: { type: String, lowercase: true, trim: true, sparse: true, index: { unique: true, sparse: true } },
  googleId: { type: String, trim: true, sparse: true, index: { unique: true, sparse: true } },

  // Verification states
  isPhoneVerified: { type: Boolean, default: false },
  isEmailVerified: { type: Boolean, default: false },

  // Profile
  name: { type: String, required: true, trim: true },
  avatar: { type: String, default: null },

  // Auth credentials
  passwordHash: { type: String, default: null },
  mustChangePassword: { type: Boolean, default: false },
  tokenVersion: { type: Number, default: 0 },
  authProviders: [{ type: String, enum: ['phone_otp', 'email', 'google', 'local'] }],

  // Role: pilgrim (default for devotees), staff (sevadar), admin (prabandhak)
  // 'visitor' is kept for backward compatibility with older data
  role: { type: String, enum: ['pilgrim', 'visitor', 'staff', 'admin'], default: 'pilgrim' },

  // Associated family code for devotee bookings
  familyCode: { type: String, uppercase: true, default: null, index: true },

  // Password reset tokens (email flow)
  resetPasswordToken: { type: String, default: null },
  resetPasswordExpires: { type: Date, default: null },

  // Email verification tokens
  emailVerifyToken: { type: String, default: null },
  emailVerifyExpires: { type: Date, default: null },

  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

UserSchema.pre('save', function(next) {
  this.updatedAt = new Date();
  next();
});

UserSchema.methods.comparePassword = async function(candidatePassword) {
  const hash = this.passwordHash || this.get('password');
  if (!hash || !candidatePassword) return false;
  if (hash === candidatePassword) return true;
  try {
    return await bcrypt.compare(candidatePassword, hash);
  } catch {
    return hash === candidatePassword;
  }
};

UserSchema.methods.toSafeObject = function() {
  return {
    id: this._id.toString(),
    visitorId: this._id.toString(),
    name: this.name,
    role: this.role === 'visitor' ? 'pilgrim' : this.role,
    phone: this.phone,
    countryCode: this.countryCode || '+91',
    isPhoneVerified: !!this.isPhoneVerified,
    email: this.email,
    isEmailVerified: !!this.isEmailVerified,
    googleId: this.googleId,
    username: this.username,
    familyCode: this.familyCode,
    hasPassword: !!this.passwordHash,
    mustChangePassword: !!this.mustChangePassword,
    authProviders: this.authProviders || [],
    createdAt: this.createdAt
  };
};

module.exports = mongoose.model('User', UserSchema);
