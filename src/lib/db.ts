/**
 * Data layer facade: strictly backed by Firebase Cloud Firestore & Firebase Auth
 * so every user accesses the same cloud database from any device or location.
 */
import { firebaseProjectId, isFirebaseConfigured } from './firebase';

export { isFirebaseConfigured };
export const projectId = firebaseProjectId;

export {
  addGlossaryEntry,
  addResult,
  bootstrapAdmin,
  bundledActivities,
  changeOwnPassword,
  createProfessorAccount,
  createStudent,
  defaultPlan,
  deleteActivity,
  deleteGlossaryEntry,
  deleteInterventionField,
  deleteProfessor,
  deleteSession,
  deleteStudent,
  getAssessment,
  getPlan,
  getProfessor,
  getReport,
  getSession,
  getStudent,
  importMissingActivities,
  isSystemInitialized,
  listActivities,
  listGlossary,
  listInterventionFields,
  listPlans,
  listProfessors,
  listResults,
  listSessions,
  listStudents,
  onAuthChange,
  resetProgress,
  saveActivity,
  saveAssessment,
  saveInterventionField,
  savePlan,
  saveReport,
  saveSession,
  setActivityPublished,
  signInStudentWithUsernamePassword,
  signInUnified,
  signInWithUsernamePassword,
  signOut,
  updateProfessor,
  updateStudent,
  type CreatedStudentResult,
  type Session,
} from './firebaseDb';
