import React from 'react';
import { ROUTES } from '../../constants/appConfig';
import Button from './Button';

export default function AuthStatusBanner({
  authUser,
  guestMessage,
  signedInMeta,
  onLoginClick,
  onNavigate,
  actionSlot = null
}) {
  if (authUser) {
    return (
      <div className="auth-banner authenticated">
        <div className="auth-banner-text">
          <strong>Signed in:</strong> {authUser.name || authUser.username} (
          {authUser.phone || authUser.email || authUser.username})
          {signedInMeta && <span className="auth-banner-meta">{signedInMeta}</span>}
        </div>
        {actionSlot}
      </div>
    );
  }

  return (
    <div className="auth-banner guest">
      <span className="auth-banner-text">{guestMessage}</span>
      <Button
        variant="secondary"
        onClick={() => (onLoginClick ? onLoginClick() : onNavigate && onNavigate(ROUTES.LOGIN))}
      >
        Login / Sign Up
      </Button>
    </div>
  );
}
