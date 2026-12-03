import {
  deleteApp,
  getApp,
  getApps,
  initializeApp,
  type FirebaseApp,
  type FirebaseOptions,
} from 'firebase/app';
import {
  getAuth,
  inMemoryPersistence,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';

interface AppletFirebaseConfig extends FirebaseOptions {
  firestoreDatabaseId?: string;
}

// Use import.meta.glob so TypeScript and Vite build cleanly even when
// firebase-applet-config.json is omitted from a Git repository (e.g. GitHub Actions).
const configModules = import.meta.glob<AppletFirebaseConfig>(
  '/firebase-applet-config.json',
  { eager: true, import: 'default' }
);

function resolveFirebaseConfig(): AppletFirebaseConfig | null {
  const fromJson = configModules['/firebase-applet-config.json'];
  if (fromJson?.projectId && fromJson?.apiKey) {
    return fromJson;
  }
  const envJson = import.meta.env.VITE_FIREBASE_CONFIG as string | undefined;
  if (envJson) {
    try {
      const parsed = JSON.parse(envJson) as AppletFirebaseConfig;
      if (parsed?.projectId && parsed?.apiKey) return parsed;
    } catch {
      // Ignore malformed env JSON
    }
  }
  if (import.meta.env.VITE_FIREBASE_API_KEY && import.meta.env.VITE_FIREBASE_PROJECT_ID) {
    return {
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string,
      appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
      firestoreDatabaseId: import.meta.env.VITE_FIREBASE_DATABASE_ID as string | undefined,
    };
  }
  return null;
}

const firebaseConfig = resolveFirebaseConfig();
export const firebaseProjectId: string | null = firebaseConfig?.projectId ?? null;
export const isFirebaseConfigured = Boolean(
  firebaseConfig?.projectId && firebaseConfig?.apiKey
);

const app: FirebaseApp | null = isFirebaseConfigured
  ? initializeApp(firebaseConfig!)
  : null;

export const firestore: Firestore | null = app
  ? firebaseConfig?.firestoreDatabaseId
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app)
  : null;

export const auth: Auth | null = app ? getAuth(app) : null;

/**
 * Runs a callback with an isolated in-memory Auth instance so an administrator
 * can create new professor accounts without signing out of her own session.
 */
export async function withSecondaryAuth<T>(
  fn: (secondaryAuth: Auth) => Promise<T>
): Promise<T> {
  if (!firebaseConfig) {
    throw new Error('Firebase não está configurado neste ambiente.');
  }
  const name = 'admin-user-creator';
  const existing = getApps().find((a) => a.name === name);
  const secondaryApp = existing
    ? getApp(name)
    : initializeApp(firebaseConfig, name);
  const secondaryAuth = getAuth(secondaryApp);
  await setPersistence(secondaryAuth, inMemoryPersistence);
  try {
    return await fn(secondaryAuth);
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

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
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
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
  if (!firestore) return;
  try {
    await getDocFromServer(doc(firestore, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();
