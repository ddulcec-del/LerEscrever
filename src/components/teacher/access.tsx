import React, { createContext, useContext } from 'react';
import type { Professor } from '../../types/pedagogical';

/**
 * Who is using the teacher area.
 * - admin (Dulce): full control including professors, custom intervention fields, and deleting students.
 * - teacher: can create/edit/delete exercises and insert/edit students, but cannot delete students.
 * - auditor: read-only access.
 */
const ProfessorContext = createContext<Professor | null>(null);

export const ProfessorProvider = ProfessorContext.Provider;

export function useProfessor(): Professor | null {
  return useContext(ProfessorContext);
}

export function useIsAdmin(): boolean {
  return useContext(ProfessorContext)?.role === 'admin';
}

export function useCanEdit(): boolean {
  const role = useContext(ProfessorContext)?.role;
  return role === 'admin' || role === 'teacher';
}

/** Shows its children only to the administrator (Dulce). */
export const AdminOnly: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  useIsAdmin() ? <>{children}</> : null;

/** Shows its children only to professors/admins who can edit. */
export const EditOnly: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  useCanEdit() ? <>{children}</> : null;

/** Disables every field and button inside for read-only professors. */
export const ReadOnlyFields: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <fieldset disabled={!useCanEdit()} className="contents">
    {children}
  </fieldset>
);
