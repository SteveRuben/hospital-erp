import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { getProgrammes, getProgramme, createProgramme, addPatientToProgramme, deleteProgramme } from '../services/api';
import PatientTypeahead from '../components/PatientTypeahead';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

interface Programme { id: number; nom: string; description: string | null; type_programme: string | null; nb_patients: number }
interface Enrolled { id: number; patient_id: number; nom: string; prenom: string; sexe: string | null; telephone: string | null; date_inscription: string; statut: string }
interface ProgrammeDetail { id: number; nom: string; description: string | null; patients?: Enrolled[] }

const ENROL_TONE: Record<string, 'done' | 'neutral' | 'urgent'> = { actif: 'done', termine: 'neutral' };
const EMPTY = { nom: '', description: '', type_programme: '' };
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

export default function Programmes() {
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [selected, setSelected] = useState<ProgrammeDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY);
  const [addPatientId, setAddPatientId] = useState('');

  useEffect(() => { void loadData(); }, []);

  const loadData = async () => {
    try { const p = await getProgrammes(); setProgrammes(p.data); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const selectProg = async (id: number) => {
    try { const { data } = await getProgramme(id); setSelected(data); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await createProgramme(createForm); setShowCreate(false); setCreateForm(EMPTY); showSnackbar(t('programmes.created'), 'success'); void loadData(); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const handleAddPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !addPatientId) return;
    try {
      await addPatientToProgramme(selected.id, Number(addPatientId));
      setShowAdd(false); setAddPatientId(''); showSnackbar(t('programmes.enrolled'), 'success');
      void selectProg(selected.id); void loadData();
    } catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const handleDelete = async (p: ProgrammeDetail) => {
    if (!(await confirm({ message: t('programmes.delete_confirm', { name: p.nom }), variant: 'danger' }))) return;
    try { await deleteProgramme(p.id); setSelected(null); showSnackbar(t('programmes.deleted'), 'success'); void loadData(); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('programmes.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('programmes.title')}</h1><button className="btn-primary" onClick={() => setShowCreate(true)}><i className="bi bi-plus"></i> {t('programmes.new')}</button></div>

      <div className="master-detail">
        <div className="master-list">
          {programmes.map(p => (
            <button key={p.id} type="button" aria-pressed={selected?.id === p.id} className={`tile master-item ${selected?.id === p.id ? 'master-item-active' : ''}`} onClick={() => selectProg(p.id)}>
              <span className="master-item-head">
                <strong>{p.nom}</strong>
                <StatusBadge tone="progress">{t('programmes.patients_count', { n: p.nb_patients })}</StatusBadge>
              </span>
              {p.type_programme && <StatusBadge tone="neutral">{p.type_programme}</StatusBadge>}
              {p.description && <span className="text-muted text-small">{p.description}</span>}
            </button>
          ))}
          {programmes.length === 0 && <div className="table-empty"><i className="bi bi-heart-pulse"></i>{t('programmes.none')}</div>}
        </div>

        <div>
          {selected ? (
            <section>
              <div className="detail-head mb-2">
                <div><h2 className="section-title">{selected.nom}</h2>{selected.description && <p className="text-muted">{selected.description}</p>}</div>
                <div className="d-flex gap-1">
                  <button className="btn-primary btn-sm" onClick={() => setShowAdd(true)}><i className="bi bi-person-plus"></i> {t('programmes.enrol')}</button>
                  <button className="btn-icon" onClick={() => handleDelete(selected)} title={t('common.delete')} aria-label={t('common.delete')}><i className="bi bi-trash text-danger"></i></button>
                </div>
              </div>
              <table className="data-table">
                <thead><tr><th>{t('common.patient')}</th><th>{t('programmes.sex')}</th><th>{t('billing.phone')}</th><th>{t('programmes.enrolled_on')}</th><th>{t('common.status')}</th></tr></thead>
                <tbody>
                  {selected.patients?.map(p => (
                    <tr key={p.id}>
                      <td className="fw-600"><Link to={`/app/patients/${p.patient_id}`}>{p.prenom} {p.nom}</Link></td>
                      <td>{p.sexe === 'M' || p.sexe === 'F' ? t(`programmes.sex.${p.sexe}`) : '-'}</td>
                      <td>{p.telephone || '-'}</td>
                      <td>{new Date(p.date_inscription).toLocaleDateString(intlLocale(), inTz())}</td>
                      <td><StatusBadge tone={ENROL_TONE[p.statut] ?? 'urgent'}>{t(`programmes.status.${p.statut}`)}</StatusBadge></td>
                    </tr>
                  ))}
                  {(!selected.patients || selected.patients.length === 0) && <tr><td colSpan={5} className="table-empty">{t('programmes.no_patients')}</td></tr>}
                </tbody>
              </table>
            </section>
          ) : (
            <div className="table-empty"><i className="bi bi-hand-index"></i>{t('programmes.pick')}</div>
          )}
        </div>
      </div>

      {showCreate && (
        <div className="modal-overlay" onClick={() => setShowCreate(false)}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="prog-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="prog-title">{t('programmes.new')}</h3><button className="btn-icon" onClick={() => setShowCreate(false)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <form onSubmit={handleCreate}>
              <div className="modal-body">
                <div className="form-group"><label className="form-label" htmlFor="pg-name">{t('pharmacy.name')} *</label><input id="pg-name" type="text" className="form-input" value={createForm.nom} onChange={e => setCreateForm({ ...createForm, nom: e.target.value })} required placeholder={t('programmes.name_placeholder')} /></div>
                <div className="form-group"><label className="form-label" htmlFor="pg-type">{t('common.type')}</label><input id="pg-type" type="text" className="form-input" value={createForm.type_programme} onChange={e => setCreateForm({ ...createForm, type_programme: e.target.value })} placeholder={t('programmes.type_placeholder')} /></div>
                <div className="form-group"><label className="form-label" htmlFor="pg-desc">{t('finance.description')}</label><textarea id="pg-desc" className="form-textarea" rows={2} value={createForm.description} onChange={e => setCreateForm({ ...createForm, description: e.target.value })} /></div>
              </div>
              <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowCreate(false)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('beds.create')}</button></div>
            </form>
          </div>
        </div>
      )}

      {showAdd && (
        <div className="modal-overlay" onClick={() => setShowAdd(false)}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="enrol-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="enrol-title">{t('programmes.enrol_title')}</h3><button className="btn-icon" onClick={() => setShowAdd(false)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <form onSubmit={handleAddPatient}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">{t('common.patient')} * <span className="text-muted label-hint">{t('imaging.name_or_ref')}</span></label>
                  <PatientTypeahead value={addPatientId} onChange={id => setAddPatientId(id)} required autoFocus />
                </div>
              </div>
              <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowAdd(false)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('programmes.enrol_button')}</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
