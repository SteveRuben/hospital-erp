import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api, { getVisites, getVisitesStats, createVisite, terminerVisite, getServices } from '../services/api';
import PatientTypeahead from '../components/PatientTypeahead';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import type { Service } from '../types';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

interface RefItem { code: string; libelle: string }
interface Visite { id: number; patient_id: number; patient_nom: string; patient_prenom: string; service_nom: string | null; type_visite: string; date_debut: string }
interface Stats { actives: number; today: number; parType: Array<{ type_visite: string; total: number }> }

// The labels come from the reference list at runtime; the tone follows the code.
const TYPE_TONE: Record<string, 'progress' | 'waiting' | 'urgent'> = { ambulatoire: 'progress', hospitalisation: 'waiting', urgence: 'urgent' };
const DEFAULT_TYPES = ['ambulatoire', 'hospitalisation', 'urgence'];
const EMPTY = { patient_id: '', service_id: '', type_visite: 'ambulatoire', notes: '' };
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

export default function Visites() {
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const [visites, setVisites] = useState<Visite[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [typesVisite, setTypesVisite] = useState<RefItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [now, setNow] = useState(Date.now());

  // Durations tick every minute instead of freezing at page load.
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(id); }, []);
  useEffect(() => { void loadData(); }, []);

  const labelFor = (code: string) =>
    typesVisite.find(x => x.code.toLowerCase() === code.toLowerCase())?.libelle ?? t(`visits.type.${code}`);
  const countOf = (code: string) => stats?.parType?.find(x => x.type_visite === code)?.total ?? 0;

  const loadData = async () => {
    try {
      const [v, s, sv, tv] = await Promise.all([
        getVisites(), getVisitesStats(), getServices(),
        api.get('/reference-lists/type_visite').catch(() => ({ data: [] })),
      ]);
      setVisites(v.data); setStats(s.data); setServices(sv.data); setTypesVisite(tv.data);
    } catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await createVisite(form); setShowModal(false); setForm(EMPTY); showSnackbar(t('visits.started'), 'success'); void loadData(); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const handleTerminer = async (v: Visite) => {
    if (!(await confirm({ message: t('visits.end_confirm', { name: `${v.patient_prenom} ${v.patient_nom}` }) }))) return;
    try { await terminerVisite(v.id); showSnackbar(t('visits.ended'), 'success'); void loadData(); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const elapsed = (date: string) => {
    const mins = Math.max(0, Math.floor((now - new Date(date).getTime()) / 60000));
    return mins < 60 ? t('visits.minutes', { m: mins }) : t('visits.hours_minutes', { h: Math.floor(mins / 60), m: mins % 60 });
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('visits.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('visits.title')}</h1><button className="btn-primary" onClick={() => setShowModal(true)}><i className="bi bi-plus"></i> {t('visits.new')}</button></div>

      <div className="grid-4 mb-3">
        <div className="tile stat-tile"><div className="stat-value">{stats?.actives ?? 0}</div><div className="stat-label">{t('visits.stat.active')}</div></div>
        <div className="tile stat-tile"><div className="stat-value">{stats?.today ?? 0}</div><div className="stat-label">{t('visits.stat.today')}</div></div>
        <div className="tile stat-tile"><div className={`stat-value ${countOf('urgence') > 0 ? 'stat-value-urgent' : ''}`}>{countOf('urgence')}</div><div className="stat-label">{t('visits.stat.emergency')}</div></div>
        <div className="tile stat-tile"><div className="stat-value">{countOf('hospitalisation')}</div><div className="stat-label">{t('visits.stat.inpatient')}</div></div>
      </div>

      <table className="data-table">
        <thead><tr><th>{t('common.patient')}</th><th>{t('common.service')}</th><th>{t('common.type')}</th><th>{t('visits.start')}</th><th>{t('visits.duration')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
        <tbody>
          {visites.map(v => (
            <tr key={v.id}>
              <td className="fw-600"><Link to={`/app/patients/${v.patient_id}`}>{v.patient_prenom} {v.patient_nom}</Link></td>
              <td>{v.service_nom || '-'}</td>
              <td><StatusBadge tone={TYPE_TONE[v.type_visite] ?? 'neutral'}>{labelFor(v.type_visite)}</StatusBadge></td>
              <td>{new Date(v.date_debut).toLocaleTimeString(intlLocale(), inTz({ hour: '2-digit', minute: '2-digit' }))}</td>
              <td>{elapsed(v.date_debut)}</td>
              <td><button className="btn-ghost btn-sm" onClick={() => handleTerminer(v)}><i className="bi bi-check2"></i> {t('visits.end')}</button></td>
            </tr>
          ))}
          {visites.length === 0 && <tr><td colSpan={6} className="table-empty"><i className="bi bi-door-open"></i>{t('visits.none')}</td></tr>}
        </tbody>
      </table>

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="visit-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="visit-title">{t('visits.new')}</h3><button className="btn-icon" onClick={() => setShowModal(false)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <form onSubmit={handleSubmit}>
              <div className="modal-body">
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{t('common.patient')} * <span className="text-muted label-hint">{t('imaging.name_or_ref')}</span></label>
                    <PatientTypeahead value={form.patient_id} onChange={id => setForm({ ...form, patient_id: id })} required autoFocus />
                  </div>
                  <div className="form-group"><label className="form-label" htmlFor="v-svc">{t('common.service')}</label><select id="v-svc" className="form-select" value={form.service_id} onChange={e => setForm({ ...form, service_id: e.target.value })}><option value="">{t('common.select')}</option>{services.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}</select></div>
                </div>
                <div className="form-group"><label className="form-label" htmlFor="v-type">{t('visits.type')}</label>
                  <select id="v-type" className="form-select" value={form.type_visite} onChange={e => setForm({ ...form, type_visite: e.target.value })}>
                    {typesVisite.length === 0
                      ? DEFAULT_TYPES.map(c => <option key={c} value={c}>{t(`visits.type.${c}`)}</option>)
                      : typesVisite.map(x => <option key={x.code} value={x.code.toLowerCase()}>{x.libelle}</option>)}
                  </select>
                </div>
                <div className="form-group"><label className="form-label" htmlFor="v-notes">{t('admission.notes')}</label><textarea id="v-notes" className="form-textarea" rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></div>
              </div>
              <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('visits.start_button')}</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
