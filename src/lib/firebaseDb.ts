import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as fbSignOut,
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
  auth,
  firestore,
  googleProvider,
  handleFirestoreError,
} from './firebase';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'ddulcec@gmail.com';

export interface Session {
  user: {
    id: string;
    email?: string;
    displayName?: string;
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

export function emailToDocId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 128);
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
  return {
    user: {
      id: user.uid,
      email: user.email ?? undefined,
      displayName: user.displayName ?? undefined,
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

export async function signInWithGoogle(): Promise<Session> {
  const cred = await signInWithPopup(auth, googleProvider);
  const s = userToSession(cred.user);
  if (!s) throw new Error('Falha ao iniciar sessão com Google.');
  return s;
}

export async function signOut(): Promise<void> {
  await fbSignOut(auth);
}

export async function getSession(): Promise<Session | null> {
  await auth.authStateReady();
  return userToSession(auth.currentUser);
}

export function onAuthChange(cb: (session: Session | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => {
    cb(userToSession(user));
  });
}

function docToProfessor(id: string, data: DocumentData): Professor {
  return {
    id,
    email: String(data.email ?? ''),
    username: String(data.username ?? ''),
    displayName: String(data.displayName ?? ''),
    role: (data.role as ProfessorRole) ?? 'teacher',
    active: data.active !== false,
  };
}

export async function getProfessor(
  _userId: string,
  emailHint?: string
): Promise<Professor | null> {
  const email = (emailHint ?? auth.currentUser?.email ?? '').trim().toLowerCase();
  if (!email) return null;
  const profId = emailToDocId(email);
  const path = `professors/${profId}`;
  try {
    const snap = await getDoc(doc(firestore, 'professors', profId));
    if (snap.exists()) {
      const prof = docToProfessor(snap.id, snap.data());
      if (!prof.active) return null;
      return prof;
    }
    // Bootstrap the primary administrator (Dulce) on first login.
    if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
      const adminPayload = {
        id: profId,
        email,
        username: 'dulce',
        displayName: auth.currentUser?.displayName?.trim() || 'Dulce',
        role: 'admin' as ProfessorRole,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(firestore, 'professors', profId), adminPayload);
      return {
        id: profId,
        email,
        username: 'dulce',
        displayName: adminPayload.displayName,
        role: 'admin',
        active: true,
      };
    }
    return null;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, path);
  }
}

export async function listProfessors(): Promise<Professor[]> {
  try {
    const snap = await getDocs(collection(firestore, 'professors'));
    return snap.docs
      .map((d) => docToProfessor(d.id, d.data()))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pt'));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'professors');
  }
}

export async function saveProfessor(
  p: Omit<Professor, 'id'> & { id?: string }
): Promise<Professor> {
  const email = clip(p.email.trim().toLowerCase(), 128);
  const profId = emailToDocId(email);
  const path = `professors/${profId}`;
  const ref = doc(firestore, 'professors', profId);
  try {
    const existing = await getDoc(ref);
    const username = clip(
      (p.username || email.split('@')[0] || 'prof').trim().toLowerCase(),
      64
    );
    const displayName = clip(p.displayName.trim(), 100);
    const role: ProfessorRole =
      email === BOOTSTRAPPED_ADMIN_EMAIL ? 'admin' : p.role;
    const active = email === BOOTSTRAPPED_ADMIN_EMAIL ? true : Boolean(p.active);

    if (existing.exists()) {
      await updateDoc(ref, {
        username,
        displayName,
        role,
        active,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: profId,
        email,
        username,
        displayName,
        role,
        active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { id: profId, email, username, displayName, role, active };
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, path);
  }
}

export async function deleteProfessor(id: string): Promise<void> {
  const path = `professors/${id}`;
  try {
    await deleteDoc(doc(firestore, 'professors', id));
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
    const colRef = collection(firestore, 'interventionFields');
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
  const ref = doc(firestore, 'interventionFields', id);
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
    await deleteDoc(doc(firestore, 'interventionFields', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
}

// -------------------------------------------------------------- students

function docToStudent(id: string, data: DocumentData): StudentProfile {
  return {
    id,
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
  };
}

export async function listStudents(): Promise<StudentProfile[]> {
  try {
    const q = query(collection(firestore, 'students'), where('active', '==', true));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => docToStudent(d.id, d.data()))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt'));
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, 'students');
  }
}

export async function createStudent(
  s: Omit<StudentProfile, 'id'>
): Promise<StudentProfile> {
  const id = uuid();
  const student: StudentProfile = {
    id,
    name: clip(s.name.trim(), 100),
    turma: clip(s.turma.trim(), 40),
    age: Math.min(18, Math.max(4, Number(s.age) || 8)),
    schoolYear: s.schoolYear,
    profile: s.profile,
    customInterventionFields: sanitizeCustomFields(s.customInterventionFields),
    startDate: clip(s.startDate, 20),
    observations: clip(s.observations, 2000),
    active: true,
  };
  const plan = defaultPlan(student);

  try {
    await setDoc(doc(firestore, 'students', id), {
      ...student,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(firestore, 'plans', id), {
      ...plan,
      updatedAt: serverTimestamp(),
    });
    return student;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, `students/${id}`);
  }
}

export async function updateStudent(s: StudentProfile): Promise<void> {
  const path = `students/${s.id}`;
  try {
    await updateDoc(doc(firestore, 'students', s.id), {
      name: clip(s.name.trim(), 100),
      turma: clip(s.turma.trim(), 40),
      age: Math.min(18, Math.max(4, Number(s.age) || 8)),
      schoolYear: s.schoolYear,
      profile: s.profile,
      customInterventionFields: sanitizeCustomFields(s.customInterventionFields),
      startDate: clip(s.startDate, 20),
      observations: clip(s.observations, 2000),
      updatedAt: serverTimestamp(),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.UPDATE, path);
  }
}

export async function deleteStudent(id: string): Promise<void> {
  const path = `students/${id}`;
  try {
    const [sessionsSnap, resultsSnap, glossarySnap] = await Promise.all([
      getDocs(query(collection(firestore, 'sessions'), where('studentId', '==', id))),
      getDocs(query(collection(firestore, 'results'), where('studentId', '==', id))),
      getDocs(query(collection(firestore, 'glossary'), where('studentId', '==', id))),
    ]);

    const refs = [
      doc(firestore, 'plans', id),
      doc(firestore, 'assessments', id),
      doc(firestore, 'reports', id),
      ...sessionsSnap.docs.map((d) => d.ref),
      ...resultsSnap.docs.map((d) => d.ref),
      ...glossarySnap.docs.map((d) => d.ref),
      doc(firestore, 'students', id),
    ];

    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(firestore);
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
    const snap = await getDoc(doc(firestore, 'plans', studentId));
    return snap.exists() ? docToPlan(snap.data()) : null;
  } catch (e) {
    handleFirestoreError(e, OperationType.GET, path);
  }
}

export async function savePlan(p: IndividualPlan): Promise<void> {
  const path = `plans/${p.studentId}`;
  const ref = doc(firestore, 'plans', p.studentId);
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
    const snap = await getDoc(doc(firestore, 'assessments', studentId));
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
  const ref = doc(firestore, 'assessments', a.studentId);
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
    const q = query(
      collection(firestore, 'sessions'),
      where('studentId', '==', studentId)
    );
    const snap = await getDocs(q);
    return snap.docs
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
  const ref = doc(firestore, 'sessions', id);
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
      await setDoc(ref, {
        id,
        studentId: s.studentId,
        ...updatable,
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
    await deleteDoc(doc(firestore, 'sessions', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
}

// --------------------------------------------------------------- reports

export async function getReport(studentId: string): Promise<FinalReport | null> {
  const path = `reports/${studentId}`;
  try {
    const snap = await getDoc(doc(firestore, 'reports', studentId));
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
  const ref = doc(firestore, 'reports', r.studentId);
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
    const colRef = collection(firestore, 'activities');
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
    await setDoc(doc(firestore, 'activities', id), payload);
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
    await updateDoc(doc(firestore, 'activities', id), {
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
    await deleteDoc(doc(firestore, 'activities', id));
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
      const batch = writeBatch(firestore);
      for (const act of missing.slice(i, i + 200)) {
        const safeId = sanitizeId(act.id);
        batch.set(
          doc(firestore, 'activities', safeId),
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
    const colRef = collection(firestore, 'results');
    const q = studentId
      ? query(colRef, where('studentId', '==', studentId))
      : colRef;
    const snap = await getDocs(q);
    return snap.docs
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
    createdAt: serverTimestamp(),
  };
  if (saved.notes) {
    payload.notes = saved.notes;
  }

  try {
    await setDoc(doc(firestore, 'results', id), payload);
    return saved;
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
}

export async function resetProgress(studentId: string): Promise<void> {
  try {
    const snap = await getDocs(
      query(collection(firestore, 'results'), where('studentId', '==', studentId))
    );
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(firestore);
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
    const q = query(
      collection(firestore, 'glossary'),
      where('studentId', '==', studentId)
    );
    const snap = await getDocs(q);
    return snap.docs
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
    await setDoc(doc(firestore, 'glossary', id), {
      ...saved,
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
    await deleteDoc(doc(firestore, 'glossary', id));
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, path);
  }
}
