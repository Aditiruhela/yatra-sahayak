import React, { useState, useEffect, useCallback } from 'react';
import { VALIDATION_RULES } from '../constants/appConfig';
import { authService } from '../services/authService';
import { validateEmail, validateFamilyCode, validateOtp, validatePhone } from '../utils/validation';
import { sanitizeDigits } from '../utils/formatters';
import { useLanguage } from '../hooks/useLanguage';
import PageContainer from '../components/layout/PageContainer';
import FormField from '../components/common/FormField';

export default function LoginPage({
  onLoginSuccess,
  returnTo = 'book',
  preserveReturn = false,
  sessionMessage = '',
  defaultRoleTab = null
}) {
  const { copy } = useLanguage();
  const lp = copy.login || {};

  const [roleTab, setRoleTab] = useState(() => (defaultRoleTab === 'staff' ? 'staff' : 'pilgrim'));
  const [pilgrimMode, setPilgrimMode] = useState('interim'); // 'interim' | 'mobile_otp' | 'email_otp'

  // Auth provider capabilities (Phone.Email + Brevo quota/availability)
  const [providers, setProviders] = useState(null);
  const [providersLoading, setProvidersLoading] = useState(true);

  // Flow 1: Family Code Login
  const [familyCode, setFamilyCode] = useState('');
  const [pilgrimPhone, setPilgrimPhone] = useState('');

  // Flow 2: Real Mobile OTP (Phone.Email hosted widget)
  const [widgetBusy, setWidgetBusy] = useState(false);

  // Flow 3: Real Email OTP (Brevo transactional HTTPS API)
  const [otpEmail, setOtpEmail] = useState('');
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailAcceptedNote, setEmailAcceptedNote] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  // Staff / Admin Login
  const [staffUsername, setStaffUsername] = useState('');
  const [staffPassword, setStaffPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const loadProviders = useCallback(async () => {
    setProvidersLoading(true);
    try {
      const data = await authService.getAuthProviders();
      setProviders(data);
    } catch {
      setProviders(null);
    } finally {
      setProvidersLoading(false);
    }
  }, []);

  useEffect(() => {
    if (defaultRoleTab === 'staff' || defaultRoleTab === 'pilgrim') {
      setRoleTab(defaultRoleTab);
    }
  }, [defaultRoleTab]);

  useEffect(() => {
    loadProviders();
  }, [loadProviders]);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setResendCooldown(prev => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const handlePhoneEmailCredential = useCallback(async ({ user_json_url, phtoken }) => {
    setErrorMessage('');
    setSuccessMessage('');
    setWidgetBusy(true);
    try {
      const res = await authService.verifyPhoneWidget({ user_json_url, phtoken });
      setSuccessMessage(`Mobile verified (${res.verifiedPhone || '+91'}). Signed in successfully!`);
      if (onLoginSuccess) onLoginSuccess(res.token, res.user, returnTo);
    } catch (err) {
      setErrorMessage(err.message || 'Mobile verification failed.');
      if (err.data?.fallbackChannel === 'email_otp') {
        await loadProviders();
      }
    } finally {
      setWidgetBusy(false);
    }
  }, [onLoginSuccess, returnTo, loadProviders]);

  // Handle redirect-mode Phone.Email callback query params if returned by mobile browser
  useEffect(() => {
    if (typeof window === 'undefined' || !window.location?.search) return;
    const params = new URLSearchParams(window.location.search);
    const jsonUrl = params.get('user_json_url');
    const phtoken = params.get('phtoken');
    if (jsonUrl || phtoken) {
      setRoleTab('pilgrim');
      setPilgrimMode('mobile_otp');
      if (window.history?.replaceState) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
      handlePhoneEmailCredential({ user_json_url: jsonUrl, phtoken });
    }
  }, [handlePhoneEmailCredential]);

  // Dynamically mount official Phone.Email widget script when Mobile OTP tab is active & enabled
  const mobileCfg = providers?.mobileOtp;
  useEffect(() => {
    if (
      roleTab !== 'pilgrim' ||
      pilgrimMode !== 'mobile_otp' ||
      !mobileCfg?.enabled ||
      !mobileCfg?.clientId ||
      typeof document === 'undefined'
    ) {
      return undefined;
    }

    window.phoneEmailListener = (userObj) => {
      if (userObj?.user_json_url || userObj?.phtoken) {
        handlePhoneEmailCredential({
          user_json_url: userObj.user_json_url,
          phtoken: userObj.phtoken
        });
      }
    };

    const existingScript = document.getElementById('phone-email-widget-script');
    if (existingScript) existingScript.remove();

    const script = document.createElement('script');
    script.id = 'phone-email-widget-script';
    script.src = 'https://www.phone.email/sign_in_button_v1.js';
    script.async = true;
    const container = document.getElementById('phone-email-widget-host');
    if (container) {
      container.appendChild(script);
    }

    return () => {
      if (script.parentNode) script.parentNode.removeChild(script);
      if (window.phoneEmailListener) delete window.phoneEmailListener;
    };
  }, [roleTab, pilgrimMode, mobileCfg?.enabled, mobileCfg?.clientId, handlePhoneEmailCredential]);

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
      setSuccessMessage(lp.loginSuccess || 'Login successful!');
      if (onLoginSuccess) onLoginSuccess(res.token, res.user, returnTo);
    } catch (err) {
      setErrorMessage(err.message || 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendEmailOtp = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    const cleanEmail = otpEmail.trim().toLowerCase();
    const emailCheck = validateEmail(cleanEmail, true);
    if (!emailCheck.valid) {
      setErrorMessage(emailCheck.error);
      return;
    }

    setLoading(true);
    try {
      const res = await authService.sendEmailOTP(cleanEmail);
      setEmailOtpSent(true);
      setEmailOtpCode('');
      setEmailAcceptedNote(
        res.message ||
        `Verification code request accepted by Brevo for ${res.maskedEmail || cleanEmail} (valid for 5 minutes; check inbox or spam).`
      );
      setSuccessMessage(`Email request accepted for ${res.maskedEmail || cleanEmail}. Code valid for 5 minutes.`);
      setResendCooldown(res.resendCooldownSeconds || 60);
    } catch (err) {
      setErrorMessage(err.message || 'Unable to dispatch email OTP.');
      if (err.data?.status === 'QUOTA_EXHAUSTED' || err.data?.status === 'NOT_CONFIGURED') {
        await loadProviders();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailOtp = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    const otpCheck = validateOtp(emailOtpCode);
    if (!otpCheck.valid) {
      setErrorMessage(otpCheck.error);
      return;
    }

    setLoading(true);
    try {
      const res = await authService.verifyEmailOTP(otpEmail.trim().toLowerCase(), emailOtpCode.trim());
      setSuccessMessage('Email OTP verified successfully!');
      if (onLoginSuccess) onLoginSuccess(res.token, res.user, returnTo);
    } catch (err) {
      setErrorMessage(err.message || 'Email OTP verification failed.');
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
        const intended = preserveReturn && returnTo && returnTo !== 'home' && returnTo !== 'login' ? returnTo : null;
        onLoginSuccess(res.token, res.user, intended || (res.user.role === 'admin' ? 'insights' : 'checkin'));
      }
    } catch (err) {
      setErrorMessage(err.message || 'Invalid credentials.');
    } finally {
      setLoading(false);
    }
  };

  const emailCfg = providers?.emailOtp;
  const switchPilgrimMode = (mode) => {
    setPilgrimMode(mode);
    setErrorMessage('');
    setSuccessMessage('');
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
          onClick={() => { setRoleTab('pilgrim'); setErrorMessage(''); setSuccessMessage(''); }}
        >
          {lp.devoteeTab || 'Devotee / Pilgrim'}
        </button>
        <button
          type="button"
          className={`tab-btn ${roleTab === 'staff' ? 'active' : ''}`}
          onClick={() => { setRoleTab('staff'); setErrorMessage(''); setSuccessMessage(''); }}
        >
          {lp.staffTab || 'Staff / Admin'}
        </button>
      </div>

      {(errorMessage || sessionMessage) && (
        <div className="error-banner" role="alert">
          {errorMessage || sessionMessage}
        </div>
      )}
      {successMessage && <div className="success-banner">{successMessage}</div>}

      {roleTab === 'pilgrim' && (
        <div className="panel">
          <div className="segmented-group">
            <button
              type="button"
              className={`segmented-btn ${pilgrimMode === 'interim' ? 'active' : ''}`}
              onClick={() => switchPilgrimMode('interim')}
            >
              {lp.familyCodeTab || 'Family Code Login'}
            </button>
            <button
              type="button"
              className={`segmented-btn ${pilgrimMode === 'mobile_otp' ? 'active' : ''}`}
              onClick={() => switchPilgrimMode('mobile_otp')}
            >
              {lp.otpTab || 'Mobile OTP Login'}
            </button>
            <button
              type="button"
              className={`segmented-btn ${pilgrimMode === 'email_otp' ? 'active' : ''}`}
              onClick={() => switchPilgrimMode('email_otp')}
            >
              {lp.emailOtpTab || 'Email OTP Login'}
            </button>
          </div>

          {pilgrimMode === 'interim' && (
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
          )}

          {pilgrimMode === 'mobile_otp' && (
            <div>
              {providersLoading ? (
                <p style={{ color: 'var(--ink-soft)', margin: 0 }}>Checking SMS verification availability...</p>
              ) : mobileCfg?.enabled && mobileCfg?.clientId ? (
                <div>
                  <p style={{ fontSize: '0.88rem', color: 'var(--ink-soft)', marginTop: 0, lineHeight: 1.55 }}>
                    Verify your Indian mobile number (<strong>+91</strong>) using the secure Phone.Email SMS verification popup below.
                  </p>

                  <div
                    id="phone-email-widget-host"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      padding: '16px 12px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--surface-muted)',
                      border: '1px solid var(--border)',
                      marginBottom: '14px'
                    }}
                  >
                    <div
                      className="pe_signin_button"
                      data-client-id={mobileCfg.clientId}
                    />
                    {widgetBusy && (
                      <p style={{ fontSize: '0.82rem', color: 'var(--navy-900)', margin: '10px 0 0' }}>
                        Verifying your SMS credential with backend server...
                      </p>
                    )}
                  </div>

                  <p style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', margin: 0 }}>
                    Free-tier India SMS verification powered by Phone.Email. Need another option?{' '}
                    <button
                      type="button"
                      onClick={() => switchPilgrimMode('email_otp')}
                      style={{ background: 'none', border: 'none', padding: 0, color: 'var(--navy-900)', textDecoration: 'underline', cursor: 'pointer', fontSize: '0.78rem' }}
                    >
                      Use Email OTP
                    </button>
                  </p>
                </div>
              ) : (
                <div
                  style={{
                    padding: '14px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--amber-bg)',
                    border: '1px solid var(--border)',
                    color: 'var(--ink-soft)',
                    fontSize: '0.86rem',
                    lineHeight: 1.55
                  }}
                >
                  <strong style={{ color: 'var(--navy-900)', display: 'block', marginBottom: '6px' }}>
                    SMS OTP Currently Unavailable ({mobileCfg?.status || 'OTP_NOT_CONFIGURED'})
                  </strong>
                  <p style={{ margin: '0 0 12px' }}>
                    {mobileCfg?.reason || 'Mobile SMS verification is unavailable or free allowance exhausted. Please use Email OTP or Family Code Login.'}
                  </p>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="primary"
                      style={{ width: 'auto', padding: '8px 14px' }}
                      onClick={() => switchPilgrimMode('email_otp')}
                    >
                      Use Email OTP Instead
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => switchPilgrimMode('interim')}
                    >
                      Family Code Login
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {pilgrimMode === 'email_otp' && (
            <div>
              {emailCfg && !emailCfg.enabled ? (
                <div
                  style={{
                    padding: '14px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--amber-bg)',
                    border: '1px solid var(--border)',
                    color: 'var(--ink-soft)',
                    fontSize: '0.86rem',
                    lineHeight: 1.55
                  }}
                >
                  <strong style={{ color: 'var(--navy-900)', display: 'block', marginBottom: '6px' }}>
                    Email OTP Temporarily Unavailable ({emailCfg.status})
                  </strong>
                  <p style={{ margin: '0 0 12px' }}>
                    {emailCfg.reason || 'Email OTP quota exhausted or not configured yet. Please use Mobile OTP or Family Code Login.'}
                  </p>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="primary"
                      style={{ width: 'auto', padding: '8px 14px' }}
                      onClick={() => switchPilgrimMode('mobile_otp')}
                    >
                      Use Mobile OTP
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => switchPilgrimMode('interim')}
                    >
                      Family Code Login
                    </button>
                  </div>
                </div>
              ) : !emailOtpSent ? (
                <form onSubmit={handleSendEmailOtp}>
                  <FormField label={lp.emailLabel || 'Email Address (Gmail, Outlook, Yahoo, etc.)'}>
                    <input
                      type="email"
                      required
                      maxLength={254}
                      placeholder={lp.emailPlaceholder || 'e.g. devotee@gmail.com'}
                      value={otpEmail}
                      onChange={e => setOtpEmail(e.target.value)}
                    />
                  </FormField>
                  <p style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginTop: 0 }}>
                    A single-use 6-digit verification code valid for 5 minutes will be sent via Brevo transactional email.
                  </p>
                  <button
                    type="submit"
                    className="primary"
                    disabled={loading || !otpEmail.trim()}
                  >
                    {loading ? (lp.sendingOtp || 'Sending OTP...') : (lp.sendEmailOtp || 'Send Email OTP')}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyEmailOtp}>
                  <p style={{ fontSize: '0.84rem', color: 'var(--ink-soft)', marginTop: 0, lineHeight: 1.5 }}>
                    {emailAcceptedNote}
                  </p>
                  <FormField label={lp.otpCodeLabel || 'Enter 6-Digit Verification Code'}>
                    <input
                      type="text"
                      maxLength={6}
                      required
                      placeholder={lp.otpCodePlaceholder || '123456'}
                      value={emailOtpCode}
                      onChange={e => setEmailOtpCode(sanitizeDigits(e.target.value, 6))}
                      style={{ letterSpacing: '4px', textAlign: 'center', fontSize: '1.15rem' }}
                    />
                  </FormField>

                  <button type="submit" className="primary" disabled={loading || emailOtpCode.length !== 6}>
                    {loading ? (lp.verifying || 'Verifying...') : (lp.verifyEmailOtp || 'Verify Code & Sign In')}
                  </button>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', flexWrap: 'wrap', gap: '8px' }}>
                    <button
                      type="button"
                      disabled={resendCooldown > 0 || loading}
                      onClick={handleSendEmailOtp}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: resendCooldown > 0 ? 'var(--ink-muted)' : 'var(--navy-900)',
                        fontSize: '0.84rem',
                        cursor: resendCooldown > 0 ? 'default' : 'pointer',
                        textDecoration: 'underline'
                      }}
                    >
                      {resendCooldown > 0 ? `${lp.resendIn || 'Resend in'} ${resendCooldown}s` : (lp.resendNow || 'Resend OTP Now')}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setEmailOtpSent(false); setEmailOtpCode(''); setErrorMessage(''); setSuccessMessage(''); }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--ink-soft)',
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                        textDecoration: 'underline'
                      }}
                    >
                      Change Email
                    </button>
                  </div>
                </form>
              )}
            </div>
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
