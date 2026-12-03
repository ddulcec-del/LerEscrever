import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  updatePassword,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import { INTERVENTION_PROFILES } from '../data/curriculumData';
import type {
  ActivityResult,
  FinalReport,
  GlossaryEntry,
  IndividualPlan,
  InitialAssessment,
  InterventionFieldDefinition,
  PedagogicalActivity,
  Professor,
  ProfessorRole,
  SessionRecord,
  StudentProfile,
} from '../types/pedagogical';
import {
  OperationType,
  auth as rawAuth,
  firestore as rawFirestore,
  handleFirestoreError,
  withSecondaryAuth,
} from './firebase';

function getDb(): Firestore {
  if (!rawFirestore) {
    throw new Error('Firebase Firestore não está configurado neste ambiente.');
  }
  return rawFirestore;
}

function getFbAuth(): Auth {
  if (!rawAuth) {
    throw new Error('Firebase Auth não está configurado neste ambiente.');
  }
  return rawAuth;
}

export const INTERNAL_AUTH_DOMAIN = 'lerescrever.app';
export const INTERNAL_STUDENT_AUTH_DOMAIN = 'aluno.lerescrever.app';

export interface Session {
  user: {
    id: string;
    username?: string;
    displayName?: string;
    userType?: 'staff' | 'student';
  };
}

const uuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const nowIso = () => new Date().toISOString();

const clip = (value: string | undefined | null, max: number): string =>
  String(value ?? '').slice(0, max);

const sanitizeId = (raw: string): string => {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || uuid();
};

const ADMIN_USERNAMES = new Set(['dulce.lopes', 'dulce']);

export function normalizeUsername(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.');
}

export function validateUsername(raw: string): string {
  const u = normalizeUsername(raw);
  if (u.length < 2 || u.length > 64) {
    throw new Error('O nome de utilizador deve ter entre 2 e 64 caracteres.');
  }
  if (!/^[a-z0-9._-]+$/.test(u)) {
    throw new Error(
      'O nome de utilizador só pode conter letras, números, espaços, ponto (.), hífen (-) ou sublinhado (_).'
    );
  }
  return u;
}

export function usernameToAuthEmail(username: string): string {
  const u = normalizeUsername(username);
  return u.includes('@') ? u : `${u}@${INTERNAL_AUTH_DOMAIN}`;
}

export function studentUsernameToAuthEmail(username: string): string {
  const u = normalizeUsername(username);
  return u.includes('@') ? u : `${u}@${INTERNAL_STUDENT_AUTH_DOMAIN}`;
}

const PASSWORD_WORDS = [
  'bola',
  'casa',
  'dado',
  'fada',
  'flor',
  'gato',
  'lago',
  'leao',
  'mala',
  'pato',
  'pino',
  'rato',
  'sapo',
  'vela',
];

function randomInt(max: number): number {
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] % max;
  }
  return Math.floor(Math.random() * max);
}

export function generateFriendlyPassword(): string {
  const word = PASSWORD_WORDS[randomInt(PASSWORD_WORDS.length)];
  const digits = String(1000 + randomInt(9000));
  return `${word}${digits}`;
}

export function generateStudentUsername(
  name: string,
  takenUsernames: Set<string>
): string {
  const ascii = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/\.+/g, '.')
    .replace(/^\.|\.$/g, '');
  const base = (ascii.length >= 2 ? ascii : `aluno${ascii}`).slice(0, 48);
  let candidate = base;
  let counter = 2;
  while (takenUsernames.has(candidate)) {
    candidate = `${base}${counter}`;
    counter += 1;
  }
  return candidate;
}

function stripUndefined<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (val !== null && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return val;
}

function sanitizeCustomFields(
  fields?: Record<string, string | boolean>
): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields).slice(0, 40)) {
    const safeKey = sanitizeId(k);
    out[safeKey] = typeof v === 'boolean' ? v : clip(String(v ?? ''), 1000);
  }
  return out;
}

function userToSession(user: User | null): Session | null {
  if (!user) return null;
  const email = user.email ?? '';
  const isStudent = email.endsWith(`@${INTERNAL_STUDENT_AUTH_DOMAIN}`);
  const usernameFromEmail = email
    ? email
        .replace(`@${INTERNAL_STUDENT_AUTH_DOMAIN}`, '')
        .replace(`@${INTERNAL_AUTH_DOMAIN}`, '')
    : undefined;
  return {
    user: {
      id: user.uid,
      username: usernameFromEmail,
      displayName: user.displayName ?? undefined,
      userType: isStudent ? 'student' : 'staff',
    },
  };
}

/** A new student's starting plan: the competencies of their profile. */
export function defaultPlan(student: StudentProfile): IndividualPlan {
  return {
    studentId: student.id,
    priorityCompetencies: [
      ...INTERVENTION_PROFILES[student.profile].defaultCompetencies,
    ],
    difficultyLevel: 1,
    activityIds: [],
    objectives: [],
    frequency: '',
    strategies: '',
    notes: '',
  };
}

/** The activities that ship with the app (loaded on demand, not bundled). */
export async function bundledActivities(): Promise<PedagogicalActivity[]> {
  const { PEDAGOGICAL_ACTIVITIES } = await import('../data/seedActivities');
  return PEDAGOGICAL_ACTIVITIES.map((a, i) => ({
    ...a,
    published: true,
    sortOrder: (i + 1) * 10,
  }));
}

// ------------------------------------------------------------------ auth

export async function isSystemInitialized(): Promise<{
  initialized: boolean;
  adminUid?: string;
}> {
  try {
    const snap = await getDoc(doc(getDb(), 'system', 'authMeta'));
    if (!snap.exists()) return { initialized: false };
    const data = snap.data();
    return {
      initialized: Boolean(data.initialized),
      adminUid: typeof data.adminUid === 'string' ? data.adminUid : undefined,
    };
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, 'system/authMeta');
  }
}

export async function bootstrapAdmin(input: {
  username: string;
  displayName: string;
  password: string;
}): Promise<Session> {
  const username = validateUsername(input.username);
  const displayName = clip(input.displayName.trim() || 'Dulce', 100);
  if (input.password.length < 8) {
    throw new Error('A palavra-passe deve ter pelo menos 8 caracteres.');
  }

  const db = getDb();
  const fbAuth = getFbAuth();
  const metaSnap = await getDoc(doc(db, 'system', 'authMeta'));
  if (metaSnap.exists()) {
    throw new Error('A conta de administradora já foi configurada.');
  }

  const cred = await createUserWithEmailAndPassword(
    fbAuth,
    usernameToAuthEmail(username),
    input.password
  );
  const uid = cred.user.uid;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'system', 'authMeta'), {
      initialized: true,
      adminUid: uid,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'professors', uid), {
      id: uid,
      username,
      displayName,
      role: 'admin' as ProfessorRole,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (e) {
    await fbSignOut(fbAuth).catch(() => {});
    handleFirestoreError(e, OperationType.WRITE, `professors/${uid}`);
  }

  const s = userToSession(cred.user);
  if (!s) throw new Error('Falha ao criar sessão de administradora.');
  return s;
}

async function ensureInitialAdminDocs(
  uid: string,
  username: string,
  displayName = 'Dulce Lopes'
): Promise<void> {
  const db = getDb();
  const batch = writeBatch(db);
  batch.set(doc(db, 'system', 'authMeta'), {
    initialized: true,
    adminUid: uid,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'professors', uid), {
    id: uid,
    username,
    displayName: clip(displayName, 100),
    role: 'admin' as ProfessorRole,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function signInWithUsernamePassword(
  username: string,
  password: string
): Promise<Session> {
  const cleanUsername = validateUsername(username);
  if (!password) {
    throw new Error('Introduza a palavra-passe.');
  }
  const fbAuth = getFbAuth();
  const db = getDb();
  const authEmail = usernameToAuthEmail(cleanUsername);

  try {
    const cred = await signInWithEmailAndPassword(fbAuth, authEmail, password);
    if (ADMIN_USERNAMES.has(cleanUsername)) {
      const metaSnap = await getDoc(doc(db, 'system', 'authMeta'));
      if (!metaSnap.exists()) {
        try {
          await ensureInitialAdminDocs(cred.user.uid, cleanUsername);
        } catch (e) {
          await fbSignOut(fbAuth).catch(() => {});
          handleFirestoreError(e, OperationType.WRITE, `professors/${cred.user.uid}`);
        }
      }
    }
    const s = userToSession(cred.user);
    if (!s) throw new Error('Falha ao iniciar sessão.');
    return s;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isAuthFailure =
      msg.includes('auth/user-not-found') ||
      msg.includes('auth/invalid-credential') ||
      msg.includes('auth/wrong-password');
    if (!isAuthFailure) {
      throw err;
    }

    const metaSnap = await getDoc(doc(db, 'system', 'authMeta'));
    if (metaSnap.exists()) {
      throw err;
    }

    if (!ADMIN_USERNAMES.has(cleanUsername)) {
      throw new Error(
        'A conta de administradora ainda não foi ativada. A administradora (dulce lopes) deve iniciar sessão primeiro.'
      );
    }

    if (password.length < 8) {
      throw new Error('A palavra-passe deve ter pelo menos 8 caracteres.');
    }

    let cred;
    try {
      cred = await createUserWithEmailAndPassword(fbAuth, authEmail, password);
    } catch (createErr) {
      const createMsg =
        createErr instanceof Error ? createErr.message : String(createErr);
      if (createMsg.includes('auth/email-already-in-use')) {
        throw new Error('Nome de utilizador ou palavra-passe incorretos.');
      }
      throw createErr;
    }

    try {
      await ensureInitialAdminDocs(cred.user.uid, cleanUsername);
    } catch (writeErr) {
      await fbSignOut(fbAuth).catch(() => {});
      handleFirestoreError(
        writeErr,
        OperationType.WRITE,
        `professors/${cred.user.uid}`
      );
    }

    const s = userToSession(cred.user);
    if (!s) throw new Error('Falha ao iniciar sessão.');
    return s;
  }
}

export async function signInStudentWithUsernamePassword(
  username: string,
  password: string
): Promise<Session> {
  const cleanUsername = validateUsername(username);
  if (!password) {
    throw new Error('Introduza a palavra-passe.');
  }
  const cred = await signInWithEmailAndPassword(
    getFbAuth(),
    studentUsernameToAuthEmail(cleanUsername),
    password
  );
  const s = userToSession(cred.user);
  if (!s) throw new Error('Falha ao iniciar sessão.');
  return s;
}

/**
 * Unified sign-in: detects automatically from username + password whether the
 * account belongs to the administrator, a professor, or a student.
 */
export async function signInUnified(
  username: string,
  password: string
): Promise<Session> {
  const cleanUsername = validateUsername(username);
  if (!password) {
    throw new Error('Introduza a palavra-passe.');
  }
  const fbAuth = getFbAuth();
  const db = getDb();
  const staffEmail = usernameToAuthEmail(cleanUsername);

  try {
    const cred = await signInWithEmailAndPassword(fbAuth, staffEmail, password);
    if (ADMIN_USERNAMES.has(cleanUsername)) {
      const metaSnap = await getDoc(doc(db, 'system', 'authMeta'));
      if (!metaSnap.exists()) {
        try {
          await ensureInitialAdminDocs(cred.user.uid, cleanUsername);
        } catch (e) {
          await fbSignOut(fbAuth).catch(() => {});
          handleFirestoreError(e, OperationType.WRITE, `professors/${cred.user.uid}`);
        }
      }
    }
    const prof = await getProfessor(cred.user.uid);
    if (!prof) {
      await fbSignOut(fbAuth).catch(() => {});
      throw new Error(
        'Esta conta não tem acesso ativo. Peça ajuda à administradora.'
      );
    }
    const s = userToSession(cred.user);
    if (!s) throw new Error('Falha ao iniciar sessão.');
    return s;
  } catch (staffErr) {
    const msg = staffErr instanceof Error ? staffErr.message : String(staffErr);
    const isAuthFailure =
      msg.includes('auth/user-not-found') ||
      msg.includes('auth/invalid-credential') ||
      msg.includes('auth/wrong-password');
    if (!isAuthFailure) {
      throw staffErr;
    }

    const metaSnap = await getDoc(doc(db, 'system', 'authMeta'));
    if (!metaSnap.exists() && ADMIN_USERNAMES.has(cleanUsername)) {
      if (password.length < 8) {
        throw new Error('A palavra-passe deve ter pelo menos 8 caracteres.');
      }
      let cred;
      try {
        cred = await createUserWithEmailAndPassword(fbAuth, staffEmail, password);
      } catch (createErr) {
        const createMsg =
          createErr instanceof Error ? createErr.message : String(createErr);
        if (createMsg.includes('auth/email-already-in-use')) {
          throw new Error('Nome de utilizador ou palavra-passe incorretos.');
        }
        throw createErr;
      }
      try {
        await ensureInitialAdminDocs(cred.user.uid, cleanUsername);
      } catch (writeErr) {
        await fbSignOut(fbAuth).catch(() => {});
        handleFirestoreError(
          writeErr,
          OperationType.WRITE,
          `professors/${cred.user.uid}`
        );
      }
      const s = userToSession(cred.user);
      if (!s) throw new Error('Falha ao iniciar sessão.');
      return s;
    }

    try {
      const studentCred = await signInWithEmailAndPassword(
        fbAuth,
        studentUsernameToAuthEmail(cleanUsername),
        password
      );
      const student = await getStudent(studentCred.user.uid);
      if (!student) {
        await fbSignOut(fbAuth).catch(() => {});
        throw new Error(
          'Esta conta de aluno não está ativa. Pede ajuda à tua professora.'
        );
      }
      const s = userToSession(studentCred.user);
      if (!s) throw new Error('Falha ao iniciar sessão.');
      return s;
    } catch (studentErr) {
      const sMsg =
        studentErr instanceof Error ? studentErr.message : String(studentErr);
      const isStudentAuthFailure =
        sMsg.includes('auth/user-not-found') ||
        sMsg.includes('auth/invalid-credential') ||
        sMsg.includes('auth/wrong-password');
      if (!isStudentAuthFailure) {
        throw studentErr;
      }
      if (!metaSnap.exists()) {
        throw new Error(
          'Nome de utilizador ou palavra-passe incorretos. Se é a primeira utilização, a administradora (dulce.lopes) deve entrar primeiro.'
        );
      }
      throw new Error('Nome de utilizador ou palavra-passe incorretos.');
    }
  }
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (newPassword.length < 8) {
    throw new Error('A nova palavra-passe deve ter pelo menos 8 caracteres.');
  }
  const user = getFbAuth().currentUser;
  if (!user || !user.email) {
    throw new Error('Sessão inválida. Entre novamente.');
  }
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

export async function signOut(): Promise<void> {
  if (!rawAuth) return;
  await fbSignOut(rawAuth);
}

export async function getSession(): Promise<Session | null> {
  if (!rawAuth) return null;
  await rawAuth.authStateReady();
  return userToSession(rawAuth.currentUser);
}

export function onAuthChange(cb: (session: Session | null) => void): () => void {
  if (!rawAuth) return () => {};
  return onAuthStateChanged(rawAuth, (user) => {
    cb(userToSession(user));
  });
}

function docToProfessor(id: string, data: DocumentData): Professor {
  return {
    id,
    username: String(data.username ?? ''),
    displayName: String(data.displayName ?? ''),
    role: (data.role as ProfessorRole) ?? 'teacher',
    active: data.active !== false,
  };
}

export async function getProfessor(userId: string): Promise<Professor | null> {
  const path = `professors/${userId}`;
  try {
    const snap = await getDoc(doc(getDb(), 'professors', userId));
    if (!snap.exists()) return null;
    const prof = docToProfessor(snap.id, snap.data());
    if (!prof.active) return null;
    return prof;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, path);
  }
}

export async function listProfessors(): Promise<Professor[]> {
  try {
    const snap = await getDocs(collection(getDb(), 'professors'));
    return snap.docs
      .map((d) => docToProfessor(d.id, d.data()))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pt'));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'professors');
  }
}

export async function createProfessorAccount(input: {
  username: string;
  displayName: string;
  role: ProfessorRole;
  password: string;
}): Promise<Professor> {
  const username = validateUsername(input.username);
  const displayName = clip(input.displayName.trim(), 100);
  if (!displayName) {
    throw new Error('Indique o nome do(a) professor(a).');
  }
  if (input.password.length < 8) {
    throw new Error('A palavra-passe inicial deve ter pelo menos 8 caracteres.');
  }

  const newUid = await withSecondaryAuth(async (secondaryAuth) => {
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      usernameToAuthEmail(username),
      input.password
    );
    const uid = cred.user.uid;
    await fbSignOut(secondaryAuth);
    return uid;
  });

  const path = `professors/${newUid}`;
  try {
    await setDoc(doc(getDb(), 'professors', newUid), {
      id: newUid,
      username,
      displayName,
      role: input.role,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: newUid,
      username,
      displayName,
      role: input.role,
      active: true,
    };
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
}

export async function updateProfessor(
  p: Pick<Professor, 'id' | 'displayName' | 'role' | 'active'>
): Promise<void> {
  const path = `professors/${p.id}`;
  const displayName = clip(p.displayName.trim(), 100);
  if (!displayName) {
    throw new Error('Indique o nome do(a) professor(a).');
  }
  try {
    await updateDoc(doc(getDb(), 'professors', p.id), {
      displayName,
      role: p.role,
      active: Boolean(p.active),
      updatedAt: serverTimestamp(),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
}

export async function deleteProfessor(id: string): Promise<void> {
  const path = `professors/${id}`;
  try {
    await deleteDoc(doc(getDb(), 'professors', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
}

// --------------------------------------------------- intervention fields

function docToInterventionField(
  id: string,
  data: DocumentData
): InterventionFieldDefinition {
  return {
    id,
    label: String(data.label ?? ''),
    fieldType: (data.fieldType as InterventionFieldDefinition['fieldType']) ?? 'text',
    options: Array.isArray(data.options) ? data.options.map(String) : [],
    placeholder: String(data.placeholder ?? ''),
    required: Boolean(data.required),
    sortOrder: Number(data.sortOrder ?? 0),
    active: data.active !== false,
  };
}

export async function listInterventionFields(
  opts: { includeInactive?: boolean } = {}
): Promise<InterventionFieldDefinition[]> {
  try {
    const colRef = collection(getDb(), 'interventionFields');
    const q = opts.includeInactive
      ? colRef
      : query(colRef, where('active', '==', true));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => docToInterventionField(d.id, d.data()))
      .filter((f) => opts.includeInactive || f.active)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, 'pt'));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'interventionFields');
  }
}

export async function saveInterventionField(
  f: Omit<InterventionFieldDefinition, 'id'> & { id?: string }
): Promise<InterventionFieldDefinition> {
  const id = f.id ? sanitizeId(f.id) : uuid();
  const path = `interventionFields/${id}`;
  const ref = doc(getDb(), 'interventionFields', id);
  const label = clip(f.label.trim(), 100);
  const options = f.options
    .map((o) => clip(o.trim(), 80))
    .filter(Boolean)
    .slice(0, 30);
  const placeholder = clip(f.placeholder.trim(), 120);
  const required = Boolean(f.required);
  const sortOrder = Number(f.sortOrder ?? 0);
  const active = f.active !== false;

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        label,
        fieldType: f.fieldType,
        options,
        placeholder,
        required,
        sortOrder,
        active,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id,
        label,
        fieldType: f.fieldType,
        options,
        placeholder,
        required,
        sortOrder,
        active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id,
      label,
      fieldType: f.fieldType,
      options,
      placeholder,
      required,
      sortOrder,
      active,
    };
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
}

export async function deleteInterventionField(id: string): Promise<void> {
  const path = `interventionFields/${id}`;
  try {
    await deleteDoc(doc(getDb(), 'interventionFields', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
}

// -------------------------------------------------------------- students

function docToStudent(id: string, data: DocumentData): StudentProfile {
  return {
    id,
    username: String(data.username ?? ''),
    name: String(data.name ?? ''),
    turma: String(data.turma ?? ''),
    age: Number(data.age ?? 8),
    schoolYear: (data.schoolYear as StudentProfile['schoolYear']) ?? '2.º ano',
    profile: (data.profile as StudentProfile['profile']) ?? 'perfil3',
    customInterventionFields:
      data.customInterventionFields && typeof data.customInterventionFields === 'object'
        ? (data.customInterventionFields as Record<string, string | boolean>)
        : {},
    startDate: String(data.startDate ?? ''),
    observations: String(data.observations ?? ''),
    active: data.active !== false,
    assignedTeacherIds: Array.isArray(data.assignedTeacherIds)
      ? data.assignedTeacherIds.map(String)
      : [],
  };
}

async function getCurrentActor(): Promise<
  | { kind: 'anon' }
  | { kind: 'student'; uid: string }
  | { kind: 'staff'; uid: string; role: ProfessorRole }
> {
  const user = rawAuth?.currentUser;
  if (!user) return { kind: 'anon' };
  const email = user.email ?? '';
  if (email.endsWith(`@${INTERNAL_STUDENT_AUTH_DOMAIN}`)) {
    return { kind: 'student', uid: user.uid };
  }
  const prof = await getProfessor(user.uid);
  if (!prof) return { kind: 'anon' };
  return { kind: 'staff', uid: user.uid, role: prof.role };
}

function cleanTeacherIdList(ids?: string[]): string[] {
  if (!Array.isArray(ids)) return [];
  return Array.from(
    new Set(ids.map((id) => sanitizeId(String(id))).filter(Boolean))
  ).slice(0, 30);
}

async function getStudentTeacherIds(studentId: string): Promise<string[]> {
  const snap = await getDoc(doc(getDb(), 'students', studentId));
  if (!snap.exists()) return [];
  const raw = snap.data().assignedTeacherIds;
  return Array.isArray(raw) ? cleanTeacherIdList(raw.map(String)) : [];
}

export async function getStudent(studentId: string): Promise<StudentProfile | null> {
  try {
    const snap = await getDoc(doc(getDb(), 'students', studentId));
    if (!snap.exists()) return null;
    const student = docToStudent(snap.id, snap.data());
    if (!student.active) return null;
    return student;
  } catch {
    return null;
  }
}

export async function listStudents(): Promise<StudentProfile[]> {
  try {
    const actor = await getCurrentActor();
    if (actor.kind !== 'staff') return [];
    const colRef = collection(getDb(), 'students');
    const q =
      actor.role === 'teacher'
        ? query(colRef, where('assignedTeacherIds', 'array-contains', actor.uid))
        : colRef;
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => docToStudent(d.id, d.data()))
      .filter((s) => s.active !== false)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt'));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'students');
  }
}

export interface CreatedStudentResult {
  student: StudentProfile;
  credentials: {
    username: string;
    password: string;
  };
}

export async function createStudent(
  s: Omit<StudentProfile, 'id' | 'username' | 'assignedTeacherIds'> & {
    username?: string;
    assignedTeacherIds?: string[];
  }
): Promise<CreatedStudentResult> {
  const actor = await getCurrentActor();
  if (actor.kind !== 'staff' || (actor.role !== 'admin' && actor.role !== 'teacher')) {
    throw new Error('Sem permissão para criar alunos.');
  }
  const assignedTeacherIds =
    actor.role === 'teacher'
      ? [actor.uid]
      : cleanTeacherIdList(s.assignedTeacherIds);

  const existing = await listStudents();
  const taken = new Set(existing.map((st) => st.username).filter(Boolean));
  const baseUsername = s.username
    ? validateUsername(s.username)
    : generateStudentUsername(s.name, taken);
  const password = generateFriendlyPassword();

  const createdAuth = await withSecondaryAuth(async (secondaryAuth) => {
    let candidate = baseUsername;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        const cred = await createUserWithEmailAndPassword(
          secondaryAuth,
          studentUsernameToAuthEmail(candidate),
          password
        );
        const uid = cred.user.uid;
        await fbSignOut(secondaryAuth);
        return { uid, username: candidate };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('auth/email-already-in-use') && !s.username) {
          candidate = `${baseUsername.slice(0, 44)}${10 + randomInt(90)}`;
          continue;
        }
        throw err;
      }
    }
    throw new Error('Não foi possível gerar um nome de utilizador único para o aluno.');
  });

  const id = createdAuth.uid;
  const student: StudentProfile = {
    id,
    username: createdAuth.username,
    name: clip(s.name.trim(), 100),
    turma: clip(s.turma.trim(), 40),
    age: Math.min(18, Math.max(4, Number(s.age) || 8)),
    schoolYear: s.schoolYear,
    profile: s.profile,
    customInterventionFields: sanitizeCustomFields(s.customInterventionFields),
    startDate: clip(s.startDate, 20),
    observations: clip(s.observations, 2000),
    active: true,
    assignedTeacherIds,
  };
  const plan = defaultPlan(student);

  try {
    await setDoc(doc(getDb(), 'students', id), {
      ...student,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(getDb(), 'plans', id), {
      ...plan,
      updatedAt: serverTimestamp(),
    });
    return {
      student,
      credentials: {
        username: createdAuth.username,
        password,
      },
    };
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `students/${id}`);
  }
}

export async function updateStudent(s: StudentProfile): Promise<void> {
  const path = `students/${s.id}`;
  try {
    const actor = await getCurrentActor();
    const isAdminActor = actor.kind === 'staff' && actor.role === 'admin';
    const nextTeacherIds = cleanTeacherIdList(s.assignedTeacherIds);

    const payload: Record<string, unknown> = {
      name: clip(s.name.trim(), 100),
      turma: clip(s.turma.trim(), 40),
      age: Math.min(18, Math.max(4, Number(s.age) || 8)),
      schoolYear: s.schoolYear,
      profile: s.profile,
      customInterventionFields: sanitizeCustomFields(s.customInterventionFields),
      startDate: clip(s.startDate, 20),
      observations: clip(s.observations, 2000),
      updatedAt: serverTimestamp(),
    };
    if (isAdminActor) {
      payload.assignedTeacherIds = nextTeacherIds;
    }

    await updateDoc(doc(getDb(), 'students', s.id), payload);

    if (isAdminActor) {
      const [sessionsSnap, resultsSnap, glossarySnap] = await Promise.all([
        getDocs(query(collection(getDb(), 'sessions'), where('studentId', '==', s.id))),
        getDocs(query(collection(getDb(), 'results'), where('studentId', '==', s.id))),
        getDocs(query(collection(getDb(), 'glossary'), where('studentId', '==', s.id))),
      ]);
      const updates: Array<{ ref: (typeof sessionsSnap.docs)[number]['ref']; data: Record<string, unknown> }> = [
        ...sessionsSnap.docs.map((d) => ({
          ref: d.ref,
          data: { teacherIds: nextTeacherIds, updatedAt: serverTimestamp() },
        })),
        ...resultsSnap.docs.map((d) => ({
          ref: d.ref,
          data: { teacherIds: nextTeacherIds },
        })),
        ...glossarySnap.docs.map((d) => ({
          ref: d.ref,
          data: { teacherIds: nextTeacherIds },
        })),
      ];
      for (let i = 0; i < updates.length; i += 400) {
        const batch = writeBatch(getDb());
        updates.slice(i, i + 400).forEach((u) => batch.update(u.ref, u.data));
        await batch.commit();
      }
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
}

export async function deleteStudent(id: string): Promise<void> {
  const path = `students/${id}`;
  try {
    const [sessionsSnap, resultsSnap, glossarySnap] = await Promise.all([
      getDocs(query(collection(getDb(), 'sessions'), where('studentId', '==', id))),
      getDocs(query(collection(getDb(), 'results'), where('studentId', '==', id))),
      getDocs(query(collection(getDb(), 'glossary'), where('studentId', '==', id))),
    ]);

    const refs = [
      doc(getDb(), 'plans', id),
      doc(getDb(), 'assessments', id),
      doc(getDb(), 'reports', id),
      ...sessionsSnap.docs.map((d) => d.ref),
      ...resultsSnap.docs.map((d) => d.ref),
      ...glossarySnap.docs.map((d) => d.ref),
      doc(getDb(), 'students', id),
    ];

    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(getDb());
      refs.slice(i, i + 400).forEach((r) => batch.delete(r));
      await batch.commit();
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
}

// ----------------------------------------------------------------- plans

function docToPlan(data: DocumentData): IndividualPlan {
  return {
    studentId: String(data.studentId ?? ''),
    priorityCompetencies: Array.isArray(data.priorityCompetencies)
      ? data.priorityCompetencies
      : [],
    difficultyLevel: (data.difficultyLevel as IndividualPlan['difficultyLevel']) ?? 1,
    activityIds: Array.isArray(data.activityIds) ? data.activityIds : [],
    objectives: Array.isArray(data.objectives) ? data.objectives : [],
    frequency: String(data.frequency ?? ''),
    strategies: String(data.strategies ?? ''),
    notes: String(data.notes ?? ''),
  };
}

export async function listPlans(studentIds?: string[]): Promise<IndividualPlan[]> {
  try {
    const ids = studentIds ?? (await listStudents()).map((s) => s.id);
    const results = await Promise.all(ids.map((id) => getPlan(id)));
    return results.filter((p): p is IndividualPlan => Boolean(p));
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, 'plans');
  }
}

export async function getPlan(studentId: string): Promise<IndividualPlan | null> {
  const path = `plans/${studentId}`;
  try {
    const snap = await getDoc(doc(getDb(), 'plans', studentId));
    return snap.exists() ? docToPlan(snap.data()) : null;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, path);
  }
}

export async function savePlan(p: IndividualPlan): Promise<void> {
  const path = `plans/${p.studentId}`;
  const ref = doc(getDb(), 'plans', p.studentId);
  const payload = {
    studentId: p.studentId,
    priorityCompetencies: p.priorityCompetencies.slice(0, 15),
    difficultyLevel: p.difficultyLevel,
    activityIds: p.activityIds.slice(0, 200),
    objectives: p.objectives.map((o) => clip(o, 200)).slice(0, 30),
    frequency: clip(p.frequency, 200),
    strategies: clip(p.strategies, 2000),
    notes: clip(p.notes, 2000),
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const { studentId: _s, ...updatable } = payload;
      await updateDoc(ref, updatable);
    } else {
      await setDoc(ref, payload);
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
}

// ----------------------------------------------------------- assessments

export async function getAssessment(
  studentId: string
): Promise<InitialAssessment | null> {
  const path = `assessments/${studentId}`;
  try {
    const snap = await getDoc(doc(getDb(), 'assessments', studentId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      studentId: String(d.studentId ?? studentId),
      date: String(d.date ?? ''),
      ratings: (d.ratings as InitialAssessment['ratings']) ?? {},
      notes: String(d.notes ?? ''),
    };
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, path);
  }
}

export async function saveAssessment(a: InitialAssessment): Promise<void> {
  const path = `assessments/${a.studentId}`;
  const ref = doc(getDb(), 'assessments', a.studentId);
  const payload = {
    studentId: a.studentId,
    date: clip(a.date, 20),
    ratings: stripUndefined(a.ratings ?? {}),
    notes: clip(a.notes, 2000),
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const { studentId: _s, ...updatable } = payload;
      await updateDoc(ref, updatable);
    } else {
      await setDoc(ref, payload);
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
}

// -------------------------------------------------------------- sessions

export async function listSessions(studentId: string): Promise<SessionRecord[]> {
  try {
    const actor = await getCurrentActor();
    if (actor.kind !== 'staff') return [];
    const colRef = collection(getDb(), 'sessions');
    const q =
      actor.role === 'teacher'
        ? query(colRef, where('teacherIds', 'array-contains', actor.uid))
        : query(colRef, where('studentId', '==', studentId));
    const snap = await getDocs(q);
    return snap.docs
      .filter((d) => String(d.data().studentId ?? '') === studentId)
      .map((d) => {
        const data = d.data();
        const createdIso =
          data.createdAt && typeof data.createdAt.toDate === 'function'
            ? data.createdAt.toDate().toISOString()
            : '';
        return {
          createdIso,
          session: {
            id: d.id,
            studentId: String(data.studentId ?? studentId),
            date: String(data.date ?? ''),
            activityIds: Array.isArray(data.activityIds) ? data.activityIds : [],
            otherActivities: String(data.otherActivities ?? ''),
            competencies: Array.isArray(data.competencies) ? data.competencies : [],
            summary: String(data.summary ?? ''),
            supportLevel: data.supportLevel as SessionRecord['supportLevel'],
            autonomyDegree: data.autonomyDegree as SessionRecord['autonomyDegree'],
            teacherNotes: String(data.teacherNotes ?? ''),
            nextPriorities: String(data.nextPriorities ?? ''),
          } satisfies SessionRecord,
        };
      })
      .sort(
        (a, b) =>
          b.session.date.localeCompare(a.session.date) ||
          b.createdIso.localeCompare(a.createdIso)
      )
      .map((x) => x.session);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'sessions');
  }
}

export async function saveSession(s: SessionRecord): Promise<void> {
  const id = s.id ? sanitizeId(s.id) : uuid();
  const path = `sessions/${id}`;
  const ref = doc(getDb(), 'sessions', id);
  const updatable = {
    date: clip(s.date, 20),
    activityIds: s.activityIds.slice(0, 100),
    otherActivities: clip(s.otherActivities, 500),
    competencies: s.competencies.slice(0, 15),
    summary: clip(s.summary, 3000),
    supportLevel: s.supportLevel,
    autonomyDegree: s.autonomyDegree,
    teacherNotes: clip(s.teacherNotes, 2000),
    nextPriorities: clip(s.nextPriorities, 1000),
    updatedAt: serverTimestamp(),
  };

  try {
    if (s.id) {
      await updateDoc(ref, updatable);
    } else {
      const teacherIds = await getStudentTeacherIds(s.studentId);
      await setDoc(ref, {
        id,
        studentId: s.studentId,
        ...updatable,
        teacherIds,
        createdAt: serverTimestamp(),
      });
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
}

export async function deleteSession(id: string): Promise<void> {
  const path = `sessions/${id}`;
  try {
    await deleteDoc(doc(getDb(), 'sessions', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
}

// --------------------------------------------------------------- reports

export async function getReport(studentId: string): Promise<FinalReport | null> {
  const path = `reports/${studentId}`;
  try {
    const snap = await getDoc(doc(getDb(), 'reports', studentId));
    if (!snap.exists()) return null;
    const d = snap.data();
    const updatedAt =
      d.updatedAt && typeof d.updatedAt.toDate === 'function'
        ? d.updatedAt.toDate().toISOString()
        : undefined;
    return {
      studentId: String(d.studentId ?? studentId),
      strategies: String(d.strategies ?? ''),
      continuity: String(d.continuity ?? ''),
      updatedAt,
    };
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, path);
  }
}

export async function saveReport(r: FinalReport): Promise<void> {
  const path = `reports/${r.studentId}`;
  const ref = doc(getDb(), 'reports', r.studentId);
  const payload = {
    studentId: r.studentId,
    strategies: clip(r.strategies, 3000),
    continuity: clip(r.continuity, 3000),
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const { studentId: _s, ...updatable } = payload;
      await updateDoc(ref, updatable);
    } else {
      await setDoc(ref, payload);
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
}

// ------------------------------------------------------------ activities

function docToActivity(id: string, data: DocumentData): PedagogicalActivity {
  const rawLevels = (data.levels ?? {}) as Record<string, PedagogicalActivity['levels'][1]>;
  return {
    id,
    number: typeof data.number === 'number' ? data.number : undefined,
    title: String(data.title ?? ''),
    gameTitle: typeof data.gameTitle === 'string' ? data.gameTitle : undefined,
    month: data.month as PedagogicalActivity['month'],
    competency: data.competency as PedagogicalActivity['competency'],
    curriculumArea: data.curriculumArea as PedagogicalActivity['curriculumArea'],
    pedagogicalObjective: String(data.pedagogicalObjective ?? ''),
    simpleInstruction: String(data.simpleInstruction ?? ''),
    demonstrationExample: String(data.demonstrationExample ?? ''),
    type: data.type as PedagogicalActivity['type'],
    levels: {
      1: Array.isArray(rawLevels['1']) ? rawLevels['1'] : [],
      2: Array.isArray(rawLevels['2']) ? rawLevels['2'] : [],
      3: Array.isArray(rawLevels['3']) ? rawLevels['3'] : [],
    },
    published: data.published !== false,
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
  };
}

function serializeActivity(a: PedagogicalActivity) {
  const cleanLevels = stripUndefined({
    '1': (a.levels[1] ?? []).slice(0, 50),
    '2': (a.levels[2] ?? []).slice(0, 50),
    '3': (a.levels[3] ?? []).slice(0, 50),
  });
  const base: Record<string, unknown> = {
    id: sanitizeId(a.id),
    title: clip(a.title.trim(), 200),
    month: a.month,
    competency: clip(a.competency, 60),
    pedagogicalObjective: clip(a.pedagogicalObjective, 1000),
    simpleInstruction: clip(a.simpleInstruction, 1000),
    demonstrationExample: clip(a.demonstrationExample, 1000),
    type: a.type,
    levels: cleanLevels,
    published: a.published !== false,
    sortOrder: Number(a.sortOrder ?? 0),
    updatedAt: serverTimestamp(),
  };
  if (typeof a.number === 'number' && !Number.isNaN(a.number)) {
    base.number = a.number;
  }
  if (a.gameTitle?.trim()) {
    base.gameTitle = clip(a.gameTitle.trim(), 200);
  }
  if (a.curriculumArea) {
    base.curriculumArea = clip(a.curriculumArea, 60);
  }
  return base;
}

export async function listActivities(
  opts: { includeHidden?: boolean } = {}
): Promise<PedagogicalActivity[]> {
  try {
    const colRef = collection(getDb(), 'activities');
    const q = opts.includeHidden
      ? colRef
      : query(colRef, where('published', '==', true));
    const snap = await getDocs(q);
    if (snap.empty && !opts.includeHidden) {
      // Initial launch before any exercises are seeded in Firestore:
      // show bundled activities read-only so students can practice right away.
      return bundledActivities();
    }
    return snap.docs
      .map((d) => docToActivity(d.id, d.data()))
      .filter((a) => opts.includeHidden || a.published !== false)
      .sort(
        (a, b) =>
          (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id.localeCompare(b.id)
      );
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'activities');
  }
}

export async function saveActivity(a: PedagogicalActivity): Promise<void> {
  const id = a.id ? sanitizeId(a.id) : uuid();
  const path = `activities/${id}`;
  const payload = serializeActivity({ ...a, id });
  try {
    await setDoc(doc(getDb(), 'activities', id), payload);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
}

export async function setActivityPublished(
  id: string,
  published: boolean
): Promise<void> {
  const path = `activities/${id}`;
  try {
    await updateDoc(doc(getDb(), 'activities', id), {
      published: Boolean(published),
      updatedAt: serverTimestamp(),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
}

export async function deleteActivity(id: string): Promise<void> {
  const path = `activities/${id}`;
  try {
    await deleteDoc(doc(getDb(), 'activities', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
}

export async function importMissingActivities(
  existingIds: string[]
): Promise<number> {
  const have = new Set(existingIds);
  const missing = (await bundledActivities()).filter((a) => !have.has(a.id));
  if (missing.length === 0) return 0;
  try {
    for (let i = 0; i < missing.length; i += 200) {
      const batch = writeBatch(getDb());
      for (const act of missing.slice(i, i + 200)) {
        const safeId = sanitizeId(act.id);
        batch.set(
          doc(getDb(), 'activities', safeId),
          serializeActivity({ ...act, id: safeId })
        );
      }
      await batch.commit();
    }
    return missing.length;
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, 'activities');
  }
}

// --------------------------------------------------------------- results

export async function listResults(studentId?: string): Promise<ActivityResult[]> {
  try {
    const actor = await getCurrentActor();
    if (actor.kind === 'anon') return [];
    const colRef = collection(getDb(), 'results');
    const q =
      actor.kind === 'student'
        ? query(colRef, where('studentId', '==', actor.uid))
        : actor.role === 'teacher'
          ? query(colRef, where('teacherIds', 'array-contains', actor.uid))
          : studentId
            ? query(colRef, where('studentId', '==', studentId))
            : colRef;
    const snap = await getDocs(q);
    return snap.docs
      .filter((d) => !studentId || String(d.data().studentId ?? '') === studentId)
      .map((d) => {
        const data = d.data();
        const res: ActivityResult = {
          id: d.id,
          studentId: String(data.studentId ?? ''),
          activityId: String(data.activityId ?? ''),
          activityTitle: String(data.activityTitle ?? ''),
          month: data.month as ActivityResult['month'],
          competency: data.competency as ActivityResult['competency'],
          difficultyLevel: data.difficultyLevel as ActivityResult['difficultyLevel'],
          date: String(data.date ?? ''),
          attempts: Number(data.attempts ?? 0),
          correctCount: Number(data.correctCount ?? 0),
          totalCount: Number(data.totalCount ?? 0),
          hintsUsed: Number(data.hintsUsed ?? 0),
          autonomyDegree: data.autonomyDegree as ActivityResult['autonomyDegree'],
          notes: typeof data.notes === 'string' ? data.notes : undefined,
        };
        return res;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'results');
  }
}

export async function addResult(
  r: Omit<ActivityResult, 'id' | 'date'>
): Promise<ActivityResult> {
  const id = uuid();
  const date = nowIso();
  const path = `results/${id}`;
  const saved: ActivityResult = {
    ...r,
    id,
    date,
    activityTitle: clip(r.activityTitle, 200),
    notes: r.notes ? clip(r.notes, 2000) : undefined,
  };

  try {
    const teacherIds = await getStudentTeacherIds(saved.studentId);
    const payload: Record<string, unknown> = {
      id,
      studentId: saved.studentId,
      activityId: clip(saved.activityId, 128),
      activityTitle: saved.activityTitle,
      month: saved.month,
      competency: clip(saved.competency, 60),
      difficultyLevel: saved.difficultyLevel,
      date,
      attempts: Math.min(500, Math.max(0, Number(saved.attempts) || 0)),
      correctCount: Math.min(500, Math.max(0, Number(saved.correctCount) || 0)),
      totalCount: Math.min(500, Math.max(0, Number(saved.totalCount) || 0)),
      hintsUsed: Math.min(500, Math.max(0, Number(saved.hintsUsed) || 0)),
      autonomyDegree: saved.autonomyDegree,
      teacherIds,
      createdAt: serverTimestamp(),
    };
    if (saved.notes) {
      payload.notes = saved.notes;
    }

    await setDoc(doc(getDb(), 'results', id), payload);
    return saved;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
}

export async function resetProgress(studentId: string): Promise<void> {
  try {
    const snap = await getDocs(
      query(collection(getDb(), 'results'), where('studentId', '==', studentId))
    );
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(getDb());
      snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, 'results');
  }
}

// -------------------------------------------------------------- glossary

export async function listGlossary(studentId: string): Promise<GlossaryEntry[]> {
  try {
    const actor = await getCurrentActor();
    if (actor.kind === 'anon') return [];
    const colRef = collection(getDb(), 'glossary');
    const q =
      actor.kind === 'student'
        ? query(colRef, where('studentId', '==', actor.uid))
        : actor.role === 'teacher'
          ? query(colRef, where('teacherIds', 'array-contains', actor.uid))
          : query(colRef, where('studentId', '==', studentId));
    const snap = await getDocs(q);
    return snap.docs
      .filter((d) => String(d.data().studentId ?? '') === studentId)
      .map((d) => {
        const data = d.data();
        const createdIso =
          data.createdAt && typeof data.createdAt.toDate === 'function'
            ? data.createdAt.toDate().toISOString()
            : '';
        return {
          createdIso,
          entry: {
            id: d.id,
            studentId: String(data.studentId ?? studentId),
            word: String(data.word ?? ''),
            meaning: String(data.meaning ?? ''),
            example: String(data.example ?? ''),
            dateAdded: String(data.dateAdded ?? ''),
          } satisfies GlossaryEntry,
        };
      })
      .sort((a, b) => b.createdIso.localeCompare(a.createdIso))
      .map((x) => x.entry);
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'glossary');
  }
}

export async function addGlossaryEntry(
  e: Omit<GlossaryEntry, 'id' | 'dateAdded'>
): Promise<GlossaryEntry> {
  const id = uuid();
  const dateAdded = nowIso().slice(0, 10);
  const path = `glossary/${id}`;
  const saved: GlossaryEntry = {
    id,
    studentId: e.studentId,
    word: clip(e.word.trim(), 100),
    meaning: clip(e.meaning.trim(), 500),
    example: clip(e.example.trim(), 500),
    dateAdded,
  };
  try {
    const teacherIds = await getStudentTeacherIds(e.studentId);
    await setDoc(doc(getDb(), 'glossary', id), {
      ...saved,
      teacherIds,
      createdAt: serverTimestamp(),
    });
    return saved;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteGlossaryEntry(id: string): Promise<void> {
  const path = `glossary/${id}`;
  try {
    await deleteDoc(doc(getDb(), 'glossary', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
}
