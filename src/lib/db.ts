/**
 * Data layer facade: uses Firebase Firestore & Auth whenever
 * firebase-applet-config.json or VITE_FIREBASE_* env vars are present,
 * and falls back cleanly to browser localStorage when building/running
 * statically without Firebase credentials.
 */
import { firebaseProjectId, isFirebaseConfigured } from './firebase';
import * as fb from './firebaseDb';
import * as local from './localDb';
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

export type Session = fb.Session;
export const isDemoMode = !isFirebaseConfigured;
export const projectId = firebaseProjectId;

export const defaultPlan = (student: StudentProfile): IndividualPlan =>
  isFirebaseConfigured ? fb.defaultPlan(student) : local.defaultPlan(student);

export const bundledActivities = (): Promise<PedagogicalActivity[]> =>
  isFirebaseConfigured ? fb.bundledActivities() : local.bundledActivities();

// ------------------------------------------------------------------ auth

export const isSystemInitialized = (): Promise<{
  initialized: boolean;
  adminUid?: string;
}> =>
  isFirebaseConfigured ? fb.isSystemInitialized() : local.isSystemInitialized();

export const bootstrapAdmin = (input: {
  username: string;
  displayName: string;
  password: string;
}): Promise<Session> =>
  isFirebaseConfigured
    ? fb.bootstrapAdmin(input)
    : local.bootstrapAdmin(input);

export const signInWithUsernamePassword = (
  username: string,
  password: string
): Promise<Session> =>
  isFirebaseConfigured
    ? fb.signInWithUsernamePassword(username, password)
    : local.signInWithUsernamePassword(username, password);

export const signInStudentWithUsernamePassword = (
  username: string,
  password: string
): Promise<Session> =>
  isFirebaseConfigured
    ? fb.signInStudentWithUsernamePassword(username, password)
    : local.signInStudentWithUsernamePassword(username, password);

export const changeOwnPassword = (
  currentPassword: string,
  newPassword: string
): Promise<void> =>
  isFirebaseConfigured
    ? fb.changeOwnPassword(currentPassword, newPassword)
    : local.changeOwnPassword(currentPassword, newPassword);

export const signOut = (): Promise<void> =>
  isFirebaseConfigured ? fb.signOut() : local.signOut();

export const getSession = (): Promise<Session | null> =>
  isFirebaseConfigured ? fb.getSession() : local.getSession();

export const onAuthChange = (cb: (session: Session | null) => void): (() => void) =>
  isFirebaseConfigured ? fb.onAuthChange(cb) : local.onAuthChange(cb);

export const getProfessor = (userId: string): Promise<Professor | null> =>
  isFirebaseConfigured
    ? fb.getProfessor(userId)
    : local.getProfessor(userId);

export const listProfessors = (): Promise<Professor[]> =>
  isFirebaseConfigured ? fb.listProfessors() : local.listProfessors();

export const createProfessorAccount = (input: {
  username: string;
  displayName: string;
  role: ProfessorRole;
  password: string;
}): Promise<Professor> =>
  isFirebaseConfigured
    ? fb.createProfessorAccount(input)
    : local.createProfessorAccount(input);

export const updateProfessor = (
  p: Pick<Professor, 'id' | 'displayName' | 'role' | 'active'>
): Promise<void> =>
  isFirebaseConfigured ? fb.updateProfessor(p) : local.updateProfessor(p);

export const deleteProfessor = (id: string): Promise<void> =>
  isFirebaseConfigured ? fb.deleteProfessor(id) : local.deleteProfessor(id);

// --------------------------------------------------- intervention fields

export const listInterventionFields = (
  opts?: { includeInactive?: boolean }
): Promise<InterventionFieldDefinition[]> =>
  isFirebaseConfigured
    ? fb.listInterventionFields(opts)
    : local.listInterventionFields(opts);

export const saveInterventionField = (
  f: Omit<InterventionFieldDefinition, 'id'> & { id?: string }
): Promise<InterventionFieldDefinition> =>
  isFirebaseConfigured
    ? fb.saveInterventionField(f)
    : local.saveInterventionField(f);

export const deleteInterventionField = (id: string): Promise<void> =>
  isFirebaseConfigured
    ? fb.deleteInterventionField(id)
    : local.deleteInterventionField(id);

// -------------------------------------------------------------- students

export type CreatedStudentResult = fb.CreatedStudentResult;

export const getStudent = (studentId: string): Promise<StudentProfile | null> =>
  isFirebaseConfigured ? fb.getStudent(studentId) : local.getStudent(studentId);

export const listStudents = (): Promise<StudentProfile[]> =>
  isFirebaseConfigured ? fb.listStudents() : local.listStudents();

export const createStudent = (
  s: Omit<StudentProfile, 'id' | 'username' | 'assignedTeacherIds'> & {
    username?: string;
    assignedTeacherIds?: string[];
  }
): Promise<CreatedStudentResult> =>
  isFirebaseConfigured ? fb.createStudent(s) : local.createStudent(s);

export const updateStudent = (s: StudentProfile): Promise<void> =>
  isFirebaseConfigured ? fb.updateStudent(s) : local.updateStudent(s);

export const deleteStudent = (id: string): Promise<void> =>
  isFirebaseConfigured ? fb.deleteStudent(id) : local.deleteStudent(id);

// ----------------------------------------------------------------- plans

export const listPlans = (studentIds?: string[]): Promise<IndividualPlan[]> =>
  isFirebaseConfigured ? fb.listPlans(studentIds) : local.listPlans(studentIds);

export const getPlan = (studentId: string): Promise<IndividualPlan | null> =>
  isFirebaseConfigured ? fb.getPlan(studentId) : local.getPlan(studentId);

export const savePlan = (p: IndividualPlan): Promise<void> =>
  isFirebaseConfigured ? fb.savePlan(p) : local.savePlan(p);

// ----------------------------------------------------------- assessments

export const getAssessment = (
  studentId: string
): Promise<InitialAssessment | null> =>
  isFirebaseConfigured
    ? fb.getAssessment(studentId)
    : local.getAssessment(studentId);

export const saveAssessment = (a: InitialAssessment): Promise<void> =>
  isFirebaseConfigured ? fb.saveAssessment(a) : local.saveAssessment(a);

// -------------------------------------------------------------- sessions

export const listSessions = (studentId: string): Promise<SessionRecord[]> =>
  isFirebaseConfigured
    ? fb.listSessions(studentId)
    : local.listSessions(studentId);

export const saveSession = (s: SessionRecord): Promise<void> =>
  isFirebaseConfigured ? fb.saveSession(s) : local.saveSession(s);

export const deleteSession = (id: string): Promise<void> =>
  isFirebaseConfigured ? fb.deleteSession(id) : local.deleteSession(id);

// --------------------------------------------------------------- reports

export const getReport = (studentId: string): Promise<FinalReport | null> =>
  isFirebaseConfigured ? fb.getReport(studentId) : local.getReport(studentId);

export const saveReport = (r: FinalReport): Promise<void> =>
  isFirebaseConfigured ? fb.saveReport(r) : local.saveReport(r);

// ------------------------------------------------------------ activities

export const listActivities = (
  opts?: { includeHidden?: boolean }
): Promise<PedagogicalActivity[]> =>
  isFirebaseConfigured
    ? fb.listActivities(opts)
    : local.listActivities(opts);

export const saveActivity = (a: PedagogicalActivity): Promise<void> =>
  isFirebaseConfigured ? fb.saveActivity(a) : local.saveActivity(a);

export const setActivityPublished = (
  id: string,
  published: boolean
): Promise<void> =>
  isFirebaseConfigured
    ? fb.setActivityPublished(id, published)
    : local.setActivityPublished(id, published);

export const deleteActivity = (id: string): Promise<void> =>
  isFirebaseConfigured ? fb.deleteActivity(id) : local.deleteActivity(id);

export const importMissingActivities = (existingIds: string[]): Promise<number> =>
  isFirebaseConfigured
    ? fb.importMissingActivities(existingIds)
    : local.importMissingActivities(existingIds);

// --------------------------------------------------------------- results

export const listResults = (studentId?: string): Promise<ActivityResult[]> =>
  isFirebaseConfigured ? fb.listResults(studentId) : local.listResults(studentId);

export const addResult = (
  r: Omit<ActivityResult, 'id' | 'date'>
): Promise<ActivityResult> =>
  isFirebaseConfigured ? fb.addResult(r) : local.addResult(r);

export const resetProgress = (studentId: string): Promise<void> =>
  isFirebaseConfigured ? fb.resetProgress(studentId) : local.resetProgress(studentId);

// -------------------------------------------------------------- glossary

export const listGlossary = (studentId: string): Promise<GlossaryEntry[]> =>
  isFirebaseConfigured ? fb.listGlossary(studentId) : local.listGlossary(studentId);

export const addGlossaryEntry = (
  e: Omit<GlossaryEntry, 'id' | 'dateAdded'>
): Promise<GlossaryEntry> =>
  isFirebaseConfigured
    ? fb.addGlossaryEntry(e)
    : local.addGlossaryEntry(e);

export const deleteGlossaryEntry = (id: string): Promise<void> =>
  isFirebaseConfigured
    ? fb.deleteGlossaryEntry(id)
    : local.deleteGlossaryEntry(id);
