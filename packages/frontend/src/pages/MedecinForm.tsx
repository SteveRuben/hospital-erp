import { useState, useEffect } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { createMedecin, updateMedecin, getMedecin } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { t } from '../i18n';

const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

export default function MedecinForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const isEdit = !!id;
  const [form, setForm] = useState({ nom: '', prenom: '', specialite: '', telephone: '' });
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isEdit) return;
    getMedecin(Number(id)).then(({ data }) => {
      setForm({ nom: data.nom, prenom: data.prenom, specialite: data.specialite || '', telephone: data.telephone || '' });
    }).catch(() => setError(t('doctor_form.not_found'))).finally(() => setLoading(false));
  }, [id, isEdit]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSaving(true);
    try {
      if (isEdit) await updateMedecin(Number(id), form);
      else await createMedecin(form);
      showSnackbar(isEdit ? t('doctor_form.saved') : t('doctor_form.created'), 'success');
      navigate('/app/medecins');
    } catch (err) { setError(errorOf(err) || t('common.save_error')); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const title = isEdit ? t('doctor_form.edit_title') : t('doctors.new');

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/medecins">{t('doctors.title')}</Link><span className="breadcrumb-separator">/</span>
        <span>{title}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{title}</h1></div>

      {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{error}</span></div>}

      <div className="tile tile-roomy">
        <form onSubmit={handleSubmit}>
          <div className="grid-2">
            <div className="form-group"><label className="form-label" htmlFor="md-last">{t('doctors.last_name')} *</label><input id="md-last" type="text" className="form-input" value={form.nom} onChange={e => setForm({ ...form, nom: e.target.value })} required autoFocus /></div>
            <div className="form-group"><label className="form-label" htmlFor="md-first">{t('doctors.first_name')} *</label><input id="md-first" type="text" className="form-input" value={form.prenom} onChange={e => setForm({ ...form, prenom: e.target.value })} required /></div>
          </div>
          <div className="grid-2">
            <div className="form-group"><label className="form-label" htmlFor="md-spec">{t('doctors.specialty')}</label><input id="md-spec" type="text" className="form-input" value={form.specialite} onChange={e => setForm({ ...form, specialite: e.target.value })} placeholder={t('doctor_form.specialty_placeholder')} /></div>
            <div className="form-group"><label className="form-label" htmlFor="md-tel">{t('billing.phone')}</label><input id="md-tel" type="tel" className="form-input" value={form.telephone} onChange={e => setForm({ ...form, telephone: e.target.value })} /></div>
          </div>
          <div className="form-actions-ruled">
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/medecins')}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : isEdit ? t('common.save') : t('doctor_form.create')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
