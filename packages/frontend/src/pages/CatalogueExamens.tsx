import { useState, useEffect } from 'react';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { useBranding } from '../components/BrandingProvider';
import { formatMoney } from '../components/format';
import api, { getTarifsByCategorie } from '../services/api';
import { t } from '../i18n';

/**
 * Unified catalog for lab exam types + their pricing.
 *
 * Before this page, two disjoint surfaces had to be kept in sync by hand:
 *   1. Configuration → Listes de référence → "Types d'examen labo" — just
 *      the libellé list with no price information.
 *   2. Facturation → Tarifs (filtered to categorie='examen') — code +
 *      libellé + montant, but living in a generic-tariff page that does
 *      not surface the lab context.
 *
 * The auto-fill on the ExamenForm only works when the tariff's libellé
 * matches the type the user picked, so the duplication was a frequent
 * source of "le montant ne se remplit pas" complaints.
 *
 * This page is the single source of truth: each row is a tariff in the
 * 'examen' category — adding here makes the entry available both as a
 * type suggestion in the exam-creation combobox AND as the price to
 * auto-fill montant.
 */

interface CatalogEntry { id: number; code: string; libelle: string; categorie: string; montant: number | string; actif?: boolean }

const emptyForm = { code: '', libelle: '', montant: '' };
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

/** Code suggested from the label while creating, e.g. "Glycémie à jeun" → EXM-GLY-A-JEU.
 *  Accents are folded first (they used to be dropped: "GLYCMIE"). */
export function suggestExamCode(libelle: string): string {
  const initials = libelle
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w.slice(0, 3))
    .join('-')
    .slice(0, 16);
  return initials ? `EXM-${initials}` : 'EXM-';
}

export default function CatalogueExamens() {
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const { branding } = useBranding();
  const money = (n: number) => formatMoney(n, branding.devise);
  const [items, setItems] = useState<CatalogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<CatalogEntry | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [search, setSearch] = useState('');

  useEffect(() => { void load(); }, []);

  const load = async () => {
    setLoading(true);
    try { const { data } = await getTarifsByCategorie('examen'); setItems(data as unknown as CatalogEntry[]); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const startCreate = () => { setEditing(null); setForm(emptyForm); };
  const startEdit = (it: CatalogEntry) => { setEditing(it); setForm({ code: it.code, libelle: it.libelle, montant: String(it.montant ?? '') }); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.libelle.trim()) { showSnackbar(t('catalog.label_required'), 'warning'); return; }
    if (!form.code.trim()) { showSnackbar(t('catalog.code_required'), 'warning'); return; }
    const montant = form.montant === '' ? 0 : Number(form.montant);
    if (!Number.isFinite(montant) || montant < 0) { showSnackbar(t('catalog.bad_amount'), 'warning'); return; }
    const body = { code: form.code.trim(), libelle: form.libelle.trim(), categorie: 'examen', montant };
    setSaving(true);
    try {
      if (editing) { await api.put(`/facturation/tarifs/${editing.id}`, body); showSnackbar(t('catalog.saved'), 'success'); }
      else { await api.post('/facturation/tarifs', body); showSnackbar(t('catalog.added'), 'success'); }
      startCreate();
      void load();
    } catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
    finally { setSaving(false); }
  };

  const handleDelete = async (it: CatalogEntry) => {
    const ok = await confirm({ title: t('catalog.delete_title'), message: t('catalog.delete_message', { name: it.libelle }), confirmLabel: t('common.delete'), variant: 'danger' });
    if (!ok) return;
    try { await api.delete(`/facturation/tarifs/${it.id}`); showSnackbar(t('catalog.deleted'), 'success'); if (editing?.id === it.id) startCreate(); void load(); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const q = search.trim().toLowerCase();
  const filtered = q ? items.filter(it => it.libelle.toLowerCase().includes(q) || it.code.toLowerCase().includes(q)) : items;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('catalog.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('catalog.title')}</h1></div>
      <p className="text-muted text-small mb-2">{t('catalog.intro')}</p>

      <div className="catalog-layout">
        <section className="tile tile-padded">
          <div className="detail-head mb-1">
            <input type="search" className="form-input field-narrow" aria-label={t('catalog.search')} placeholder={t('catalog.search')} value={search} onChange={e => setSearch(e.target.value)} />
            <span className="text-muted text-small" aria-live="polite">{t('catalog.count', { n: filtered.length })}</span>
          </div>
          {loading ? <div className="text-muted text-small">{t('common.loading')}</div>
            : filtered.length === 0 ? (
              <div className="table-empty"><i className="bi bi-eyedropper"></i>{items.length === 0 ? t('catalog.empty') : t('catalog.no_match')}</div>
            ) : (
              <table className="data-table">
                <thead><tr><th>{t('services.code')}</th><th>{t('billing.label')}</th><th>{t('catalog.price')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
                <tbody>
                  {filtered.map(it => (
                    <tr key={it.id} className={editing?.id === it.id ? 'row-selected' : undefined} aria-current={editing?.id === it.id ? 'true' : undefined}>
                      <td className="mono">{it.code}</td>
                      <td className="fw-600">{it.libelle}</td>
                      <td>{money(Number(it.montant))}</td>
                      <td className="nowrap">
                        <button className="btn-icon" title={t('common.edit')} aria-label={`${t('common.edit')} ${it.libelle}`} onClick={() => startEdit(it)}><i className="bi bi-pencil"></i></button>
                        <button className="btn-icon" title={t('common.delete')} aria-label={`${t('common.delete')} ${it.libelle}`} onClick={() => handleDelete(it)}><i className="bi bi-trash"></i></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
        </section>

        <section className="tile tile-padded">
          <div className="detail-head mb-1">
            <h2 className="section-title">{editing ? t('catalog.edit_title') : t('catalog.new_title')}</h2>
            {editing && <button className="btn-ghost btn-sm" onClick={startCreate}><i className="bi bi-plus"></i> {t('catalog.new_short')}</button>}
          </div>
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label" htmlFor="ce-label">{t('billing.label')} *</label>
              <input id="ce-label" type="text" className="form-input" value={form.libelle} required
                onChange={e => {
                  const lib = e.target.value;
                  // Suggest the code while creating; leave it alone when editing or once typed by hand.
                  setForm(f => ({ ...f, libelle: lib, code: !editing && (f.code === '' || f.code === suggestExamCode(f.libelle)) ? suggestExamCode(lib) : f.code }));
                }}
                placeholder={t('catalog.label_placeholder')} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ce-code">{t('services.code')} *</label>
              <input id="ce-code" type="text" className="form-input mono" value={form.code} onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="EXM-GLY" required aria-describedby="ce-code-hint" />
              <p id="ce-code-hint" className="text-muted text-small">{t('catalog.code_hint')}</p>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="ce-price">{t('price_form.amount', { currency: branding.devise })} *</label>
              <input id="ce-price" type="number" className="form-input" value={form.montant} onChange={e => setForm({ ...form, montant: e.target.value })} placeholder="0" min={0} step="any" required />
            </div>
            <div className="form-actions-inline">
              {editing && <button type="button" className="btn-secondary" onClick={startCreate}>{t('common.cancel')}</button>}
              <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : editing ? t('common.save') : t('catalog.add')}</button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
