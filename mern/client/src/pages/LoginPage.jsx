import React, { useState, useEffect } from 'react';
import { VALIDATION_RULES } from '../constants/appConfig';
import { authService } from '../services/authService';
import { validateFamilyCode, validateOtp, validatePhone } from '../utils/validation';
import { sanitizeDigits } from '../utils/formatters';
import { useLanguage } from '../hooks/useLanguage';
import PageContainer from '../components/layout/PageContainer';
import FormField from '../components/common/FormField';

export default function LoginPage({ onLoginSuccess, returnTo = 'book' }) {
  const { copy } = useLanguage();
  const lp = copy.login || {};

  const [roleTab, setRoleTab] = useState('pilgrim');
  const [pilgrimMode, setPilgrimMode] = useState('interim');

  const [familyCode, setFamilyCode] = useState('');
  const [pilgrimPhone, setPilgrimPhone] = useState('');

  const [otpPhone, setOtpPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [staffUsername, setStaffUsername] = useState('');
  const [staffPassword, setStaffPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setResendCooldown(prev => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const handleInterimSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    const codeCheck = validateFamilyCode(familyCode, true);
    if (!codeCheck.valid) {
      setErrorMessage(codeCheck.error);
      return;
    }

    const phoneCheck = validatePhone(pilgrimPhone, true);
    if (!phoneCheck.valid) {
      setErrorMessage(phoneCheck.error);
      return;
    }

    setLoading(true);
    try {
      const res = await authService.interimLogin(familyCode.trim().toUpperCase(), pilgrimPhone.trim());
      setSuccessMessage('Login successful!');
      if (onLoginSuccess) onLoginSuccess(res.token, res.user, returnTo);
    } catch (err) {
      setErrorMessage(err.message || 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendOtp = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    const phoneCheck = validatePhone(otpPhone, true);
    if (!phoneCheck.valid) {
      setErrorMessage(phoneCheck.error);
      return;
    }

    setLoading(true);
    try {
      await authService.sendOTP(otpPhone.trim());
      setOtpSent(true);
      setSuccessMessage(`OTP sent to ${otpPhone.trim()}.`);
      setResendCooldown(60);
    } catch (err) {
      setErrorMessage(err.message || 'Unable to send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    const otpCheck = validateOtp(otpCode);
    if (!otpCheck.valid) {
      setErrorMessage(otpCheck.error);
      return;
    }

    setLoading(true);
    try {
      const res = await authService.verifyOTP(otpPhone.trim(), otpCode.trim());
      setSuccessMessage('OTP verified successfully!');
      if (onLoginSuccess) onLoginSuccess(res.token, res.user, returnTo);
    } catch (err) {
      setErrorMessage(err.message || 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleStaffSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    if (!staffUsername.trim() || !staffPassword) {
      setErrorMessage('Enter both username and password.');
      return;
    }

    setLoading(true);
    try {
      const res = await authService.loginStaff(staffUsername.trim(), staffPassword);
      setSuccessMessage('Staff sign in successful!');
      if (onLoginSuccess) {
        onLoginSuccess(res.token, res.user, res.user.role === 'admin' ? 'insights' : 'checkin');
      }
    } catch (err) {
      setErrorMessage(err.message || 'Invalid credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <PageContainer
      title={lp.pageTitle || 'Portal Sign In'}
      intro={lp.pageIntro || 'Shri Krishna Janmabhoomi Darshan Yatra Sahayak Portal'}
      width="narrow"
    >
      <div className="tab-strip">
        <button
          type="button"
          className={`tab-btn ${roleTab === 'pilgrim' ? 'active' : ''}`}
          onClick={() => { setRoleTab('pilgrim'); setErrorMessage(''); }}
        >
          {lp.devoteeTab || 'Devotee / Pilgrim'}
        </button>
        <button
          type="button"
          className={`tab-btn ${roleTab === 'staff' ? 'active' : ''}`}
          onClick={() => { setRoleTab('staff'); setErrorMessage(''); }}
        >
          {lp.staffTab || 'Staff / Admin'}
        </button>
      </div>

      {errorMessage && <div className="error-banner">{errorMessage}</div>}
      {successMessage && <div className="success-banner">{successMessage}</div>}

      {roleTab === 'pilgrim' && (
        <div className="panel">
          <div className="segmented-group">
            <button
              type="button"
              className={`segmented-btn ${pilgrimMode === 'interim' ? 'active' : ''}`}
              onClick={() => { setPilgrimMode('interim'); setErrorMessage(''); }}
            >
              {lp.familyCodeTab || 'Family Code Login'}
            </button>
            <button
              type="button"
              className={`segmented-btn ${pilgrimMode === 'otp' ? 'active' : ''}`}
              onClick={() => { setPilgrimMode('otp'); setErrorMessage(''); }}
            >
              {lp.otpTab || 'Mobile OTP Login'}
            </button>
          </div>

          {pilgrimMode === 'interim' ? (
            <form onSubmit={handleInterimSubmit}>
              <FormField label={lp.familyCodeLabel || 'Family Code (6 Characters)'}>
                <input
                  type="text"
                  maxLength={VALIDATION_RULES.FAMILY_CODE_LENGTH}
                  required
                  placeholder={lp.familyCodePlaceholder || 'e.g. 44TJ2M'}
                  value={familyCode}
                  onChange={e => setFamilyCode(e.target.value.toUpperCase())}
                  style={{ textTransform: 'uppercase', letterSpacing: '1px' }}
                />
              </FormField>

              <FormField label={lp.phoneLabel || 'Registered Mobile Number'}>
                <input
                  type="tel"
                  maxLength={10}
                  required
                  placeholder={lp.phonePlaceholder || 'e.g. 9876543210'}
                  value={pilgrimPhone}
                  onChange={e => setPilgrimPhone(sanitizeDigits(e.target.value, 10))}
                />
              </FormField>

              <button
                type="submit"
                className="primary"
                disabled={loading || pilgrimPhone.trim().length !== 10}
              >
                {loading ? (lp.signingIn || 'Signing in...') : (lp.signInDevotee || 'Sign In as Devotee')}
              </button>
            </form>
          ) : !otpSent ? (
            <form onSubmit={handleSendOtp}>
              <FormField label={lp.otpPhoneLabel || '10-Digit Mobile Number'}>
                <input
                  type="tel"
                  maxLength={10}
                  required
                  placeholder={lp.phonePlaceholder || 'e.g. 9876543210'}
                  value={otpPhone}
                  onChange={e => setOtpPhone(sanitizeDigits(e.target.value, 10))}
                />
              </FormField>
              <button
                type="submit"
                className="primary"
                disabled={loading || otpPhone.trim().length !== 10}
              >
                {loading ? (lp.sendingOtp || 'Sending OTP...') : (lp.sendOtp || 'Send Verification OTP')}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp}>
              <p style={{ fontSize: '0.86rem', color: 'var(--ink-soft)', marginTop: 0 }}>
                {lp.otpSentSuccess || 'Enter the 6-digit OTP sent to'} <strong>{otpPhone}</strong>.
              </p>
              <FormField label={lp.otpCodeLabel || 'Enter 6-Digit OTP'}>
                <input
                  type="text"
                  maxLength={6}
                  required
                  placeholder={lp.otpCodePlaceholder || '123456'}
                  value={otpCode}
                  onChange={e => setOtpCode(sanitizeDigits(e.target.value, 6))}
                  style={{ letterSpacing: '4px', textAlign: 'center', fontSize: '1.15rem' }}
                />
              </FormField>

              <button type="submit" className="primary" disabled={loading}>
                {loading ? (lp.verifying || 'Verifying...') : (lp.verifyOtp || 'Verify OTP & Sign In')}
              </button>

              <div style={{ textAlign: 'center', marginTop: '12px' }}>
                <button
                  type="button"
                  disabled={resendCooldown > 0 || loading}
                  onClick={handleSendOtp}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: resendCooldown > 0 ? 'var(--ink-muted)' : 'var(--navy-900)',
                    fontSize: '0.85rem',
                    cursor: resendCooldown > 0 ? 'default' : 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  {resendCooldown > 0 ? `${lp.resendIn || 'Resend in'} ${resendCooldown}s` : (lp.resendNow || 'Resend OTP Now')}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {roleTab === 'staff' && (
        <div className="panel">
          <form onSubmit={handleStaffSubmit}>
            <FormField label={lp.staffUsernameLabel || 'Staff Username'}>
              <input
                type="text"
                required
                placeholder="e.g. admin or staff"
                value={staffUsername}
                onChange={e => setStaffUsername(e.target.value)}
              />
            </FormField>

            <FormField label={lp.staffPasswordLabel || 'Password'}>
              <input
                type="password"
                required
                placeholder="••••••••"
                value={staffPassword}
                onChange={e => setStaffPassword(e.target.value)}
              />
            </FormField>

            <button type="submit" className="primary" disabled={loading}>
              {loading ? (lp.signingIn || 'Signing in...') : (lp.signInStaff || 'Sign In as Staff')}
            </button>
          </form>
        </div>
      )}
    </PageContainer>
  );
}
