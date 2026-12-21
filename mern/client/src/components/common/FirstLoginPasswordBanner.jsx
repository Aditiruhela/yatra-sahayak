import React, { useState } from 'react';
import { authService } from '../../services/authService';
import Button from './Button';

export default function FirstLoginPasswordBanner({ authUser, onPasswordUpdated }) {
  const [expanded, setExpanded] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  if (!authUser?.mustChangePassword) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (newPassword.trim().length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    setSaving(true);
    try {
      const res = await authService.changePassword(currentPassword, newPassword.trim());
      setMessage('Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
      if (onPasswordUpdated && res.user) {
        onPasswordUpdated({
          ...res.user,
          ...(res.token ? { token: res.token } : {})
        });
      }
    } catch (err) {
      setError(err.message || 'Unable to update password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: '980px', margin: '12px auto 0', padding: '0 16px' }}>
      <div className="panel" style={{ borderLeft: '4px solid #d97706', padding: '14px 18px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.95rem', fontWeight: 500 }}>
            Security notice: You are signed in with a temporary initialized password. Please change it now.
          </span>
          <Button variant="secondary" onClick={() => setExpanded(v => !v)}>
            {expanded ? 'Hide Form' : 'Change Password'}
          </Button>
        </div>

        {expanded && (
          <form onSubmit={handleSubmit} style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '12px', alignItems: 'flex-end' }}>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current temporary password"
              required
              style={{ flex: '1 1 200px', padding: '8px 10px' }}
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 8 chars)"
              required
              minLength={8}
              style={{ flex: '1 1 200px', padding: '8px 10px' }}
            />
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Updating...' : 'Save New Password'}
            </Button>
          </form>
        )}

        {error && <p className="error-banner" style={{ marginTop: '10px', marginBottom: 0 }}>{error}</p>}
        {message && <p className="success-banner" style={{ marginTop: '10px', marginBottom: 0 }}>{message}</p>}
      </div>
    </div>
  );
}
