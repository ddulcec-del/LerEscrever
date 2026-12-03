/**
 * Phase 0 Security Rules Verification Suite (Dirty Dozen Payloads)
 * Designed for @firebase/rules-unit-testing against the Firebase Firestore Emulator.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: 'unauth' | 'unverifiedAdmin' | 'teacher' | 'auditor' | 'admin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Second admin bootstrap hijack after system/authMeta exists',
    actor: 'unauth',
    operation: 'create',
    path: 'system/authMeta',
    payload: {
      initialized: true,
      adminUid: 'attacker_uid',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Teacher privilege escalation to admin',
    actor: 'teacher',
    operation: 'update',
    path: 'professors/prof_a_escola_pt',
    payload: { role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Teacher attempting to delete a student',
    actor: 'teacher',
    operation: 'delete',
    path: 'students/student_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Teacher creating custom intervention profile field',
    actor: 'teacher',
    operation: 'create',
    path: 'interventionFields/field_x',
    payload: { id: 'field_x', label: 'Extra', fieldType: 'text' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow/ghost field injection on student create',
    actor: 'admin',
    operation: 'create',
    path: 'students/student_ghost',
    payload: {
      id: 'student_ghost',
      name: 'Ana',
      turma: '2.º A',
      age: 7,
      schoolYear: '2.º ano',
      profile: 'perfil1',
      customInterventionFields: {},
      startDate: '2026-12-01',
      observations: '',
      active: true,
      isVerified: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Oversized document ID poisoning (>128 chars)',
    actor: 'admin',
    operation: 'create',
    path: `students/${'x'.repeat(200)}`,
    payload: { name: 'Ana' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned activity result referencing non-existent student',
    actor: 'unauth',
    operation: 'create',
    path: 'results/res_orphan',
    payload: {
      id: 'res_orphan',
      studentId: 'non_existent_student',
      activityId: 'act_1',
      activityTitle: 'Jogo',
      month: 'janeiro',
      competency: 'vocabulario',
      difficultyLevel: 1,
      date: '2026-12-03T00:00:00.000Z',
      attempts: 1,
      correctCount: 1,
      totalCount: 1,
      hintsUsed: 0,
      autonomyDegree: 'Autónomo',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Client timestamp forgery on session create',
    actor: 'teacher',
    operation: 'create',
    path: 'sessions/sess_forged',
    payload: {
      id: 'sess_forged',
      studentId: 'student_1',
      date: '2026-12-03',
      activityIds: [],
      otherActivities: '',
      competencies: [],
      summary: 'Sessão',
      supportLevel: 'Apoio moderado',
      autonomyDegree: 'Progressiva',
      teacherNotes: '',
      nextPriorities: '',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Immutable createdAt tampering on student update',
    actor: 'admin',
    operation: 'update',
    path: 'students/student_1',
    payload: { createdAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'PII blanket read on other professor document by teacher',
    actor: 'teacher',
    operation: 'get',
    path: 'professors/other_teacher_escola_pt',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Unauthenticated read of confidential assessment/sessions',
    actor: 'unauth',
    operation: 'get',
    path: 'assessments/student_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Read-only auditor attempting write on activities',
    actor: 'auditor',
    operation: 'create',
    path: 'activities/act_hack',
    payload: { id: 'act_hack', title: 'Hack' },
    expected: 'PERMISSION_DENIED',
  },
];
