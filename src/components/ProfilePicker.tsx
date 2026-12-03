import React, { useState } from 'react';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import * as db from '../lib/db';
import { StudentProfile } from '../types/pedagogical';
import { Doodle } from './Sketch';

interface ProfilePickerProps {
  onLoggedIn: (student: StudentProfile) => void;
  loading?: boolean;
  title?: string;
  subtitle?: string;
}

function formatStudentLoginError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/operation-not-allowed')) {
    return 'O início de sessão com nome de utilizador e palavra-passe ainda não está ativo no Firebase. Pede ajuda à professora.';
  }
  if (
    msg.includes('auth/invalid-credential') ||
    msg.includes('auth/wrong-password') ||
    msg.includes('auth/user-not-found')
  ) {
    return 'Nome de utilizador ou palavra-passe incorretos. Verifica as letras e tenta outra vez.';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Muitas tentativas seguidas. Espera um bocadinho e tenta outra vez.';
  }
  return msg;
}

/** Student login form using the auto-generated nickname and password. */
export const ProfilePicker: React.FC<ProfilePickerProps> = ({
  onLoggedIn,
  loading = false,
  title = 'Entrar na plataforma',
  subtitle = 'Escreve o teu nome de utilizador (nickname) e a palavra-passe que a professora te deu.',
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setError(null);
    setBusy(true);
    try {
      const session = await db.signInStudentWithUsernamePassword(
        username,
        password
      );
      const student = await db.getStudent(session.user.id);
      if (!student) {
        await db.signOut();
        setError(
          'Esta conta de aluno não está ativa. Pede ajuda à tua professora.'
        );
        return;
      }
      onLoggedIn(student);
    } catch (err) {
      setError(formatStudentLoginError(err));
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
              <span className="label-print block">
                Nome de utilizador (nickname)
              </span>
              <input
                type="text"
                required
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="ex.: maria.silva"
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
                  placeholder="ex.: gato1234"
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
            <p
              role="alert"
              className="text-sm font-semibold text-mark bg-eraser/20 border-2 border-dashed border-ink/50 rounded-[3px] px-3 py-2"
            >
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy} className="btn btn-pen">
              <LogIn className="w-4 h-4" />
              {busy ? 'A entrar…' : 'Entrar'}
            </button>
            <span className="text-xs text-ink-soft">
              Ainda não tens conta? Pede à tua professora para criar o teu
              perfil.
            </span>
          </div>
        </form>
      )}
    </div>
  );
};
