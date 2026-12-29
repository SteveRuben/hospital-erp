import { useState, useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { createConsultation, updateConsultation, getConsultation, getMedecins, getServices, getPatient } from '../services/api';
import PatientTypeahead from '../components/PatientTypeahead';
import type { Medecin, Service } from '../types';
import { t } from '../i18n';

export default function ConsultationForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isEdit = !!id;
  // ?patient_id=N pre-selects the patient. Used by PatientDetail to
  // route directly into a pre-filled creation form instead of dumping
  // the user on the consultation list and forcing them to search again.
  const prefillPatientId = searchParams.get('patient_id') ?? '';
  const [form, setForm] = useState({ patient_id: prefillPatientId, medecin_id: '', service_id: '', diagnostic: '', traitement: '', notes: '', motif: '' });
  const [patientInitialLabel, setPatientInitialLabel] = useState('');
  const [medecins, setMedecins] = useState<Medecin[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      getMedecins(),
      getServices(),
      isEdit ? getConsultation(Number(id)) : Promise.resolve(null),
      // Hydrate the patient label when we land via ?patient_id so the
      // typeahead shows the name instead of a bare numeric id.
      !isEdit && prefillPatientId ? getPatient(Number(prefillPatientId)).catch(() => null) : Promise.resolve(null),
    ]).then(([m, s, c, p]) => {
      setMedecins(m.data);
      setServices(s.data);
      if (c?.data) {
        const d = c.data as any;
        setForm({ patient_id: String(d.patient_id || ''), medecin_id: String(d.medecin_id || ''), service_id: String(d.service_id || ''), diagnostic: d.diagnostic || '', traitement: d.traitement || '', notes: d.notes || '', motif: d.motif || '' });
        setPatientInitialLabel(`${d.patient_prenom ?? ''} ${d.patient_nom ?? ''}`.trim());
      } else if (p?.data) {
        const pd = p.data as any;
        setPatientInitialLabel(`${pd.prenom ?? ''} ${pd.nom ?? ''}`.trim());
      }
    }).catch(() => setError(t('common.load_error'))).finally(() => setLoading(false));
  }, [id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      if (isEdit) await updateConsultation(Number(id), form);
      else await createConsultation(form);
      navigate('/app/consultations');
    } catch (err: any) {
      setError(err.response?.data?.error || t('common.save_error'));
    }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <a href="/app/consultations">{t('module.consultations')}</a><span className="breadcrumb-separator">/</span>
        <span>{isEdit ? t('common.edit') : t('consultation.new')}</span>
      </nav>
      <div className="page-header">
        <h1 className="page-title">{isEdit ? t('consultation.edit_title') : t('consultation.new')}</h1>
      </div>

      {error && <div className="notification notification-error mb-2"><i className="bi bi-exclamation-triangle"></i><span>{error}</span></div>}

      <div className="tile tile-roomy">
        <form onSubmit={handleSubmit}>
          <div className="grid-3">
            <div className="form-group">
              <label className="form-label">{t('consultation.patient_req')} <span className="text-muted label-hint">{t('consultation.patient_hint')}</span></label>
              <PatientTypeahead value={form.patient_id} onChange={id => setForm({ ...form, patient_id: id })} initialLabel={patientInitialLabel} required autoFocus={!isEdit} />
            </div>
            <div className="form-group"><label className="form-label">{t('consultation.doctor_req')}</label><select className="form-select" value={form.medecin_id} onChange={e => setForm({...form, medecin_id: e.target.value})} required><option value="">{t('common.select')}</option>{medecins.map(m => <option key={m.id} value={m.id}>{t('common.dr_name', { name: `${m.prenom} ${m.nom}` })}</option>)}</select></div>
            <div className="form-group"><label className="form-label">{t('common.service')}</label><select className="form-select" value={form.service_id} onChange={e => setForm({...form, service_id: e.target.value})}><option value="">{t('common.select')}</option>{services.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}</select></div>
          </div>
          <div className="form-group"><label className="form-label">{t('consultation.reason')}</label><textarea className="form-input" rows={2} value={form.motif} onChange={e => setForm({...form, motif: e.target.value})} placeholder={t('consultation.reason_placeholder')} /></div>
          <div className="form-group"><label className="form-label">{t('consultation.diagnosis')}</label><textarea className="form-input" rows={3} value={form.diagnostic} onChange={e => setForm({...form, diagnostic: e.target.value})} placeholder={t('consultation.diagnosis_placeholder')} /></div>
          <div className="form-group"><label className="form-label">{t('consultation.treatment')}</label><textarea className="form-input" rows={3} value={form.traitement} onChange={e => setForm({...form, traitement: e.target.value})} placeholder={t('consultation.treatment_placeholder')} /></div>
          <div className="form-group"><label className="form-label">{t('pd.tab.notes')}</label><textarea className="form-input" rows={2} value={form.notes} onChange={e => setForm({...form, notes: e.target.value})} placeholder={t('consultation.notes_placeholder')} /></div>

          <div className="form-actions">
            {isEdit && form.patient_id && (
              <button type="button" className="btn-ghost form-actions-start" onClick={() => navigate(`/app/laboratoire/nouveau?patient_id=${form.patient_id}&consultation_id=${id}`)}>
                <i className="bi bi-eyedropper"></i> {t('consultation.order_test')}
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/consultations')}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary">{isEdit ? t('common.save') : t('consultation.create')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
