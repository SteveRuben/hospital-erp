import { useState, useEffect } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { getTarifs, createTarif, updateTarif } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { useBranding } from '../components/BrandingProvider';
import { t } from '../i18n';

interface Tarif { id: number; code: string | null; libelle: string | null; categorie: string | null; montant: number | string | null }
const FREE = '__free__';

export default function TarifForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;
  const { showSnackbar } = useSnackbar();
  const { branding } = useBranding();
  const [form, setForm] = useState({ code: '', libelle: '', categorie: '', montant: '' });
  const [categories, setCategories] = useState<string[]>([]);
  const [useFreeText, setUseFreeText] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getTarifs().then(({ data }) => {
      const rows = data as Tarif[];
      const cats = [...new Set(rows.map(r => r.categorie).filter((c): c is string => !!c))];
      setCategories(cats);
      if (isEdit) {
        const found = rows.find(r => String(r.id) === id);
        if (found) {
          // A price of 0 used to come back empty ("montant ? …").
          setForm({ code: found.code || '', libelle: found.libelle || '', categorie: found.categorie || '', montant: found.montant != null ? String(found.montant) : '' });
          if (found.categorie && !cats.includes(found.categorie)) setUseFreeText(true);
        } else setError(t('price_form.not_found'));
      }
    }).catch(() => setError(t('common.load_error'))).finally(() => setLoading(false));
  }, [id, isEdit]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSaving(true);
    try {
      const payload = { code: form.code, libelle: form.libelle, categorie: form.categorie, montant: parseFloat(form.montant) };
      if (isEdit) await updateTarif(Number(id), payload);
      else await createTarif(payload);
      showSnackbar(isEdit ? t('price_form.saved') : t('price_form.created'), 'success');
      navigate('/app/facturation');
    } catch (err) { setError((err as { response?: { data?: { error?: string } } }).response?.data?.error || t('common.save_error')); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const title = isEdit ? t('price_form.edit_title') : t('price_form.new_title');

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/facturation">{t('billing.title')}</Link><span className="breadcrumb-separator">/</span>
        <span>{title}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{title}</h1></div>

      {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{error}</span></div>}

      <div className="tile tile-roomy">
        <form onSubmit={handleSubmit}>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="tf-code">{t('billing.code')} *</label>
              <input id="tf-code" type="text" className="form-input" value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} required autoFocus placeholder={t('price_form.code_placeholder')} />
            </div>
            <div className="form-group">
              {/* The hospital's own currency (it said XOF everywhere). */}
              <label className="form-label" htmlFor="tf-amount">{t('price_form.amount', { currency: branding.devise })} *</label>
              <input id="tf-amount" type="number" className="form-input" value={form.montant} onChange={e => setForm({ ...form, montant: e.target.value })} required min="0" step="any" placeholder="0" />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="tf-label">{t('billing.label')} *</label>
            <input id="tf-label" type="text" className="form-input" value={form.libelle} onChange={e => setForm({ ...form, libelle: e.target.value })} required placeholder={t('price_form.label_placeholder')} />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="tf-cat">{t('billing.category')} *</label>
            {categories.length > 0 && !useFreeText ? (
              <select id="tf-cat" className="form-select" value={form.categorie} onChange={e => {
                if (e.target.value === FREE) { setUseFreeText(true); setForm({ ...form, categorie: '' }); }
                else setForm({ ...form, categorie: e.target.value });
              }} required>
                <option value="">{t('common.select')}</option>
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
                <option value={FREE}>{t('price_form.other_category')}</option>
              </select>
            ) : (
              <div className="input-with-action">
                <input id="tf-cat" type="text" className="form-input" value={form.categorie} onChange={e => setForm({ ...form, categorie: e.target.value })} required placeholder={t('price_form.category_placeholder')} />
                {categories.length > 0 && (
                  <button type="button" className="btn-ghost btn-sm" onClick={() => { setUseFreeText(false); setForm({ ...form, categorie: '' }); }}>
                    <i className="bi bi-arrow-left"></i> {t('price_form.back_to_list')}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="form-actions-ruled">
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/facturation')}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : isEdit ? t('common.save') : t('price_form.create')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
