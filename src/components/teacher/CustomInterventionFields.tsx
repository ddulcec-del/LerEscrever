import React from 'react';
import type { InterventionFieldDefinition } from '../../types/pedagogical';
import { Field } from './ui';

interface CustomInterventionFieldsProps {
  fields: InterventionFieldDefinition[];
  values: Record<string, string | boolean>;
  onChange: (next: Record<string, string | boolean>) => void;
}

export const CustomInterventionFields: React.FC<CustomInterventionFieldsProps> = ({
  fields,
  values,
  onChange,
}) => {
  const activeFields = fields.filter((f) => f.active);
  if (activeFields.length === 0) return null;

  const setField = (id: string, val: string | boolean) =>
    onChange({ ...values, [id]: val });

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-edge">
      {activeFields.map((f) => {
        const raw = values[f.id];
        if (f.fieldType === 'checkbox') {
          return (
            <div key={f.id} className="sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-[#2b37b3]"
                  checked={Boolean(raw)}
                  onChange={(e) => setField(f.id, e.target.checked)}
                />
                <span>
                  {f.label}
                  {f.required && ' *'}
                </span>
              </label>
            </div>
          );
        }

        if (f.fieldType === 'textarea') {
          return (
            <Field key={f.id} label={`${f.label}${f.required ? ' *' : ''}`} className="sm:col-span-2">
              <textarea
                className="field"
                rows={3}
                required={f.required}
                placeholder={f.placeholder}
                value={typeof raw === 'string' ? raw : ''}
                onChange={(e) => setField(f.id, e.target.value)}
              />
            </Field>
          );
        }

        if (f.fieldType === 'select') {
          return (
            <Field key={f.id} label={`${f.label}${f.required ? ' *' : ''}`}>
              <select
                className="field"
                required={f.required}
                value={typeof raw === 'string' ? raw : ''}
                onChange={(e) => setField(f.id, e.target.value)}
              >
                <option value="">Selecionar…</option>
                {f.options.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </Field>
          );
        }

        return (
          <Field key={f.id} label={`${f.label}${f.required ? ' *' : ''}`}>
            <input
              className="field"
              required={f.required}
              placeholder={f.placeholder}
              value={typeof raw === 'string' ? raw : ''}
              onChange={(e) => setField(f.id, e.target.value)}
            />
          </Field>
        );
      })}
    </div>
  );
};
