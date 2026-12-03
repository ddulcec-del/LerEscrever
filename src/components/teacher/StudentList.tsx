import React, { useState } from 'react';
import { ArrowRight, UserPlus } from 'lucide-react';
import { INTERVENTION_PROFILES } from '../../data/curriculumData';
import * as db from '../../lib/db';
import type {
  InterventionFieldDefinition,
  InterventionProfile,
  Professor,
  SchoolYear,
  StudentCredentials,
} from '../../types/pedagogical';
import { computePoints, formatDate, todayLocal } from '../../utils/progress';
import { CustomInterventionFields } from './CustomInterventionFields';
import type { TeacherData } from './TeacherArea';
import { useCanEdit, useIsAdmin } from './access';
import { Card, ErrorText, Field, errorMessage } from './ui';

export const SCHOOL_YEARS: SchoolYear[] = ['1.º ano', '2.º ano', '3.º ano', '4.º ano'];

interface StudentListProps {
  data: TeacherData;
  onOpen: (id: string) => void;
  onCreated: (id: string, credentials: StudentCredentials) => void;
}

function formatCreateStudentError(err: unknown): string {
  const msg = errorMessage(err);
  if (msg.includes('auth/email-already-in-use')) {
    return 'Esse nome de utilizador (nickname) já está a ser utilizado por outro aluno.';
  }
  if (msg.includes('auth/operation-not-allowed')) {
    return 'O fornecedor E-mail/palavra-passe precisa de estar ativo no Firebase Authentication para criar contas de alunos.';
  }
  return msg;
}

export const StudentList: React.FC<StudentListProps> = ({
  data,
  onOpen,
  onCreated,
}) => {
  const canEdit = useCanEdit();
  const isAdmin = useIsAdmin();
  const [showForm, setShowForm] = useState(canEdit && data.students.length === 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-soft">
          {data.students.length === 0
            ? isAdmin
              ? 'Ainda não há alunos. Crie o primeiro perfil.'
              : canEdit
                ? 'Ainda não tem alunos associados. Crie um aluno ou peça à administradora para associar alunos à sua conta.'
                : 'Ainda não há alunos.'
            : `${data.students.length} aluno(s). Abra um aluno para ver a ficha, o plano, os sumários e o progresso.`}
        </p>
        {canEdit && !showForm && (
          <button type="button" className="btn btn-pen btn-sm" onClick={() => setShowForm(true)}>
            <UserPlus className="w-4 h-4" />
            Novo aluno
          </button>
        )}
      </div>

      {showForm && (
        <NewStudentForm
          interventionFields={data.interventionFields}
          professors={data.professors}
          isAdmin={isAdmin}
          onCancel={data.students.length > 0 ? () => setShowForm(false) : undefined}
          onCreated={(id, credentials) => {
            setShowForm(false);
            onCreated(id, credentials);
          }}
        />
      )}

      <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {data.students.map((s) => {
          const results = data.results.filter((r) => r.studentId === s.id);
          const plan = data.plans.find((p) => p.studentId === s.id);
          const last = results[0];
          const assignedNames = isAdmin
            ? (s.assignedTeacherIds ?? [])
                .map((pid) => data.professors.find((p) => p.id === pid)?.displayName)
                .filter((n): n is string => Boolean(n))
            : [];
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onOpen(s.id)}
                aria-label={`Abrir ${s.name}`}
                className="group sketch sketch-shade w-full text-left p-5 space-y-3 transition-transform duration-150 hover:-translate-y-1 hover:[--sketch-fill:color-mix(in_srgb,var(--color-pencil)_22%,var(--color-sheet))] focus-visible:-translate-y-1"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <span className="hand text-4xl font-bold text-pen leading-none block">
                      {s.name}
                    </span>
                    {s.username && (
                      <span className="text-xs font-semibold text-ink-soft">
                        @{s.username}
                      </span>
                    )}
                  </div>
                  <span className="text-sm font-semibold text-ink-soft whitespace-nowrap">
                    {s.turma ? `${s.schoolYear} · ${s.turma}` : s.schoolYear}
                  </span>
                </div>
                <div className="label-print">
                  {INTERVENTION_PROFILES[s.profile].shortTitle} · Nível{' '}
                  {plan?.difficultyLevel ?? 1}
                </div>
                {isAdmin && (
                  <p className="text-xs text-ink-soft">
                    {assignedNames.length > 0
                      ? `Professores: ${assignedNames.join(', ')}`
                      : 'Sem professor associado'}
                  </p>
                )}
                <dl className="grid grid-cols-3 gap-2 text-sm">
                  <div>
                    <dt className="text-ink-soft">Atividades</dt>
                    <dd className="text-xl font-bold tabular-nums">{results.length}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-soft">Pontos</dt>
                    <dd className="text-xl font-bold tabular-nums">
                      {computePoints(results)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-soft">No plano</dt>
                    <dd className="text-xl font-bold tabular-nums">
                      {plan?.activityIds.length ?? 0}
                    </dd>
                  </div>
                </dl>
                <p className="text-xs text-ink-soft">
                  {last
                    ? `Última atividade: ${last.activityTitle} (${formatDate(last.date)})`
                    : 'Ainda sem atividades.'}
                </p>
                <span className="flex items-center gap-1 text-sm font-bold text-pen group-hover:underline underline-offset-4">
                  Abrir ficha
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

const NewStudentForm: React.FC<{
  interventionFields: InterventionFieldDefinition[];
  professors: Professor[];
  isAdmin: boolean;
  onCancel?: () => void;
  onCreated: (id: string, credentials: StudentCredentials) => void;
}> = ({ interventionFields, professors, isAdmin, onCancel, onCreated }) => {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [turma, setTurma] = useState('');
  const [age, setAge] = useState(8);
  const [schoolYear, setSchoolYear] = useState<SchoolYear>('2.º ano');
  const [profile, setProfile] = useState<InterventionProfile>('perfil3');
  const [customFields, setCustomFields] = useState<Record<string, string | boolean>>({});
  const [assignedTeacherIds, setAssignedTeacherIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const assignableProfessors = professors.filter(
    (p) => p.active && p.role !== 'auditor'
  );

  const toggleTeacher = (id: string) => {
    setAssignedTeacherIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const created = await db.createStudent({
        name: name.trim(),
        username: username.trim() || undefined,
        turma: turma.trim(),
        age,
        schoolYear,
        profile,
        customInterventionFields: customFields,
        assignedTeacherIds: isAdmin ? assignedTeacherIds : undefined,
        startDate: todayLocal(),
        observations: '',
      });
      onCreated(created.student.id, created.credentials);
    } catch (err) {
      setError(formatCreateStudentError(err));
      setBusy(false);
    }
  };

  return (
    <Card
      title="Novo aluno"
      subtitle="Ao criar o aluno, é gerado automaticamente um nome de utilizador (nickname) e uma palavra-passe para o aluno entrar na plataforma."
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
          <Field label="Nome">
            <input
              className="field"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field
            label="Nickname (opcional)"
            hint="Se deixar vazio, é gerado automaticamente a partir do nome."
          >
            <input
              className="field"
              placeholder="Automático (ex.: maria.silva)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </Field>
          <Field label="Turma">
            <input
              className="field"
              placeholder="Ex.: 2.º A"
              value={turma}
              onChange={(e) => setTurma(e.target.value)}
            />
          </Field>
          <Field label="Idade">
            <input
              className="field"
              type="number"
              min={4}
              max={18}
              value={age}
              onChange={(e) => setAge(Number(e.target.value))}
            />
          </Field>
          <Field label="Ano">
            <select
              className="field"
              value={schoolYear}
              onChange={(e) => setSchoolYear(e.target.value as SchoolYear)}
            >
              {SCHOOL_YEARS.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          </Field>
          <Field label="Perfil de intervenção">
            <select
              className="field"
              value={profile}
              onChange={(e) => setProfile(e.target.value as InterventionProfile)}
            >
              {Object.entries(INTERVENTION_PROFILES).map(([id, p]) => (
                <option key={id} value={id}>
                  {p.shortTitle}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <CustomInterventionFields
          fields={interventionFields}
          values={customFields}
          onChange={setCustomFields}
        />

        {isAdmin ? (
          <div className="space-y-2 border border-edge rounded-[2px] bg-paper/60 p-4">
            <span className="label-print block">Associar a professor(es)</span>
            <p className="text-xs text-ink-soft">
              Escolha um ou mais professores que poderão ver e acompanhar este aluno.
            </p>
            {assignableProfessors.length === 0 ? (
              <p className="text-xs text-ink-soft">
                Ainda não existem outros professores ativos. Pode associar mais tarde na ficha do aluno.
              </p>
            ) : (
              <div className="flex flex-wrap gap-3 pt-1">
                {assignableProfessors.map((p) => {
                  const checked = assignedTeacherIds.includes(p.id);
                  return (
                    <label
                      key={p.id}
                      className="inline-flex items-center gap-2 text-sm border border-edge rounded-[2px] bg-sheet px-3 py-1.5 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        className="w-4 h-4 accent-[#2b37b3]"
                        checked={checked}
                        onChange={() => toggleTeacher(p.id)}
                      />
                      <span>
                        {p.displayName}{' '}
                        <span className="text-xs text-ink-soft">(@{p.username})</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-ink-soft">
            Este aluno ficará automaticamente associado à sua conta de professor(a).
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-pen btn-sm" disabled={busy}>
            {busy ? 'A criar…' : 'Criar aluno'}
          </button>
          {onCancel && (
            <button type="button" className="btn btn-paper btn-sm" onClick={onCancel}>
              Cancelar
            </button>
          )}
          <ErrorText error={error} />
        </div>
      </form>
    </Card>
  );
};
