import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { getOrders, createOrder, updateOrderStatut, getConcepts } from '../services/api';
import PatientTypeahead from '../components/PatientTypeahead';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import { t } from '../i18n';

type Tone = 'done' | 'urgent' | 'waiting' | 'progress' | 'neutral' | 'cancelled';
const TYPES = ['prescription', 'test_labo', 'imagerie', 'procedure', 'referral'];
const STATUSES = ['nouveau', 'actif', 'complete', 'annule', 'expire'];
const STATUS_TONE: Record<string, Tone> = { nouveau: 'neutral', actif: 'progress', complete: 'done', annule: 'cancelled', expire: 'waiting' };
const URGENCY_TONE: Record<string, Tone> = { routine: 'neutral', urgent: 'waiting', stat: 'urgent' };
const ROUTES = ['orale', 'iv', 'im', 'sc', 'topique'];
const EMPTY = { patient_id: '', concept_id: '', type_order: 'prescription', urgence: 'routine', instructions: '', dosage: '', frequence: '', duree: '', voie: '' };
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

interface Order { id: number; reference: string | null; patientId: number; patient_nom: string | null; patient_prenom: string | null; type_order: string; concept_nom: string | null; urgence: string; orderer_nom: string | null; orderer_prenom: string | null; statut: string }
interface Concept { id: number; code: string; nom: string }

export default function Orders() {
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const [orders, setOrders] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [filterType, setFilterType] = useState('');
  const [filterStatut, setFilterStatut] = useState('actif');
  const [form, setForm] = useState(EMPTY);

  useEffect(() => { getConcepts().then(c => setConcepts(c.data)).catch(() => setConcepts([])); }, []);
  useEffect(() => { void loadData(); }, [filterType, filterStatut]);

  const loadData = async () => {
    try {
      // 'tous' asks the server for every status (an empty filter meant "active only").
      const o = await getOrders({ type_order: filterType || undefined, statut: filterStatut || 'tous' });
      setOrders(o.data.data ?? o.data); setTotal(o.data.total ?? 0);
    } catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await createOrder(form); setShowModal(false); setForm(EMPTY); showSnackbar(t('orders.created'), 'success'); void loadData(); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const changeStatut = async (o: Order, statut: string) => {
    if (statut === 'annule' && !(await confirm({ message: t('orders.cancel_confirm', { ref: o.reference || `#${o.id}` }), variant: 'danger' }))) return;
    try { await updateOrderStatut(o.id, { statut }); showSnackbar(t('orders.status_saved'), 'success'); void loadData(); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const shown = orders.length < total ? t('orders.shown_of', { n: orders.length, total }) : t('orders.count', { n: total });

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('orders.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('orders.title')}</h1><button className="btn-primary" onClick={() => setShowModal(true)}><i className="bi bi-plus"></i> {t('orders.new')}</button></div>

      <div className="table-toolbar">
        <div className="filter-row">
          <label className="sr-only" htmlFor="o-ftype">{t('common.type')}</label>
          <select id="o-ftype" className="form-select filter-select" value={filterType} onChange={e => setFilterType(e.target.value)}><option value="">{t('orders.all_types')}</option>{TYPES.map(k => <option key={k} value={k}>{t(`orders.type.${k}`)}</option>)}</select>
          <label className="sr-only" htmlFor="o-fstat">{t('common.status')}</label>
          <select id="o-fstat" className="form-select filter-select" value={filterStatut} onChange={e => setFilterStatut(e.target.value)}><option value="">{t('orders.all_statuses')}</option>{STATUSES.map(k => <option key={k} value={k}>{t(`orders.status.${k}`)}</option>)}</select>
          <span className="text-muted text-small">{shown}</span>
        </div>
      </div>

      {loading ? <div className="loading"><div className="spinner"></div></div> : (
        <table className="data-table">
          <thead><tr><th>{t('orders.ref')}</th><th>{t('common.patient')}</th><th>{t('common.type')}</th><th>{t('orders.concept')}</th><th>{t('orders.urgency')}</th><th>{t('orders.prescriber')}</th><th>{t('common.status')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
          <tbody>
            {orders.map(o => (
              <tr key={o.id}>
                <td className="fw-600">{o.reference || `#${o.id}`}</td>
                <td><Link to={`/app/patients/${o.patientId}`}>{o.patient_prenom} {o.patient_nom}</Link></td>
                <td><StatusBadge tone="neutral">{t(`orders.type.${o.type_order}`)}</StatusBadge></td>
                <td>{o.concept_nom || '-'}</td>
                <td><StatusBadge tone={URGENCY_TONE[o.urgence] ?? 'neutral'}>{t(`orders.urgency.${o.urgence}`)}</StatusBadge></td>
                <td>{[o.orderer_prenom, o.orderer_nom].filter(Boolean).join(' ') || '-'}</td>
                <td><StatusBadge tone={STATUS_TONE[o.statut] ?? 'neutral'}>{t(`orders.status.${o.statut}`)}</StatusBadge></td>
                <td className="cell-actions">
                  {o.statut === 'nouveau' && <button className="btn-ghost btn-sm" onClick={() => changeStatut(o, 'actif')}>{t('orders.activate')}</button>}
                  {o.statut === 'actif' && <button className="btn-ghost btn-sm" onClick={() => changeStatut(o, 'complete')}>{t('orders.complete')}</button>}
                  {['nouveau', 'actif'].includes(o.statut) && <button className="btn-ghost btn-sm text-danger" onClick={() => changeStatut(o, 'annule')}>{t('orders.cancel')}</button>}
                </td>
              </tr>
            ))}
            {orders.length === 0 && <tr><td colSpan={8} className="table-empty"><i className="bi bi-clipboard2-pulse"></i>{t('orders.none')}</td></tr>}
          </tbody>
        </table>
      )}

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-container modal-lg" role="dialog" aria-modal="true" aria-labelledby="order-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="order-title">{t('orders.new_title')}</h3><button className="btn-icon" onClick={() => setShowModal(false)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <form onSubmit={handleCreate}>
              <div className="modal-body">
                <div className="grid-3">
                  <div className="form-group">
                    <label className="form-label">{t('common.patient')} * <span className="text-muted label-hint">{t('imaging.name_or_ref')}</span></label>
                    <PatientTypeahead value={form.patient_id} onChange={id => setForm({ ...form, patient_id: id })} required autoFocus />
                  </div>
                  <div className="form-group"><label className="form-label" htmlFor="o-type">{t('common.type')} *</label><select id="o-type" className="form-select" value={form.type_order} onChange={e => setForm({ ...form, type_order: e.target.value })}>{TYPES.map(k => <option key={k} value={k}>{t(`orders.type.${k}`)}</option>)}</select></div>
                  <div className="form-group"><label className="form-label" htmlFor="o-urg">{t('orders.urgency')}</label><select id="o-urg" className="form-select" value={form.urgence} onChange={e => setForm({ ...form, urgence: e.target.value })}>{Object.keys(URGENCY_TONE).map(k => <option key={k} value={k}>{t(`orders.urgency.${k}`)}</option>)}</select></div>
                </div>
                <div className="form-group"><label className="form-label" htmlFor="o-concept">{t('orders.concept_long')}</label><select id="o-concept" className="form-select" value={form.concept_id} onChange={e => setForm({ ...form, concept_id: e.target.value })}><option value="">{t('common.select')}</option>{concepts.map(c => <option key={c.id} value={c.id}>[{c.code}] {c.nom}</option>)}</select></div>
                {form.type_order === 'prescription' && (
                  <div className="grid-4">
                    <div className="form-group"><label className="form-label" htmlFor="o-dose">{t('pharmacy.dosage')}</label><input id="o-dose" type="text" className="form-input" value={form.dosage} onChange={e => setForm({ ...form, dosage: e.target.value })} placeholder={t('orders.dosage_placeholder')} /></div>
                    <div className="form-group"><label className="form-label" htmlFor="o-freq">{t('orders.frequency')}</label><input id="o-freq" type="text" className="form-input" value={form.frequence} onChange={e => setForm({ ...form, frequence: e.target.value })} placeholder={t('orders.frequency_placeholder')} /></div>
                    <div className="form-group"><label className="form-label" htmlFor="o-dur">{t('orders.duration')}</label><input id="o-dur" type="text" className="form-input" value={form.duree} onChange={e => setForm({ ...form, duree: e.target.value })} placeholder={t('orders.duration_placeholder')} /></div>
                    <div className="form-group"><label className="form-label" htmlFor="o-route">{t('orders.route')}</label><select id="o-route" className="form-select" value={form.voie} onChange={e => setForm({ ...form, voie: e.target.value })}><option value="">—</option>{ROUTES.map(r => <option key={r} value={r}>{t(`orders.route.${r}`)}</option>)}</select></div>
                  </div>
                )}
                <div className="form-group"><label className="form-label" htmlFor="o-instr">{t('orders.instructions')}</label><textarea id="o-instr" className="form-textarea" rows={2} value={form.instructions} onChange={e => setForm({ ...form, instructions: e.target.value })} /></div>
              </div>
              <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('orders.create')}</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
