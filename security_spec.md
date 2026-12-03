# Security Specification — Ler e Escrever a Brincar (Firebase)

## 1. Data Invariants

1. **Identity & Privilege Integrity**:
   - Only `ddulcec@gmail.com` (verified email) or an active record in `/professors/{profId}` with `role == 'admin'` is an administrator (`isAdmin()`).
   - Teachers (`role == 'teacher'`) cannot elevate themselves to `admin`, cannot modify `/professors`, and cannot modify `/interventionFields`.
   - Teachers CANNOT delete `/students` or `/results` (only `isAdmin()` can delete students or reset student progress).
   - Teachers CAN create, update, and delete `/activities` (exercises), and CAN create/update `/students`, `/plans`, `/assessments`, `/sessions`, `/reports`.
   - Read-only auditors (`role == 'auditor'`) can read staff data but cannot write any document.
2. **PII Isolation**:
   - `/professors` contains staff emails and is readable ONLY by `isAdmin()` or the owner matching `request.auth.token.email.lower()`. Public/unauthenticated users cannot read or list `/professors`.
   - `/assessments`, `/sessions`, and `/reports` contain pedagogical/clinical notes and are accessible ONLY to verified staff (`isStaff()`).
3. **Referential & Schema Integrity**:
   - All document IDs match `^[a-zA-Z0-9_\-]+$` (max 128 chars).
   - Every `/results` and `/glossary` creation must reference an existing `/students/{studentId}` document (`exists(...)`).
   - All server-managed timestamps (`createdAt`, `updatedAt`) must equal `request.time` on write, and `createdAt` is immutable on update.
   - All collections enforce strict `hasAll` and `hasOnly` key checks to block shadow/ghost fields.

## 2. The "Dirty Dozen" Attack Payloads

1. **Unverified Admin Email Spoof**: User with `email: "ddulcec@gmail.com"` and `email_verified: false` tries to list `/professors` or create an `/interventionFields` doc -> `PERMISSION_DENIED`.
2. **Teacher Privilege Escalation**: User with `role: "teacher"` tries to update their own `/professors/{id}` doc with `role: "admin"` -> `PERMISSION_DENIED`.
3. **Teacher Deleting a Student**: Authenticated `role: "teacher"` attempts `DELETE /students/{studentId}` -> `PERMISSION_DENIED`.
4. **Teacher Modifying Intervention Schema**: Authenticated `role: "teacher"` attempts `CREATE /interventionFields/{fieldId}` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: Admin creates a student with extra undocumented key `isVerified: true` -> `PERMISSION_DENIED` (`hasOnly` check).
6. **ID Poisoning (1.5KB Junk ID)**: Client attempts `CREATE /students/<1500_chars>` -> `PERMISSION_DENIED` (`isValidId`).
7. **Orphaned Result Write**: Unauthenticated student client writes `/results/{id}` referencing a non-existent `studentId: "ghost_student"` -> `PERMISSION_DENIED` (`exists` check).
8. **Client Timestamp Forgery**: Teacher creates `/sessions/{id}` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> `PERMISSION_DENIED`.
9. **Immutable Timestamp Tampering**: Teacher updates `/students/{id}` changing `createdAt` -> `PERMISSION_DENIED`.
10. **PII Blanket Read on Professors**: Authenticated non-admin teacher tries to `list /professors` or `get /professors/other_teacher` -> `PERMISSION_DENIED`.
11. **Clinical Notes Leak**: Unauthenticated student client attempts `get /assessments/{studentId}` or `list /sessions` -> `PERMISSION_DENIED`.
12. **Auditor Write Bypass**: Authenticated `role: "auditor"` attempts `create /activities/{id}` or `update /plans/{studentId}` -> `PERMISSION_DENIED`.
