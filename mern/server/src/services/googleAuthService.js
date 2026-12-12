/**
 * Google Identity Services Verification
 * Validates Google ID tokens received from the Google Sign-In button on the frontend.
 */

async function verifyGoogleToken(idToken) {
  if (!idToken) {
    throw new Error('Google ID token is required.');
  }

  // Verify token via Google OAuth2 tokeninfo endpoint
  const verifyUrl = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
  const res = await fetch(verifyUrl);
  const data = await res.json();

  if (!res.ok || data.error_description || data.error) {
    throw new Error(data.error_description || data.error || 'Google token verification failed.');
  }

  // Validate issuer
  const validIssuers = ['accounts.google.com', 'https://accounts.google.com'];
  if (!validIssuers.includes(data.iss)) {
    throw new Error('Invalid token issuer: not issued by Google.');
  }

  // If GOOGLE_CLIENT_ID is configured in .env, verify audience
  if (process.env.GOOGLE_CLIENT_ID && data.aud !== process.env.GOOGLE_CLIENT_ID) {
    throw new Error(`Google Client ID mismatch. Token audience: ${data.aud}`);
  }

  return {
    googleId: data.sub,
    email: data.email ? data.email.toLowerCase().trim() : null,
    name: data.name || data.given_name || 'Shraddhalu',
    picture: data.picture || null,
    emailVerified: data.email_verified === 'true' || data.email_verified === true
  };
}

module.exports = {
  verifyGoogleToken
};
