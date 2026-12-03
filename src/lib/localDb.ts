/**
 * The app's only data store: everything is kept in this browser's
 * localStorage. No server, no database — a static, offline version.
 */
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

/** Who is signed in to the teacher or student area. */
export interface Session {
  user: {
    id: string;
    username?: string;
    displayName?: string;
    userType?: 'staff' | 'student';
  };
}

interface StoredCredential {
  profId: string;
  salt: string;
  passwordHash: string;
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

const STORE_KEY = 'leb_offline_db_v1';
const SESSION_KEY = 'leb_offline_session_v1';

type StoredSession = SessionRecord & { createdAt: string };

interface Store {
  adminUid?: string;
  professors?: Professor[];
  credentials?: StoredCredential[];
  studentCredentials?: StoredCredential[];
  interventionFields?: InterventionFieldDefinition[];
  students: StudentProfile[];
  plans: IndividualPlan[];
  assessments: InitialAssessment[];
  sessions: StoredSession[];
  reports: FinalReport[];
  activities: PedagogicalActivity[];
  results: ActivityResult[];
  glossary: GlossaryEntry[];
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const uuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const now = () => new Date().toISOString();

let cache: Store | null = null;
let loading: Promise<Store> | null = null;

async function hashPassword(password: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const ADMIN_USERNAMES = new Set(['dulce.lopes', 'dulce']);

function validateUsername(raw: string): string {
  const u = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.');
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

function generateFriendlyPassword(): string {
  const word = PASSWORD_WORDS[randomInt(PASSWORD_WORDS.length)];
  const digits = String(1000 + randomInt(9000));
  return `${word}${digits}`;
}

function generateStudentUsername(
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

/** First visit: initial exercises and empty user lists ready for admin/teacher setup. */
async function seed(): Promise<Store> {
  return {
    professors: [],
    credentials: [],
    studentCredentials: [],
    interventionFields: [],
    students: [],
    plans: [],
    assessments: [],
    sessions: [],
    reports: [],
    activities: await bundledActivities(),
    results: [],
    glossary: [],
  };
}

async function db(): Promise<Store> {
  if (cache) return cache;
  if (!loading) {
    loading = (async () => {
      try {
        const raw = localStorage.getItem(STORE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Store;
          if (!parsed.professors) parsed.professors = [];
          if (!parsed.credentials) parsed.credentials = [];
          if (!parsed.studentCredentials) parsed.studentCredentials = [];
          if (!parsed.interventionFields) parsed.interventionFields = [];
          return parsed;
        }
      } catch {
        // Unreadable data: start again.
      }
      const fresh = await seed();
      persist(fresh);
      return fresh;
    })();
  }
  cache = await loading;
  return cache;
}

function persist(store: Store) {
  cache = store;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    throw new Error('O navegador não deixou guardar os dados (armazenamento cheio ou bloqueado).');
  }
}

async function currentProfessor(): Promise<Professor | null> {
  const id = currentUserId();
  if (!id) return null;
  const s = await db();
  return (s.professors ?? []).find((p) => p.id === id && p.active) ?? null;
}

/** A teacher-area change: only admin or teacher roles may write. */
async function update(fn: (s: Store) => void) {
  const prof = await currentProfessor();
  if (!prof || (prof.role !== 'admin' && prof.role !== 'teacher')) {
    throw new Error('Sem permissão para alterar (conta só de consulta).');
  }
  await publicUpdate(fn);
}

/** An admin-only change (professors, intervention fields, deleting students). */
async function adminUpdate(fn: (s: Store) => void) {
  const prof = await currentProfessor();
  if (!prof || prof.role !== 'admin') {
    throw new Error('Apenas a administradora pode realizar esta operação.');
  }
  await publicUpdate(fn);
}

/** A change the public page makes (results, glossary): anyone may. */
async function publicUpdate(fn: (s: Store) => void) {
  const s = await db();
  fn(s);
  persist(s);
}

/** Wipes the demo data; the next load starts from the example again. */
export function resetDemo() {
  try {
    localStorage.removeItem(STORE_KEY);
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // nothing to clear
  }
  cache = null;
  loading = null;
}

// ------------------------------------------------------------------ auth

const listeners = new Set<(s: Session | null) => void>();

const fakeSession = (prof: Professor): Session => ({
  user: {
    id: prof.id,
    username: prof.username,
    displayName: prof.displayName,
    userType: 'staff',
  },
});

const fakeStudentSession = (student: StudentProfile): Session => ({
  user: {
    id: student.id,
    username: student.username,
    displayName: student.name,
    userType: 'student',
  },
});

function currentUserId(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export async function isSystemInitialized(): Promise<{
  initialized: boolean;
  adminUid?: string;
}> {
  const s = await db();
  const hasAdmin = Boolean(s.adminUid && (s.professors ?? []).some((p) => p.id === s.adminUid));
  return { initialized: hasAdmin, adminUid: hasAdmin ? s.adminUid : undefined };
}

export async function bootstrapAdmin(input: {
  username: string;
  displayName: string;
  password: string;
}): Promise<Session> {
  const username = validateUsername(input.username);
  const displayName = input.displayName.trim() || 'Dulce';
  if (input.password.length < 8) {
    throw new Error('A palavra-passe deve ter pelo menos 8 caracteres.');
  }
  const s = await db();
  if (s.adminUid) {
    throw new Error('A conta de administradora já foi configurada.');
  }
  const id = uuid();
  const salt = uuid();
  const passwordHash = await hashPassword(input.password, salt);
  const admin: Professor = {
    id,
    username,
    displayName,
    role: 'admin',
    active: true,
  };
  await publicUpdate((store) => {
    store.adminUid = id;
    store.professors = [admin];
    store.credentials = [{ profId: id, salt, passwordHash }];
  });
  localStorage.setItem(SESSION_KEY, id);
  const sess = fakeSession(admin);
  listeners.forEach((cb) => cb(sess));
  return sess;
}

export async function signInWithUsernamePassword(
  username: string,
  password: string
): Promise<Session> {
  const clean = validateUsername(username);
  const s = await db();
  const hasAdmin = Boolean(
    s.adminUid && (s.professors ?? []).some((p) => p.id === s.adminUid)
  );
  if (!hasAdmin) {
    if (!ADMIN_USERNAMES.has(clean)) {
      throw new Error(
        'A conta de administradora ainda não foi ativada. A administradora (dulce lopes) deve iniciar sessão primeiro.'
      );
    }
    return bootstrapAdmin({
      username: clean,
      displayName: 'Dulce Lopes',
      password,
    });
  }
  const prof = (s.professors ?? []).find((p) => p.username === clean);
  if (!prof || !prof.active) {
    throw new Error('Nome de utilizador ou palavra-passe incorretos.');
  }
  const cred = (s.credentials ?? []).find((c) => c.profId === prof.id);
  if (!cred) {
    throw new Error('Nome de utilizador ou palavra-passe incorretos.');
  }
  const attempted = await hashPassword(password, cred.salt);
  if (attempted !== cred.passwordHash) {
    throw new Error('Nome de utilizador ou palavra-passe incorretos.');
  }
  localStorage.setItem(SESSION_KEY, prof.id);
  const sess = fakeSession(prof);
  listeners.forEach((cb) => cb(sess));
  return sess;
}

export async function signInStudentWithUsernamePassword(
  username: string,
  password: string
): Promise<Session> {
  const clean = validateUsername(username);
  const s = await db();
  const student = s.students.find(
    (st) => st.username === clean && st.active !== false
  );
  if (!student) {
    throw new Error('Nome de utilizador ou palavra-passe incorretos.');
  }
  const cred = (s.studentCredentials ?? []).find((c) => c.profId === student.id);
  if (!cred) {
    throw new Error('Nome de utilizador ou palavra-passe incorretos.');
  }
  const attempted = await hashPassword(password, cred.salt);
  if (attempted !== cred.passwordHash) {
    throw new Error('Nome de utilizador ou palavra-passe incorretos.');
  }
  localStorage.setItem(SESSION_KEY, student.id);
  const sess = fakeStudentSession(student);
  listeners.forEach((cb) => cb(sess));
  return sess;
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (newPassword.length < 8) {
    throw new Error('A nova palavra-passe deve ter pelo menos 8 caracteres.');
  }
  const prof = await currentProfessor();
  if (!prof) throw new Error('Sessão inválida.');
  const s = await db();
  const cred = (s.credentials ?? []).find((c) => c.profId === prof.id);
  if (!cred || (await hashPassword(currentPassword, cred.salt)) !== cred.passwordHash) {
    throw new Error('A palavra-passe atual está incorreta.');
  }
  const newSalt = uuid();
  const newHash = await hashPassword(newPassword, newSalt);
  await publicUpdate((store) => {
    store.credentials = [
      ...(store.credentials ?? []).filter((c) => c.profId !== prof.id),
      { profId: prof.id, salt: newSalt, passwordHash: newHash },
    ];
  });
}

export async function signOut() {
  localStorage.removeItem(SESSION_KEY);
  listeners.forEach((cb) => cb(null));
}

export async function getSession(): Promise<Session | null> {
  const id = currentUserId();
  if (!id) return null;
  const s = await db();
  const prof = (s.professors ?? []).find((p) => p.id === id && p.active);
  if (prof) return fakeSession(prof);
  const student = s.students.find((st) => st.id === id && st.active !== false);
  return student ? fakeStudentSession(student) : null;
}

export async function getProfessor(userId: string): Promise<Professor | null> {
  const s = await db();
  const prof = (s.professors ?? []).find((p) => p.id === userId);
  if (!prof || !prof.active) return null;
  return clone(prof);
}

export function onAuthChange(cb: (session: Session | null) => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export async function listProfessors(): Promise<Professor[]> {
  const s = await db();
  return clone(s.professors ?? []).sort((a, b) =>
    a.displayName.localeCompare(b.displayName, 'pt')
  );
}

export async function createProfessorAccount(input: {
  username: string;
  displayName: string;
  role: ProfessorRole;
  password: string;
}): Promise<Professor> {
  const username = validateUsername(input.username);
  const displayName = input.displayName.trim();
  if (!displayName) throw new Error('Indique o nome do(a) professor(a).');
  if (input.password.length < 8) {
    throw new Error('A palavra-passe inicial deve ter pelo menos 8 caracteres.');
  }
  const s = await db();
  if ((s.professors ?? []).some((p) => p.username === username)) {
    throw new Error('Já existe uma conta com esse nome de utilizador.');
  }
  const id = uuid();
  const salt = uuid();
  const passwordHash = await hashPassword(input.password, salt);
  const saved: Professor = {
    id,
    username,
    displayName,
    role: input.role,
    active: true,
  };
  await adminUpdate((d) => {
    d.professors = [...(d.professors ?? []), saved];
    d.credentials = [...(d.credentials ?? []), { profId: id, salt, passwordHash }];
  });
  return clone(saved);
}

export async function updateProfessor(
  p: Pick<Professor, 'id' | 'displayName' | 'role' | 'active'>
): Promise<void> {
  const displayName = p.displayName.trim();
  if (!displayName) throw new Error('Indique o nome do(a) professor(a).');
  await adminUpdate((d) => {
    d.professors = (d.professors ?? []).map((x) =>
      x.id === p.id
        ? {
            ...x,
            displayName,
            role: p.id === d.adminUid ? 'admin' : p.role,
            active: p.id === d.adminUid ? true : Boolean(p.active),
          }
        : x
    );
  });
}

export async function deleteProfessor(id: string): Promise<void> {
  await adminUpdate((d) => {
    if (id === d.adminUid) {
      throw new Error('Não é possível apagar a conta principal de administradora.');
    }
    d.professors = (d.professors ?? []).filter((x) => x.id !== id);
    d.credentials = (d.credentials ?? []).filter((c) => c.profId !== id);
  });
}

// --------------------------------------------------- intervention fields

export async function listInterventionFields(
  opts: { includeInactive?: boolean } = {}
): Promise<InterventionFieldDefinition[]> {
  const s = await db();
  return clone(s.interventionFields ?? [])
    .filter((f) => opts.includeInactive || f.active)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, 'pt'));
}

export async function saveInterventionField(
  f: Omit<InterventionFieldDefinition, 'id'> & { id?: string }
): Promise<InterventionFieldDefinition> {
  const saved: InterventionFieldDefinition = {
    id: f.id || uuid(),
    label: f.label.trim(),
    fieldType: f.fieldType,
    options: f.options,
    placeholder: f.placeholder,
    required: f.required,
    sortOrder: f.sortOrder,
    active: f.active,
  };
  await adminUpdate((d) => {
    const list = d.interventionFields ?? [];
    d.interventionFields = [...list.filter((x) => x.id !== saved.id), saved];
  });
  return clone(saved);
}

export async function deleteInterventionField(id: string): Promise<void> {
  await adminUpdate((d) => {
    d.interventionFields = (d.interventionFields ?? []).filter((x) => x.id !== id);
  });
}

// -------------------------------------------------------------- students

async function isAllowedForStudent(studentId: string): Promise<boolean> {
  const id = currentUserId();
  if (!id) return false;
  if (id === studentId) return true;
  const prof = await currentProfessor();
  if (!prof) return false;
  if (prof.role === 'admin' || prof.role === 'auditor') return true;
  const st = (await db()).students.find((s) => s.id === studentId);
  return Boolean(st && (st.assignedTeacherIds ?? []).includes(prof.id));
}

export async function getStudent(studentId: string): Promise<StudentProfile | null> {
  const st = (await db()).students.find(
    (s) => s.id === studentId && s.active !== false
  );
  return st ? clone(st) : null;
}

export async function listStudents(): Promise<StudentProfile[]> {
  const prof = await currentProfessor();
  if (!prof) return [];
  const all = (await db()).students;
  const visible =
    prof.role === 'teacher'
      ? all.filter((s) => (s.assignedTeacherIds ?? []).includes(prof.id))
      : all;
  return clone(visible).sort((a, b) => a.name.localeCompare(b.name, 'pt'));
}

export async function createStudent(
  s: Omit<StudentProfile, 'id' | 'username' | 'assignedTeacherIds'> & {
    username?: string;
    assignedTeacherIds?: string[];
  }
): Promise<{ student: StudentProfile; credentials: { username: string; password: string } }> {
  const prof = await currentProfessor();
  if (!prof || (prof.role !== 'admin' && prof.role !== 'teacher')) {
    throw new Error('Sem permissão para criar alunos.');
  }
  const store = await db();
  const taken = new Set(store.students.map((st) => st.username).filter(Boolean));
  const username = s.username
    ? validateUsername(s.username)
    : generateStudentUsername(s.name, taken);
  const password = generateFriendlyPassword();
  const id = uuid();
  const salt = uuid();
  const passwordHash = await hashPassword(password, salt);
  const assignedTeacherIds =
    prof.role === 'teacher'
      ? [prof.id]
      : Array.from(new Set(s.assignedTeacherIds ?? []));

  const student: StudentProfile = {
    ...s,
    id,
    username,
    active: true,
    assignedTeacherIds,
  };
  await update((d) => {
    d.students.push(student);
    d.plans.push(defaultPlan(student));
    d.studentCredentials = [
      ...(d.studentCredentials ?? []),
      { profId: id, salt, passwordHash },
    ];
  });
  return {
    student: clone(student),
    credentials: { username, password },
  };
}

export async function updateStudent(s: StudentProfile) {
  const prof = await currentProfessor();
  if (!prof || (prof.role !== 'admin' && prof.role !== 'teacher')) {
    throw new Error('Sem permissão para alterar.');
  }
  await update((d) => {
    d.students = d.students.map((x) => {
      if (x.id !== s.id) return x;
      if (prof.role === 'teacher' && !(x.assignedTeacherIds ?? []).includes(prof.id)) {
        throw new Error('Sem permissão para alterar este aluno.');
      }
      return {
        ...clone(s),
        assignedTeacherIds:
          prof.role === 'admin'
            ? Array.from(new Set(s.assignedTeacherIds ?? []))
            : x.assignedTeacherIds ?? [],
      };
    });
  });
}

export async function deleteStudent(id: string) {
  await adminUpdate((d) => {
    d.students = d.students.filter((x) => x.id !== id);
    d.studentCredentials = (d.studentCredentials ?? []).filter(
      (c) => c.profId !== id
    );
    d.plans = d.plans.filter((x) => x.studentId !== id);
    d.assessments = d.assessments.filter((x) => x.studentId !== id);
    d.sessions = d.sessions.filter((x) => x.studentId !== id);
    d.reports = d.reports.filter((x) => x.studentId !== id);
    d.results = d.results.filter((x) => x.studentId !== id);
    d.glossary = d.glossary.filter((x) => x.studentId !== id);
  });
}

// ----------------------------------------------------------------- plans

export async function listPlans(studentIds?: string[]): Promise<IndividualPlan[]> {
  const visibleIds = new Set(
    studentIds ?? (await listStudents()).map((s) => s.id)
  );
  const plans = (await db()).plans;
  return clone(plans.filter((p) => visibleIds.has(p.studentId)));
}

export async function getPlan(studentId: string): Promise<IndividualPlan | null> {
  if (!(await isAllowedForStudent(studentId))) return null;
  const p = (await db()).plans.find((x) => x.studentId === studentId);
  return p ? clone(p) : null;
}

export async function savePlan(p: IndividualPlan) {
  await update((d) => {
    d.plans = [...d.plans.filter((x) => x.studentId !== p.studentId), clone(p)];
  });
}

// ----------------------------------------------------------- assessments

export async function getAssessment(
  studentId: string
): Promise<InitialAssessment | null> {
  if (!(await isAllowedForStudent(studentId))) return null;
  const a = (await db()).assessments.find((x) => x.studentId === studentId);
  return a ? clone(a) : null;
}

export async function saveAssessment(a: InitialAssessment) {
  await update((d) => {
    d.assessments = [
      ...d.assessments.filter((x) => x.studentId !== a.studentId),
      clone(a),
    ];
  });
}

// -------------------------------------------------------------- sessions

export async function listSessions(studentId: string): Promise<SessionRecord[]> {
  if (!(await isAllowedForStudent(studentId))) return [];
  return clone(
    (await db()).sessions
      .filter((s) => s.studentId === studentId)
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      )
  ).map(({ createdAt: _c, ...s }) => s);
}

export async function saveSession(s: SessionRecord) {
  await update((d) => {
    if (s.id) {
      d.sessions = d.sessions.map((x) =>
        x.id === s.id ? { ...clone(s), createdAt: x.createdAt } : x
      );
    } else {
      d.sessions.push({ ...clone(s), id: uuid(), createdAt: now() });
    }
  });
}

export async function deleteSession(id: string) {
  await update((d) => {
    d.sessions = d.sessions.filter((x) => x.id !== id);
  });
}

// --------------------------------------------------------------- reports

export async function getReport(studentId: string): Promise<FinalReport | null> {
  if (!(await isAllowedForStudent(studentId))) return null;
  const r = (await db()).reports.find((x) => x.studentId === studentId);
  return r ? clone(r) : null;
}

export async function saveReport(r: FinalReport) {
  await update((d) => {
    d.reports = [
      ...d.reports.filter((x) => x.studentId !== r.studentId),
      { ...clone(r), updatedAt: now() },
    ];
  });
}

// ------------------------------------------------------------ activities

export async function listActivities(opts: { includeHidden?: boolean } = {}) {
  return clone(
    (await db()).activities
      .filter((a) => opts.includeHidden || a.published !== false)
      .sort(
        (a, b) =>
          (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id.localeCompare(b.id)
      )
  );
}

export async function saveActivity(a: PedagogicalActivity) {
  await update((d) => {
    d.activities = [...d.activities.filter((x) => x.id !== a.id), clone(a)];
  });
}

export async function setActivityPublished(id: string, published: boolean) {
  await update((d) => {
    d.activities = d.activities.map((x) => (x.id === id ? { ...x, published } : x));
  });
}

export async function deleteActivity(id: string) {
  await update((d) => {
    d.activities = d.activities.filter((x) => x.id !== id);
  });
}

export async function importMissingActivities(existingIds: string[]): Promise<number> {
  const have = new Set(existingIds);
  const missing = (await bundledActivities()).filter((a) => !have.has(a.id));
  if (missing.length > 0) {
    await update((d) => {
      d.activities.push(...missing);
    });
  }
  return missing.length;
}

// --------------------------------------------------------------- results

export async function listResults(studentId?: string): Promise<ActivityResult[]> {
  const store = await db();
  const prof = await currentProfessor();
  let allowedIds: Set<string> | null = null;
  if (prof) {
    if (prof.role === 'teacher') {
      allowedIds = new Set(
        store.students
          .filter((s) => (s.assignedTeacherIds ?? []).includes(prof.id))
          .map((s) => s.id)
      );
    }
  } else {
    const uid = currentUserId();
    allowedIds = uid ? new Set([uid]) : new Set();
  }
  return clone(
    store.results
      .filter(
        (r) =>
          (!studentId || r.studentId === studentId) &&
          (!allowedIds || allowedIds.has(r.studentId))
      )
      .sort((a, b) => b.date.localeCompare(a.date))
  );
}

export async function addResult(
  r: Omit<ActivityResult, 'id' | 'date'>
): Promise<ActivityResult> {
  const saved: ActivityResult = { ...r, id: uuid(), date: now() };
  await publicUpdate((d) => {
    d.results.push(saved);
  });
  return clone(saved);
}

export async function resetProgress(studentId: string) {
  await adminUpdate((d) => {
    d.results = d.results.filter((x) => x.studentId !== studentId);
  });
}

// -------------------------------------------------------------- glossary

export async function listGlossary(studentId: string): Promise<GlossaryEntry[]> {
  if (!(await isAllowedForStudent(studentId))) return [];
  return clone(
    (await db()).glossary
      .filter((g) => g.studentId === studentId)
      .reverse()
  );
}

export async function addGlossaryEntry(
  e: Omit<GlossaryEntry, 'id' | 'dateAdded'>
): Promise<GlossaryEntry> {
  const saved: GlossaryEntry = {
    ...e,
    id: uuid(),
    dateAdded: now().slice(0, 10),
  };
  await publicUpdate((d) => {
    d.glossary.push(saved);
  });
  return clone(saved);
}

export async function deleteGlossaryEntry(id: string) {
  await update((d) => {
    d.glossary = d.glossary.filter((x) => x.id !== id);
  });
}
