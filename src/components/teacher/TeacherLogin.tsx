import React, { useState } from 'react';
import { LogIn } from 'lucide-react';
import * as db from '../../lib/db';
import { ErrorText } from './ui';

export const TeacherLogin: React.FC = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loginWithGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      await db.signInWithGoogle();
      // TeacherArea switches screens through onAuthChange.
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes('popup-closed-by-user')) {
        setError('A janela de autenticação foi fechada antes de concluir.');
      } else {
        setError('Não foi possível entrar com a conta Google. Tente novamente.');
      }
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

      <div className="sketch p-6 space-y-4">
        <p className="text-sm text-ink-soft leading-relaxed">
          Entre com a sua conta Google autorizada para aceder aos perfis dos
          alunos, planos individuais, sumários e gestão de exercícios.
        </p>
        <p className="text-xs text-ink-soft">
          Se é professor(a) e ainda não tem acesso, peça à administradora
          (Dulce) para adicionar o seu email Google na secção Administração.
        </p>
        <ErrorText error={error} />
        <button
          type="button"
          onClick={loginWithGoogle}
          className="btn btn-pen"
          disabled={busy}
        >
          <LogIn className="w-4 h-4" />
          {busy ? 'A autenticar…' : 'Entrar com Google'}
        </button>
      </div>
    </div>
  );
};
