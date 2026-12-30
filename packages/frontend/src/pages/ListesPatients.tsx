import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { getListesPatients, getListePatients, createListePatients, deleteListePatients, addPatientToListe, removePatientFromListe } from '../services/api';
import PatientTypeahead from '../components/PatientTypeahead';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import { t } from '../i18n';

interface Liste { id: number; nom: string; description: string | null; nb_patients: number }
interface Member { patient_id: number; nom: string; prenom: string; sexe: string | null; telephone: string | null }
interface ListeDetail { id: number; nom: string; description: string | null; patients?: Member[] }

const EMPTY = { nom: '', description: '' };
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

export default function ListesPatients() {
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const [listes, setListes] = useState<Liste[]>([]);
  const [selected, setSelected] = useState<ListeDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY);
  const [addPatientId, setAddPatientId] = useState('');

  useEffect(() => { void loadData(); }, []);

  const loadData = async () => {
    try { const l = await getListesPatients(); setListes(l.data); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };
  const selectListe = async (id: number) => {
    try { const { data } = await getListePatients(id); setSelected(data); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
  };
  const fail = (err: unknown) => showSnackbar(errorOf(err) || t('common.save_error'), 'error');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await createListePatients(createForm); setShowCreate(false); setCreateForm(EMPTY); showSnackbar(t('lists.created'), 'success'); void loadData(); }
    catch (err) { fail(err); }
  };
  const handleAddPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !addPatientId) return;
    try { await addPatientToListe(selected.id, Number(addPatientId)); setShowAdd(false); setAddPatientId(''); showSnackbar(t('lists.added'), 'success'); void selectListe(selected.id); void loadData(); }
    catch (err) { fail(err); }
  };
  const handleRemovePatient = async (m: Member) => {
    if (!selected) return;
    if (!(await confirm({ message: t('lists.remove_confirm', { name: `${m.prenom} ${m.nom}`, list: selected.nom }) }))) return;
    try { await removePatientFromListe(selected.id, m.patient_id); void selectListe(selected.id); void loadData(); }
    catch (err) { fail(err); }
  };
  const handleDelete = async (l: ListeDetail) => {
    if (!(await confirm({ message: t('lists.delete_confirm', { name: l.nom }), variant: 'danger' }))) return;
    try { await deleteListePatients(l.id); setSelected(null); showSnackbar(t('lists.deleted'), 'success'); void loadData(); }
    catch (err) { fail(err); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('lists.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('lists.title')}</h1><button className="btn-primary" onClick={() => setShowCreate(true)}><i className="bi bi-plus"></i> {t('lists.new')}</button></div>

      <div className="master-detail">
        <div className="master-list">
          {listes.map(l => (
            <button key={l.id} type="button" aria-pressed={selected?.id === l.id} className={`tile master-item ${selected?.id === l.id ? 'master-item-active' : ''}`} onClick={() => selectListe(l.id)}>
              <span className="master-item-head"><strong>{l.nom}</strong><StatusBadge tone="progress">{t('programmes.patients_count', { n: l.nb_patients })}</StatusBadge></span>
              {l.description && <span className="text-muted text-small">{l.description}</span>}
            </button>
          ))}
          {listes.length === 0 && <div className="table-empty"><i className="bi bi-list-ul"></i>{t('lists.none')}</div>}
        </div>

        <div>
          {selected ? (
            <section>
              <div className="detail-head mb-2">
                <div><h2 className="section-title">{selected.nom}</h2>{selected.description && <p className="text-muted">{selected.description}</p>}</div>
                <div className="d-flex gap-1">
                  <button className="btn-primary btn-sm" onClick={() => setShowAdd(true)}><i className="bi bi-person-plus"></i> {t('lists.add_patient')}</button>
                  <button className="btn-icon" onClick={() => handleDelete(selected)} title={t('common.delete')} aria-label={t('common.delete')}><i className="bi bi-trash text-danger"></i></button>
                </div>
              </div>
              <table className="data-table">
                <thead><tr><th>{t('doctors.last_name')}</th><th>{t('doctors.first_name')}</th><th>{t('programmes.sex')}</th><th>{t('billing.phone')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
                <tbody>
                  {selected.patients?.map(m => (
                    <tr key={m.patient_id}>
                      <td className="fw-600"><Link to={`/app/patients/${m.patient_id}`}>{m.nom}</Link></td>
                      <td>{m.prenom}</td>
                      <td>{m.sexe === 'M' || m.sexe === 'F' ? t(`programmes.sex.${m.sexe}`) : '-'}</td>
                      <td>{m.telephone || '-'}</td>
                      <td><button className="btn-icon" onClick={() => handleRemovePatient(m)} title={t('lists.remove')} aria-label={t('lists.remove')}><i className="bi bi-x-lg"></i></button></td>
                    </tr>
                  ))}
                  {(!selected.patients || selected.patients.length === 0) && <tr><td colSpan={5} className="table-empty">{t('lists.empty')}</td></tr>}
                </tbody>
              </table>
            </section>
          ) : (
            <div className="table-empty"><i className="bi bi-hand-index"></i>{t('lists.pick')}</div>
          )}
        </div>
      </div>

      {showCreate && (
        <div className="modal-overlay" onClick={() => setShowCreate(false)}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="list-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="list-title">{t('lists.new')}</h3><button className="btn-icon" onClick={() => setShowCreate(false)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <form onSubmit={handleCreate}>
              <div className="modal-body">
                <div className="form-group"><label className="form-label" htmlFor="ls-name">{t('pharmacy.name')} *</label><input id="ls-name" type="text" className="form-input" value={createForm.nom} onChange={e => setCreateForm({ ...createForm, nom: e.target.value })} required placeholder={t('lists.name_placeholder')} /></div>
                <div className="form-group"><label className="form-label" htmlFor="ls-desc">{t('finance.description')}</label><textarea id="ls-desc" className="form-textarea" rows={2} value={createForm.description} onChange={e => setCreateForm({ ...createForm, description: e.target.value })} /></div>
              </div>
              <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowCreate(false)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('beds.create')}</button></div>
            </form>
          </div>
        </div>
      )}

      {showAdd && (
        <div className="modal-overlay" onClick={() => setShowAdd(false)}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="ls-add-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="ls-add-title">{t('lists.add_patient')}</h3><button className="btn-icon" onClick={() => setShowAdd(false)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <form onSubmit={handleAddPatient}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">{t('common.patient')} * <span className="text-muted label-hint">{t('imaging.name_or_ref')}</span></label>
                  <PatientTypeahead value={addPatientId} onChange={id => setAddPatientId(id)} required autoFocus />
                </div>
              </div>
              <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowAdd(false)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('agenda.add')}</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
