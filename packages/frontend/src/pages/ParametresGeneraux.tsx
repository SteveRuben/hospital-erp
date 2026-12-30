import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSnackbar } from '../components/Snackbar';
import { useBranding } from '../components/BrandingProvider';
import api from '../services/api';
import { t } from '../i18n';

interface Setting { id: number; cle: string; valeur: string; description: string; categorie: string }
const CATS = ['general', 'patients', 'lits', 'services', 'securite', 'paiement', 'coordonnees', 'legal', 'impressions', 'retention', 'branding'];
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

export default function ParametresGeneraux() {
  const [settings, setSettings] = useState<Setting[]>([]);
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState<{ cle: string; valeur: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const { showSnackbar } = useSnackbar();
  const { reload: reloadBranding } = useBranding();

  useEffect(() => { void loadSettings(); }, []);

  const loadSettings = async () => {
    try { const { data } = await api.get('/settings'); setSettings(data); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const save = async () => {
    if (!edit) return;
    setSaving(true);
    try {
      await api.put(`/settings/${encodeURIComponent(edit.cle)}`, { valeur: edit.valeur });
      showSnackbar(t('settings.saved'), 'success');
      setEdit(null);
      void loadSettings();
      reloadBranding(); // name, currency, theme… show up without a reload
    } catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const grouped = settings.reduce<Record<string, Setting[]>>((acc, s) => {
    (acc[s.categorie || 'general'] ||= []).push(s);
    return acc;
  }, {});

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/configuration">{t('config.crumb')}</Link><span className="breadcrumb-separator">/</span>
        <span>{t('settings.title')}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{t('settings.title')}</h1></div>

      {Object.entries(grouped).map(([cat, items]) => (
        <section key={cat} className="tile tile-padded mb-2">
          <h2 className="section-title accent-title">{CATS.includes(cat) ? t(`settings.cat.${cat}`) : cat}</h2>
          <table className="data-table">
            <thead><tr><th>{t('settings.key')}</th><th>{t('settings.value')}</th><th>{t('finance.description')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
            <tbody>
              {items.map(s => (
                <tr key={s.cle}>
                  <td className="fw-600 mono">{s.cle}</td>
                  <td>
                    {edit?.cle === s.cle ? (
                      <form className="input-with-action" onSubmit={e => { e.preventDefault(); void save(); }}>
                        <input type="text" className="form-input" aria-label={t('settings.value_of', { key: s.cle })} value={edit.valeur} autoFocus
                          onChange={e => setEdit({ ...edit, valeur: e.target.value })} onKeyDown={e => { if (e.key === 'Escape') setEdit(null); }} />
                        <button type="submit" className="btn-primary btn-sm" disabled={saving} title={t('common.save')} aria-label={t('common.save')}><i className="bi bi-check-lg"></i></button>
                        <button type="button" className="btn-ghost btn-sm" onClick={() => setEdit(null)} title={t('common.cancel')} aria-label={t('common.cancel')}><i className="bi bi-x-lg"></i></button>
                      </form>
                    ) : (
                      <span className="cell-ellipsis inline-ellipsis" title={s.valeur}>{s.valeur}</span>
                    )}
                  </td>
                  <td className="text-muted text-small">{s.description}</td>
                  <td>{edit?.cle !== s.cle && <button className="btn-icon" onClick={() => setEdit({ cle: s.cle, valeur: s.valeur })} title={t('common.edit')} aria-label={`${t('common.edit')} ${s.cle}`}><i className="bi bi-pencil"></i></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
