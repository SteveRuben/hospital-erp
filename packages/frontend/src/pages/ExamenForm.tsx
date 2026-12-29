import { useState, useEffect, useContext } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AuthContext } from '../App';
import {
  createExamen, updateExamen, getExamen,
  getExamenTypesForPatient, getTarifsByCategorie, type TarifRow, getPatient,
  getMedecins,
} from '../services/api';
import PatientTypeahead from '../components/PatientTypeahead';
import { useBranding } from '../components/BrandingProvider';
import { formatMoney } from '../components/format';
import { localISODate } from '../lib/localDate';
import { t } from '../i18n';

const PRIORITIES = ['urgent', 'prioritaire', 'normal'] as const;

interface MedecinOption { id: number; nom: string; prenom: string }

/**
 * Examen creation/edit form.
 *
 * Improvements over the original select-of-everything form:
 *   - Patient search by name OR reference (PAT-…), shared PatientTypeahead.
 *   - Type d'examen as a combobox: free typing + suggestions drawn from the
 *     standard list AND the patient's previous exam types. Picking from
 *     either is a one-click insertion.
 *   - Montant auto-fills from the configured Tarif catalogue when the type
 *     matches (case-insensitive libellé). Manual override is still possible.
 */

export default function ExamenForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useContext(AuthContext);
  const { branding } = useBranding();
  // Si l'utilisateur connecté est médecin, c'est lui le prescripteur (pas de
  // champ). Sinon (laborantin/admin/réception) il doit désigner le médecin.
  const isMedecin = user?.role === 'medecin';
  const isEdit = !!id;
  // ?patient_id=N pre-selects the patient (used by PatientDetail's
  // 'Examen' shortcut so the cashier doesn't have to re-search).
  const prefillPatientId = searchParams.get('patient_id') ?? '';
  // ?consultation_id=N : examen prescrit depuis une consultation. On le
  // transmet au backend pour lier l'examen et alimenter le statut « en
  // attente des résultats » côté consultation.
  const prefillConsultationId = searchParams.get('consultation_id') ?? '';
  const [form, setForm] = useState({
    patient_id: prefillPatientId,
    patient_label: '',
    type_examen: '',
    resultat: '',
    // Local calendar day: the UTC day is yesterday just after midnight east of UTC.
    date_examen: localISODate(),
    montant: '',
    priorite: 'normal' as 'urgent' | 'prioritaire' | 'normal',
    demandeur_id: '',
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Liste des médecins pour le sélecteur de prescripteur (uniquement
  // chargée quand l'utilisateur connecté n'est pas lui-même médecin).
  const [medecins, setMedecins] = useState<MedecinOption[]>([]);

  // Type d'examen combobox
  const [typeOpen, setTypeOpen] = useState(false);
  const [patientHistory, setPatientHistory] = useState<string[]>([]);

  // Tarif catalogue for autofill
  const [tarifs, setTarifs] = useState<TarifRow[]>([]);

  // Load existing exam (edit mode) + tarif catalogue (always).
  // When arriving with ?patient_id=N (from PatientDetail), also fetch
  // the patient so the typeahead shows the name instead of the bare id.
  useEffect(() => {
    Promise.all([
      isEdit ? getExamen(Number(id)) : Promise.resolve(null),
      getTarifsByCategorie('examen').catch(() => ({ data: [] })),
      !isEdit && prefillPatientId ? getPatient(Number(prefillPatientId)).catch(() => null) : Promise.resolve(null),
    ]).then(([e, t, p]) => {
      setTarifs(t.data ?? []);
      if (e?.data) {
        const d = e.data as any;
        const label = d.patient_prenom || d.patient_nom
          ? `${d.patient_prenom ?? ''} ${d.patient_nom ?? ''}`.trim()
          : String(d.patient_id ?? '');
        setForm({
          patient_id: String(d.patient_id ?? ''),
          patient_label: label,
          type_examen: d.type_examen ?? '',
          resultat: d.resultat ?? '',
          date_examen: d.date_examen ? String(d.date_examen).split('T')[0] : '',
          montant: d.montant != null ? String(d.montant) : '',
          priorite: (d.priorite as 'urgent' | 'prioritaire' | 'normal') ?? 'normal',
          demandeur_id: d.demandeur_id != null ? String(d.demandeur_id) : '',
        });
      } else if (p?.data) {
        const pd = p.data as any;
        const label = `${pd.prenom ?? ''} ${pd.nom ?? ''}`.trim();
        setForm(f => ({ ...f, patient_id: String(pd.id), patient_label: label }));
      }
    }).catch(() => setError(t('common.load_error'))).finally(() => setLoading(false));
  }, [id, isEdit, prefillPatientId]);

  // Charge la liste des médecins seulement si le saisisseur n'est pas médecin
  // (sinon le prescripteur = lui-même, pas de sélecteur à alimenter).
  useEffect(() => {
    if (isMedecin) return;
    getMedecins()
      .then(({ data }) => setMedecins((data as MedecinOption[]) ?? []))
      .catch(() => setMedecins([]));
  }, [isMedecin]);

  // Whenever the patient changes, refresh the "previously ordered types" list
  useEffect(() => {
    if (!form.patient_id) { setPatientHistory([]); return; }
    getExamenTypesForPatient(Number(form.patient_id))
      .then(({ data }) => setPatientHistory(data))
      .catch(() => setPatientHistory([]));
  }, [form.patient_id]);

  // When the user picks (or types) a type, look up the matching tarif and
  // auto-fill montant if we haven't already manually overridden it.
  const applyTypeAutofill = (newType: string) => {
    const tarif = tarifs.find(t => t.libelle.toLowerCase() === newType.toLowerCase());
    setForm(f => ({
      ...f,
      type_examen: newType,
      montant: tarif ? String(tarif.montant) : f.montant,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.patient_id) { setError(t('lab.form.patient_req')); return; }
    if (!form.type_examen.trim()) { setError(t('lab.form.type_req')); return; }
    // Prescripteur obligatoire à la création seulement : les examens créés
    // avant l'ajout de ce champ ont demandeur_id null, et on ne doit pas
    // bloquer la mise à jour de leur résultat pour autant.
    if (!isEdit && !isMedecin && !form.demandeur_id) { setError(t('lab.form.prescriber_req')); return; }
    setError('');
    const payload = {
      patient_id: form.patient_id,
      type_examen: form.type_examen.trim(),
      resultat: form.resultat,
      date_examen: form.date_examen,
      montant: form.montant === '' ? null : Number(form.montant),
      priorite: form.priorite,
      // Ignoré par le backend si le saisisseur est médecin (il devient le
      // prescripteur automatiquement).
      demandeur_id: isMedecin ? undefined : (form.demandeur_id ? Number(form.demandeur_id) : null),
      consultation_id: prefillConsultationId || undefined,
    };
    try {
      if (isEdit) await updateExamen(Number(id), payload);
      else await createExamen(payload);
      navigate('/app/laboratoire');
    } catch (err: any) { setError(err.response?.data?.error || t('common.save_error')); }
  };

  // Suggestions for the type combobox: history first (most relevant to
  // this patient), then the configured catalogue (Tarifs with
  // categorie='examen'). The catalogue is the single source of truth —
  // no more hard-coded standard list. Filter by current input.
  const typeSuggestions = (() => {
    const seen = new Set<string>();
    const ordered: Array<{ value: string; source: 'history' | 'catalogue' }> = [];
    for (const h of patientHistory) {
      const k = h.toLowerCase();
      if (!seen.has(k)) { seen.add(k); ordered.push({ value: h, source: 'history' }); }
    }
    for (const t of tarifs) {
      const k = t.libelle.toLowerCase();
      if (!seen.has(k)) { seen.add(k); ordered.push({ value: t.libelle, source: 'catalogue' }); }
    }
    const q = form.type_examen.trim().toLowerCase();
    return q ? ordered.filter(o => o.value.toLowerCase().includes(q)) : ordered;
  })();

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <a href="/app/laboratoire">{t('module.laboratoire')}</a><span className="breadcrumb-separator">/</span>
        <span>{isEdit ? t('common.edit') : t('lab.new')}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{isEdit ? t('lab.edit_exam') : t('lab.new')}</h1></div>

      {error && <div className="notification notification-error mb-2"><i className="bi bi-exclamation-triangle"></i><span>{error}</span></div>}
      {!isEdit && prefillConsultationId && (
        <div className="notification notification-info mb-2"><i className="bi bi-link-45deg"></i><span>{t('lab.form.linked_consultation', { id: prefillConsultationId })}</span></div>
      )}

      <div className="tile tile-roomy">
        <form onSubmit={handleSubmit}>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">{t('common.patient')} * <span className="text-muted label-hint">{t('lab.form.patient_hint')}</span></label>
              <PatientTypeahead
                value={form.patient_id}
                initialLabel={form.patient_label}
                onChange={(pid, p) => setForm(f => ({ ...f, patient_id: pid, patient_label: p ? `${p.prenom} ${p.nom}`.trim() : f.patient_label }))}
                required
              />
            </div>

            {/* Exam type combobox — drawn from the configured catalogue
                (Tarifs, categorie='examen'); an empty catalogue shows a
                one-line hint pointing admins at the right page. */}
            <div className="form-group typeahead">
              <label className="form-label" htmlFor="exam-type">{t('lab.form.type')} *</label>
              <input
                id="exam-type"
                type="text"
                className="form-input"
                value={form.type_examen}
                placeholder={tarifs.length === 0 ? t('lab.form.type_placeholder_free') : t('lab.form.type_placeholder')}
                onChange={e => { applyTypeAutofill(e.target.value); setTypeOpen(true); }}
                onFocus={() => setTypeOpen(true)}
                onBlur={() => setTimeout(() => setTypeOpen(false), 150)}
                role="combobox"
                aria-expanded={typeOpen && typeSuggestions.length > 0}
                aria-controls="exam-type-list"
                autoComplete="off"
                required
              />
              {tarifs.length === 0 && (
                <div className="field-hint">
                  <i className="bi bi-info-circle"></i> {t('lab.form.catalogue_empty')}{' '}
                  <a href="/app/catalogue-examens">{t('lab.form.catalogue_setup')}</a>
                </div>
              )}
              {typeOpen && typeSuggestions.length > 0 && (
                <div className="typeahead-menu" role="listbox" id="exam-type-list">
                  {typeSuggestions.slice(0, 12).map((sug, i) => {
                    const tarif = tarifs.find(tr => tr.libelle.toLowerCase() === sug.value.toLowerCase());
                    return (
                      <div
                        key={i}
                        role="option"
                        aria-selected={sug.value === form.type_examen}
                        className="typeahead-item typeahead-item-split"
                        onMouseDown={(e) => { e.preventDefault(); applyTypeAutofill(sug.value); setTypeOpen(false); }}
                      >
                        <span>
                          {sug.source === 'history' && <i className="bi bi-clock-history typeahead-history" title={t('lab.form.ordered_before')}></i>}
                          {sug.value}
                        </span>
                        {tarif && <span className="text-muted">{formatMoney(Number(tarif.montant), branding.devise)} · {tarif.code}</span>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="exam-result">{t('lab.result')} <span className="text-muted label-hint">{t('lab.form.result_hint')}</span></label>
            <textarea id="exam-result" className="form-input" rows={4} value={form.resultat} onChange={e => setForm({ ...form, resultat: e.target.value })} placeholder={t('lab.form.result_placeholder')} />
          </div>

          <div className="grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="exam-date">{t('common.date')}</label>
              <input id="exam-date" type="date" className="form-input" value={form.date_examen} onChange={e => setForm({ ...form, date_examen: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="exam-amount">{t('common.amount')} <span className="text-muted label-hint">{t('lab.form.amount_hint')}</span></label>
              <input id="exam-amount" type="number" min="0" className="form-input" value={form.montant} onChange={e => setForm({ ...form, montant: e.target.value })} placeholder="0" />
            </div>
          </div>
          {isMedecin ? (
            <div className="form-group">
              <label className="form-label">{t('lab.prescriber')}</label>
              <div className="text-muted">
                <i className="bi bi-person-check"></i> {t('lab.form.you_prescribe', { name: `${user?.prenom ?? ''} ${user?.nom ?? ''}`.trim() })}
              </div>
            </div>
          ) : (
            <div className="form-group">
              <label className="form-label" htmlFor="exam-prescriber">{t('lab.prescriber')} *</label>
              <select
                id="exam-prescriber"
                className="form-select"
                value={form.demandeur_id}
                onChange={e => setForm({ ...form, demandeur_id: e.target.value })}
                required
              >
                <option value="">{t('lab.form.pick_doctor')}</option>
                {medecins.map(m => (
                  <option key={m.id} value={m.id}>{m.prenom} {m.nom}</option>
                ))}
              </select>
            </div>
          )}

          <div className="form-group">
            <label className="form-label">{t('common.priority')}</label>
            <div className="priority-choice" role="radiogroup" aria-label={t('common.priority')}>
              {PRIORITIES.map(p => (
                <button
                  type="button"
                  key={p}
                  role="radio"
                  aria-checked={form.priorite === p}
                  className={`priority-option priority-${p}`}
                  onClick={() => setForm({ ...form, priorite: p })}
                >
                  {p === 'urgent' && <i className="bi bi-exclamation-octagon"></i>}
                  {t(`priority.${p}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="form-actions">
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/laboratoire')}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary">{isEdit ? t('common.save') : t('lab.form.create')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
