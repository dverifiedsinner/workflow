import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export interface FormattedAuthError {
  message: string;
  code: string;
  setupGuide?: {
    title: string;
    steps: string[];
    consoleUrl: string;
  };
}

export function formatAuthError(error: unknown): FormattedAuthError {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const hostname = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
  const authSettingsUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`;
  const providersUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`;

  switch (code) {
    case 'auth/unauthorized-domain':
      return {
        code,
        message: `This domain (${hostname}) is not yet authorized in Firebase Authentication.`,
        setupGuide: {
          title: `Authorize ${hostname} in Firebase Console`,
          steps: [
            `Open Firebase Console for project "${FIREBASE_PROJECT_ID}".`,
            'Go to Authentication → Settings → Authorized domains.',
            `Click "Add domain", enter "${hostname}", and save.`,
          ],
          consoleUrl: authSettingsUrl,
        },
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message: 'Email & Password sign-up is not enabled yet in Firebase Authentication.',
        setupGuide: {
          title: 'Enable Email/Password Sign-In Method',
          steps: [
            `Open Firebase Console for project "${FIREBASE_PROJECT_ID}".`,
            'Go to Authentication → Sign-in method → Email/Password.',
            'Toggle "Enable" on and click Save. You can also use Google Sign-In immediately.',
          ],
          consoleUrl: providersUrl,
        },
      };
    case 'auth/email-already-in-use':
      return {
        code,
        message: 'An account with this email already exists. Switch to Sign In or reset your password.',
      };
    case 'auth/invalid-email':
      return {
        code,
        message: 'Please enter a valid email address.',
      };
    case 'auth/weak-password':
      return {
        code,
        message: 'Password is too weak. Use at least 8 characters with letters and numbers.',
      };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        code,
        message: 'Invalid email or password. Double-check your credentials or reset your password.',
      };
    case 'auth/too-many-requests':
      return {
        code,
        message: 'Too many attempts. Please wait a minute before trying again.',
      };
    case 'auth/popup-blocked':
      return {
        code,
        message: 'Your browser blocked the Google sign-in popup. Allow popups for this site or try again.',
      };
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'Google Sign-In was closed before completion. Try again when ready.',
      };
    case 'auth/network-request-failed':
      return {
        code,
        message: 'Network error while reaching authentication servers. Check your connection and retry.',
      };
    default:
      return {
        code: code || 'auth/unknown',
        message: error instanceof Error ? error.message : 'Authentication failed. Please try again.',
      };
  }
}

export async function signUpWithEmail(fullName: string, email: string, password: string) {
  const cleanName = fullName.trim();
  const cleanEmail = email.trim();
  const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  if (cleanName) {
    await updateProfile(credential.user, { displayName: cleanName });
    await credential.user.reload().catch(() => undefined);
  }
  // Best-effort verification email without blocking immediate workspace access
  void sendEmailVerification(credential.user).catch(() => undefined);
  return credential;
}

export async function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function resetPassword(email: string) {
  return sendPasswordResetEmail(auth, email.trim());
}

export async function signInWithGoogle() {
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const isTopLevelWindow = typeof window !== 'undefined' && window.self === window.top;
    if (
      isTopLevelWindow &&
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw err;
  }
}

export async function completeGoogleRedirectIfNeeded() {
  try {
    return await getRedirectResult(auth);
  } catch (err) {
    throw err;
  }
}

export async function signOutUser() {
  return signOut(auth);
}

export async function getAuthToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in.');
  return user.getIdToken();
}
