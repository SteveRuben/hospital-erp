import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSnackbar } from '../components/Snackbar';
import { useBranding } from '../components/BrandingProvider';
import api, { previewPrintTemplate } from '../services/api';
import { t } from '../i18n';

interface Setting { id: number; cle: string; valeur: string; description: string; categorie: string }
const SECTIONS = [
  { key: 'facture', enteteKey: 'entete_facture', piedKey: 'pied_facture' },
  { key: 'ordonnance', enteteKey: 'entete_ordonnance', piedKey: 'pied_ordonnance' },
  { key: 'labo', enteteKey: 'entete_labo', piedKey: 'pied_labo' },
] as const;
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

export default function Impressions() {
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const { showSnackbar } = useSnackbar();
  const { reload: reloadBranding } = useBranding();

  useEffect(() => { void loadSettings(); }, []);

  const loadSettings = async () => {
    try {
      const { data } = await api.get('/settings');
      const values = Object.fromEntries((data as Setting[]).map(s => [s.cle, s.valeur]));
      setSaved(values); setDrafts(values);
    } catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const dirty = (keys: readonly string[]) => keys.some(k => (drafts[k] ?? '') !== (saved[k] ?? ''));

  const saveSection = async (section: typeof SECTIONS[number]) => {
    const keys = [section.enteteKey, section.piedKey];
    setSaving(section.key);
    try {
      await api.put('/settings', keys.map(cle => ({ cle, valeur: drafts[cle] ?? '' })));
      showSnackbar(t('prints.saved', { doc: t(`prints.doc.${section.key}`) }), 'success');
      void loadSettings();
      reloadBranding();
    } catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
    finally { setSaving(''); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/configuration">{t('config.crumb')}</Link><span className="breadcrumb-separator">/</span>
        <span>{t('prints.title')}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{t('prints.title')}</h1></div>

      <section className="tile tile-padded mb-2">
        <h2 className="section-title">{t('prints.custom_title')}</h2>
        <p className="text-muted text-small mb-2">{t('prints.intro')}</p>
        <div className="d-flex gap-1 flex-wrap">
          {SECTIONS.map(s => <button key={s.key} className="btn-ghost btn-sm" onClick={() => previewPrintTemplate(s.key)}><i className="bi bi-eye"></i> {t('prints.preview_of', { doc: t(`prints.doc.${s.key}`) })}</button>)}
        </div>
      </section>

      {SECTIONS.map(section => {
        const doc = t(`prints.doc.${section.key}`);
        const isDirty = dirty([section.enteteKey, section.piedKey]);
        return (
          <section key={section.key} className="tile tile-padded mb-2">
            <div className="detail-head mb-2">
              <h2 className="section-title">{doc}</h2>
              {/* The preview uses the saved text, not what is being typed. */}
              <button className="btn-ghost btn-sm" onClick={() => previewPrintTemplate(section.key)} title={isDirty ? t('prints.preview_saved_hint') : undefined}><i className="bi bi-eye"></i> {t('prints.preview')}</button>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor={`pr-${section.key}-h`}>{t('prints.header')}</label>
              <textarea id={`pr-${section.key}-h`} className="form-textarea" rows={3} value={drafts[section.enteteKey] ?? ''} onChange={e => setDrafts({ ...drafts, [section.enteteKey]: e.target.value })} placeholder={t(`prints.hint.${section.key}.header`)} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor={`pr-${section.key}-f`}>{t('prints.footer')}</label>
              <textarea id={`pr-${section.key}-f`} className="form-textarea" rows={3} value={drafts[section.piedKey] ?? ''} onChange={e => setDrafts({ ...drafts, [section.piedKey]: e.target.value })} placeholder={t(`prints.hint.${section.key}.footer`)} />
            </div>
            <div className="d-flex align-center gap-2">
              <button className="btn-primary btn-sm" disabled={!isDirty || saving === section.key} onClick={() => saveSection(section)}>{saving === section.key ? t('common.saving') : t('prints.save', { doc })}</button>
              {isDirty && <span className="text-muted text-small" role="status">{t('agenda.unsaved')}</span>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
