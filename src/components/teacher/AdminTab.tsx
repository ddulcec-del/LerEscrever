import React, { useState } from 'react';
import { Eye, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react';
import * as db from '../../lib/db';
import type {
  InterventionFieldDefinition,
  InterventionFieldType,
  Professor,
  ProfessorRole,
} from '../../types/pedagogical';
import { Card, ErrorText, Field, IconButton, errorMessage } from './ui';

interface AdminTabProps {
  professors: Professor[];
  primaryAdminUid?: string;
  currentUserId: string;
  interventionFields: InterventionFieldDefinition[];
  onChanged: () => Promise<void> | void;
}

const ROLE_LABELS: Record<ProfessorRole, string> = {
  admin: 'Administradora',
  teacher: 'Professor(a)',
  auditor: 'Só consulta',
};

const FIELD_TYPE_LABELS: Record<InterventionFieldType, string> = {
  text: 'Texto curto',
  textarea: 'Texto longo',
  select: 'Lista de opções',
  checkbox: 'Caixa de seleção (Sim/Não)',
};

function formatProfessorError(err: unknown): string {
  const msg = errorMessage(err);
  if (msg.includes('auth/email-already-in-use')) {
    return 'Esse nome de utilizador já existe. Escolha outro nome de utilizador.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'A palavra-passe inicial deve ter pelo menos 8 caracteres.';
  }
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Ative o fornecedor "E-mail/palavra-passe" na Consola do Firebase (Authentication → Sign-in method).';
  }
  return msg;
}

export const AdminTab: React.FC<AdminTabProps> = ({
  professors,
  primaryAdminUid,
  currentUserId,
  interventionFields,
  onChanged,
}) => {
  return (
    <div className="space-y-8">
      <ProfessorsManager
        professors={professors}
        primaryAdminUid={primaryAdminUid}
        currentUserId={currentUserId}
        onChanged={onChanged}
      />
      <InterventionFieldsManager
        fields={interventionFields}
        onChanged={onChanged}
      />
    </div>
  );
};

// ------------------------------------------------------------ Professors

const ProfessorsManager: React.FC<{
  professors: Professor[];
  primaryAdminUid?: string;
  currentUserId: string;
  onChanged: () => Promise<void> | void;
}> = ({ professors, primaryAdminUid, currentUserId, onChanged }) => {
  const [editing, setEditing] = useState<Professor | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<ProfessorRole>('teacher');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);

  const resetForm = () => {
    setEditing(null);
    setShowAdd(false);
    setUsername('');
    setDisplayName('');
    setRole('teacher');
    setPassword('');
    setActive(true);
    setError(null);
  };

  const startEdit = (p: Professor) => {
    setEditing(p);
    setShowAdd(true);
    setUsername(p.username);
    setDisplayName(p.displayName);
    setRole(p.role);
    setPassword('');
    setActive(p.active);
    setError(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    setBusy(true);
    setError(null);
    setCreatedNotice(null);
    try {
      if (editing) {
        await db.updateProfessor({
          id: editing.id,
          displayName: displayName.trim(),
          role,
          active,
        });
        resetForm();
      } else {
        const created = await db.createProfessorAccount({
          username,
          displayName: displayName.trim(),
          role,
          password,
        });
        resetForm();
        setCreatedNotice(
          `Conta criada para ${created.displayName}: nome de utilizador "${created.username}".`
        );
      }
      await onChanged();
    } catch (err) {
      setError(formatProfessorError(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (p: Professor) => {
    if (p.id === primaryAdminUid || p.id === currentUserId) return;
    if (!window.confirm(`Remover o acesso de ${p.displayName} (${p.username})?`)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await db.deleteProfessor(p.id);
      await onChanged();
    } catch (err) {
      setError(formatProfessorError(err));
    } finally {
      setBusy(false);
    }
  };

  const isLockedAdmin = (p: Professor) =>
    p.id === primaryAdminUid || p.id === currentUserId;

  return (
    <Card
      title="Professores e permissões"
      subtitle="Crie ou altere contas de acesso por nome de utilizador e palavra-passe. Os professores podem criar, editar e apagar exercícios e inserir alunos, mas não podem apagar alunos."
      actions={
        !showAdd && (
          <button
            type="button"
            className="btn btn-pen btn-sm"
            onClick={() => {
              resetForm();
              setShowAdd(true);
            }}
          >
            <Plus className="w-4 h-4" />
            Inserir professor
          </button>
        )
      }
    >
      {showAdd && (
        <form
          onSubmit={submit}
          className="border-[1.6px] border-ink rounded-[2px] bg-paper p-4 space-y-4"
        >
          <div className="font-bold text-ink">
            {editing ? `Alterar ${editing.displayName}` : 'Novo professor'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field
              label="Nome de utilizador"
              hint={
                editing
                  ? 'O nome de utilizador não pode ser alterado.'
                  : 'Ex.: ana.silva ou ana silva'
              }
            >
              <input
                className="field"
                required
                disabled={Boolean(editing)}
                placeholder="ex.: ana.silva"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </Field>
            <Field label="Nome">
              <input
                className="field"
                required
                placeholder="Ex.: Prof.ª Ana Silva"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </Field>
            <Field label="Função">
              <select
                className="field"
                value={role}
                disabled={Boolean(editing && isLockedAdmin(editing))}
                onChange={(e) => setRole(e.target.value as ProfessorRole)}
              >
                <option value="teacher">Professor(a) (exercícios + inserir alunos)</option>
                <option value="admin">Administradora (acesso total)</option>
                <option value="auditor">Só consulta (leitura)</option>
              </select>
            </Field>
            {!editing && (
              <Field label="Palavra-passe inicial" hint="Mínimo 8 caracteres.">
                <div className="relative flex items-center">
                  <input
                    className="field pr-10"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword ? 'Esconder palavra-passe' : 'Mostrar palavra-passe'
                    }
                    className="absolute right-2.5 p-1 text-ink-soft hover:text-ink"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </Field>
            )}
          </div>
          {editing && !isLockedAdmin(editing) && (
            <label className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="w-4 h-4 accent-[#2b37b3]"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
              />
              Conta ativa
            </label>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="btn btn-pen btn-sm" disabled={busy}>
              {busy ? 'A guardar…' : editing ? 'Guardar alterações' : 'Adicionar professor'}
            </button>
            <button type="button" className="btn btn-paper btn-sm" onClick={resetForm}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      <ErrorText error={error} />

      {createdNotice && (
        <p className="border-l-4 border-good bg-good/10 px-4 py-2.5 text-sm font-semibold text-ink">
          {createdNotice}
        </p>
      )}

      {professors.length === 0 ? (
        <p className="text-sm text-ink-soft">Ainda não há professores registados.</p>
      ) : (
        <ul className="space-y-2">
          {professors.map((p) => {
            const locked = isLockedAdmin(p);
            return (
              <li
                key={p.id}
                className={`flex flex-wrap items-center justify-between gap-3 border border-edge rounded-[2px] px-4 py-3 ${
                  p.active ? 'bg-paper' : 'bg-paper/60 opacity-70'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="font-bold text-ink">
                    {p.displayName}{' '}
                    <span className="ml-1.5 text-xs font-bold uppercase tracking-wider text-pen">
                      {ROLE_LABELS[p.role]}
                    </span>
                    {!p.active && (
                      <span className="ml-1.5 text-xs font-bold uppercase tracking-wider text-mark">
                        inativo
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-ink-soft">
                    Utilizador: <code>{p.username}</code>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-paper btn-sm"
                    onClick={() => startEdit(p)}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Alterar
                  </button>
                  {!locked && (
                    <button
                      type="button"
                      className="btn btn-paper btn-sm"
                      disabled={busy}
                      onClick={() => remove(p)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Apagar
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
};

// ----------------------------------------- Intervention Profile Fields

const InterventionFieldsManager: React.FC<{
  fields: InterventionFieldDefinition[];
  onChanged: () => Promise<void> | void;
}> = ({ fields, onChanged }) => {
  const [editing, setEditing] = useState<InterventionFieldDefinition | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [label, setLabel] = useState('');
  const [fieldType, setFieldType] = useState<InterventionFieldType>('text');
  const [optionsText, setOptionsText] = useState('');
  const [placeholder, setPlaceholder] = useState('');
  const [required, setRequired] = useState(false);
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setEditing(null);
    setShowAdd(false);
    setLabel('');
    setFieldType('text');
    setOptionsText('');
    setPlaceholder('');
    setRequired(false);
    setActive(true);
    setError(null);
  };

  const startEdit = (f: InterventionFieldDefinition) => {
    setEditing(f);
    setShowAdd(true);
    setLabel(f.label);
    setFieldType(f.fieldType);
    setOptionsText(f.options.join(', '));
    setPlaceholder(f.placeholder);
    setRequired(f.required);
    setActive(f.active);
    setError(null);
  };

  const nextOrder =
    fields.reduce((max, f) => Math.max(max, f.sortOrder), 0) + 10;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const options =
        fieldType === 'select'
          ? optionsText
              .split(/[,\n]/)
              .map((o) => o.trim())
              .filter(Boolean)
          : [];
      await db.saveInterventionField({
        id: editing?.id,
        label: label.trim(),
        fieldType,
        options,
        placeholder: placeholder.trim(),
        required,
        sortOrder: editing ? editing.sortOrder : nextOrder,
        active,
      });
      resetForm();
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const moveField = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= fields.length) return;
    const current = fields[index];
    const swap = fields[target];
    setBusy(true);
    setError(null);
    try {
      await Promise.all([
        db.saveInterventionField({ ...current, sortOrder: swap.sortOrder }),
        db.saveInterventionField({ ...swap, sortOrder: current.sortOrder }),
      ]);
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (f: InterventionFieldDefinition) => {
    if (
      !window.confirm(
        `Apagar o campo "${f.label}" do perfil de intervenção?`
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await db.deleteInterventionField(f.id);
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Campos do perfil de intervenção"
      subtitle="Crie campos personalizados que passam a aparecer no Perfil de Intervenção ao inserir ou editar qualquer aluno (ex.: Terapia da Fala, Apoio Educativo, Medicação, Encarregado de Educação)."
      actions={
        !showAdd && (
          <button
            type="button"
            className="btn btn-pen btn-sm"
            onClick={() => {
              resetForm();
              setShowAdd(true);
            }}
          >
            <Plus className="w-4 h-4" />
            Criar campo
          </button>
        )
      }
    >
      {showAdd && (
        <form
          onSubmit={submit}
          className="border-[1.6px] border-ink rounded-[2px] bg-paper p-4 space-y-4"
        >
          <div className="font-bold text-ink">
            {editing ? `Editar campo “${editing.label}”` : 'Novo campo no perfil de intervenção'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Nome do campo">
              <input
                className="field"
                required
                placeholder="Ex.: Medidas de suporte / Terapia da fala"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </Field>
            <Field label="Tipo de campo">
              <select
                className="field"
                value={fieldType}
                onChange={(e) => setFieldType(e.target.value as InterventionFieldType)}
              >
                {Object.entries(FIELD_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {fieldType === 'select' && (
            <Field
              label="Opções da lista"
              hint="Separe as opções por vírgula ou por linha."
            >
              <textarea
                className="field"
                rows={2}
                required
                placeholder="Ex.: Semanal, Quinzenal, Mensal"
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
              />
            </Field>
          )}

          {fieldType !== 'checkbox' && (
            <Field label="Texto de exemplo / ajuda (opcional)">
              <input
                className="field"
                placeholder="Ex.: Indique a frequência ou observação..."
                value={placeholder}
                onChange={(e) => setPlaceholder(e.target.value)}
              />
            </Field>
          )}

          <div className="flex flex-wrap gap-6">
            <label className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="w-4 h-4 accent-[#2b37b3]"
                checked={required}
                onChange={(e) => setRequired(e.target.checked)}
              />
              Campo obrigatório
            </label>
            {editing && (
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-[#2b37b3]"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                />
                Visível nas fichas dos alunos
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="btn btn-pen btn-sm" disabled={busy}>
              {busy ? 'A guardar…' : editing ? 'Guardar campo' : 'Criar campo'}
            </button>
            <button type="button" className="btn btn-paper btn-sm" onClick={resetForm}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      <ErrorText error={error} />

      {fields.length === 0 ? (
        <p className="text-sm text-ink-soft">
          Ainda não criou campos personalizados. Clique em “Criar campo” para adicionar novos campos ao perfil de intervenção.
        </p>
      ) : (
        <ul className="space-y-2">
          {fields.map((f, idx) => (
            <li
              key={f.id}
              className={`flex flex-wrap items-center justify-between gap-3 border border-edge rounded-[2px] px-4 py-3 ${
                f.active ? 'bg-paper' : 'bg-paper/60 opacity-70'
              }`}
            >
              <div className="space-y-0.5">
                <div className="font-bold text-ink">
                  {f.label}{' '}
                  <span className="ml-1.5 text-xs font-semibold text-pen">
                    {FIELD_TYPE_LABELS[f.fieldType]}
                  </span>
                  {f.required && (
                    <span className="ml-1.5 text-xs font-bold text-mark">
                      obrigatório
                    </span>
                  )}
                  {!f.active && (
                    <span className="ml-1.5 text-xs font-bold uppercase tracking-wider text-mark">
                      oculto
                    </span>
                  )}
                </div>
                {f.fieldType === 'select' && f.options.length > 0 && (
                  <div className="text-xs text-ink-soft">
                    Opções: {f.options.join(' · ')}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <IconButton
                  label="Subir"
                  disabled={busy || idx === 0}
                  onClick={() => moveField(idx, -1)}
                >
                  ↑
                </IconButton>
                <IconButton
                  label="Descer"
                  disabled={busy || idx === fields.length - 1}
                  onClick={() => moveField(idx, 1)}
                >
                  ↓
                </IconButton>
                <button
                  type="button"
                  className="btn btn-paper btn-sm"
                  onClick={() => startEdit(f)}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Editar
                </button>
                <button
                  type="button"
                  className="btn btn-paper btn-sm"
                  disabled={busy}
                  onClick={() => remove(f)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Apagar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};
