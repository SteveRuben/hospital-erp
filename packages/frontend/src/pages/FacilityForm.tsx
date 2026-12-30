import { useState, useEffect } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { getFacilities, getFacility, createFacility, updateFacility } from '../services/api';
import type { Facility } from '../types';
import { useSnackbar } from '../components/Snackbar';
import { FACILITY_TYPES } from '../lib/facilityTypes';
import { t } from '../i18n';

const EMPTY = { nom: '', code: '', type_facility: 'hopital', parent_id: '', adresse: '', ville: '', telephone: '', email: '' };

export default function FacilityForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;
  const { showSnackbar } = useSnackbar();
  const [form, setForm] = useState(EMPTY);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [hasBranches, setHasBranches] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      getFacilities(),
      isEdit ? getFacility(Number(id)) : Promise.resolve(null),
    ]).then(([f, fac]) => {
      setFacilities(f.data);
      if (fac?.data) {
        const d = fac.data;
        setForm({
          nom: d.nom || '', code: d.code || '', type_facility: d.typeFacility || 'hopital',
          parent_id: d.parentId ? String(d.parentId) : '',
          adresse: d.adresse || '', ville: d.ville || '', telephone: d.telephone || '', email: d.email || '',
        });
        setHasBranches((d.children?.length ?? 0) > 0);
      }
    }).catch(() => setError(t('common.load_error'))).finally(() => setLoading(false));
  }, [id, isEdit]);

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSaving(true);
    try {
      const payload = {
        nom: form.nom, code: form.code || null, type_facility: form.type_facility,
        parent_id: form.parent_id ? Number(form.parent_id) : null,
        adresse: form.adresse || null, ville: form.ville || null, telephone: form.telephone || null, email: form.email || null,
      };
      if (isEdit) await updateFacility(Number(id), payload);
      else await createFacility(payload);
      showSnackbar(isEdit ? t('facilities.saved') : t('facilities.created'), 'success');
      navigate('/app/etablissements');
    } catch (err) { setError((err as { response?: { data?: { error?: string } } }).response?.data?.error || t('common.save_error')); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  // The list holds top-level facilities only (branches are nested), never this one.
  const parents = facilities.filter(f => !f.parentId && (!isEdit || f.id !== Number(id)));
  const title = isEdit ? t('facilities.edit_title') : t('facilities.new');

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/etablissements">{t('facilities.title')}</Link><span className="breadcrumb-separator">/</span>
        <span>{title}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{title}</h1></div>

      {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{error}</span></div>}

      <div className="tile tile-roomy">
        <form onSubmit={handleSubmit}>
          <div className="grid-2">
            <div className="form-group"><label className="form-label" htmlFor="ff-name">{t('pharmacy.name')} *</label><input id="ff-name" type="text" className="form-input" value={form.nom} onChange={set('nom')} required autoFocus placeholder={t('facilities.name_placeholder')} /></div>
            <div className="form-group"><label className="form-label" htmlFor="ff-code">{t('services.code')}</label><input id="ff-code" type="text" className="form-input" value={form.code} onChange={set('code')} placeholder={t('facilities.code_placeholder')} /></div>
          </div>

          <div className="grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="ff-type">{t('facilities.type')}</label>
              <select id="ff-type" className="form-select" value={form.type_facility} onChange={set('type_facility')}>
                {FACILITY_TYPES.map(v => <option key={v} value={v}>{t(`facilities.type.${v}`)}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ff-parent">{t('facilities.parent_label')}</label>
              <select id="ff-parent" className="form-select" value={form.parent_id} onChange={set('parent_id')} disabled={hasBranches} aria-describedby={hasBranches ? 'ff-parent-hint' : undefined}>
                <option value="">{t('facilities.parent_none')}</option>
                {parents.map(f => <option key={f.id} value={f.id}>{f.nom}</option>)}
              </select>
              {hasBranches && <p id="ff-parent-hint" className="text-muted text-small">{t('facilities.parent_locked')}</p>}
            </div>
          </div>

          <div className="form-group"><label className="form-label" htmlFor="ff-addr">{t('facilities.address')}</label><input id="ff-addr" type="text" className="form-input" value={form.adresse} onChange={set('adresse')} /></div>

          <div className="grid-3">
            <div className="form-group"><label className="form-label" htmlFor="ff-city">{t('search.city')}</label><input id="ff-city" type="text" className="form-input" value={form.ville} onChange={set('ville')} /></div>
            <div className="form-group"><label className="form-label" htmlFor="ff-tel">{t('billing.phone')}</label><input id="ff-tel" type="tel" className="form-input" value={form.telephone} onChange={set('telephone')} /></div>
            <div className="form-group"><label className="form-label" htmlFor="ff-mail">{t('facilities.email')}</label><input id="ff-mail" type="email" className="form-input" value={form.email} onChange={set('email')} /></div>
          </div>

          <div className="form-actions-ruled">
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/etablissements')}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : isEdit ? t('common.save') : t('facilities.create')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
