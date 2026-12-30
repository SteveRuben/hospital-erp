import { useState, useEffect } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import api, { createMedicament, updateMedicament } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { t } from '../i18n';

interface RefItem { code: string; libelle: string }

// Used only when the reference list is empty; stored as the displayed label.
const FORME_KEYS = ['comprime', 'capsule', 'sirop', 'injection', 'pommade', 'autre'];

export default function PharmacieMedicamentForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;
  const { showSnackbar } = useSnackbar();
  const [form, setForm] = useState({
    nom: '', dci: '', forme: '', dosage_standard: '', code_barre: '', categorie: '', prix_unitaire: '',
  });
  const [formes, setFormes] = useState<RefItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      api.get('/reference-lists/forme_pharmaceutique').catch(() => ({ data: [] as RefItem[] })),
      isEdit ? api.get(`/pharmacie/medicaments/${id}`) : Promise.resolve(null),
    ]).then(([refRes, medRes]) => {
      setFormes(refRes.data);
      if (medRes?.data) {
        const d = medRes.data as Record<string, string | number | null>;
        setForm({
          nom: String(d.nom ?? ''),
          dci: String(d.dci ?? ''),
          forme: String(d.forme ?? ''),
          dosage_standard: String(d.dosage_standard ?? ''),
          code_barre: String(d.code_barre ?? ''),
          categorie: String(d.categorie ?? ''),
          prix_unitaire: d.prix_unitaire != null ? String(d.prix_unitaire) : '',
        });
      }
    }).catch(() => setError(t('common.load_error'))).finally(() => setLoading(false));
  }, [id, isEdit]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSaving(true);
    try {
      const payload = {
        nom: form.nom,
        dci: form.dci || null,
        forme: form.forme || null,
        dosage_standard: form.dosage_standard || null,
        code_barre: form.code_barre || null,
        categorie: form.categorie || null,
        prix_unitaire: form.prix_unitaire ? parseFloat(form.prix_unitaire) : null,
      };
      if (isEdit) await updateMedicament(Number(id), payload);
      else await createMedicament(payload);
      showSnackbar(isEdit ? t('medicine_form.saved') : t('medicine_form.created'), 'success');
      navigate('/app/pharmacie');
    } catch (err) { setError((err as { response?: { data?: { error?: string } } }).response?.data?.error || t('common.save_error')); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const title = isEdit ? t('medicine_form.edit_title') : t('pharmacy.new_medicine');

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/pharmacie">{t('pharmacy.title')}</Link><span className="breadcrumb-separator">/</span>
        <span>{title}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{title}</h1></div>

      {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{error}</span></div>}

      <div className="tile tile-roomy">
        <form onSubmit={handleSubmit}>
          <div className="grid-2">
            <div className="form-group"><label className="form-label" htmlFor="mf-name">{t('pharmacy.name')} *</label><input id="mf-name" type="text" className="form-input" value={form.nom} onChange={e => setForm({ ...form, nom: e.target.value })} required autoFocus placeholder={t('medicine_form.name_placeholder')} /></div>
            <div className="form-group"><label className="form-label" htmlFor="mf-inn">{t('medicine_form.inn')}</label><input id="mf-inn" type="text" className="form-input" value={form.dci} onChange={e => setForm({ ...form, dci: e.target.value })} placeholder={t('medicine_form.name_placeholder')} /></div>
          </div>

          <div className="grid-3">
            <div className="form-group">
              <label className="form-label" htmlFor="mf-form">{t('pharmacy.form')}</label>
              <select id="mf-form" className="form-select" value={form.forme} onChange={e => setForm({ ...form, forme: e.target.value })}>
                <option value="">{t('common.select')}</option>
                {formes.length > 0
                  ? formes.map(f => <option key={f.code} value={f.libelle}>{f.libelle}</option>)
                  : FORME_KEYS.map(k => <option key={k} value={t(`medicine_form.form.${k}`)}>{t(`medicine_form.form.${k}`)}</option>)}
                {form.forme && !formes.some(f => f.libelle === form.forme) && !FORME_KEYS.some(k => t(`medicine_form.form.${k}`) === form.forme) && <option value={form.forme}>{form.forme}</option>}
              </select>
            </div>
            <div className="form-group"><label className="form-label" htmlFor="mf-dose">{t('medicine_form.dosage')}</label><input id="mf-dose" type="text" className="form-input" value={form.dosage_standard} onChange={e => setForm({ ...form, dosage_standard: e.target.value })} placeholder={t('orders.dosage_placeholder')} /></div>
            <div className="form-group"><label className="form-label" htmlFor="mf-price">{t('billing.unit_price')}</label><input id="mf-price" type="number" className="form-input" value={form.prix_unitaire} onChange={e => setForm({ ...form, prix_unitaire: e.target.value })} placeholder="0" min="0" step="1" /></div>
          </div>

          <div className="grid-2">
            <div className="form-group"><label className="form-label" htmlFor="mf-cat">{t('billing.category')}</label><input id="mf-cat" type="text" className="form-input" value={form.categorie} onChange={e => setForm({ ...form, categorie: e.target.value })} placeholder={t('medicine_form.category_placeholder')} /></div>
            <div className="form-group"><label className="form-label" htmlFor="mf-code">{t('medicine_form.barcode')}</label><input id="mf-code" type="text" className="form-input" value={form.code_barre} onChange={e => setForm({ ...form, code_barre: e.target.value })} placeholder={t('medicine_form.barcode_placeholder')} /></div>
          </div>

          <div className="form-actions-ruled">
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/pharmacie')}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : isEdit ? t('common.save') : t('medicine_form.create')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
