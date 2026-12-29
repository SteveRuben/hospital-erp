import { useState, useEffect, useRef } from 'react';
import { searchPatientsForOrdering } from '../services/api';
import { t } from '../i18n';

/**
 * Reusable patient typeahead. Replaces the all-patients <select> pattern
 * we had across Visites, RDV, ExamenForm, Imagerie, Facturation, Orders,
 * Consultations, Admissions, Programmes, ListesPatients, Finances and
 * FileAttente. Centralising it gives every screen the same UX (search by
 * name / prénom / referenceId / phone) and avoids re-loading thousands of
 * patient rows just to render a dropdown.
 *
 * Uses /patients/search/ordering — bypasses the medecin-attribution filter
 * because these are operational flows (a laborantin or réceptionniste
 * needs to be able to find any patient to register a service).
 */

export interface PatientSuggestion {
  id: number;
  nom: string;
  prenom: string;
  telephone?: string | null;
  referenceId?: string | null;
}

interface Props {
  value: string;                       // patient id as string ('' = nothing picked)
  onChange: (id: string, patient?: PatientSuggestion) => void;
  required?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  /** Pre-fill the visible text when editing an existing record. */
  initialLabel?: string;
  /** Optional className override on the wrapper. */
  className?: string;
}

export default function PatientTypeahead({
  value, onChange, required, placeholder, autoFocus, initialLabel, className,
}: Props) {
  const [query, setQuery] = useState(initialLabel ?? '');
  const [results, setResults] = useState<PatientSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Sync the visible text if the parent updates initialLabel after mount
  // (e.g. async load of an existing record).
  useEffect(() => {
    if (initialLabel !== undefined) setQuery(initialLabel);
  }, [initialLabel]);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (!query || query.length < 2) { setResults([]); return; }
    timer.current = setTimeout(() => {
      searchPatientsForOrdering(query)
        .then(({ data }) => { setResults(data as PatientSuggestion[]); setHighlight(0); })
        .catch(() => setResults([]));
    }, 200);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [query]);

  const pick = (p: PatientSuggestion) => {
    setQuery(`${p.prenom} ${p.nom}`.trim());
    setOpen(false);
    onChange(String(p.id), p);
  };

  return (
    <div className={className ? `typeahead ${className}` : 'typeahead'}>
      <input
        type="text"
        className="form-input"
        value={query}
        placeholder={placeholder ?? t('patient_search.placeholder')}
        onChange={e => {
          setQuery(e.target.value);
          setOpen(true);
          // Drop the previously-picked id whenever the user re-types — forces
          // them to re-pick from the list. Prevents stale id + new text mismatch.
          if (value) onChange('', undefined);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || results.length === 0) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight(h => Math.min(h + 1, results.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight(h => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter') { e.preventDefault(); pick(results[highlight]); }
          else if (e.key === 'Escape') { setOpen(false); }
        }}
        required={required && !value}
        autoFocus={autoFocus}
      />
      {value && (
        <div className="field-hint">
          <i className="bi bi-check-circle"></i> {t('patient_search.selected', { id: value })}
        </div>
      )}
      {open && results.length > 0 && (
        <div className="typeahead-menu" role="listbox">
          {results.map((p, i) => (
            <div
              key={p.id}
              onMouseDown={(e) => { e.preventDefault(); pick(p); }}
              onMouseEnter={() => setHighlight(i)}
              role="option"
              aria-selected={i === highlight}
              className={`typeahead-item${i === highlight ? ' active' : ''}`}
            >
              <strong>{p.prenom} {p.nom}</strong>
              {p.referenceId && <span className="text-muted">{p.referenceId}</span>}
              {p.telephone && <span className="text-muted">{p.telephone}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
