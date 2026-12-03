import React, { useState } from 'react';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import * as db from '../../lib/db';
import { ErrorText, Field } from './ui';

function formatAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/operation-not-allowed')) {
    const consoleUrl = db.projectId
      ? `https://console.firebase.google.com/project/${db.projectId}/authentication/providers`
      : 'https://console.firebase.google.com/';
    return (
      `Falta ativar o gestor de palavras-passe no Firebase. Na Consola do Firebase esse botão chama-se "E-mail/palavra-passe", ` +
      `mas na plataforma continua a entrar apenas com nome de utilizador e palavra-passe, sem e-mails (${consoleUrl}).`
    );
  }
  if (
    msg.includes('auth/invalid-credential') ||
    msg.includes('auth/wrong-password') ||
    msg.includes('auth/user-not-found')
  ) {
    return 'Nome de utilizador ou palavra-passe incorretos.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'A palavra-passe é demasiado fraca. Use pelo menos 8 caracteres.';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Demasiadas tentativas seguidas. Aguarde alguns minutos e tente novamente.';
  }
  return msg;
}

export const TeacherLogin: React.FC<{ studentNotice?: string }> = ({
  studentNotice,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await db.signInUnified(username, password);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md space-y-6">
      <div>
        <div className="label-print">Área reservada</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-ink mt-1">
          Área da Professora
        </h1>
      </div>

      {studentNotice && (
        <p className="border-l-4 border-pen bg-pen/10 px-4 py-2.5 text-sm text-ink">
          {studentNotice}
        </p>
      )}

      {!db.isFirebaseConfigured && (
        <p className="border-l-4 border-mark bg-eraser/25 px-4 py-2.5 text-sm text-ink">
          <strong>Configuração Firebase em falta:</strong> esta publicação não
          inclui as credenciais Firebase necessárias para aceder à base de dados
          na nuvem.
        </p>
      )}

      <form onSubmit={handleLogin} className="sketch p-6 space-y-4">
        <p className="text-sm text-ink-soft leading-relaxed">
          Entre com o nome de utilizador e a palavra-passe criados pela
          administradora para aceder aos perfis dos alunos, planos individuais,
          sumários e exercícios.
        </p>

        <Field label="Nome de utilizador">
          <input
            className="field"
            required
            autoFocus
            disabled={!db.isFirebaseConfigured}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="ex.: dulce lopes ou ana.silva"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </Field>

        <Field label="Palavra-passe">
          <div className="relative flex items-center">
            <input
              className="field pr-10"
              type={showPassword ? 'text' : 'password'}
              required
              disabled={!db.isFirebaseConfigured}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              disabled={!db.isFirebaseConfigured}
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

        <ErrorText error={error} />

        <button
          type="submit"
          className="btn btn-pen"
          disabled={busy || !db.isFirebaseConfigured}
        >
          <LogIn className="w-4 h-4" />
          {busy ? 'A entrar…' : 'Entrar'}
        </button>
      </form>
    </div>
  );
};
