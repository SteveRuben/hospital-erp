import { useState, useEffect } from 'react';
import { getFileAttente, getFileAttenteStats, addToFileAttente, updateFileAttenteStatut, getServices } from '../services/api';
import PatientTypeahead from '../components/PatientTypeahead';
import { useSnackbar } from '../components/Snackbar';
import type { Service } from '../types';
import { StatusBadge, type StatusTone } from '../components/StatusBadge';
import { t } from '../i18n';

// labelKey: translation key, resolved at render so a language switch applies.
const prioriteConfig: Record<string, { labelKey: string; tone: StatusTone }> = {
  urgent: { labelKey: 'priority.urgent', tone: 'urgent' },
  prioritaire: { labelKey: 'priority.prioritaire', tone: 'waiting' },
  normal: { labelKey: 'priority.normal', tone: 'neutral' },
};
const statutConfig: Record<string, { labelKey: string; tone: StatusTone }> = {
  en_attente: { labelKey: 'queue.status.en_attente', tone: 'waiting' },
  en_cours: { labelKey: 'queue.status.en_cours', tone: 'progress' },
  termine: { labelKey: 'queue.status.termine', tone: 'done' },
  absent: { labelKey: 'queue.status.absent', tone: 'cancelled' },
};

export default function FileAttente() {
  const { showSnackbar } = useSnackbar();
  const [queue, setQueue] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [filterService, setFilterService] = useState('');
  const [form, setForm] = useState({ patient_id: '', service_id: '', priorite: 'normal', notes: '' });

  useEffect(() => { loadData(); }, [filterService]);

  const loadData = async () => {
    try {
      const params: any = {};
      if (filterService) params.service_id = filterService;
      const [q, s, sv] = await Promise.all([getFileAttente(params), getFileAttenteStats(), getServices()]);
      setQueue(q.data); setStats(s.data); setServices(sv.data);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await addToFileAttente(form); setShowModal(false); setForm({ patient_id: '', service_id: '', priorite: 'normal', notes: '' }); loadData(); }
    catch (err: any) { showSnackbar(err.response?.data?.error || t('common.error'), 'error'); }
  };

  const changeStatut = async (id: number, statut: string) => {
    try { await updateFileAttenteStatut(id, statut); loadData(); } catch { showSnackbar(t('common.error'), 'error'); }
  };

  const elapsed = (date: string) => {
    const mins = Math.floor((Date.now() - new Date(date).getTime()) / 60000);
    if (mins < 60) return `${mins} min`;
    return `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}`;
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const enAttente = queue.filter(q => q.statut === 'en_attente');
  const enCours = queue.filter(q => q.statut === 'en_cours');

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('module.file_attente')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('module.file_attente')}</h1><button className="btn-primary" onClick={() => setShowModal(true)}><i className="bi bi-plus"></i> {t('common.add')}</button></div>

      <div className="grid-3 mb-3">
        <div className="tile stat-tile"><div className="stat-value stat-value-waiting">{stats?.enAttente || 0}</div><div className="stat-label">{t('queue.status.en_attente')}</div></div>
        <div className="tile stat-tile"><div className="stat-value stat-value-progress">{stats?.enCours || 0}</div><div className="stat-label">{t('queue.status.en_cours')}</div></div>
        <div className="tile stat-tile"><div className="stat-value stat-value-done">{stats?.termines || 0}</div><div className="stat-label">{t('queue.done_today')}</div></div>
      </div>

      {/* Filter by service */}
      <div className="table-toolbar">
        <div className="d-flex align-center gap-2">
          <label className="form-label m-0">{t('queue.service_filter')}</label>
          <select className="form-select" style={{width:'200px'}} value={filterService} onChange={e => setFilterService(e.target.value)}>
            <option value="">{t('queue.all_services')}</option>
            {services.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
          </select>
        </div>
      </div>

      {/* Kanban view */}
      <div className="kanban mt-2">
        <div className="kanban-column">
          <div className="kanban-column-header"><span>{t(statutConfig.en_attente.labelKey)}</span><span className="count">{enAttente.length}</span></div>
          {enAttente.map(q => (
            <div className="kanban-card" key={q.id}>
              <div className="d-flex justify-between align-center">
                <h4>#{q.numero_ordre} — {q.patient_prenom} {q.patient_nom}</h4>
                {prioriteConfig[q.priorite] && <StatusBadge tone={prioriteConfig[q.priorite].tone}>{t(prioriteConfig[q.priorite].labelKey)}</StatusBadge>}
              </div>
              <p>{q.service_nom}</p>
              <p className="text-muted text-xs">{t('queue.waiting_for', { time: elapsed(q.date_arrivee) })}</p>
              <div className="d-flex gap-1 mt-1">
                <button className="btn-ghost btn-sm" onClick={() => changeStatut(q.id, 'en_cours')}>{t('queue.call')} →</button>
                <button className="btn-ghost btn-sm text-danger" onClick={() => changeStatut(q.id, 'absent')}>{t(statutConfig.absent.labelKey)}</button>
              </div>
            </div>
          ))}
          {enAttente.length === 0 && <p className="text-muted kanban-empty">{t('queue.empty')}</p>}
        </div>

        <div className="kanban-column">
          <div className="kanban-column-header"><span>{t(statutConfig.en_cours.labelKey)}</span><span className="count">{enCours.length}</span></div>
          {enCours.map(q => (
            <div className="kanban-card" key={q.id}>
              <div className="d-flex justify-between align-center">
                <h4>#{q.numero_ordre} — {q.patient_prenom} {q.patient_nom}</h4>
                <StatusBadge tone={statutConfig.en_cours.tone}>{t(statutConfig.en_cours.labelKey)}</StatusBadge>
              </div>
              <p>{q.service_nom}</p>
              <p className="text-muted text-xs">{t('queue.in_care_for', { time: q.date_prise_en_charge ? elapsed(q.date_prise_en_charge) : '-' })}</p>
              <button className="btn-ghost btn-sm mt-1" onClick={() => changeStatut(q.id, 'termine')}>{t('queue.finish')} ✓</button>
            </div>
          ))}
          {enCours.length === 0 && <p className="text-muted kanban-empty">{t('queue.nobody_in_progress')}</p>}
        </div>
      </div>

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}><div className="modal-container" onClick={e => e.stopPropagation()}>
          <div className="modal-header"><h3>{t('queue.add_title')}</h3><button className="btn-icon" onClick={() => setShowModal(false)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
          <form onSubmit={handleSubmit}><div className="modal-body">
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">{t('common.patient')} * <span className="text-muted label-hint">{t('queue.patient_hint')}</span></label>
                <PatientTypeahead value={form.patient_id} onChange={id => setForm({ ...form, patient_id: id })} required autoFocus />
              </div>
              <div className="form-group"><label className="form-label">{t('common.service')} *</label><select className="form-select" value={form.service_id} onChange={e => setForm({...form, service_id: e.target.value})} required><option value="">{t('common.select')}</option>{services.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}</select></div>
            </div>
            <div className="form-group"><label className="form-label">{t('common.priority')}</label><select className="form-select" value={form.priorite} onChange={e => setForm({...form, priorite: e.target.value})}><option value="normal">{t('priority.normal')}</option><option value="prioritaire">{t('priority.prioritaire')}</option><option value="urgent">{t('priority.urgent')}</option></select></div>
          </div><div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('common.add')}</button></div></form>
        </div></div>
      )}
    </div>
  );
}