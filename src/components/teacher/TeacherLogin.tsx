import React, { useEffect, useState } from 'react';
import { KeyRound, LogIn, ShieldCheck } from 'lucide-react';
import * as db from '../../lib/db';
import { ErrorText, Field, Loading } from './ui';

function formatAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/operation-not-allowed')) {
    const consoleUrl = db.projectId
      ? `https://console.firebase.google.com/project/${db.projectId}/authentication/providers`
      : 'https://console.firebase.google.com/';
    return (
      `O início de sessão com nome de utilizador e palavra-passe ainda não está ativo no Firebase. ` +
      `Ative o fornecedor "E-mail/palavra-passe" na Consola do Firebase (${consoleUrl}).`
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
  if (msg.includes('auth/email-already-in-use')) {
    return 'Esse nome de utilizador já está registado.';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Demasiadas tentativas seguidas. Aguarde alguns minutos e tente novamente.';
  }
  return msg;
}

export const TeacherLogin: React.FC<{ studentNotice?: string }> = ({
  studentNotice,
}) => {
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [initError, setInitError] = useState<string | null>(null);

  const [username, setUsername] = useState('dulce');
  const [displayName, setDisplayName] = useState('Dulce');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    db.isSystemInitialized()
      .then((res) => {
        if (cancelled) return;
        setInitialized(res.initialized);
        if (res.initialized) {
          setUsername('');
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setInitError(formatAuthError(e));
          setInitialized(true);
          setUsername('');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('A palavra-passe deve ter pelo menos 8 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setError('As palavras-passe não coincidem.');
      return;
    }
    setBusy(true);
    try {
      await db.bootstrapAdmin({
        username,
        displayName,
        password,
      });
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await db.signInWithUsernamePassword(username, password);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  if (initialized === null) {
    return <Loading />;
  }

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

      {db.isDemoMode && (
        <p className="border-l-4 border-pencil bg-pencil/20 px-4 py-2.5 text-sm text-ink">
          <strong>Modo local:</strong> este build não tem configuração Firebase.
          Os utilizadores e dados ficam guardados apenas neste navegador.
        </p>
      )}

      <ErrorText error={initError} />

      {!initialized ? (
        <form onSubmit={handleBootstrap} className="sketch p-6 space-y-4">
          <div className="flex items-center gap-2 font-bold text-ink">
            <ShieldCheck className="w-5 h-5 text-pen" />
            Configuração inicial — Administradora
          </div>
          <p className="text-sm text-ink-soft leading-relaxed">
            Ainda não existe nenhuma conta configurada. Defina o nome de
            utilizador e a palavra-passe da administradora (Dulce) para proteger
            a Área da Professora.
          </p>

          <Field
            label="Nome de utilizador"
            hint="Letras minúsculas, números, ponto (.), hífen (-) ou sublinhado (_)."
          >
            <input
              className="field"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="dulce"
            />
          </Field>

          <Field label="Nome a apresentar">
            <input
              className="field"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Dulce"
            />
          </Field>

          <Field label="Palavra-passe" hint="Mínimo 8 caracteres.">
            <input
              className="field"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>

          <Field label="Confirmar palavra-passe">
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

          <ErrorText error={error} />

          <button type="submit" className="btn btn-pen" disabled={busy}>
            <KeyRound className="w-4 h-4" />
            {busy ? 'A criar conta…' : 'Criar conta de administradora'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleLogin} className="sketch p-6 space-y-4">
          <p className="text-sm text-ink-soft leading-relaxed">
            Entre com o seu nome de utilizador e palavra-passe para aceder aos
            perfis dos alunos, planos individuais, sumários e exercícios.
          </p>

          <Field label="Nome de utilizador">
            <input
              className="field"
              required
              autoComplete="username"
              placeholder="ex.: dulce"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </Field>

          <Field label="Palavra-passe">
            <input
              className="field"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>

          <ErrorText error={error} />

          <button type="submit" className="btn btn-pen" disabled={busy}>
            <LogIn className="w-4 h-4" />
            {busy ? 'A entrar…' : 'Entrar'}
          </button>
        </form>
      )}
    </div>
  );
};
