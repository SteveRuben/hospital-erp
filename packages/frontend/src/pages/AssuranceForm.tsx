import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { getAssurancesAdmin, createAssurance, updateAssurance, type AssuranceAdminRow } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { assurancePayload, type AssuranceFormState } from '../lib/assurancePayload';
import { t } from '../i18n';

export default function AssuranceForm() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const isEdit = Boolean(id);
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState<AssuranceFormState>({ nom: '', code: '', contact: '', taux_defaut: '70', actif: true });

  useEffect(() => {
    if (!isEdit) return;
    setLoading(true);
    getAssurancesAdmin()
      .then(({ data }) => {
        const found = data.find((a: AssuranceAdminRow) => a.id === Number(id));
        if (!found) { setError(t('insurers.not_found')); return; }
        setForm({ nom: found.nom, code: found.code ?? '', contact: found.contact ?? '', taux_defaut: String(found.tauxDefaut ?? 70), actif: found.actif });
      })
      .catch(() => setError(t('common.load_error')))
      .finally(() => setLoading(false));
  }, [id, isEdit]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.nom.trim()) { setError(t('insurers.name_required')); return; }
    setError(''); setSaving(true);
    try {
      const body = assurancePayload(form, isEdit);
      if (isEdit) { await updateAssurance(Number(id), body); showSnackbar(t('insurers.saved'), 'success'); }
      else { await createAssurance({ ...body, code: body.code ?? undefined, contact: body.contact ?? undefined }); showSnackbar(t('insurers.created'), 'success'); }
      navigate('/app/assurances');
    } catch (err) {
      setError((err as { response?: { data?: { error?: string } } }).response?.data?.error || t('common.save_error'));
    } finally { setSaving(false); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;
  const title = isEdit ? t('insurers.edit_title') : t('insurers.new');

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/assurances">{t('insurers.crumb')}</Link><span className="breadcrumb-separator">/</span>
        <span>{title}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{title}</h1></div>

      {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{error}</span></div>}

      <div className="tile tile-padded form-narrow">
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="as-name">{t('pharmacy.name')} *</label>
            <input id="as-name" type="text" className="form-input" value={form.nom} onChange={e => setForm({ ...form, nom: e.target.value })} autoFocus required />
          </div>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="as-code">{t('insurers.short_code')}</label>
              <input id="as-code" type="text" className="form-input" value={form.code} onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder={t('insurers.code_placeholder')} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="as-rate">{t('insurers.default_rate')}</label>
              <input id="as-rate" type="number" className="form-input" value={form.taux_defaut} onChange={e => setForm({ ...form, taux_defaut: e.target.value })} min={0} max={100} step="any" aria-describedby="as-rate-hint" />
              <p id="as-rate-hint" className="text-muted text-small">{t('insurers.rate_hint')}</p>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="as-contact">{t('insurers.contact')}</label>
            <input id="as-contact" type="text" className="form-input" value={form.contact} onChange={e => setForm({ ...form, contact: e.target.value })} placeholder={t('insurers.contact_placeholder')} />
          </div>
          {isEdit && (
            <div className="form-group">
              <label className="checkbox-label"><input type="checkbox" checked={form.actif} onChange={e => setForm({ ...form, actif: e.target.checked })} /> {t('insurers.active_hint')}</label>
            </div>
          )}
          <div className="form-actions-ruled">
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/assurances')}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : isEdit ? t('common.save') : t('common.create')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
