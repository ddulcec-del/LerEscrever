# Security Specification — Ler e Escrever a Brincar (Firebase)

## 1. Data Invariants

1. **Identity & Privilege Integrity**:
   - Staff authenticate with username + password via Firebase Auth (UID-anchored in `/professors/{uid}`).
   - Students automatically receive a username (nickname) + password account upon creation, anchored at `/students/{uid}`, and sign in with username + password.
   - One-time first-run bootstrap creates `/system/authMeta` (`initialized: true`, `adminUid: request.auth.uid`) atomically with the primary administrator document `/professors/{uid}` (`role: 'admin'`). Once `/system/authMeta` exists, no self-registration is possible; only an active admin can create new professors.
   - Teachers (`role == 'teacher'`) cannot elevate themselves to `admin`, cannot modify `/professors`, and cannot modify `/interventionFields`.
   - Teachers CANNOT delete `/students` or `/results` (only `isAdmin()` can delete students or reset student progress).
   - Teachers CAN create, update, and delete `/activities` (exercises), and CAN create/update `/students`, `/plans`, `/assessments`, `/sessions`, `/reports`.
   - Read-only auditors (`role == 'auditor'`) can read staff data but cannot write any document.
2. **Data Isolation**:
   - `/professors` is readable ONLY by `isAdmin()` or the owner (`profId == request.auth.uid`). Public/unauthenticated users cannot read or list `/professors`.
   - `/students` can be listed/read in full ONLY by `isAdmin()` or `isAuditor()`. Teachers (`role == 'teacher'`) can ONLY get/list/update students where their UID is in `assignedTeacherIds`. Only `isAdmin()` can assign or change `assignedTeacherIds`. Each `/students/{uid}` document is also readable by that authenticated student (`request.auth.uid == studentId`).
   - `/plans/{studentId}`, `/results`, and `/glossary` are restricted to `isAdminOrAuditor()`, assigned teachers (`request.auth.uid in assignedTeacherIds` / `teacherIds`), or the authenticated student owner (`studentId == request.auth.uid`).
   - `/assessments`, `/sessions`, and `/reports` contain pedagogical/clinical notes and are accessible ONLY to `isAdminOrAuditor()` or assigned teachers for that student.
3. **Referential & Schema Integrity**:
   - All document IDs match `^[a-zA-Z0-9_\-]+$` (max 128 chars).
   - Every `/results` and `/glossary` creation must reference an existing `/students/{studentId}` document (`exists(...)`) and match its `assignedTeacherIds` (`teacherIds`).
   - All server-managed timestamps (`createdAt`, `updatedAt`) must equal `request.time` on write, and `createdAt` is immutable on update.
   - All collections enforce strict `hasAll` and `hasOnly` key checks to block shadow/ghost fields.

## 2. The "Dirty Dozen" Attack Payloads

1. **Second Admin Bootstrap Hijack**: Authenticated non-admin attempts to create `/system/authMeta` and `/professors/{uid}` after `/system/authMeta` already exists -> `PERMISSION_DENIED`.
2. **Teacher Privilege Escalation**: User with `role: "teacher"` tries to update their own `/professors/{uid}` doc with `role: "admin"` -> `PERMISSION_DENIED`.
3. **Teacher Deleting a Student**: Authenticated `role: "teacher"` attempts `DELETE /students/{studentId}` -> `PERMISSION_DENIED`.
4. **Teacher Modifying Intervention Schema**: Authenticated `role: "teacher"` attempts `CREATE /interventionFields/{fieldId}` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: Admin creates a student with extra undocumented key `isVerified: true` -> `PERMISSION_DENIED` (`hasOnly` check).
6. **ID Poisoning (1.5KB Junk ID)**: Client attempts `CREATE /students/<1500_chars>` -> `PERMISSION_DENIED` (`isValidId`).
7. **Orphaned Result Write**: Unauthenticated student client writes `/results/{id}` referencing a non-existent `studentId: "ghost_student"` -> `PERMISSION_DENIED` (`exists` check).
8. **Client Timestamp Forgery**: Teacher creates `/sessions/{id}` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> `PERMISSION_DENIED`.
9. **Immutable Timestamp Tampering**: Teacher updates `/students/{id}` changing `createdAt` -> `PERMISSION_DENIED`.
10. **Blanket Read on Other Professor Document**: Authenticated non-admin teacher tries to `list /professors` or `get /professors/other_teacher_uid` -> `PERMISSION_DENIED`.
11. **Clinical Notes Leak**: Unauthenticated student client attempts `get /assessments/{studentId}` or `list /sessions` -> `PERMISSION_DENIED`.
12. **Auditor Write Bypass**: Authenticated `role: "auditor"` attempts `create /activities/{id}` or `update /plans/{studentId}` -> `PERMISSION_DENIED`.
