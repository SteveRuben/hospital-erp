import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { createPatient, updatePatient, getPatient } from '../services/api';
import api from '../services/api';
import { useFormPersist } from '../hooks/useFormPersist';
import { patientServerToForm } from '../lib/formCoerce';
import { t } from '../i18n';

const emptyForm = {
  nom: '', prenom: '', deuxieme_prenom: '', sexe: '', date_naissance: '', age_estime: '',
  lieu_naissance: '', nationalite: '', numero_identite: '', statut_matrimonial: '', groupe_sanguin: '',
  pays: '', province: '', ville: '', commune: '', quartier: '', adresse: '',
  profession: '', telephone: '', email: '',
  contact_urgence_nom: '', contact_urgence_relation: '', contact_urgence_telephone: '',
};

type PatientFormShape = typeof emptyForm;

// Light input mask for phone fields: keeps digits and a leading +, caps the
// length, but does NOT invent a country code or re-group digits — the old
// version turned "690320123" into "+690 320 12" (Tokelau!) by assuming the
// first 3 digits were a country prefix and silently dropped digit 13+.
const formatPhone = (value: string): string => {
  const trimmed = value.trim();
  if (trimmed.startsWith('+')) return `+${trimmed.slice(1).replace(/\D/g, '').slice(0, 15)}`;
  return trimmed.replace(/\D/g, '').slice(0, 15);
};

// patientServerToForm lives in src/lib/formCoerce so it can be unit-tested
// without rendering this page. See lib/formCoerce.test.ts for the cases
// — every null / camelCase / groupe_sanguin enum bug is pinned there.

// Field wrapper: label + control, compact like the rest of the app.
function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="form-group">
      <label className="form-label">{label}{required && ' *'}</label>
      {children}
    </div>
  );
}

// labelKey: translation key, resolved at render.
const RELATION_OPTIONS = [
  { value: 'conjoint', labelKey: 'relation.conjoint' },
  { value: 'parent', labelKey: 'relation.parent' },
  { value: 'enfant', labelKey: 'relation.enfant' },
  { value: 'frere_soeur', labelKey: 'relation.frere_soeur' },
  { value: 'ami', labelKey: 'relation.ami' },
  { value: 'autre', labelKey: 'relation.autre' },
];

export default function PatientForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;
  const [form, setForm] = useState<PatientFormShape>(emptyForm);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const [paysList, setPaysList] = useState<Array<{ code: string; libelle: string }>>([]);
  const [villesList, setVillesList] = useState<Array<{ code: string; libelle: string; parent_code: string | null }>>([]);

  // Single source of truth for keystroke-level autosave. Disabled while the
  // initial load runs: in edit mode the restored draft and the server fetch
  // race and the last writer silently wins (the fetch overwrote the draft —
  // or worse, a stale draft became the edit state when the fetch failed).
  const { clearSaved, hasSaved } = useFormPersist(isEdit ? `patient_edit_${id}` : 'patient_new', form, setForm, !loading);

  useEffect(() => {
    Promise.all([
      api.get('/reference-lists/pays'),
      api.get('/reference-lists/ville'),
      isEdit ? getPatient(Number(id)) : Promise.resolve(null),
    ]).then(([paysRes, villesRes, patientRes]) => {
      setPaysList(paysRes.data);
      setVillesList(villesRes.data);
      if (patientRes?.data) setForm(patientServerToForm(patientRes.data));
    }).catch(() => setError(t('common.load_error'))).finally(() => setLoading(false));
  }, [id]);

  // In create mode, an abandoned draft in sessionStorage is restored by the
  // hook. Surface it so the user knows (and can discard) instead of silently
  // editing a stale draft from a previous session.
  useEffect(() => {
    if (!loading && !isEdit && hasSaved) setDraftRestored(true);
  }, [loading, isEdit, hasSaved]);

  const set = (patch: Partial<PatientFormShape>) => setForm(f => ({ ...f, ...patch }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload = { ...form, age_estime: form.age_estime ? Number(form.age_estime) : null };
      if (isEdit) await updatePatient(Number(id), payload);
      else await createPatient(payload);
      clearSaved(); // Clear persisted form data on success
      navigate('/app/patients');
    } catch (err: any) {
      // Offline mutations are queued for replay, not lost — tell the user
      // the truth instead of "Erreur lors de l'enregistrement".
      if (err?.isOfflineQueued) {
        clearSaved();
        navigate('/app/patients');
        return;
      }
      const details = err.response?.data?.details;
      const detail = Array.isArray(details) && details.length ? ` (${details.join(', ')})` : '';
      setError((err.response?.data?.error || t('common.save_error')) + detail);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  const discardDraft = () => {
    clearSaved();
    setForm(emptyForm);
    setDraftRestored(false);
  };

  const jumpTo = (anchor: string) => document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <a href="/app/patients">{t('module.patients')}</a><span className="breadcrumb-separator">/</span>
        <span>{isEdit ? t('common.edit') : t('patient.new')}</span>
      </nav>
      <div className="page-header">
        <h1 className="page-title">{isEdit ? t('patient_form.edit_title') : t('patient.new')}</h1>
      </div>

      {error && <div className="notification notification-error mb-2"><i className="bi bi-exclamation-triangle"></i><span>{error}</span></div>}

      {draftRestored && (
        <div className="notification notification-warning mb-2" style={{ alignItems: 'center' }}>
          <i className="bi bi-clock-history"></i>
          <span>{t('patient_form.draft_restored')}</span>
          <button type="button" className="btn-ghost btn-sm ms-auto" onClick={discardDraft}>{t('patient_form.start_over')}</button>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate>
        {/* Section nav — replaces the old 4-step wizard. One page, everything
            visible (the contact d'urgence was buried in step 4 of 4), quick
            jump links + live completion cue. */}
        <div className="form-section-nav mb-2">
          <button type="button" onClick={() => jumpTo('section-identite')}><i className="bi bi-person-vcard"></i> {t('patient_form.section.identity')}</button>
          <button type="button" onClick={() => jumpTo('section-contact')}><i className="bi bi-telephone"></i> {t('patient_form.section.contact')}</button>
          <button type="button" onClick={() => jumpTo('section-adresse')}><i className="bi bi-geo-alt"></i> {t('patient.address')}</button>
          <button type="button" onClick={() => jumpTo('section-demographie')}><i className="bi bi-people"></i> {t('patient_form.section.demographics')}</button>
        </div>

        {/* ===== Contact FIRST — the reported pain was entering contacts on
             creation: they were the last step of the wizard. ===== */}
        <fieldset id="section-contact" className="tile form-section">
          <legend><i className="bi bi-telephone"></i> {t('patient_form.section.contact')}</legend>
          <div className="grid-2">
            <Field label={t('patient.phone')}>
              <input type="tel" className="form-input" value={form.telephone} onChange={e => set({ telephone: formatPhone(e.target.value) })} placeholder={t('patient_form.phone_placeholder')} />
            </Field>
            <Field label={t('patient.email')}>
              <input type="email" className="form-input" value={form.email} onChange={e => set({ email: e.target.value })} placeholder={t('patient_form.email_placeholder')} />
            </Field>
          </div>
          <div className="subsection-label mt-2"><i className="bi bi-person-raised-hand"></i> {t('patient.emergency_contact')}</div>
          <div className="grid-3">
            <Field label={t('patient_form.full_name')}>
              <input type="text" className="form-input" value={form.contact_urgence_nom} onChange={e => set({ contact_urgence_nom: e.target.value })} placeholder={t('patient_form.full_name_placeholder')} />
            </Field>
            <Field label={t('patient_form.relation')}>
              <select className="form-select" value={form.contact_urgence_relation} onChange={e => set({ contact_urgence_relation: e.target.value })}>
                <option value="">{t('common.select')}</option>
                {RELATION_OPTIONS.map(r => <option key={r.value} value={r.value}>{t(r.labelKey)}</option>)}
              </select>
            </Field>
            <Field label={t('patient.phone')}>
              <input type="tel" className="form-input" value={form.contact_urgence_telephone} onChange={e => set({ contact_urgence_telephone: formatPhone(e.target.value) })} placeholder={t('patient_form.phone_placeholder')} />
            </Field>
          </div>
        </fieldset>

        {/* ===== Identité ===== */}
        <fieldset id="section-identite" className="tile form-section">
          <legend><i className="bi bi-person-vcard"></i> {t('patient_form.section.identity')}</legend>
          <div className="grid-3">
            <Field label={t('patient.last_name')} required>
              <input type="text" className="form-input" value={form.nom} onChange={e => set({ nom: e.target.value })} required />
            </Field>
            <Field label={t('patient.first_name')} required>
              <input type="text" className="form-input" value={form.prenom} onChange={e => set({ prenom: e.target.value })} required />
            </Field>
            <Field label={t('patient_form.middle_name')}>
              <input type="text" className="form-input" value={form.deuxieme_prenom} onChange={e => set({ deuxieme_prenom: e.target.value })} />
            </Field>
          </div>
          <div className="grid-3">
            <Field label={t('patient.sex')} required>
              <select className="form-select" value={form.sexe} onChange={e => set({ sexe: e.target.value })} required>
                <option value="">{t('common.select')}</option>
                <option value="M">{t('patient.sex.male')}</option>
                <option value="F">{t('patient.sex.female')}</option>
                <option value="autre">{t('patient.sex.other')}</option>
              </select>
            </Field>
            <Field label={t('patient.date_birth')}>
              <input type="date" className="form-input" value={form.date_naissance} onChange={e => set({ date_naissance: e.target.value })} />
            </Field>
            <Field label={t('patient_form.estimated_age')}>
              <input type="number" className="form-input" value={form.age_estime} onChange={e => set({ age_estime: e.target.value })} placeholder={t('patient_form.estimated_age_placeholder')} />
            </Field>
          </div>
          <div className="grid-2">
            <Field label={t('patient_form.national_id')}>
              <input type="text" className="form-input" value={form.numero_identite} onChange={e => set({ numero_identite: e.target.value })} />
            </Field>
            <Field label={t('patient.blood_group')}>
              <select className="form-select" value={form.groupe_sanguin} onChange={e => set({ groupe_sanguin: e.target.value })}>
                <option value="">{t('common.unknown')}</option>
                <option value="A+">A+</option><option value="A-">A-</option>
                <option value="B+">B+</option><option value="B-">B-</option>
                <option value="AB+">AB+</option><option value="AB-">AB-</option>
                <option value="O+">O+</option><option value="O-">O-</option>
              </select>
            </Field>
          </div>
        </fieldset>

        {/* ===== Adresse ===== */}
        <fieldset id="section-adresse" className="tile form-section">
          <legend><i className="bi bi-geo-alt"></i> {t('patient.address')}</legend>
          <div className="grid-2">
            <Field label={t('patient_form.country')}>
              <select className="form-select" value={form.pays} onChange={e => set({ pays: e.target.value, ville: '' })}>
                <option value="">{t('patient_form.select_country')}</option>
                {paysList.map(p => <option key={p.code} value={p.libelle}>{p.libelle}</option>)}
              </select>
            </Field>
            <Field label={t('patient_form.region')}>
              <input type="text" className="form-input" value={form.province} onChange={e => set({ province: e.target.value })} />
            </Field>
          </div>
          <div className="grid-3">
            <Field label={t('patient.city')}>
              <select className="form-select" value={form.ville} onChange={e => set({ ville: e.target.value })}>
                <option value="">{t('patient_form.select_city')}</option>
                {villesList
                  .filter(v => !form.pays || !v.parent_code || paysList.find(p => p.libelle === form.pays)?.code === v.parent_code)
                  .map(v => <option key={v.code} value={v.libelle}>{v.libelle}</option>)}
              </select>
            </Field>
            <Field label={t('patient_form.commune')}>
              <input type="text" className="form-input" value={form.commune} onChange={e => set({ commune: e.target.value })} />
            </Field>
            <Field label={t('patient_form.district')}>
              <input type="text" className="form-input" value={form.quartier} onChange={e => set({ quartier: e.target.value })} />
            </Field>
          </div>
          <Field label={t('patient_form.full_address')}>
            <input type="text" className="form-input" value={form.adresse} onChange={e => set({ adresse: e.target.value })} placeholder={t('patient_form.full_address_placeholder')} />
          </Field>
        </fieldset>

        {/* ===== Démographie ===== */}
        <fieldset id="section-demographie" className="tile form-section">
          <legend><i className="bi bi-people"></i> {t('patient_form.section.demographics')}</legend>
          <div className="grid-3">
            <Field label={t('patient_form.birthplace')}>
              <input type="text" className="form-input" value={form.lieu_naissance} onChange={e => set({ lieu_naissance: e.target.value })} />
            </Field>
            <Field label={t('patient_form.nationality')}>
              <input type="text" className="form-input" value={form.nationalite} onChange={e => set({ nationalite: e.target.value })} />
            </Field>
            <Field label={t('patient_form.occupation')}>
              <input type="text" className="form-input" value={form.profession} onChange={e => set({ profession: e.target.value })} />
            </Field>
          </div>
          <Field label={t('patient_form.marital_status')}>
            <select className="form-select" value={form.statut_matrimonial} onChange={e => set({ statut_matrimonial: e.target.value })}>
              <option value="">{t('common.not_specified')}</option>
              <option value="celibataire">{t('marital.celibataire')}</option>
              <option value="marie">{t('marital.marie')}</option>
              <option value="divorce">{t('marital.divorce')}</option>
              <option value="veuf">{t('marital.veuf')}</option>
            </select>
          </Field>
        </fieldset>

        {/* Sticky submit bar: the autosave cue ("Brouillon enregistré") tells
            the user their keystrokes survive a session timeout — the old form
            never showed this, which is why drafts "were lost". */}
        <div className="form-action-bar">
          <span className="autosave-cue"><i className="bi bi-cloud-check"></i> {t('patient_form.draft_saved')}</span>
          <div className="d-flex gap-1">
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/patients')}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? <><i className="bi bi-arrow-repeat spin"></i> {t('common.saving')}</> : <><i className="bi bi-check-lg"></i> {isEdit ? t('common.save') : t('patient_form.create')}</>}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
