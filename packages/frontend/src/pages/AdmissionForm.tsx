import { useState, useEffect, useContext } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { createHospitalisation, getMedecins, getServices, getLits, createAttribution } from '../services/api';
import { AuthContext } from '../App';
import PatientTypeahead from '../components/PatientTypeahead';
import { useSnackbar } from '../components/Snackbar';
import type { Medecin, Service } from '../types';
import { t } from '../i18n';

interface Lit { id: number; numero: string; pavillon_nom: string; type_lit: string; statut: string }
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

export default function AdmissionForm() {
  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const { user } = useContext(AuthContext);
  const [form, setForm] = useState({ patient_id: '', lit_id: '', medecin_id: '', service_id: '', motif: '', notes: '' });
  // Default true — at admission we expect the attribution to start.
  // 'propose' mode is only meaningful for infirmier/réception; admins
  // and medecins set actif directly.
  const [createAttrib, setCreateAttrib] = useState(true);
  const [proposeAttrib, setProposeAttrib] = useState(false);
  const [medecins, setMedecins] = useState<Medecin[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [lits, setLits] = useState<Lit[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const canPropose = user?.role === 'infirmier' || user?.role === 'reception';

  useEffect(() => {
    Promise.all([getMedecins(), getServices(), getLits()])
      .then(([m, s, l]) => {
        setMedecins(m.data);
        setServices(s.data);
        setLits((l.data as Lit[]).filter(lit => lit.statut === 'disponible'));
      }).catch(() => setError(t('common.load_error'))).finally(() => setLoading(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.patient_id) { setError(t('invoice_form.patient_req')); return; }
    setError(''); setSaving(true);
    try {
      await createHospitalisation(form);
      // Best-effort attribution: only if a medecin was actually chosen
      // AND the user kept the default checkbox. Failure here doesn't roll
      // back the admission, but the user is told (it used to be silent).
      if (createAttrib && form.medecin_id && form.patient_id) {
        try {
          await createAttribution({
            patient_id: Number(form.patient_id),
            medecin_user_id: Number(form.medecin_id),
            propose: canPropose && proposeAttrib,
          });
        } catch (attribErr) {
          console.error('[ADMISSION] attribution create failed:', attribErr);
          showSnackbar(t('admission.attribution_failed'), 'warning');
        }
      }
      showSnackbar(t('admission.saved'), 'success');
      navigate('/app/lits');
    } catch (err) { setError(errorOf(err) || t('admission.error')); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/lits">{t('beds.title')}</Link><span className="breadcrumb-separator">/</span>
        <span>{t('admission.title')}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{t('admission.title')}</h1></div>

      {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{error}</span></div>}

      <div className="tile tile-roomy">
        <form onSubmit={handleSubmit}>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">{t('common.patient')} * <span className="text-muted label-hint">{t('imaging.name_or_ref')}</span></label>
              <PatientTypeahead value={form.patient_id} onChange={id => setForm({ ...form, patient_id: id })} required autoFocus />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="adm-bed">{t('admission.bed')}</label>
              <select id="adm-bed" className="form-select" value={form.lit_id} onChange={e => setForm({ ...form, lit_id: e.target.value })}>
                <option value="">{lits.length === 0 ? t('admission.no_free_bed') : t('common.select')}</option>
                {lits.map(l => <option key={l.id} value={l.id}>{l.numero} — {l.pavillon_nom} ({t(`beds.type.${l.type_lit}`)})</option>)}
              </select>
            </div>
          </div>
          <div className="grid-2">
            <div className="form-group"><label className="form-label" htmlFor="adm-doc">{t('admission.doctor')}</label><select id="adm-doc" className="form-select" value={form.medecin_id} onChange={e => setForm({ ...form, medecin_id: e.target.value })}><option value="">{t('common.select')}</option>{medecins.map(m => <option key={m.id} value={m.id}>{t('common.dr_name', { name: `${m.prenom} ${m.nom}` })}{m.specialite ? ` — ${m.specialite}` : ''}</option>)}</select></div>
            <div className="form-group"><label className="form-label" htmlFor="adm-svc">{t('common.service')}</label><select id="adm-svc" className="form-select" value={form.service_id} onChange={e => setForm({ ...form, service_id: e.target.value })}><option value="">{t('common.select')}</option>{services.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}</select></div>
          </div>
          {form.medecin_id && (
            <div className="form-group option-box">
              <label className="checkbox-label">
                <input type="checkbox" checked={createAttrib} onChange={e => setCreateAttrib(e.target.checked)} />
                <span>{t('admission.make_attending')}</span>
              </label>
              {canPropose && createAttrib && (
                <label className="checkbox-label option-sub">
                  <input type="checkbox" checked={proposeAttrib} onChange={e => setProposeAttrib(e.target.checked)} />
                  <span className="text-muted">{t('admission.propose')}</span>
                </label>
              )}
            </div>
          )}
          <div className="form-group"><label className="form-label" htmlFor="adm-why">{t('admission.reason')}</label><textarea id="adm-why" className="form-input" rows={3} value={form.motif} onChange={e => setForm({ ...form, motif: e.target.value })} placeholder={t('admission.reason_placeholder')} /></div>
          <div className="form-group"><label className="form-label" htmlFor="adm-notes">{t('admission.notes')}</label><textarea id="adm-notes" className="form-input" rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder={t('invoice_form.notes_placeholder')} /></div>
          <div className="form-actions-ruled">
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/lits')}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t('admission.submit')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
