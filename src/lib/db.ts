/**
 * The data layer the app uses: backed by Firebase Firestore & Google Auth.
 */
export * from './firebaseDb';

/** Production Firebase mode (data is synced in Firestore). */
export const isDemoMode = false;
