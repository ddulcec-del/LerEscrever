import React, { useState } from 'react';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import * as db from '../lib/db';
import { StudentProfile } from '../types/pedagogical';
import { Doodle } from './Sketch';

interface ProfilePickerProps {
  onLoggedIn: (student: StudentProfile) => void;
  onStaffLoggedIn?: () => void;
  loading?: boolean;
  title?: string;
  subtitle?: string;
  autoFocusUsername?: boolean;
}

function formatLoginError(err: unknown): {
  text: string;
  consoleUrl?: string;
} {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/operation-not-allowed')) {
    const consoleUrl = db.projectId
      ? `https://console.firebase.google.com/project/${db.projectId}/authentication/providers`
      : 'https://console.firebase.google.com/';
    return {
      text: 'Falta ativar o gestor de palavras-passe no Firebase. Na Consola do Firebase esse botão chama-se "E-mail/palavra-passe", mas na plataforma continua a entrar apenas com nome de utilizador e palavra-passe (sem e-mails).',
      consoleUrl,
    };
  }
  if (
    msg.includes('auth/invalid-credential') ||
    msg.includes('auth/wrong-password') ||
    msg.includes('auth/user-not-found')
  ) {
    return {
      text: 'Nome de utilizador ou palavra-passe incorretos. Verifique os dados e tente novamente.',
    };
  }
  if (msg.includes('auth/weak-password')) {
    return {
      text: 'A palavra-passe é demasiado fraca. Use pelo menos 8 caracteres.',
    };
  }
  if (msg.includes('auth/too-many-requests')) {
    return {
      text: 'Demasiadas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
    };
  }
  return { text: msg };
}

/**
 * Unified login form: automatically routes students, professors, and the
 * administrator based on username + password.
 */
export const ProfilePicker: React.FC<ProfilePickerProps> = ({
  onLoggedIn,
  onStaffLoggedIn,
  loading = false,
  title = 'Entrar na plataforma',
  subtitle = 'Introduz o teu nome de utilizador e palavra-passe. A plataforma identifica automaticamente se és aluno(a), professor(a) ou administradora.',
  autoFocusUsername = false,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{
    text: string;
    consoleUrl?: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setError(null);
    setBusy(true);
    try {
      const session = await db.signInUnified(username, password);
      if (session.user.userType === 'staff') {
        onStaffLoggedIn?.();
        return;
      }
      const student = await db.getStudent(session.user.id);
      if (!student) {
        await db.signOut();
        setError({
          text: 'Esta conta de aluno não está ativa. Pede ajuda à tua professora.',
        });
        return;
      }
      onLoggedIn(student);
    } catch (err) {
      setError(formatLoginError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Doodle name="star" className="w-6 h-6 text-pencil" strokeWidth={3} />
        <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
          {title}
        </h2>
      </div>

      {!db.isFirebaseConfigured ? (
        <div className="sketch p-5 sm:p-6">
          <p
            role="alert"
            className="text-sm font-semibold text-mark bg-eraser/20 border-2 border-dashed border-ink/50 rounded-[3px] px-3 py-2"
          >
            A ligação à base de dados na nuvem (Firebase) não está configurada
            nesta publicação.
          </p>
        </div>
      ) : loading ? (
        <p className="hand text-3xl text-ink-soft">A carregar…</p>
      ) : (
        <form onSubmit={handleSubmit} className="sketch p-5 sm:p-6 space-y-4">
          <p className="text-base text-ink-soft">{subtitle}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="label-print block">Nome de utilizador</span>
              <input
                type="text"
                required
                autoFocus={autoFocusUsername}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="ex.: maria.silva ou dulce.lopes"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-xs border-2 border-ink bg-sheet px-3 py-2 text-base font-medium text-ink placeholder:text-ink-soft/60 focus:outline-none focus:border-pen"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="label-print block">Palavra-passe</span>
              <div className="relative flex items-center">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xs border-2 border-ink bg-sheet px-3 py-2 pr-10 text-base font-medium text-ink placeholder:text-ink-soft/60 focus:outline-none focus:border-pen"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={
                    showPassword
                      ? 'Esconder palavra-passe'
                      : 'Mostrar palavra-passe'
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
            </label>
          </div>

          {error && (
            <div
              role="alert"
              className="text-sm font-semibold text-mark bg-eraser/20 border-2 border-dashed border-ink/50 rounded-[3px] px-3 py-2 space-y-1.5"
            >
              <p>{error.text}</p>
              {error.consoleUrl && (
                <p>
                  <a
                    href={error.consoleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-4 text-ink hover:text-pen"
                  >
                    Abrir Consola do Firebase (Authentication → Sign-in method)
                  </a>
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy} className="btn btn-pen">
              <LogIn className="w-4 h-4" />
              {busy ? 'A entrar…' : 'Entrar'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
