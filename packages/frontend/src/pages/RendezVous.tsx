import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { getRendezVous, updateRendezVousStatut, deleteRendezVous, getMedecins, getServices, getMedecinCreneaux } from '../services/api';
import type { RendezVous as RDV, Medecin, Service } from '../types';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { intlLocale, t } from '../i18n';
import { StatusBadge, type StatusTone } from '../components/StatusBadge';
import { rdvCounts } from '../lib/rdvCounts';
import { inTz, hospitalDay } from '../lib/hospitalTime';

// Appointment status → shared tone; labels are appointment.status.<value>.
const STATUS_TONE: Record<string, StatusTone> = {
  planifie: 'neutral', confirme: 'waiting', en_cours: 'progress',
  termine: 'done', annule: 'cancelled', absent: 'cancelled',
};
const statusLabel = (statut: string) => {
  const key = `appointment.status.${statut}`;
  const label = t(key);
  return label === key ? statut : label;
};

export default function RendezVous() {
  const navigate = useNavigate();
  const [rdvs, setRdvs] = useState<RDV[]>([]);
  const [medecins, setMedecins] = useState<Medecin[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();

  // Vue : liste classique ou planning (médecins × RDV + disponibilités d'un jour).
  const [view, setView] = useState<'liste' | 'planning'>('liste');
  const [planningDate, setPlanningDate] = useState(() => hospitalDay());
  const [planningSlots, setPlanningSlots] = useState<Record<number, string[]>>({});
  const [loadingPlanning, setLoadingPlanning] = useState(false);

  // Planning : créneaux libres de chaque médecin pour la date choisie.
  useEffect(() => {
    if (view !== 'planning' || medecins.length === 0) { return; }
    let alive = true;
    setLoadingPlanning(true);
    Promise.all(medecins.map(m =>
      getMedecinCreneaux(m.id, planningDate)
        .then(r => [m.id, r.data.creneaux] as const)
        .catch(() => [m.id, [] as string[]] as const),
    ))
      .then(entries => { if (alive) setPlanningSlots(Object.fromEntries(entries)); })
      .finally(() => { if (alive) setLoadingPlanning(false); });
    return () => { alive = false; };
  }, [view, planningDate, medecins]);

  const [searchParams] = useSearchParams();
  useEffect(() => { loadData(); }, []);

  // Deep-link from PatientDetail's RDV shortcut. The URL carries
  // ?new=1&patient_id=N — redirect to the new RDV page with the patient prefilled.
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    const pid = searchParams.get('patient_id');
    if (pid) {
      navigate(`/app/rendezvous/nouveau?patient_id=${pid}`);
    } else {
      navigate('/app/rendezvous/nouveau');
    }
  }, [searchParams, navigate]);

  const loadData = async () => {
    try {
      const [r, m, s] = await Promise.all([getRendezVous(), getMedecins(), getServices()]);
      setRdvs(r.data); setMedecins(m.data); setServices(s.data);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const changeStatut = async (id: number, statut: string) => {
    try { await updateRendezVousStatut(id, statut); loadData(); } catch { showSnackbar(t('common.error'), 'error'); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const counts = rdvCounts(rdvs, hospitalDay());

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('module.rendezvous')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('module.rendezvous')}</h1><button className="btn-primary" onClick={() => navigate('/app/rendezvous/nouveau')}><i className="bi bi-plus"></i> {t('appointment.new_short')}</button></div>

      <div className="grid-4 mb-3">
        <div className="tile stat-tile"><div className="stat-value">{counts.today}</div><div className="stat-label">{t('appointment.today')}</div></div>
        <div className="tile stat-tile"><div className="stat-value stat-value-waiting">{counts.confirmed}</div><div className="stat-label">{t('appointment.confirmed_today')}</div></div>
        <div className="tile stat-tile"><div className="stat-value stat-value-progress">{counts.inProgress}</div><div className="stat-label">{t('appointment.in_progress')}</div></div>
        <div className="tile stat-tile"><div className="stat-value">{counts.upcoming}</div><div className="stat-label">{t('appointment.upcoming')}</div></div>
      </div>

      <div className="tabs mb-2">
        <button className={`tab-item ${view === 'liste' ? 'active' : ''}`} onClick={() => setView('liste')}>{t('appointment.view_list')}</button>
        <button className={`tab-item ${view === 'planning' ? 'active' : ''}`} onClick={() => setView('planning')}>{t('appointment.view_planning')}</button>
      </div>

      {view === 'planning' && (
        <div className="tile tile-roomy">
          <div className="inline-field">
            <label className="form-label" htmlFor="planning-day">{t('appointment.day')}</label>
            <input id="planning-day" type="date" className="form-input input-date" value={planningDate} onChange={e => setPlanningDate(e.target.value)} />
            {loadingPlanning && <span className="text-muted text-sm">{t('common.loading')}</span>}
          </div>
          {(() => {
            const dayRdvs = rdvs.filter(r => hospitalDay(r.date_rdv) === planningDate);
            return medecins.map(m => {
              const booked = dayRdvs
                .filter(r => (r as any).medecin_id === m.id && r.statut !== 'annule')
                .sort((a, b) => new Date(a.date_rdv).getTime() - new Date(b.date_rdv).getTime());
              const free = planningSlots[m.id] ?? [];
              return (
                <div key={m.id} className="planning-row">
                  <div className="planning-doctor">{t('common.dr_name', { name: `${m.prenom} ${m.nom}` })}</div>
                  <div className="planning-slots">
                    {booked.length === 0 && free.length === 0 && (
                      <span className="text-muted text-xs">{t('appointment.no_schedule')}</span>
                    )}
                    {booked.map(r => (
                      <span key={r.id} title={`${r.patient_prenom ?? ''} ${r.patient_nom ?? ''} — ${statusLabel(r.statut)}`}>
                        <StatusBadge tone="progress">
                          <i className="bi bi-calendar-check"></i> {new Date(r.date_rdv).toLocaleTimeString(intlLocale(), inTz({ hour: '2-digit', minute: '2-digit' }))} {r.patient_prenom} {r.patient_nom}
                        </StatusBadge>
                      </span>
                    ))}
                    {free.map(c => (
                      <span key={c} title={t('appointment.free_slot')}><StatusBadge tone="done">{c}</StatusBadge></span>
                    ))}
                  </div>
                </div>
              );
            });
          })()}
          {medecins.length === 0 && <div className="text-muted text-sm">{t('appointment.no_doctor')}</div>}
          <div className="planning-legend">
            <StatusBadge tone="progress">{t('appointment.legend_booked_tag')}</StatusBadge> {t('appointment.legend_booked')}
            <StatusBadge tone="done">{t('appointment.legend_free_tag')}</StatusBadge> {t('appointment.legend_free')}
          </div>
        </div>
      )}

      {view === 'liste' && (
      <table className="data-table">
        <thead><tr><th>{t('appointment.time')}</th><th>{t('common.patient')}</th><th>{t('common.doctor')}</th><th>{t('common.service')}</th><th>{t('appointment.motif')}</th><th>{t('common.status')}</th><th>{t('common.actions')}</th></tr></thead>
        <tbody>
          {rdvs.map(r => (
            <tr key={r.id}>
              <td>
                <div className="cell-badges">
                  {new Date(r.date_rdv).toLocaleTimeString(intlLocale(), inTz({ hour: '2-digit', minute: '2-digit' }))}
                  {(r as any).priorite === 'urgent' && <StatusBadge tone="urgent">{t('priority.urgent')}</StatusBadge>}
                  {(r as any).priorite === 'prioritaire' && <StatusBadge tone="waiting">{t('priority.prioritaire')}</StatusBadge>}
                </div>
              </td>
              <td>{r.patient_prenom} {r.patient_nom}</td>
              <td>{t('common.dr_name', { name: `${r.medecin_prenom ?? ''} ${r.medecin_nom ?? ''}`.trim() })}</td>
              <td>{r.service_nom || '-'}</td>
              <td>{r.motif || '-'}</td>
              <td><StatusBadge tone={STATUS_TONE[r.statut] ?? 'neutral'}>{statusLabel(r.statut)}</StatusBadge></td>
              <td>
                <div className="d-flex gap-1">
                  {r.statut === 'planifie' && <button className="btn-ghost btn-sm" onClick={() => changeStatut(r.id, 'confirme')}>{t('common.confirm')}</button>}
                  {r.statut === 'confirme' && <button className="btn-ghost btn-sm" onClick={() => changeStatut(r.id, 'en_cours')}>{t('appointment.start')}</button>}
                  {r.statut === 'en_cours' && <button className="btn-ghost btn-sm" onClick={() => changeStatut(r.id, 'termine')}>{t('appointment.finish')}</button>}
                  {['planifie', 'confirme'].includes(r.statut) && <button className="btn-ghost btn-sm text-danger" onClick={() => changeStatut(r.id, 'annule')}>{t('common.cancel')}</button>}
                  <button className="btn-icon" title={t('common.delete')} aria-label={t('common.delete')} onClick={async () => { const ok = await confirm({ message: t('appointment.delete_confirm'), variant: 'danger' }); if (ok) { await deleteRendezVous(r.id); loadData(); }}}><i className="bi bi-trash"></i></button>
                </div>
              </td>
            </tr>
          ))}
          {rdvs.length === 0 && <tr><td colSpan={7} className="table-empty"><i className="bi bi-calendar-event"></i>{t('appointment.none')}</td></tr>}
        </tbody>
      </table>
      )}
    </div>
  );
}