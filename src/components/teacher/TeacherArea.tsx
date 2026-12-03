import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, LogOut } from 'lucide-react';
import * as db from '../../lib/db';
import type { Session } from '../../lib/db';
import type {
  ActivityResult,
  IndividualPlan,
  InterventionFieldDefinition,
  PedagogicalActivity,
  Professor,
  StudentCredentials,
  StudentProfile,
} from '../../types/pedagogical';
import { AdminTab } from './AdminTab';
import { ProfessorProvider } from './access';
import { ExerciseList } from './ExerciseList';
import { StudentDetail } from './StudentDetail';
import { StudentList } from './StudentList';
import { TeacherLogin } from './TeacherLogin';
import { Card, ErrorText, Field, Loading, Tabs, errorMessage } from './ui';

interface TeacherAreaProps {
  audioEnabled: boolean;
  highlightKeywords: boolean;
}

/** Everything the teacher screens share, loaded once and refreshed on change. */
export interface TeacherData {
  students: StudentProfile[];
  plans: IndividualPlan[];
  results: ActivityResult[];
  activities: PedagogicalActivity[];
  interventionFields: InterventionFieldDefinition[];
  professors: Professor[];
  primaryAdminUid?: string;
}

type Section = 'alunos' | 'exercicios' | 'admin';

export const TeacherArea: React.FC<TeacherAreaProps> = (props) => {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    db.getSession().then(setSession);
    return db.onAuthChange(setSession);
  }, []);

  if (session === undefined) return <Loading />;
  if (!session) return <TeacherLogin />;
  if (session.user.userType === 'student') {
    return (
      <TeacherLogin
        studentNotice={`A sessão atual pertence ao aluno "${session.user.username ?? ''}". Entre com uma conta de professora ou administradora para continuar.`}
      />
    );
  }
  return (
    <ProfessorGate
      key={session.user.id}
      {...props}
      userId={session.user.id}
      username={session.user.username}
    />
  );
};

/** Only active accounts in the professors collection get in. */
const ProfessorGate: React.FC<
  TeacherAreaProps & { userId: string; username?: string }
> = ({ userId, username, ...props }) => {
  const [professor, setProfessor] = useState<Professor | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    db.getProfessor(userId)
      .then(setProfessor)
      .catch((e) => setError(`Não foi possível verificar o acesso: ${errorMessage(e)}`));
  }, [userId]);

  if (error || professor === null) {
    return (
      <div className="max-w-md space-y-4">
        <h1 className="text-3xl font-extrabold text-ink">Área da Professora</h1>
        <ErrorText
          error={
            error ??
            `O utilizador "${username ?? ''}" não tem acesso ativo à Área da Professora. Peça à administradora (Dulce) para ativar ou criar a sua conta.`
          }
        />
        <button type="button" onClick={() => db.signOut()} className="btn btn-paper btn-sm">
          <LogOut className="w-4 h-4" />
          Sair
        </button>
      </div>
    );
  }
  if (professor === undefined) return <Loading />;
  return (
    <ProfessorProvider value={professor}>
      <TeacherWorkspace {...props} professor={professor} />
    </ProfessorProvider>
  );
};

const TeacherWorkspace: React.FC<TeacherAreaProps & { professor: Professor }> = ({
  audioEnabled,
  highlightKeywords,
  professor,
}) => {
  const [section, setSection] = useState<Section>('alunos');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [createdStudentCreds, setCreatedStudentCreds] = useState<{
    studentId: string;
    credentials: StudentCredentials;
  } | null>(null);
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [data, setData] = useState<TeacherData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = professor.role === 'admin';
  const readOnly = professor.role === 'auditor';

  const reload = useCallback(async () => {
    try {
      const [students, results, activities, interventionFields, professors, authMeta] =
        await Promise.all([
          db.listStudents(),
          db.listResults(),
          db.listActivities({ includeHidden: true }),
          db.listInterventionFields({ includeInactive: true }),
          isAdmin ? db.listProfessors() : Promise.resolve([]),
          isAdmin
            ? db.isSystemInitialized()
            : Promise.resolve<{ initialized: boolean; adminUid?: string }>({
                initialized: true,
              }),
        ]);
      const plans = await db.listPlans(students.map((s) => s.id));
      setData({
        students,
        plans,
        results,
        activities,
        interventionFields,
        professors,
        primaryAdminUid: authMeta.adminUid,
      });
      setError(null);
    } catch (e) {
      setError(`Não foi possível carregar os dados: ${errorMessage(e)}`);
    }
  }, [isAdmin]);

  useEffect(() => {
    reload();
  }, [reload]);

  const selectedStudent = data?.students.find((s) => s.id === selectedStudentId);

  const tabs: { id: Section; label: string }[] = [
    { id: 'alunos', label: 'Alunos' },
    { id: 'exercicios', label: 'Exercícios' },
    ...(isAdmin ? [{ id: 'admin' as const, label: 'Administração' }] : []),
  ];

  const sectionTitle =
    section === 'alunos'
      ? 'Alunos'
      : section === 'exercicios'
        ? 'Exercícios'
        : 'Administração';

  const roleTag =
    professor.role === 'admin'
      ? 'Administradora'
      : professor.role === 'teacher'
        ? 'Professor(a)'
        : 'só consulta';

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="label-print">
            Área da Professora · {professor.displayName} ({professor.username}) · {roleTag}
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-ink mt-1">
            {sectionTitle}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPasswordForm((v) => !v)}
            className="btn btn-paper btn-sm"
          >
            <KeyRound className="w-4 h-4" />
            Alterar palavra-passe
          </button>
          <button type="button" onClick={() => db.signOut()} className="btn btn-paper btn-sm">
            <LogOut className="w-4 h-4" />
            Sair
          </button>
        </div>
      </div>

      {showPasswordForm && (
        <ChangePasswordCard onClose={() => setShowPasswordForm(false)} />
      )}

      <Tabs
        label="Secções da área da professora"
        tabs={tabs}
        active={section}
        onChange={(s) => {
          setSection(s);
          setSelectedStudentId(null);
          setCreatedStudentCreds(null);
        }}
      />

      {readOnly && (
        <p className="no-print border-l-4 border-pencil bg-pencil/15 px-4 py-2.5 text-sm">
          <strong>Modo de consulta.</strong> Esta conta pode ver todos os
          registos, mas não pode criar, alterar nem apagar nada.
        </p>
      )}

      <ErrorText error={error} />
      {!data ? (
        !error && <Loading />
      ) : section === 'alunos' ? (
        selectedStudent ? (
          <StudentDetail
            key={selectedStudent.id}
            student={selectedStudent}
            data={data}
            createdCredentials={
              createdStudentCreds?.studentId === selectedStudent.id
                ? createdStudentCreds.credentials
                : undefined
            }
            onDismissCredentials={() => setCreatedStudentCreds(null)}
            onBack={() => {
              setSelectedStudentId(null);
              setCreatedStudentCreds(null);
            }}
            onChanged={reload}
            onDeleted={() => {
              setSelectedStudentId(null);
              setCreatedStudentCreds(null);
              reload();
            }}
            onOpenAdmin={
              isAdmin
                ? () => {
                    setSelectedStudentId(null);
                    setCreatedStudentCreds(null);
                    setSection('admin');
                  }
                : undefined
            }
          />
        ) : (
          <StudentList
            data={data}
            onOpen={(id) => {
              setCreatedStudentCreds(null);
              setSelectedStudentId(id);
            }}
            onCreated={async (id, credentials) => {
              await reload();
              setCreatedStudentCreds({ studentId: id, credentials });
              setSelectedStudentId(id);
            }}
          />
        )
      ) : section === 'exercicios' ? (
        <ExerciseList
          activities={data.activities}
          plans={data.plans}
          students={data.students}
          onChanged={reload}
          audioEnabled={audioEnabled}
          highlightKeywords={highlightKeywords}
        />
      ) : (
        <AdminTab
          professors={data.professors}
          primaryAdminUid={data.primaryAdminUid}
          currentUserId={professor.id}
          interventionFields={data.interventionFields}
          onChanged={reload}
        />
      )}
    </div>
  );
};

const ChangePasswordCard: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('A nova palavra-passe deve ter pelo menos 8 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('As novas palavras-passe não coincidem.');
      return;
    }
    setBusy(true);
    try {
      await db.changeOwnPassword(currentPassword, newPassword);
      setSaved(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      const msg = errorMessage(err);
      if (
        msg.includes('auth/wrong-password') ||
        msg.includes('auth/invalid-credential')
      ) {
        setError('A palavra-passe atual está incorreta.');
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Alterar a minha palavra-passe"
      actions={
        <button type="button" className="btn btn-paper btn-sm" onClick={onClose}>
          Fechar
        </button>
      }
    >
      {saved ? (
        <p className="text-sm font-semibold text-pen">
          Palavra-passe atualizada com sucesso.
        </p>
      ) : (
        <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="Palavra-passe atual">
            <input
              className="field"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </Field>
          <Field label="Nova palavra-passe" hint="Mínimo 8 caracteres.">
            <input
              className="field"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </Field>
          <Field label="Confirmar nova palavra-passe">
            <input
              className="field"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </Field>
          <div className="sm:col-span-3 space-y-2">
            <ErrorText error={error} />
            <button type="submit" className="btn btn-pen btn-sm" disabled={busy}>
              {busy ? 'A guardar…' : 'Guardar nova palavra-passe'}
            </button>
          </div>
        </form>
      )}
    </Card>
  );
};
