import { useState, useEffect } from 'react';
import { getConcepts, createConcept, getConcept } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { t } from '../i18n';

const CLASSES = ['diagnostic', 'symptome', 'test', 'medicament', 'procedure', 'finding', 'question', 'reponse', 'misc'] as const;
const DATATYPES = ['numeric', 'coded', 'text', 'date', 'boolean', 'datetime', 'document'] as const;
const CLASS_TAG: Record<string, string> = { diagnostic: 'tag-red', symptome: 'tag-orange', test: 'tag-purple', medicament: 'tag-blue', procedure: 'tag-teal', finding: 'tag-green' };

interface Concept { id: number; code: string | null; nom: string; classe: string; datatype: string; unite: string | null; description: string | null; valeur_min: number | null; valeur_max: number | null }
interface ConceptDetail extends Concept {
  mappings?: Array<{ id: number; source: string; code_externe: string }>;
  reponses?: Array<{ id: number; reponse_nom: string; reponse_code: string | null }>;
}
const emptyForm = { nom: '', code: '', datatype: 'text', classe: 'finding', description: '', unite: '', valeur_min: '', valeur_max: '' };

const classLabel = (c: string) => t(`concepts.class.${c}`);
const typeLabel = (d: string) => t(`concepts.type.${d}`);
function ClassTag({ classe }: { classe: string }) {
  return <span className={`tag ${CLASS_TAG[classe] || 'tag-gray'}`}>{classLabel(classe)}</span>;
}
/** "35 – 42", "≥ 35", "≤ 42" or "-" (a lone bound used to print "35 - null"). */
export function formatRange(min: number | null, max: number | null, unit?: string | null): string {
  const u = unit ? ` ${unit}` : '';
  if (min != null && max != null) return `${min} – ${max}${u}`;
  if (min != null) return `≥ ${min}${u}`;
  if (max != null) return `≤ ${max}${u}`;
  return '-';
}

export default function Concepts() {
  const { showSnackbar } = useSnackbar();
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [detail, setDetail] = useState<ConceptDetail | null>(null);
  const [filterClasse, setFilterClasse] = useState('');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // Debounced so each keystroke doesn't fire a request.
    const h = setTimeout(() => { void loadConcepts(); }, 250);
    return () => clearTimeout(h);
  }, [filterClasse, search]);

  const loadConcepts = async () => {
    try { const { data } = await getConcepts({ classe: filterClasse || undefined, search: search.trim() || undefined }); setConcepts(data); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = form.datatype === 'numeric';
    const num = (v: string) => (numeric && v.trim() !== '' ? Number(v) : null);
    const min = num(form.valeur_min), max = num(form.valeur_max);
    if (min != null && max != null && max < min) { showSnackbar(t('concepts.bad_range'), 'warning'); return; }
    setSaving(true);
    try {
      await createConcept({ ...form, code: form.code.trim() || null, unite: numeric ? form.unite.trim() || null : null, description: form.description.trim() || null, valeur_min: min, valeur_max: max });
      setShowModal(false);
      setForm(emptyForm);
      showSnackbar(t('concepts.created'), 'success');
      void loadConcepts();
    } catch (err) { showSnackbar((err as { response?: { data?: { error?: string } } }).response?.data?.error || t('common.save_error'), 'error'); }
    finally { setSaving(false); }
  };

  const openDetail = async (id: number) => {
    try { const { data } = await getConcept(id); setDetail(data); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
  };

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('concepts.title')}</span></nav>
      <div className="page-header">
        <h1 className="page-title">{t('concepts.title')}</h1>
        <button className="btn-primary" onClick={() => setShowModal(true)}><i className="bi bi-plus"></i> {t('concepts.new')}</button>
      </div>
      <div className="notification notification-info mb-2"><i className="bi bi-info-circle"></i><span>{t('concepts.intro')}</span></div>

      <div className="table-toolbar">
        <div className="search-input"><i className="bi bi-search" aria-hidden="true"></i><input type="search" aria-label={t('concepts.search')} placeholder={t('concepts.search')} value={search} onChange={e => setSearch(e.target.value)} /></div>
        <select className="form-select field-narrow" aria-label={t('concepts.class')} value={filterClasse} onChange={e => setFilterClasse(e.target.value)}>
          <option value="">{t('concepts.all_classes')}</option>
          {CLASSES.map(c => <option key={c} value={c}>{classLabel(c)}</option>)}
        </select>
      </div>

      {loading ? <div className="loading"><div className="spinner"></div></div> : (
        <table className="data-table">
          <thead><tr><th>{t('services.code')}</th><th>{t('concepts.name')}</th><th>{t('concepts.class')}</th><th>{t('concepts.datatype')}</th><th>{t('concepts.range')}</th></tr></thead>
          <tbody>
            {concepts.map(c => (
              <tr key={c.id} className="row-clickable" tabIndex={0} onClick={() => openDetail(c.id)} onKeyDown={e => { if (e.key === 'Enter') void openDetail(c.id); }}>
                <td className="mono">{c.code || '-'}</td>
                <td className="fw-600">{c.nom}</td>
                <td><ClassTag classe={c.classe} /></td>
                <td>{typeLabel(c.datatype)}</td>
                <td data-testid="concept-range">{formatRange(c.valeur_min, c.valeur_max, c.unite)}</td>
              </tr>
            ))}
            {concepts.length === 0 && <tr><td colSpan={5} className="table-empty">{search || filterClasse ? t('concepts.no_match') : t('concepts.none')}</td></tr>}
          </tbody>
        </table>
      )}

      {detail && (
        <div className="modal-overlay" onClick={() => setDetail(null)} onKeyDown={e => { if (e.key === 'Escape') setDetail(null); }}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="concept-detail-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="concept-detail-title">{detail.nom}</h3><button className="btn-icon" autoFocus onClick={() => setDetail(null)} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <div className="modal-body">
              <dl className="kv-list mb-2">
                <dt>{t('services.code')}</dt><dd className="mono">{detail.code || '-'}</dd>
                <dt>{t('concepts.class')}</dt><dd><ClassTag classe={detail.classe} /></dd>
                <dt>{t('concepts.datatype')}</dt><dd>{typeLabel(detail.datatype)}</dd>
                {detail.datatype === 'numeric' && <><dt>{t('concepts.range')}</dt><dd>{formatRange(detail.valeur_min, detail.valeur_max, detail.unite)}</dd></>}
                {detail.description && <><dt>{t('concepts.description')}</dt><dd>{detail.description}</dd></>}
              </dl>
              {!!detail.mappings?.length && (
                <div className="mb-2">
                  <h4 className="group-heading">{t('concepts.mappings')}</h4>
                  <table className="data-table"><thead><tr><th>{t('concepts.source')}</th><th>{t('services.code')}</th></tr></thead>
                    <tbody>{detail.mappings.map(m => <tr key={m.id}><td>{m.source}</td><td className="mono">{m.code_externe}</td></tr>)}</tbody></table>
                </div>
              )}
              {!!detail.reponses?.length && (
                <div>
                  <h4 className="group-heading">{t('concepts.answers')}</h4>
                  <div className="tag-list">{detail.reponses.map(r => <span key={r.id} className="tag tag-blue">{r.reponse_nom}{r.reponse_code ? ` (${r.reponse_code})` : ''}</span>)}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)} onKeyDown={e => { if (e.key === 'Escape') setShowModal(false); }}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="concept-new-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="concept-new-title">{t('concepts.new')}</h3><button className="btn-icon" onClick={() => setShowModal(false)} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <form onSubmit={handleCreate}>
              <div className="modal-body">
                <div className="grid-2">
                  <div className="form-group"><label className="form-label" htmlFor="cn-nom">{t('concepts.name')} *</label><input id="cn-nom" type="text" className="form-input" autoFocus value={form.nom} onChange={e => setForm({ ...form, nom: e.target.value })} required maxLength={200} placeholder={t('concepts.name_placeholder')} /></div>
                  <div className="form-group"><label className="form-label" htmlFor="cn-code">{t('services.code')}</label><input id="cn-code" type="text" className="form-input mono" value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} maxLength={50} placeholder="TEMP" /></div>
                </div>
                <div className="grid-2">
                  <div className="form-group"><label className="form-label" htmlFor="cn-classe">{t('concepts.class')} *</label><select id="cn-classe" className="form-select" value={form.classe} onChange={e => setForm({ ...form, classe: e.target.value })}>{CLASSES.map(c => <option key={c} value={c}>{classLabel(c)}</option>)}</select></div>
                  <div className="form-group"><label className="form-label" htmlFor="cn-type">{t('concepts.datatype')} *</label><select id="cn-type" className="form-select" value={form.datatype} onChange={e => setForm({ ...form, datatype: e.target.value })}>{DATATYPES.map(d => <option key={d} value={d}>{typeLabel(d)}</option>)}</select></div>
                </div>
                <div className="form-group"><label className="form-label" htmlFor="cn-desc">{t('concepts.description')}</label><textarea id="cn-desc" className="form-textarea" rows={2} maxLength={2000} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
                {form.datatype === 'numeric' && (
                  <div className="grid-3">
                    <div className="form-group"><label className="form-label" htmlFor="cn-unit">{t('concepts.unit')}</label><input id="cn-unit" type="text" className="form-input" value={form.unite} onChange={e => setForm({ ...form, unite: e.target.value })} placeholder={t('concepts.unit_placeholder')} /></div>
                    <div className="form-group"><label className="form-label" htmlFor="cn-min">{t('concepts.min')}</label><input id="cn-min" type="number" step="any" className="form-input" value={form.valeur_min} onChange={e => setForm({ ...form, valeur_min: e.target.value })} /></div>
                    <div className="form-group"><label className="form-label" htmlFor="cn-max">{t('concepts.max')}</label><input id="cn-max" type="number" step="any" className="form-input" value={form.valeur_max} onChange={e => setForm({ ...form, valeur_max: e.target.value })} /></div>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>{t('common.cancel')}</button>
                <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : t('common.create')}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
