import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { createRendezVous, getMedecins, getServices, getMedecinCreneaux, getPatient } from '../services/api';
import { coerceRdvPayload } from '../lib/formCoerce';
import { useSnackbar } from '../components/Snackbar';
import PatientTypeahead from '../components/PatientTypeahead';
import { t } from '../i18n';

const PRIORITIES = ['urgent', 'prioritaire', 'normal'] as const;

export default function RendezVousForm() {
  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const [searchParams] = useSearchParams();
  const prefillPatientId = searchParams.get('patient_id') ?? '';

  const [saving, setSaving] = useState(false);
  const [medecins, setMedecins] = useState<Array<{ id: number; nom: string; prenom: string; specialite?: string }>>([]);
  const [services, setServices] = useState<Array<{ id: number; nom: string }>>([]);
  const [form, setForm] = useState({
    patient_id: prefillPatientId, medecin_id: '', service_id: '',
    date_rdv: '', motif: '', notes: '', priorite: 'normal' as 'urgent' | 'prioritaire' | 'normal',
  });

  // ?patient_id=N (from a patient record's "RDV" button) pre-selects the
  // patient, as ConsultationForm does; the label is loaded for display.
  const [patientLabel, setPatientLabel] = useState('');
  useEffect(() => {
    if (!prefillPatientId) return;
    getPatient(Number(prefillPatientId))
      .then(r => { const p = r.data as { prenom?: string; nom?: string }; setPatientLabel(`${p.prenom ?? ''} ${p.nom ?? ''}`.trim()); })
      .catch(() => {});
  }, [prefillPatientId]);

  const [creneaux, setCreneaux] = useState<string[]>([]);
  const [loadingCreneaux, setLoadingCreneaux] = useState(false);

  const datePart = form.date_rdv ? form.date_rdv.split('T')[0] : '';

  useEffect(() => {
    getMedecins().then(r => setMedecins(r.data)).catch(() => {});
    getServices().then(r => setServices(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!form.medecin_id || !datePart) { setCreneaux([]); return; }
    let alive = true;
    setLoadingCreneaux(true);
    getMedecinCreneaux(Number(form.medecin_id), datePart)
      .then(r => { if (alive) setCreneaux(r.data.creneaux); })
      .catch(() => { if (alive) setCreneaux([]); })
      .finally(() => { if (alive) setLoadingCreneaux(false); });
    return () => { alive = false; };
  }, [form.medecin_id, datePart]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.patient_id) { showSnackbar(t('appointment.pick_patient'), 'warning'); return; }
    if (!form.medecin_id) { showSnackbar(t('appointment.pick_doctor'), 'warning'); return; }
    let payload: Record<string, unknown>;
    try { payload = coerceRdvPayload(form); }
    catch { showSnackbar(t('appointment.missing_fields'), 'warning'); return; }
    setSaving(true);
    try {
      await createRendezVous(payload);
      showSnackbar(t('appointment.created'), 'success');
      navigate('/app/rendezvous');
    } catch (err: any) {
      showSnackbar(err.response?.data?.error || t('appointment.create_error'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a>
        <span className="breadcrumb-separator">/</span>
        <a href="/app/rendezvous">{t('module.rendezvous')}</a>
        <span className="breadcrumb-separator">/</span>
        <span>{t('appointment.new')}</span>
      </nav>

      <div className="page-header">
        <h1 className="page-title">{t('appointment.new')}</h1>
      </div>

      <div className="tile tile-form">
        <form onSubmit={handleSubmit}>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">{t('consultation.patient_req')}</label>
              <PatientTypeahead
                value={form.patient_id}
                onChange={id => setForm(f => ({ ...f, patient_id: id }))}
                initialLabel={patientLabel}
                required
                autoFocus={!prefillPatientId}
              />
            </div>

            <div className="form-group">
              <label className="form-label">{t('consultation.doctor_req')}</label>
              <select
                className="form-select"
                value={form.medecin_id}
                onChange={e => setForm({ ...form, medecin_id: e.target.value })}
              >
                <option value="">{t('common.select')}</option>
                {medecins.map(m => (
                  <option key={m.id} value={m.id}>{t('common.dr_name', { name: `${m.prenom} ${m.nom}` })}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">{t('common.service')}</label>
              <select
                className="form-select"
                value={form.service_id}
                onChange={e => setForm({ ...form, service_id: e.target.value })}
              >
                <option value="">{t('common.select')}</option>
                {services.map(s => (
                  <option key={s.id} value={s.id}>{s.nom}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">{t('appointment.datetime_req')}</label>
              <input
                type="datetime-local"
                className="form-input"
                value={form.date_rdv}
                onChange={e => setForm({ ...form, date_rdv: e.target.value })}
                required
              />
            </div>
          </div>

          {form.medecin_id && datePart && (
            <div className="form-group">
              <label className="form-label">{t('appointment.free_slots')}</label>
              {loadingCreneaux ? (
                <div className="text-muted text-sm">{t('common.loading')}</div>
              ) : creneaux.length === 0 ? (
                <div className="notification notification-warning text-sm">
                  <i className="bi bi-exclamation-triangle"></i>
                  <span>{t('appointment.no_free_slot')}</span>
                </div>
              ) : (
                <>
                  {(['morning', 'afternoon'] as const).map((part, i) => {
                    const list = creneaux.filter(c => i === 0 ? c < '12:00' : c >= '12:00');
                    if (list.length === 0) return null;
                    return (
                      <div key={part} className="slot-group">
                        <div className="slot-group-title">{t(`appointment.${part}`)}</div>
                        <div className="d-flex gap-1 flex-wrap">
                          {list.map(c => {
                            const active = form.date_rdv === `${datePart}T${c}`;
                            return (
                              <button
                                type="button"
                                key={c}
                                className={active ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'}
                                onClick={() => setForm(f => ({ ...f, date_rdv: `${datePart}T${c}` }))}
                              >
                                {c}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          )}

          <div className="form-group">
            <label className="form-label">{t('appointment.motif')}</label>
            <input
              type="text"
              className="form-input"
              value={form.motif}
              onChange={e => setForm({ ...form, motif: e.target.value })}
              placeholder={t('appointment.motif_placeholder')}
            />
          </div>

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
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/rendezvous')}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? t('common.saving') : t('appointment.schedule')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
