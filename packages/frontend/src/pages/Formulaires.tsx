import { useState, useEffect, useContext } from 'react';
import { Link } from 'react-router-dom';
import { AuthContext } from '../App';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import FormRenderer from '../components/FormRenderer';
import { listFormulaires, createFormulaire, updateFormulaire, deleteFormulaire, type Formulaire, type FormField, type FormFieldType, type FormSchema } from '../services/api';
import { t } from '../i18n';
import { nextFieldId, parseOptions } from '../lib/formBuilder';

/**
 * Dynamic forms.
 *
 * Left: list of existing forms.
 * Right: builder for the selected form — name/description + field rows you
 * add, reorder, edit, delete. The builder serialises into the same JSON
 * schema FormRenderer consumes, so the live preview at the bottom is
 * exactly what end-users will see. Only admins may save (server rule):
 * other roles see the forms and their preview.
 */

const TYPES: FormFieldType[] = ['text', 'textarea', 'number', 'date', 'boolean', 'select'];

// While editing, a list field keeps the raw options text; it is parsed on save.
type DraftField = FormField & { optionsText?: string };
type Draft = { id: number | null; nom: string; description: string; actif: boolean; fields: DraftField[] };
const emptyForm = (): Draft => ({ id: null, nom: '', description: '', actif: true, fields: [] });
const toDraftFields = (fields: FormField[] = []): DraftField[] => fields.map(f => ({ ...f, optionsText: (f.options ?? []).join(', ') }));
const toSchema = (fields: DraftField[]): FormSchema => ({
  fields: fields.map(({ optionsText, ...f }) => (f.type === 'select' ? { ...f, options: parseOptions(optionsText ?? '') } : { ...f, options: undefined })),
});
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } })?.response?.data?.error || t('common.save_error');

export default function Formulaires() {
  const { user } = useContext(AuthContext);
  const canEdit = user?.role === 'admin' || user?.role === 'super_admin';
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const [forms, setForms] = useState<Formulaire[]>([]);
  const [draft, setDraft] = useState<Draft>(emptyForm());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => { load(); }, []);

  const load = async () => {
    try { const { data } = await listFormulaires(); setForms(data); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const select = (f: Formulaire) => setDraft({ id: f.id, nom: f.nom, description: f.description ?? '', actif: f.actif, fields: toDraftFields(f.schema?.fields) });
  const reset = () => setDraft(emptyForm());

  const addField = () => {
    const id = nextFieldId(draft.fields);
    setDraft({ ...draft, fields: [...draft.fields, { id, label: t('forms.new_field', { n: draft.fields.length + 1 }), type: 'text' }] });
  };
  const updateField = (i: number, patch: Partial<DraftField>) => {
    const fields = draft.fields.slice();
    fields[i] = { ...fields[i], ...patch } as DraftField;
    setDraft({ ...draft, fields });
  };
  const removeField = (i: number) => setDraft({ ...draft, fields: draft.fields.filter((_, j) => j !== i) });
  const moveField = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= draft.fields.length) return;
    const fields = draft.fields.slice();
    [fields[i], fields[j]] = [fields[j], fields[i]];
    setDraft({ ...draft, fields });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.nom.trim()) { showSnackbar(t('forms.name_required'), 'warning'); return; }
    if (draft.fields.length === 0) { showSnackbar(t('forms.field_required'), 'warning'); return; }
    const schema = toSchema(draft.fields);
    const ids = schema.fields.map(f => f.id);
    if (new Set(ids).size !== ids.length) { showSnackbar(t('forms.duplicate_code'), 'warning'); return; }
    const emptyList = schema.fields.find(f => f.type === 'select' && !(f.options?.length));
    if (emptyList) { showSnackbar(t('forms.options_required', { label: emptyList.label }), 'warning'); return; }
    setSaving(true);
    try {
      if (draft.id == null) {
        const { data } = await createFormulaire({ nom: draft.nom.trim(), description: draft.description.trim() || undefined, schema });
        showSnackbar(t('forms.created'), 'success');
        setDraft({ id: data.id, nom: data.nom, description: data.description ?? '', actif: data.actif, fields: toDraftFields(data.schema?.fields ?? schema.fields) });
      } else {
        await updateFormulaire(draft.id, { nom: draft.nom.trim(), description: draft.description.trim(), actif: draft.actif, schema });
        showSnackbar(t('forms.updated'), 'success');
      }
      load();
    } catch (err) {
      showSnackbar(errorOf(err), 'error');
    } finally { setSaving(false); }
  };

  const handleDelete = async (id: number, nom: string) => {
    const ok = await confirm({ title: t('forms.delete_title'), message: t('forms.delete_message', { name: nom }), confirmLabel: t('common.delete'), variant: 'danger' });
    if (!ok) return;
    try { await deleteFormulaire(id); showSnackbar(t('forms.deleted'), 'success'); if (draft.id === id) reset(); load(); }
    catch (err) { showSnackbar(errorOf(err), 'error'); }
  };

  const previewSchema = toSchema(draft.fields);
  const showBuilder = canEdit || draft.id != null;

  return (
    <div>
      <nav className="breadcrumb"><Link to="/app">{t('common.home')}</Link><span className="breadcrumb-separator">/</span><span>{t('forms.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('forms.title')}</h1></div>
      {!canEdit && <div className="notification notification-info mb-2"><i className="bi bi-info-circle"></i><span>{t('forms.read_only')}</span></div>}

      <div className="master-detail forms-layout">
        <aside className="tile tile-padded" aria-label={t('forms.list')}>
          <div className="d-flex justify-between align-center mb-1">
            <h2 className="card-section-title">{t('forms.list')}</h2>
            {canEdit && <button type="button" className="btn-primary btn-sm" onClick={reset}><i className="bi bi-plus" aria-hidden="true"></i> {t('forms.new')}</button>}
          </div>
          {loading && <div className="text-muted text-xs">{t('common.loading')}</div>}
          {!loading && forms.length === 0 && <div className="text-muted text-xs">{canEdit ? t('forms.none_admin') : t('forms.none')}</div>}
          <ul className="master-list">
            {forms.map(f => (
              <li key={f.id}>
                <button type="button" className={`master-item${draft.id === f.id ? ' master-item-active' : ''}`} aria-current={draft.id === f.id ? 'true' : undefined} onClick={() => select(f)}>
                  <span className="master-item-head"><span className="cell-ellipsis">{f.nom}</span>{!f.actif && <span className="tag tag-gray">{t('forms.inactive')}</span>}</span>
                  <span className="text-xs text-muted">{t('forms.field_count', { n: f.schema?.fields?.length ?? 0 })}</span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        {showBuilder ? (
          <div>
            {canEdit && (
              <form onSubmit={save}>
                <section className="tile tile-padded mb-2">
                  <h2 className="section-subtitle">{draft.id == null ? t('forms.new_title') : t('forms.edit_title', { name: draft.nom || t('forms.untitled') })}</h2>
                  <div className="form-group"><label className="form-label" htmlFor="fm-name">{t('forms.name')}</label><input id="fm-name" className="form-input" value={draft.nom} onChange={e => setDraft({ ...draft, nom: e.target.value })} placeholder={t('forms.name_placeholder')} maxLength={200} required /></div>
                  <div className="form-group"><label className="form-label" htmlFor="fm-desc">{t('forms.description')}</label><input id="fm-desc" className="form-input" value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} maxLength={1000} /></div>
                  {draft.id != null && (
                    <label className="checkbox-label"><input type="checkbox" checked={draft.actif} onChange={e => setDraft({ ...draft, actif: e.target.checked })} /> {t('forms.active')}</label>
                  )}
                </section>

                <section className="tile tile-padded mb-2">
                  <div className="d-flex justify-between align-center mb-2 flex-wrap gap-2">
                    <h2 className="section-subtitle">{t('forms.fields')}</h2>
                    <button type="button" className="btn-primary btn-sm" data-testid="add-field" onClick={addField}><i className="bi bi-plus" aria-hidden="true"></i> {t('forms.add_field')}</button>
                  </div>
                  {draft.fields.length === 0 && <p className="text-muted text-sm">{t('forms.no_fields')}</p>}
                  <ol className="field-rows">
                    {draft.fields.map((f, i) => {
                      const n = i + 1;
                      return (
                        <li key={i} className="field-row">
                          <div className="field-row-grid">
                            <div className="form-group form-group-flush">
                              <label className="form-label" htmlFor={`fld-label-${i}`}>{t('forms.field_label', { n })}</label>
                              <input id={`fld-label-${i}`} className="form-input" value={f.label} onChange={e => updateField(i, { label: e.target.value })} required />
                            </div>
                            <div className="form-group form-group-flush">
                              <label className="form-label" htmlFor={`fld-code-${i}`}>{t('forms.field_code', { n })}</label>
                              <input id={`fld-code-${i}`} className="form-input mono" value={f.id} onChange={e => updateField(i, { id: e.target.value.replace(/[^a-zA-Z0-9_]/g, '_').substring(0, 50) })} required />
                            </div>
                            <div className="form-group form-group-flush">
                              <label className="form-label" htmlFor={`fld-type-${i}`}>{t('forms.field_type', { n })}</label>
                              <select id={`fld-type-${i}`} className="form-select" value={f.type} onChange={e => updateField(i, { type: e.target.value as FormFieldType })}>
                                {TYPES.map(ty => <option key={ty} value={ty}>{t(`forms.type.${ty}`)}</option>)}
                              </select>
                            </div>
                            <div className="cell-actions field-row-actions">
                              <button type="button" className="btn-icon" title={t('forms.move_up')} aria-label={t('forms.move_up')} onClick={() => moveField(i, -1)} disabled={i === 0}><i className="bi bi-arrow-up"></i></button>
                              <button type="button" className="btn-icon" title={t('forms.move_down')} aria-label={t('forms.move_down')} onClick={() => moveField(i, 1)} disabled={i === draft.fields.length - 1}><i className="bi bi-arrow-down"></i></button>
                              <button type="button" className="btn-icon" title={t('common.delete')} aria-label={t('common.delete')} onClick={() => removeField(i)}><i className="bi bi-trash"></i></button>
                            </div>
                          </div>
                          <div className="field-row-extra">
                            <label className="checkbox-label"><input type="checkbox" checked={f.required ?? false} onChange={e => updateField(i, { required: e.target.checked })} /> {t('forms.required')}</label>
                            {f.type === 'select' && (
                              <input className="form-input" aria-label={t('forms.field_options', { n })} placeholder={t('forms.options_placeholder')} value={f.optionsText ?? ''} onChange={e => updateField(i, { optionsText: e.target.value })} />
                            )}
                            {(f.type === 'text' || f.type === 'textarea' || f.type === 'number') && (
                              <input className="form-input" aria-label={t('forms.field_placeholder', { n })} placeholder={t('forms.placeholder_placeholder')} value={f.placeholder ?? ''} onChange={e => updateField(i, { placeholder: e.target.value })} />
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>

                  <div className="form-actions-inline">
                    {draft.id != null && <button type="button" className="btn-danger" onClick={() => handleDelete(draft.id!, draft.nom)}><i className="bi bi-trash" aria-hidden="true"></i> {t('common.delete')}</button>}
                    <button type="submit" className="btn-primary" data-testid="save-form" disabled={saving}><i className="bi bi-save" aria-hidden="true"></i> {saving ? t('common.saving') : t('common.save')}</button>
                  </div>
                </section>
              </form>
            )}

            {!canEdit && draft.id != null && (
              <section className="tile tile-padded mb-2">
                <h2 className="section-subtitle">{draft.nom}</h2>
                {draft.description && <p className="text-muted text-sm">{draft.description}</p>}
              </section>
            )}

            {draft.fields.length > 0 && (
              <section className="tile tile-padded" aria-labelledby="fm-preview">
                <h2 className="section-subtitle" id="fm-preview">{t('forms.preview')}</h2>
                <FormRenderer schema={previewSchema} onSubmit={async () => { /* preview only */ }} submitLabel={t('forms.preview_submit')} disabled />
              </section>
            )}
          </div>
        ) : (
          <div className="tile empty-panel text-muted"><i className="bi bi-ui-checks" aria-hidden="true"></i>{t('forms.pick')}</div>
        )}
      </div>
    </div>
  );
}
