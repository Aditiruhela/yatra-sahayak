import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithPopup,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile
} from 'firebase/auth';

// ─────────────────────────────────────────────────────────────────────────────
// Dynamic Firebase Configuration
//
// 1. Try build-time env vars first (VITE_FIREBASE_*)
// 2. If those are placeholders, fetch config from server at runtime
//    via GET /api/auth/firebase-config — no rebuild needed.
// ─────────────────────────────────────────────────────────────────────────────

const envApiKey = import.meta.env.VITE_FIREBASE_API_KEY;
const envProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID || '';

const isPlaceholder = (val) =>
  !val || String(val).startsWith('your_') || String(val).startsWith('paste_');

// Reactive state — components import and watch these
let _isConfigured = !isPlaceholder(envApiKey);
let _configLoading = !_isConfigured; // if env key is valid, no loading needed
let _configError = null;
let _auth = null;
let _app = null;

// Listeners notified when config state changes
const _listeners = new Set();
function _notify() {
  _listeners.forEach((fn) => { try { fn(); } catch (e) {} });
}

/** Subscribe to config changes. Returns unsubscribe function. */
export function onFirebaseConfigChange(fn) {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

export function getFirebaseState() {
  return {
    isConfigured: _isConfigured,
    configLoading: _configLoading,
    configError: _configError,
  };
}

function _initApp(config) {
  try {
    _app = getApps().length === 0 ? initializeApp(config) : getApp();
    _auth = getAuth(_app);
    _isConfigured = true;
    _configLoading = false;
    _configError = null;
  } catch (err) {
    console.error('[Firebase Init Error]', err);
    _isConfigured = false;
    _configLoading = false;
    _configError = err.message;
  }
  _notify();
}

// If env vars are valid, initialise immediately; otherwise fetch safely from backend
if (!isPlaceholder(envApiKey) && envProjectId) {
  _initApp({
    apiKey: envApiKey,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || `${envProjectId}.firebaseapp.com`,
    projectId: envProjectId,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || `${envProjectId}.appspot.com`,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  });
} else {
  // Fetch from server at runtime
  _configLoading = true;
  fetch('/api/auth/firebase-config')
    .then((r) => r.json())
    .then((data) => {
      if (data.configured && data.apiKey && data.projectId) {
        _initApp({
          apiKey: data.apiKey,
          authDomain: data.authDomain || `${data.projectId}.firebaseapp.com`,
          projectId: data.projectId,
          storageBucket: data.storageBucket || `${data.projectId}.firebasestorage.app`,
          messagingSenderId: data.messagingSenderId,
          appId: data.appId,
        });
      } else {
        _isConfigured = false;
        _configLoading = false;
        _configError = 'Firebase API key not configured on server.';
        _notify();
      }
    })
    .catch((err) => {
      console.warn('[Firebase Dynamic Config] Could not reach server:', err.message);
      _isConfigured = false;
      _configLoading = false;
      _configError = 'Cannot reach server for Firebase config.';
      _notify();
    });
}

// Legacy named export (static snapshot at import time for non-reactive code)
export const isFirebaseConfigured = _isConfigured;

// Getter for current live value (always up-to-date)
export function isFirebaseReady() {
  return _isConfigured && _auth != null;
}

export { _auth as auth };

// ─────────────────────────────────────────────────────────────────────────────
// 1. Google Sign-In Flow
// ─────────────────────────────────────────────────────────────────────────────

export async function loginWithFirebaseGoogle() {
  if (!_auth) {
    throw new Error('Firebase Auth is not configured. Please add FIREBASE_API_KEY in server/.env.');
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  const result = await signInWithPopup(_auth, provider);
  const idToken = await result.user.getIdToken();

  return { user: result.user, idToken };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Email & Password Authentication Flow (Free on Firebase Spark)
// ─────────────────────────────────────────────────────────────────────────────

export async function registerWithFirebaseEmail(email, password, displayName) {
  if (!_auth) {
    throw new Error('Firebase Auth is not configured. Please add FIREBASE_API_KEY in server/.env.');
  }

  const result = await createUserWithEmailAndPassword(_auth, email, password);

  if (displayName) {
    await updateProfile(result.user, { displayName }).catch(() => {});
  }

  try {
    await sendEmailVerification(result.user);
  } catch (emailErr) {
    console.warn('[Firebase Email Verification Notice]', emailErr.message);
  }

  const idToken = await result.user.getIdToken();
  return { user: result.user, idToken };
}

export async function loginWithFirebaseEmail(email, password) {
  if (!_auth) {
    throw new Error('Firebase Auth is not configured. Please add FIREBASE_API_KEY in server/.env.');
  }

  const result = await signInWithEmailAndPassword(_auth, email, password);
  const idToken = await result.user.getIdToken();

  return { user: result.user, idToken };
}

export async function resetFirebasePassword(email) {
  if (!_auth) {
    throw new Error('Firebase Auth is not configured. Please add FIREBASE_API_KEY in server/.env.');
  }

  await sendPasswordResetEmail(_auth, email);
  return { success: true };
}

export async function resendFirebaseEmailVerification() {
  if (!_auth || !_auth.currentUser) {
    throw new Error('No user is currently signed in to send verification email.');
  }

  await sendEmailVerification(_auth.currentUser);
  return { success: true };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Mobile Phone Auth (Kept for future use — public UI option paused)
// ─────────────────────────────────────────────────────────────────────────────

export function createRecaptchaVerifier(containerId = 'recaptcha-container', onSolved, onExpired) {
  if (!_auth) return null;

  try {
    if (window.recaptchaVerifier) {
      try { window.recaptchaVerifier.clear(); } catch (e) {}
      window.recaptchaVerifier = null;
    }

    const verifier = new RecaptchaVerifier(_auth, containerId, {
      size: 'normal',
      callback: (response) => { if (onSolved) onSolved(response); },
      'expired-callback': () => { if (onExpired) onExpired(); }
    });

    window.recaptchaVerifier = verifier;
    return verifier;
  } catch (err) {
    console.error('[Firebase Recaptcha Error]', err);
    throw err;
  }
}

export async function sendFirebasePhoneOtp(fullPhoneNumber, verifier) {
  if (!_auth) {
    throw new Error('Firebase Auth is not configured.');
  }
  return signInWithPhoneNumber(_auth, fullPhoneNumber, verifier);
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Human-Readable Error Formatting
// ─────────────────────────────────────────────────────────────────────────────

export function formatFirebaseError(err) {
  if (!err) return 'An error occurred during authentication.';
  const code = err.code || '';

  switch (code) {
    // Email / Password Errors
    case 'auth/email-already-in-use':
      return 'Yeh email address pehle se registered hai. Kripya Sign In karein.';
    case 'auth/invalid-email':
      return 'Kripya maanya email address darj karein.';
    case 'auth/user-not-found':
      return 'Is email address se koi account nahi mila. Kripya pehle Sign Up karein.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Galat email ya password. Kripya sahi credentials daalein ya "Forgot Password" karein.';
    case 'auth/weak-password':
      return 'Password kam se kam 6 characters ka hona chahiye.';
    case 'auth/too-many-requests':
      return 'Bahut saare prayas kiye gaye hain. Suraksha hetu thoda intezar karein.';

    // Google Sign-In Errors
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window band ho gayi thi. Kripya dobara "Continue with Google" par click karein.';
    case 'auth/popup-blocked':
      return 'Browser ne Google sign-in popup block kar diya. Kripya address bar me popup allow karein.';
    case 'auth/cancelled-popup-request':
      return 'Naya sign-in anurodh shuru hone ke kaaran purana request cancel ho gaya.';
    case 'auth/unauthorized-domain':
      return 'Yeh domain Firebase Console mein authorized nahi hai. Firebase Console > Authentication > Settings > Authorized domains mein localhost add karein.';
    case 'auth/operation-not-allowed':
      return 'Yeh sign-in method Firebase Console mein enable nahi hai. Firebase Console > Authentication > Sign-in method mein Provider enable karein.';

    // Phone Auth Errors
    case 'auth/invalid-phone-number':
      return 'Kripya sahi phone number darj karein (+91 ke saath 10-digit number).';
    case 'auth/missing-phone-number':
      return 'Phone number darj karna anivarya hai.';
    case 'auth/quota-exceeded':
      return 'SMS quota seema samapt ho gayi hai. Kripya thodi der baad prayas karein ya Email/Google use karein.';
    case 'auth/captcha-check-failed':
      return 'reCAPTCHA verification asafal raha. Kripya checkbox par punah click karein.';
    case 'auth/invalid-verification-code':
      return 'Galat OTP code. Kripya apne mobile par aaya sahi 6-digit code daalein.';
    case 'auth/code-expired':
      return 'OTP code expire ho chuka hai. Kripya naya OTP mangwayein.';
    case 'auth/network-request-failed':
      return 'Network ya internet connection ki samasya. Kripya punah prayas karein.';
    default:
      return err.message || 'Authentication asafal raha. Kripya punah prayas karein.';
  }
}
