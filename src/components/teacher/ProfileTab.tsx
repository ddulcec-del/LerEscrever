import React, { useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';
import { INTERVENTION_PROFILES } from '../../data/curriculumData';
import * as db from '../../lib/db';
import type {
  InterventionFieldDefinition,
  InterventionProfile,
  Professor,
  SchoolYear,
  StudentCredentials,
  StudentProfile,
} from '../../types/pedagogical';
import { CustomInterventionFields } from './CustomInterventionFields';
import { SCHOOL_YEARS } from './StudentList';
import { AdminOnly, EditOnly, ReadOnlyFields, useCanEdit, useIsAdmin } from './access';
import { Card, ErrorText, Field, errorMessage, useSaver } from './ui';

interface ProfileTabProps {
  student: StudentProfile;
  interventionFields: InterventionFieldDefinition[];
  professors: Professor[];
  resultsCount: number;
  createdCredentials?: StudentCredentials;
  onDismissCredentials?: () => void;
  onSaved: () => Promise<void> | void;
  onDeleted: () => void;
  onOpenAdmin?: () => void;
}

/** Ficha: who the student is, plus resetting progress and deleting (admin only). */
export const ProfileTab: React.FC<ProfileTabProps> = ({
  student,
  interventionFields,
  professors,
  resultsCount,
  createdCredentials,
  onDismissCredentials,
  onSaved,
  onDeleted,
  onOpenAdmin,
}) => {
  const isAdmin = useIsAdmin();
  const canEdit = useCanEdit();
  const [draft, setDraft] = useState<StudentProfile>({
    ...student,
    turma: student.turma ?? '',
    customInterventionFields: student.customInterventionFields ?? {},
    assignedTeacherIds: student.assignedTeacherIds ?? [],
  });
  const saver = useSaver();
  const set = <K extends keyof StudentProfile>(k: K, v: StudentProfile[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  const assignableProfessors = professors.filter(
    (p) => p.active && p.role !== 'auditor'
  );

  const toggleTeacher = (id: string) => {
    const current = draft.assignedTeacherIds ?? [];
    set(
      'assignedTeacherIds',
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
    );
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) return;
    await saver.run(async () => {
      await db.updateStudent({
        ...draft,
        name: draft.name.trim(),
        turma: draft.turma.trim(),
      });
      await onSaved();
    });
  };

  const [copied, setCopied] = useState(false);

  const copyCredentials = async () => {
    if (!createdCredentials) return;
    const text = `Aluno: ${student.name}\nNome de utilizador (nickname): ${createdCredentials.username}\nPalavra-passe: ${createdCredentials.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard blocked in some embedded frames; credentials remain selectable below.
    }
  };

  return (
    <div className="space-y-6">
      {createdCredentials && (
        <Card
          title="Credenciais do aluno criadas automaticamente"
          className="border-pen! bg-pencil/15!"
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-pencil btn-sm"
                onClick={copyCredentials}
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copiado' : 'Copiar credenciais'}
              </button>
              {onDismissCredentials && (
                <button
                  type="button"
                  className="btn btn-paper btn-sm"
                  onClick={onDismissCredentials}
                >
                  Fechar
                </button>
              )}
            </div>
          }
        >
          <div className="space-y-3">
            <p className="text-sm text-ink">
              Partilhe estes dados com <strong>{student.name}</strong> ou com o
              encarregado de educação para entrar na plataforma. Por segurança, a
              palavra-passe inicial não volta a ser apresentada depois de fechar
              este aviso.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="border-2 border-ink rounded-[2px] bg-sheet px-3.5 py-2.5">
                <div className="label-print">Nome de utilizador (nickname)</div>
                <div className="mt-1 flex items-center gap-2 font-mono text-lg font-bold text-ink select-all">
                  {createdCredentials.username}
                </div>
              </div>
              <div className="border-2 border-ink rounded-[2px] bg-sheet px-3.5 py-2.5">
                <div className="label-print">Palavra-passe inicial</div>
                <div className="mt-1 flex items-center gap-2 font-mono text-lg font-bold text-pen select-all">
                  <KeyRound className="w-4 h-4 shrink-0" />
                  {createdCredentials.password}
                </div>
              </div>
            </div>
          </div>
        </Card>
      )}

      <Card
        title="Ficha do aluno"
        subtitle="O aluno entra na plataforma com o seu nome de utilizador (nickname) e palavra-passe."
      >
        <form onSubmit={save} className="space-y-4">
          <ReadOnlyFields>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <Field
                label="Nome de utilizador (nickname)"
                hint="Usado pelo aluno para iniciar sessão."
              >
                <input
                  className="field bg-paper/80 font-mono"
                  readOnly
                  value={student.username || '—'}
                />
              </Field>
              <Field label="Nome">
                <input
                  className="field"
                  required
                  value={draft.name}
                  onChange={(e) => set('name', e.target.value)}
                />
              </Field>
              <Field label="Turma">
                <input
                  className="field"
                  placeholder="Ex.: 2.º A"
                  value={draft.turma}
                  onChange={(e) => set('turma', e.target.value)}
                />
              </Field>
              <Field label="Idade">
                <input
                  className="field"
                  type="number"
                  min={4}
                  max={18}
                  value={draft.age}
                  onChange={(e) => set('age', Number(e.target.value))}
                />
              </Field>
              <Field label="Ano">
                <select
                  className="field"
                  value={draft.schoolYear}
                  onChange={(e) => set('schoolYear', e.target.value as SchoolYear)}
                >
                  {SCHOOL_YEARS.map((y) => (
                    <option key={y}>{y}</option>
                  ))}
                </select>
              </Field>
              <Field label="Início do apoio">
                <input
                  className="field"
                  type="date"
                  value={draft.startDate}
                  onChange={(e) => set('startDate', e.target.value)}
                />
              </Field>
            </div>

            <div className="space-y-3 border border-edge rounded-[2px] bg-paper/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="label-print">Perfil de intervenção</span>
                {isAdmin && onOpenAdmin && (
                  <button
                    type="button"
                    className="text-xs font-bold text-pen underline underline-offset-4"
                    onClick={onOpenAdmin}
                  >
                    Criar ou gerir campos personalizados
                  </button>
                )}
              </div>
              <Field
                label="Tipo de perfil"
                hint={INTERVENTION_PROFILES[draft.profile].description}
              >
                <select
                  className="field"
                  value={draft.profile}
                  onChange={(e) =>
                    set('profile', e.target.value as InterventionProfile)
                  }
                >
                  {Object.entries(INTERVENTION_PROFILES).map(([id, p]) => (
                    <option key={id} value={id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </Field>

              <CustomInterventionFields
                fields={interventionFields}
                values={draft.customInterventionFields ?? {}}
                onChange={(next) => set('customInterventionFields', next)}
              />
            </div>

            <Field
              label="Observações"
              hint="Interesses, estratégias que resultam, informação útil para as sessões."
            >
              <textarea
                className="field"
                rows={4}
                value={draft.observations}
                onChange={(e) => set('observations', e.target.value)}
              />
            </Field>

            {isAdmin && (
              <div className="space-y-2 border border-edge rounded-[2px] bg-paper/60 p-4">
                <span className="label-print block">Professores associados</span>
                <p className="text-xs text-ink-soft">
                  Apenas os professores selecionados (além da administradora) podem ver e acompanhar este aluno.
                </p>
                {assignableProfessors.length === 0 ? (
                  <p className="text-xs text-ink-soft">
                    Ainda não existem outros professores ativos.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-3 pt-1">
                    {assignableProfessors.map((p) => {
                      const checked = (draft.assignedTeacherIds ?? []).includes(p.id);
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
            )}
          </ReadOnlyFields>
          <EditOnly>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className="btn btn-pen btn-sm" disabled={saver.saving}>
                Guardar ficha
              </button>
              {saver.status}
            </div>
          </EditOnly>
        </form>
      </Card>

      <AdminOnly>
        <DangerZone
          student={student}
          resultsCount={resultsCount}
          onReset={onSaved}
          onDeleted={onDeleted}
        />
      </AdminOnly>

      {canEdit && !isAdmin && (
        <p className="text-xs text-ink-soft">
          Nota: apenas a administradora (Dulce) pode apagar perfis de alunos ou
          repor o progresso.
        </p>
      )}
    </div>
  );
};

const DangerZone: React.FC<{
  student: StudentProfile;
  resultsCount: number;
  onReset: () => Promise<void> | void;
  onDeleted: () => void;
}> = ({ student, resultsCount, onReset, onDeleted }) => {
  const [confirmName, setConfirmName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetDone, setResetDone] = useState(false);

  const reset = async () => {
    if (
      !window.confirm(
        `Repor o progresso de ${student.name}?\n\nApaga os ${resultsCount} resultado(s) de atividades, e com eles os pontos e as medalhas. A ficha, o plano, a avaliação, os sumários, o relatório e o glossário ficam.`
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await db.resetProgress(student.id);
      await onReset();
      setResetDone(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await db.deleteStudent(student.id);
      onDeleted();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Card title="Zona de cuidado" className="border-mark!">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-2">
          <h3 className="font-bold text-ink">Repor progresso</h3>
          <p className="text-sm text-ink-soft">
            Apaga os resultados das atividades ({resultsCount}), os pontos e as
            medalhas. Útil no início de um novo período ou ano letivo.
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="btn btn-paper btn-sm"
              disabled={busy || resultsCount === 0}
              onClick={reset}
            >
              Repor progresso
            </button>
            {resetDone && resultsCount === 0 && (
              <span className="text-sm font-semibold text-good">Progresso reposto ✓</span>
            )}
          </div>
        </div>
        <div className="space-y-2">
          <h3 className="font-bold text-ink">Apagar aluno</h3>
          <p className="text-sm text-ink-soft">
            Apaga o perfil e todos os registos: plano, avaliação, sumários,
            relatório, resultados e glossário. Não pode ser desfeito.
          </p>
          <Field label={`Escreva "${student.name}" para confirmar`}>
            <input
              className="field"
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
            />
          </Field>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={busy || confirmName.trim() !== student.name}
            onClick={remove}
          >
            Apagar aluno
          </button>
        </div>
      </div>
      <ErrorText error={error} />
    </Card>
  );
};
