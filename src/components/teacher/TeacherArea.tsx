import React, { useCallback, useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';
import * as db from '../../lib/db';
import type { Session } from '../../lib/db';
import type {
  ActivityResult,
  IndividualPlan,
  InterventionFieldDefinition,
  PedagogicalActivity,
  Professor,
  StudentProfile,
} from '../../types/pedagogical';
import { AdminTab } from './AdminTab';
import { ProfessorProvider } from './access';
import { ExerciseList } from './ExerciseList';
import { StudentDetail } from './StudentDetail';
import { StudentList } from './StudentList';
import { TeacherLogin } from './TeacherLogin';
import { ErrorText, Loading, Tabs, errorMessage } from './ui';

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
  return (
    <ProfessorGate
      key={session.user.id}
      {...props}
      userId={session.user.id}
      userEmail={session.user.email}
    />
  );
};

/** Only accounts in the professors collection (or bootstrapped admin Dulce) get in. */
const ProfessorGate: React.FC<
  TeacherAreaProps & { userId: string; userEmail?: string }
> = ({ userId, userEmail, ...props }) => {
  const [professor, setProfessor] = useState<Professor | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    db.getProfessor(userId, userEmail)
      .then(setProfessor)
      .catch((e) => setError(`Não foi possível verificar o acesso: ${errorMessage(e)}`));
  }, [userId, userEmail]);

  if (error || professor === null) {
    return (
      <div className="max-w-md space-y-4">
        <h1 className="text-3xl font-extrabold text-ink">Área da Professora</h1>
        <ErrorText
          error={
            error ??
            `A conta ${userEmail ?? ''} não tem acesso à Área da Professora. Peça à administradora (Dulce) para adicionar este email.`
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
  const [data, setData] = useState<TeacherData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = professor.role === 'admin';
  const readOnly = professor.role === 'auditor';

  const reload = useCallback(async () => {
    try {
      const [students, results, activities, interventionFields, professors] =
        await Promise.all([
          db.listStudents(),
          db.listResults(),
          db.listActivities({ includeHidden: true }),
          db.listInterventionFields({ includeInactive: true }),
          isAdmin ? db.listProfessors() : Promise.resolve([]),
        ]);
      const plans = await db.listPlans(students.map((s) => s.id));
      setData({
        students,
        plans,
        results,
        activities,
        interventionFields,
        professors,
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
            Área da Professora · {professor.displayName} · {roleTag}
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-ink mt-1">
            {sectionTitle}
          </h1>
        </div>
        <button type="button" onClick={() => db.signOut()} className="btn btn-paper btn-sm">
          <LogOut className="w-4 h-4" />
          Sair
        </button>
      </div>

      <Tabs
        label="Secções da área da professora"
        tabs={tabs}
        active={section}
        onChange={(s) => {
          setSection(s);
          setSelectedStudentId(null);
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
            onBack={() => setSelectedStudentId(null)}
            onChanged={reload}
            onDeleted={() => {
              setSelectedStudentId(null);
              reload();
            }}
            onOpenAdmin={
              isAdmin
                ? () => {
                    setSelectedStudentId(null);
                    setSection('admin');
                  }
                : undefined
            }
          />
        ) : (
          <StudentList
            data={data}
            onOpen={setSelectedStudentId}
            onCreated={async (id) => {
              await reload();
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
          interventionFields={data.interventionFields}
          onChanged={reload}
        />
      )}
    </div>
  );
};
