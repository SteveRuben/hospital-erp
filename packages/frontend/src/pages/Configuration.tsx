import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useSnackbar } from '../components/Snackbar';
import { useBranding } from '../components/BrandingProvider';
import api, { uploadLogo, deleteLogo } from '../services/api';
import { intlLocale, t } from '../i18n';

// Same keys as the backend VALID_THEMES; swatch colours live in index.css (.swatch-<key>).
const THEMES = ['cds-blue', 'medical-green', 'royal-purple', 'coral', 'teal', 'slate'] as const;
const DEVISES = ['XOF', 'XAF', 'CDF', 'GNF', 'MGA', 'NGN', 'GHS', 'MAD', 'TND', 'DZD', 'EUR', 'USD', 'CAD', 'CHF', 'GBP'];
const PAYS = ['CM', 'CI', 'SN', 'BJ', 'TG', 'BF', 'ML', 'NE', 'GA', 'CG', 'CD', 'GN', 'TD', 'CF', 'GQ', 'MG', 'MA', 'TN', 'DZ', 'FR', 'BE', 'CA', 'CH'];

interface Setting { id: number; cle: string; valeur: string; description: string; categorie: string }
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

/** Names in the user's language (Intl), falling back to the code. */
function displayName(type: 'currency' | 'region', code: string): string {
  try { return new Intl.DisplayNames([intlLocale()], { type }).of(code) || code; } catch { return code; }
}

const COORDONNEES = ['adresse_etablissement', 'ville_etablissement', 'pays_etablissement', 'telephone_etablissement', 'email_etablissement'] as const;
const LEGAL = ['numero_agrement', 'directeur_etablissement'] as const;
const FIELD_TYPE: Record<string, string> = { telephone_etablissement: 'tel', email_etablissement: 'email' };

export default function Configuration() {
  const [tab, setTab] = useState<'branding' | 'coordonnees'>('branding');
  const [loading, setLoading] = useState(true);
  const { showSnackbar } = useSnackbar();
  const { branding, reload: reloadBranding } = useBranding();
  const [nomDraft, setNomDraft] = useState('');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [saving, setSaving] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  useEffect(() => { setNomDraft(branding.nom_etablissement); }, [branding.nom_etablissement]);
  useEffect(() => { void loadSettings(); }, []);

  const loadSettings = async () => {
    try {
      const { data } = await api.get('/settings');
      setDrafts(Object.fromEntries((data as Setting[]).map(s => [s.cle, s.valeur])));
    } catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const draft = (k: string) => drafts[k] ?? '';
  // The currency select used to show XOF for an unset value but skip it on
  // save, so what was displayed was never stored: save what is displayed.
  const devise = drafts.devise || branding.devise || 'XOF';

  const saveBatch = async (id: string, entries: Array<{ cle: string; valeur: string }>, label: string) => {
    setSaving(id);
    try {
      await api.put('/settings', entries);
      showSnackbar(t('config.saved', { what: label }), 'success');
      void loadSettings();
      await reloadBranding();
    } catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
    finally { setSaving(''); }
  };
  const saveKeys = (id: string, keys: readonly string[], label: string) => saveBatch(id, keys.map(cle => ({ cle, valeur: draft(cle) })), label);

  const saveOne = async (cle: string, valeur: string, okMsg: string) => {
    setSaving(cle);
    try { await api.put(`/settings/${cle}`, { valeur }); await reloadBranding(); showSnackbar(okMsg, 'success'); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
    finally { setSaving(''); }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { showSnackbar(t('config.logo_too_big'), 'warning'); e.target.value = ''; return; }
    setUploadingLogo(true);
    try { await uploadLogo(file); await reloadBranding(); showSnackbar(t('config.logo_saved'), 'success'); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
    finally { setUploadingLogo(false); e.target.value = ''; }
  };

  const handleLogoDelete = async () => {
    try { await deleteLogo(); await reloadBranding(); showSnackbar(t('config.logo_deleted'), 'success'); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const field = (k: string) => (
    <div className="form-group" key={k}>
      <label className="form-label" htmlFor={`cf-${k}`}>{t(`config.field.${k}`)}</label>
      <input id={`cf-${k}`} type={FIELD_TYPE[k] || 'text'} className="form-input" value={draft(k)} onChange={e => setDrafts({ ...drafts, [k]: e.target.value })} placeholder={t(`config.placeholder.${k}`)} />
    </div>
  );

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('config.crumb')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('config.crumb')}</h1></div>

      <nav className="tile config-links mb-3" aria-label={t('config.more')}>
        {[
          { to: '/app/impressions', icon: 'bi-printer', key: 'prints' },
          { to: '/app/parametres-generaux', icon: 'bi-sliders', key: 'settings' },
          { to: '/app/listes-reference', icon: 'bi-list-ul', key: 'lists' },
        ].map(l => (
          <Link key={l.to} to={l.to} className="tile tile-clickable config-link">
            <i className={`bi ${l.icon} icon-accent`} aria-hidden="true"></i>
            <span><span className="config-link-title">{t(`config.link.${l.key}`)}</span><span className="text-muted text-small">{t(`config.link.${l.key}.desc`)}</span></span>
          </Link>
        ))}
      </nav>

      <div className="tabs tabs-scroll mb-2" role="tablist">
        <button role="tab" aria-selected={tab === 'branding'} className={`tab-item ${tab === 'branding' ? 'active' : ''}`} onClick={() => setTab('branding')}>{t('config.tab.branding')}</button>
        <button role="tab" aria-selected={tab === 'coordonnees'} className={`tab-item ${tab === 'coordonnees' ? 'active' : ''}`} onClick={() => setTab('coordonnees')}>{t('config.tab.contact')}</button>
      </div>

      {tab === 'coordonnees' && (
        <div>
          <section className="tile tile-padded mb-2">
            <h2 className="section-title">{t('config.contact_title')}</h2>
            <p className="text-muted text-small mb-2">{t('config.contact_hint')}</p>
            <div className="auto-grid mb-2">{COORDONNEES.map(field)}</div>
            <button className="btn-primary" disabled={saving === 'contact'} onClick={() => saveKeys('contact', COORDONNEES, t('config.tab.contact'))}>{saving === 'contact' ? t('common.saving') : t('config.save_contact')}</button>
          </section>

          <section className="tile tile-padded mb-2">
            <h2 className="section-title">{t('config.regional_title')}</h2>
            <p className="text-muted text-small mb-2">{t('config.regional_hint')}</p>
            <div className="auto-grid mb-2">
              <div className="form-group">
                <label className="form-label" htmlFor="cf-pays">{t('config.country_code')}</label>
                <select id="cf-pays" className="form-select" value={draft('code_pays')} onChange={e => setDrafts({ ...drafts, code_pays: e.target.value })}>
                  <option value="">{t('config.no_country')}</option>
                  {PAYS.map(c => <option key={c} value={c}>{displayName('region', c)} ({c})</option>)}
                  {draft('code_pays') && !PAYS.includes(draft('code_pays')) && <option value={draft('code_pays')}>{draft('code_pays')}</option>}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="cf-devise">{t('config.currency')}</label>
                <select id="cf-devise" className="form-select" value={devise} onChange={e => setDrafts({ ...drafts, devise: e.target.value })}>
                  {DEVISES.map(c => <option key={c} value={c}>{c} — {displayName('currency', c)}</option>)}
                  {!DEVISES.includes(devise) && <option value={devise}>{devise}</option>}
                </select>
              </div>
            </div>
            <button className="btn-primary" disabled={saving === 'regional'} onClick={() => saveBatch('regional', [{ cle: 'code_pays', valeur: draft('code_pays') }, { cle: 'devise', valeur: devise }], t('config.regional_title'))}>{saving === 'regional' ? t('common.saving') : t('config.save_regional')}</button>
          </section>

          <section className="tile tile-padded">
            <h2 className="section-title">{t('config.legal_title')}</h2>
            <p className="text-muted text-small mb-2">{t('config.legal_hint')}</p>
            <div className="auto-grid mb-2">{LEGAL.map(field)}</div>
            <button className="btn-primary" disabled={saving === 'legal'} onClick={() => saveKeys('legal', LEGAL, t('config.legal_title'))}>{saving === 'legal' ? t('common.saving') : t('config.save_legal')}</button>
          </section>
        </div>
      )}

      {tab === 'branding' && (
        <div>
          <section className="tile tile-padded mb-2">
            <h2 className="section-title"><label htmlFor="cf-nom">{t('config.name_title')}</label></h2>
            <p className="text-muted text-small mb-2">{t('config.name_hint')}</p>
            <form className="input-with-action form-narrow" onSubmit={e => { e.preventDefault(); if (!nomDraft.trim()) { showSnackbar(t('config.name_required'), 'warning'); return; } void saveOne('nom_etablissement', nomDraft.trim(), t('config.name_saved')); }}>
              <input id="cf-nom" type="text" className="form-input" value={nomDraft} onChange={e => setNomDraft(e.target.value)} placeholder={t('config.name_placeholder')} />
              <button type="submit" className="btn-primary" disabled={nomDraft.trim() === branding.nom_etablissement || saving === 'nom_etablissement'}>{t('common.save')}</button>
            </form>
          </section>

          <section className="tile tile-padded mb-2">
            <h2 className="section-title">{t('config.logo_title')}</h2>
            <p className="text-muted text-small mb-2">{t('config.logo_hint')}</p>
            <div className="d-flex align-center gap-2 flex-wrap">
              <div className="logo-box">
                {branding.logo_url ? <img src={branding.logo_url} alt={t('config.logo_current')} /> : <i className="bi bi-image text-muted" aria-hidden="true"></i>}
              </div>
              <div className="d-flex gap-1">
                <label className={`btn-primary btn-sm file-button ${uploadingLogo ? 'is-disabled' : ''}`}>
                  <i className="bi bi-upload"></i> {uploadingLogo ? t('config.uploading') : branding.logo_url ? t('config.replace') : t('config.upload')}
                  <input type="file" className="sr-only" accept="image/png,image/jpeg,image/svg+xml,image/webp" onChange={handleLogoUpload} disabled={uploadingLogo} />
                </label>
                {branding.logo_url && <button className="btn-ghost btn-sm" onClick={handleLogoDelete}><i className="bi bi-trash"></i> {t('common.delete')}</button>}
              </div>
            </div>
          </section>

          <section className="tile tile-padded">
            <h2 className="section-title">{t('config.theme_title')}</h2>
            <p className="text-muted text-small mb-2">{t('config.theme_hint')}</p>
            <div className="theme-grid" role="radiogroup" aria-label={t('config.theme_title')}>
              {THEMES.map(key => {
                const active = branding.theme === key;
                return (
                  <button key={key} type="button" role="radio" aria-checked={active} className={`theme-option swatch-${key} ${active ? 'theme-option-active' : ''}`} onClick={() => saveOne('theme', key, t('config.theme_saved'))}>
                    <span className="theme-swatches" aria-hidden="true"><span className="swatch-header"></span><span className="swatch-accent"></span></span>
                    <span className="theme-name">{t(`config.theme.${key}`)}{active && <i className="bi bi-check-circle-fill swatch-check" aria-hidden="true"></i>}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
