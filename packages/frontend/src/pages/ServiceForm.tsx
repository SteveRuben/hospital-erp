import { useState, useEffect } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { createService, updateService, getService, getServices } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { useBranding } from '../components/BrandingProvider';
import { t } from '../i18n';

interface Svc { id: number; nom: string; description?: string | null; parent_id?: number | null; prix?: number | string | null; poids?: number | null; code?: string | null; actif?: boolean; sous_services?: unknown[] }

export default function ServiceForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;
  const { showSnackbar } = useSnackbar();
  const { branding } = useBranding();
  const [form, setForm] = useState({ nom: '', description: '', parent_id: '', prix: '', poids: '', code: '', actif: true });
  const [services, setServices] = useState<Svc[]>([]);
  const [hasChildren, setHasChildren] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      getServices(),
      isEdit ? getService(Number(id)) : Promise.resolve(null),
    ]).then(([s, svc]) => {
      setServices(s.data as unknown as Svc[]);
      if (svc?.data) {
        const d = svc.data as unknown as Svc;
        setForm({
          nom: d.nom || '',
          description: d.description || '',
          parent_id: d.parent_id ? String(d.parent_id) : '',
          prix: d.prix != null ? String(Number(d.prix)) : '',
          poids: d.poids != null ? String(d.poids) : '',
          code: d.code || '',
          actif: d.actif !== false,
        });
        setHasChildren((d.sous_services?.length ?? 0) > 0);
      }
    }).catch(() => setError(t('common.load_error'))).finally(() => setLoading(false));
  }, [id, isEdit]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSaving(true);
    try {
      const payload = {
        nom: form.nom,
        description: form.description || null,
        parent_id: form.parent_id ? Number(form.parent_id) : null,
        prix: form.prix ? parseFloat(form.prix) : 0,
        poids: form.poids ? parseInt(form.poids, 10) : 0,
        code: form.code || null,
        actif: form.actif,
      };
      if (isEdit) await updateService(Number(id), payload);
      else await createService(payload);
      showSnackbar(isEdit ? t('services.saved') : t('services.created'), 'success');
      navigate('/app/services');
    } catch (err) { setError((err as { response?: { data?: { error?: string } } }).response?.data?.error || t('common.save_error')); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  // Only top-level departments can be parents, never this one.
  const parentOptions = services.filter(s => !s.parent_id && (!isEdit || s.id !== Number(id)));
  const title = isEdit ? t('services.edit_title') : t('services.new');

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/services">{t('services.title')}</Link><span className="breadcrumb-separator">/</span>
        <span>{title}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{title}</h1></div>

      {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{error}</span></div>}

      <div className="tile tile-roomy">
        <form onSubmit={handleSubmit}>
          <div className="grid-2">
            <div className="form-group"><label className="form-label" htmlFor="sf-name">{t('services.name')} *</label><input id="sf-name" type="text" className="form-input" value={form.nom} onChange={e => setForm({ ...form, nom: e.target.value })} required autoFocus placeholder={t('price_form.label_placeholder')} /></div>
            <div className="form-group"><label className="form-label" htmlFor="sf-code">{t('services.code')} <span className="text-muted label-hint">{t('common.optional')}</span></label><input id="sf-code" type="text" className="form-input" value={form.code} onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder={t('services.code_placeholder')} /></div>
          </div>

          <div className="form-group"><label className="form-label" htmlFor="sf-desc">{t('finance.description')}</label><textarea id="sf-desc" className="form-textarea" rows={2} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div>

          <div className="grid-3">
            <div className="form-group">
              <label className="form-label" htmlFor="sf-parent">{t('services.parent')}</label>
              <select id="sf-parent" className="form-select" value={form.parent_id} disabled={hasChildren} aria-describedby={hasChildren ? 'sf-parent-hint' : undefined} onChange={e => setForm({ ...form, parent_id: e.target.value })}>
                <option value="">{t('services.parent_none')}</option>
                {parentOptions.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
              </select>
              {/* Nesting is one level deep: a department with sub-departments stays top-level. */}
              {hasChildren && <p id="sf-parent-hint" className="text-muted text-small">{t('services.parent_locked')}</p>}
            </div>
            <div className="form-group"><label className="form-label" htmlFor="sf-price">{t('price_form.amount', { currency: branding.devise })}</label><input id="sf-price" type="number" className="form-input" value={form.prix} onChange={e => setForm({ ...form, prix: e.target.value })} placeholder="0" min="0" step="any" /></div>
            <div className="form-group"><label className="form-label" htmlFor="sf-weight">{t('services.weight_label')}</label><input id="sf-weight" type="number" className="form-input" value={form.poids} onChange={e => setForm({ ...form, poids: e.target.value })} placeholder="0" min="0" /></div>
          </div>

          {isEdit && (
            <div className="form-group">
              <label className="checkbox-label"><input type="checkbox" checked={form.actif} onChange={e => setForm({ ...form, actif: e.target.checked })} /> {t('services.active')}</label>
              <p className="text-muted text-small">{t('services.active_hint')}</p>
            </div>
          )}

          <div className="form-actions-ruled">
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/services')}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : isEdit ? t('common.save') : t('services.create')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
