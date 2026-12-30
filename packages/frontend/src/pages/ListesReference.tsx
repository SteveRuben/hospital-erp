import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import api, { exportReferenceList } from '../services/api';
import { t } from '../i18n';

interface RefItem { id: number; categorie: string; code: string; libelle: string; actif: boolean; par_defaut: boolean; ordre: number; parent_code: string | null }

const CATEGORIES: Array<{ code: string; icon: string; redirect?: string }> = [
  { code: 'pays', icon: 'bi-globe' }, { code: 'ville', icon: 'bi-geo-alt' }, { code: 'pavillon', icon: 'bi-hospital' },
  { code: 'service', icon: 'bi-building', redirect: '/app/services' }, { code: 'specialite', icon: 'bi-heart-pulse' },
  { code: 'mode_paiement', icon: 'bi-cash' }, { code: 'type_examen', icon: 'bi-eyedropper' }, { code: 'type_imagerie', icon: 'bi-image' },
  { code: 'type_visite', icon: 'bi-door-open' }, { code: 'type_acte', icon: 'bi-receipt' }, { code: 'type_depense', icon: 'bi-wallet2' },
  { code: 'type_programme', icon: 'bi-heart-pulse' }, { code: 'forme_pharmaceutique', icon: 'bi-capsule' },
  { code: 'concept_classe', icon: 'bi-book-half' }, { code: 'medicaments', icon: 'bi-capsule' },
];
// Cities hang under countries (another category); other lists nest within themselves.
const CROSS_PARENT: Record<string, string> = { ville: 'pays' };
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;
type Snack = (msg: string, type: 'success' | 'error' | 'warning' | 'info') => void;

export default function ListesReference() {
  const navigate = useNavigate();
  const [selectedCat, setSelectedCat] = useState('pays');
  const [items, setItems] = useState<RefItem[]>([]);
  const [showImport, setShowImport] = useState(false);
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();

  useEffect(() => { void loadItems(); setShowImport(false); }, [selectedCat]);

  const loadItems = async () => {
    if (selectedCat === 'medicaments') { setItems([]); return; }
    try { const { data } = await api.get(`/reference-lists/${selectedCat}?all=true`); setItems(data); }
    catch { setItems([]); showSnackbar(t('common.load_error'), 'error'); }
  };

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) showSnackbar(ok, 'success'); void loadItems(); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };
  const actions: ItemActions = {
    add: (body) => run(() => api.post(`/reference-lists/${selectedCat}`, body), t('reflists.added')),
    toggle: (code) => run(() => api.patch(`/reference-lists/${selectedCat}/${encodeURIComponent(code)}/toggle`)),
    setDefault: (code) => run(() => api.put(`/reference-lists/${selectedCat}/${encodeURIComponent(code)}`, { par_defaut: true }), t('reflists.default_set')),
    remove: async (item) => {
      if (!(await confirm({ message: t('reflists.delete_confirm', { name: item.libelle, code: item.code }), variant: 'danger', confirmLabel: t('common.delete') }))) return;
      await run(() => api.delete(`/reference-lists/${selectedCat}/${encodeURIComponent(item.code)}`), t('reflists.deleted'));
    },
  };

  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    const meds = selectedCat === 'medicaments';
    try {
      const { data } = await api.post(meds ? '/pharmacie/import' : `/reference-lists/${selectedCat}/import`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      const errors = Array.isArray(data.errors) ? data.errors.length : 0;
      showSnackbar(errors ? t('reflists.imported_with_errors', { n: data.imported ?? 0, errors }) : t('reflists.imported', { n: data.imported ?? 0 }), errors ? 'warning' : 'success');
      setShowImport(false);
      if (!meds) void loadItems();
    } catch (err) { showSnackbar(errorOf(err) || t('reflists.import_error'), 'error'); }
  };

  const catLabel = (c: string) => t(`reflists.cat.${c}`);

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/configuration">{t('config.crumb')}</Link><span className="breadcrumb-separator">/</span>
        <span>{t('config.link.lists')}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{t('config.link.lists')}</h1></div>

      <div className="grid-sidebar">
        <nav className="tile tile-padded" aria-label={t('reflists.categories')}>
          <h2 className="group-heading">{t('reflists.categories')}</h2>
          <ul className="cat-list">
            {CATEGORIES.map(cat => (
              <li key={cat.code}>
                <button type="button" className={`cat-item ${selectedCat === cat.code ? 'cat-item-active' : ''}`} aria-current={selectedCat === cat.code ? 'true' : undefined}
                  onClick={() => (cat.redirect ? navigate(cat.redirect) : setSelectedCat(cat.code))} title={cat.redirect ? t('reflists.managed_in_services') : undefined}>
                  <i className={`bi ${cat.icon}`} aria-hidden="true"></i> {catLabel(cat.code)}
                  {cat.redirect && <i className="bi bi-box-arrow-up-right cat-external" aria-hidden="true"></i>}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <section className="tile tile-padded">
          <div className="detail-head mb-2">
            <h2 className="section-title">{catLabel(selectedCat)}</h2>
            <div className="d-flex gap-1">
              {selectedCat !== 'medicaments' && <button className="btn-ghost btn-sm" onClick={() => exportReferenceList(selectedCat)}><i className="bi bi-download"></i> {t('reflists.export')}</button>}
              <button className="btn-ghost btn-sm" aria-expanded={showImport} onClick={() => setShowImport(!showImport)}><i className="bi bi-upload"></i> {t('reflists.import_csv')}</button>
            </div>
          </div>

          {showImport && (
            <div className="notification notification-info mb-2 import-bar">
              <span className="text-small">{t('reflists.csv_format')} <code>{selectedCat === 'medicaments' ? 'nom;dci;forme;dosage;categorie;prix;code_barre' : 'code;libelle;parent_code;ordre'}</code></span>
              <input type="file" accept=".csv,.txt" onChange={upload} aria-label={t('reflists.import_csv')} />
            </div>
          )}

          {selectedCat === 'medicaments'
            ? <MedicamentsSection onImport={() => setShowImport(true)} />
            : <RefListSection key={selectedCat} items={items} selectedCat={selectedCat} actions={actions} showSnackbar={showSnackbar} />}
        </section>
      </div>
    </div>
  );
}

function MedicamentsSection({ onImport }: { onImport: () => void }) {
  return (
    <div className="empty-panel">
      <i className="bi bi-capsule icon-accent" aria-hidden="true"></i>
      <h3 className="section-title">{t('reflists.meds_title')}</h3>
      <p className="text-muted text-small">{t('reflists.meds_hint')}</p>
      <p className="option-box mono">nom;dci;forme;dosage;categorie;prix;code_barre</p>
      <div className="d-flex gap-1 justify-center">
        <button className="btn-primary" onClick={onImport}><i className="bi bi-upload"></i> {t('reflists.import_csv')}</button>
        <Link to="/app/pharmacie" className="btn-secondary"><i className="bi bi-capsule"></i> {t('pharmacy.title')}</Link>
      </div>
    </div>
  );
}

interface ItemActions {
  add: (body: { code: string; libelle: string; parent_code?: string }) => Promise<void>;
  toggle: (code: string) => Promise<void>;
  setDefault: (code: string) => Promise<void>;
  remove: (item: RefItem) => Promise<void>;
}

function ItemsTable({ rows, actions }: { rows: RefItem[]; actions: ItemActions }) {
  return (
    <table className="data-table">
      <thead><tr><th>{t('services.code')}</th><th>{t('billing.label')}</th><th>{t('common.status')}</th><th>{t('reflists.default')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
      <tbody>
        {rows.map(item => (
          <tr key={item.id} className={item.actif ? undefined : 'row-muted'}>
            <td className="mono">{item.code}</td>
            <td>{item.libelle}</td>
            <td><button className="btn-ghost btn-sm" role="switch" aria-checked={item.actif} aria-label={t('reflists.toggle', { name: item.libelle })} onClick={() => actions.toggle(item.code)}>
              {item.actif ? <StatusBadge tone="done">{t('common.active_m')}</StatusBadge> : <StatusBadge tone="cancelled">{t('common.inactive_m')}</StatusBadge>}</button></td>
            <td>{item.par_defaut ? <span className="tag tag-blue">{t('reflists.default')}</span> : <button className="btn-ghost btn-sm" onClick={() => actions.setDefault(item.code)}>{t('reflists.set_default')}</button>}</td>
            <td><button className="btn-icon" onClick={() => actions.remove(item)} title={t('common.delete')} aria-label={`${t('common.delete')} ${item.libelle}`}><i className="bi bi-trash"></i></button></td>
          </tr>
        ))}
        {rows.length === 0 && <tr><td colSpan={5} className="table-empty">{t('reflists.none')}</td></tr>}
      </tbody>
    </table>
  );
}

function AddRow({ onAdd, codeLabel, labelLabel, parents, parentLabel, submitLabel }: {
  onAdd: (v: { code: string; libelle: string; parent_code?: string }) => Promise<void>;
  codeLabel: string; labelLabel: string; parents?: RefItem[]; parentLabel?: string; submitLabel: string;
}) {
  const [v, setV] = useState({ code: '', libelle: '', parent_code: '' });
  const [warn, setWarn] = useState(false);
  return (
    <form className="add-row mb-2" onSubmit={async e => {
      e.preventDefault();
      if (!v.code.trim() || !v.libelle.trim() || (parents && !v.parent_code)) { setWarn(true); return; }
      setWarn(false);
      await onAdd({ code: v.code.trim(), libelle: v.libelle.trim(), ...(parents ? { parent_code: v.parent_code } : {}) });
      setV({ code: '', libelle: '', parent_code: v.parent_code });
    }}>
      {parents && (
        <select className="form-select add-row-parent" aria-label={parentLabel} value={v.parent_code} onChange={e => setV({ ...v, parent_code: e.target.value })}>
          <option value="">{parentLabel}</option>
          {parents.map(p => <option key={p.code} value={p.code}>{p.libelle}</option>)}
        </select>
      )}
      <input type="text" className="form-input add-row-code" aria-label={codeLabel} placeholder={codeLabel} value={v.code} onChange={e => setV({ ...v, code: e.target.value.toUpperCase() })} />
      <input type="text" className="form-input add-row-label" aria-label={labelLabel} placeholder={labelLabel} value={v.libelle} onChange={e => setV({ ...v, libelle: e.target.value })} />
      <button type="submit" className="btn-primary btn-sm"><i className="bi bi-plus"></i> {submitLabel}</button>
      {warn && <span className="text-danger text-small" role="alert">{t('reflists.required')}</span>}
    </form>
  );
}

function RefListSection({ items, selectedCat, actions, showSnackbar }: { items: RefItem[]; selectedCat: string; actions: ItemActions; showSnackbar: Snack }) {
  const parentCategory = CROSS_PARENT[selectedCat];
  const [externalParents, setExternalParents] = useState<RefItem[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (!parentCategory) return;
    api.get(`/reference-lists/${parentCategory}`).then(({ data }) => setExternalParents(data)).catch(() => showSnackbar(t('common.load_error'), 'error'));
  }, [parentCategory]);

  const childrenOf = (code: string) => items.filter(i => i.parent_code === code);
  const hasHierarchy = !!parentCategory || items.some(i => !!i.parent_code);

  if (!hasHierarchy) {
    return (
      <div>
        <AddRow onAdd={actions.add} codeLabel={t('services.code')} labelLabel={t('billing.label')} submitLabel={t('common.add')} />
        <ItemsTable rows={items} actions={actions} />
      </div>
    );
  }

  const parents = parentCategory ? externalParents : items.filter(i => !i.parent_code);
  return (
    <div>
      {parentCategory
        ? <AddRow onAdd={actions.add} parents={externalParents} parentLabel={t('reflists.pick_country')} codeLabel={t('reflists.city_code')} labelLabel={t('reflists.city_name')} submitLabel={t('common.add')} />
        : <AddRow onAdd={b => actions.add({ code: b.code, libelle: b.libelle })} codeLabel={t('services.code')} labelLabel={t('reflists.main_label')} submitLabel={t('reflists.add_main')} />}

      <div className="tree-list">
        {parents.map(parent => {
          const children = childrenOf(parent.code);
          const isOpen = open === parent.code;
          return (
            <div key={parent.id} className={`tile tree-node ${isOpen ? 'tree-node-open' : ''} ${parent.actif ? '' : 'row-muted'}`}>
              <div className="tree-head">
                <button type="button" className="tree-toggle" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : parent.code)}>
                  <i className={`bi ${isOpen ? 'bi-chevron-down' : 'bi-chevron-right'}`} aria-hidden="true"></i>
                  <span className="fw-600">{parent.libelle}</span>
                  <span className="mono text-muted">{parent.code}</span>
                  {children.length > 0 && <span className="tag tag-gray">{t('reflists.children_n', { n: children.length })}</span>}
                </button>
                {/* Countries are managed in their own list; only same-list parents are edited here. */}
                {!parentCategory && (
                  <div className="d-flex gap-1">
                    <button className="btn-ghost btn-sm" role="switch" aria-checked={parent.actif} aria-label={t('reflists.toggle', { name: parent.libelle })} onClick={() => actions.toggle(parent.code)}>
                      {parent.actif ? <StatusBadge tone="done">{t('common.active_m')}</StatusBadge> : <StatusBadge tone="cancelled">{t('common.inactive_m')}</StatusBadge>}
                    </button>
                    <button className="btn-icon" onClick={() => actions.remove(parent)} title={t('common.delete')} aria-label={`${t('common.delete')} ${parent.libelle}`}><i className="bi bi-trash"></i></button>
                  </div>
                )}
              </div>
              {isOpen && (
                <div className="tree-body">
                  <AddRow onAdd={b => actions.add({ code: b.code, libelle: b.libelle, parent_code: parent.code })} codeLabel={t('reflists.child_code')} labelLabel={t('reflists.child_label')} submitLabel={t('common.add')} />
                  {children.length > 0 ? <ItemsTable rows={children} actions={actions} /> : <p className="text-muted text-small text-center">{t('reflists.no_children')}</p>}
                </div>
              )}
            </div>
          );
        })}
        {parents.length === 0 && <div className="table-empty">{parentCategory ? t('reflists.no_countries') : t('reflists.none_main')}</div>}
      </div>
    </div>
  );
}
