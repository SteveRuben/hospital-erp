import { useEffect, useState, useContext } from 'react';
import { Link } from 'react-router-dom';
import { getAssurancesAdmin, getPrisesEnCharge, updatePECStatut, type AssuranceAdminRow, type PriseEnChargeRow } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { StatusBadge } from '../components/StatusBadge';
import { AuthContext } from '../App';
import { useMoney, formatDate } from '../components/format';
import { t } from '../i18n';

type Statut = PriseEnChargeRow['statut'];
const STATUTS: Statut[] = ['en_attente', 'accordee', 'payee', 'refusee'];
const TONE: Record<Statut, 'waiting' | 'progress' | 'done' | 'cancelled'> = { en_attente: 'waiting', accordee: 'progress', payee: 'done', refusee: 'cancelled' };
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

export default function Assurances() {
  const fmt = useMoney();
  const { user } = useContext(AuthContext);
  const { showSnackbar } = useSnackbar();
  const [tab, setTab] = useState<'pec' | 'registre'>('pec');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [pec, setPec] = useState<PriseEnChargeRow[]>([]);
  const [filterAssurance, setFilterAssurance] = useState('');
  const [filterStatut, setFilterStatut] = useState('');
  const [editPec, setEditPec] = useState<{ row: PriseEnChargeRow; nextStatut: Statut; notes: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [assurances, setAssurances] = useState<AssuranceAdminRow[]>([]);

  const isAdmin = user?.role === 'admin';
  const canEdit = user?.role === 'admin' || user?.role === 'comptable';

  useEffect(() => { void loadAll(); }, [filterAssurance, filterStatut]);

  const loadAll = async () => {
    setLoading(true);
    // Both lists are admin/accountant only on the API: a refusal used to
    // show as an empty page ("no coverage"), now it says so.
    const [a, p] = await Promise.allSettled([
      getAssurancesAdmin(),
      getPrisesEnCharge({ assurance_id: filterAssurance ? Number(filterAssurance) : undefined, statut: filterStatut || undefined }),
    ]);
    setAssurances(a.status === 'fulfilled' ? a.value.data : []);
    setPec(p.status === 'fulfilled' ? p.value.data : []);
    setLoadError(a.status === 'rejected' || p.status === 'rejected');
    setLoading(false);
  };

  const submitChangeStatut = async () => {
    if (!editPec) return;
    setSaving(true);
    try {
      await updatePECStatut(editPec.row.id, editPec.nextStatut, editPec.notes || undefined);
      setEditPec(null);
      showSnackbar(t('insurers.status_updated'), 'success');
      await loadAll();
    } catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
    finally { setSaving(false); }
  };

  if (loading && pec.length === 0 && assurances.length === 0) return <div className="loading"><div className="spinner"></div></div>;

  const totalAttente = assurances.reduce((s, a) => s + a.nb_en_attente, 0);
  const totalAccordee = assurances.reduce((s, a) => s + a.nb_accordee, 0);
  const montantARecouvrer = assurances.reduce((s, a) => s + Number(a.montant_a_recouvrer), 0);
  const montantRecouvre = assurances.reduce((s, a) => s + Number(a.montant_recouvre), 0);

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('insurers.crumb')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('insurers.title')}</h1></div>

      {loadError && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{t('insurers.load_error')}</span></div>}

      <div className="grid-4 mb-3">
        <div className="tile stat-tile"><div className="stat-value">{totalAttente}</div><div className="stat-label">{t('insurers.stat_pending')}</div></div>
        <div className="tile stat-tile"><div className="stat-value stat-value-progress">{totalAccordee}</div><div className="stat-label">{t('insurers.stat_granted')}</div></div>
        <div className="tile stat-tile"><div className="stat-value stat-value-waiting">{fmt(montantARecouvrer)}</div><div className="stat-label">{t('insurers.stat_to_recover')}</div></div>
        <div className="tile stat-tile"><div className="stat-value stat-value-done">{fmt(montantRecouvre)}</div><div className="stat-label">{t('insurers.stat_recovered')}</div></div>
      </div>

      <div className="tabs tabs-scroll mb-2" role="tablist">
        <button role="tab" aria-selected={tab === 'pec'} className={`tab-item ${tab === 'pec' ? 'active' : ''}`} onClick={() => setTab('pec')}>{t('insurers.tab_pec', { n: pec.length })}</button>
        <button role="tab" aria-selected={tab === 'registre'} className={`tab-item ${tab === 'registre' ? 'active' : ''}`} onClick={() => setTab('registre')}>{t('insurers.tab_registry', { n: assurances.length })}</button>
      </div>

      {tab === 'pec' && (
        <div>
          <div className="tile filter-row mb-2">
            <select className="form-select filter-select" aria-label={t('insurers.filter_insurer')} value={filterAssurance} onChange={e => setFilterAssurance(e.target.value)}>
              <option value="">{t('insurers.all_insurers')}</option>
              {assurances.map(a => <option key={a.id} value={a.id}>{a.nom}</option>)}
            </select>
            <select className="form-select filter-select" aria-label={t('common.status')} value={filterStatut} onChange={e => setFilterStatut(e.target.value)}>
              <option value="">{t('insurers.all_statuses')}</option>
              {STATUTS.map(s => <option key={s} value={s}>{t(`insurers.status.${s}`)}</option>)}
            </select>
            {(filterAssurance || filterStatut) && <button className="btn-ghost btn-sm" onClick={() => { setFilterAssurance(''); setFilterStatut(''); }}>{t('common.reset')}</button>}
          </div>

          <table className="data-table">
            <thead><tr><th>{t('common.date')}</th><th>{t('common.patient')}</th><th>{t('insurers.insurer')}</th><th>{t('insurers.policy')}</th><th>{t('insurers.exam')}</th><th>{t('insurers.total')}</th><th>{t('insurers.insurer_share')}</th><th>{t('insurers.patient_share')}</th><th>{t('common.status')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
            <tbody>
              {pec.map(p => (
                <tr key={p.id}>
                  <td>{formatDate(p.createdAt)}</td>
                  <td className="fw-600">
                    <Link to={`/app/patients/${p.patientId}`}>{p.patient_prenom} {p.patient_nom}</Link>
                    {p.patient_reference && <> <span className="text-muted text-small">{p.patient_reference}</span></>}
                  </td>
                  <td>{p.assurance_nom}{p.assurance_code && <> <span className="text-muted text-small">({p.assurance_code})</span></>}</td>
                  <td className="mono">{p.numeroPolice}</td>
                  <td>{p.examen_type || '-'}</td>
                  <td className="fw-600">{fmt(p.montantTotal)}</td>
                  <td>{fmt(p.montantAssurance)}</td>
                  <td>{fmt(p.montantPatient)}</td>
                  <td><StatusBadge tone={TONE[p.statut]}>{t(`insurers.status.${p.statut}`)}</StatusBadge></td>
                  <td className="nowrap">
                    {canEdit && p.statut === 'en_attente' && (
                      <>
                        <button className="btn-icon" title={t('insurers.action.accordee')} aria-label={t('insurers.action.accordee')} onClick={() => setEditPec({ row: p, nextStatut: 'accordee', notes: '' })}><i className="bi bi-check-circle text-info"></i></button>
                        <button className="btn-icon" title={t('insurers.action.refusee')} aria-label={t('insurers.action.refusee')} onClick={() => setEditPec({ row: p, nextStatut: 'refusee', notes: '' })}><i className="bi bi-x-circle text-danger"></i></button>
                      </>
                    )}
                    {canEdit && p.statut === 'accordee' && (
                      <button className="btn-icon" title={t('insurers.action.payee')} aria-label={t('insurers.action.payee')} onClick={() => setEditPec({ row: p, nextStatut: 'payee', notes: '' })}><i className="bi bi-cash-coin text-success"></i></button>
                    )}
                  </td>
                </tr>
              ))}
              {pec.length === 0 && <tr><td colSpan={10} className="table-empty"><i className="bi bi-shield-check"></i>{t('insurers.no_pec')}</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'registre' && (
        <div>
          <div className="detail-head mb-2">
            <p className="text-muted text-small">{t('insurers.registry_hint')}</p>
            {isAdmin && <Link className="btn-primary btn-sm" to="/app/assurances/nouvelle"><i className="bi bi-plus"></i> {t('insurers.new')}</Link>}
          </div>
          <table className="data-table">
            <thead><tr><th>{t('pharmacy.name')}</th><th>{t('services.code')}</th><th>{t('insurers.contact')}</th><th>{t('insurers.rate')}</th><th>{t('common.status')}</th><th>{t('insurers.status.en_attente')}</th><th>{t('insurers.granted_pl')}</th><th>{t('insurers.paid_pl')}</th><th>{t('insurers.refused_pl')}</th><th>{t('insurers.stat_to_recover')}</th><th>{t('insurers.stat_recovered')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
            <tbody>
              {assurances.map(a => (
                <tr key={a.id} className={a.actif ? undefined : 'row-muted'}>
                  <td className="fw-600">{a.nom}</td>
                  <td className="mono">{a.code || '-'}</td>
                  <td>{a.contact || '-'}</td>
                  <td>{a.tauxDefaut != null ? `${a.tauxDefaut} %` : '-'}</td>
                  <td>{a.actif ? <StatusBadge tone="done">{t('common.active_f')}</StatusBadge> : <StatusBadge tone="cancelled">{t('common.inactive_f')}</StatusBadge>}</td>
                  <td>{a.nb_en_attente}</td>
                  <td>{a.nb_accordee}</td>
                  <td>{a.nb_payee}</td>
                  <td>{a.nb_refusee}</td>
                  <td className="fw-600">{fmt(a.montant_a_recouvrer)}</td>
                  <td className="fw-600">{fmt(a.montant_recouvre)}</td>
                  <td>{isAdmin && <Link className="btn-icon" to={`/app/assurances/${a.id}/modifier`} title={t('common.edit')} aria-label={`${t('common.edit')} ${a.nom}`}><i className="bi bi-pencil"></i></Link>}</td>
                </tr>
              ))}
              {assurances.length === 0 && <tr><td colSpan={12} className="table-empty">{t('insurers.none')}</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {editPec && (
        <div className="modal-overlay" onClick={() => setEditPec(null)}>
          <div className="modal-container modal-narrow" role="dialog" aria-modal="true" aria-labelledby="pec-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3 id="pec-title">{t(`insurers.action_title.${editPec.nextStatut}`)}</h3>
              <button className="btn-icon" onClick={() => setEditPec(null)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button>
            </div>
            <div className="modal-body">
              <div className="option-box mb-2">
                <div className="fw-600">{editPec.row.patient_prenom} {editPec.row.patient_nom}</div>
                <div className="text-muted text-small">{editPec.row.assurance_nom} — {editPec.row.numeroPolice}</div>
                <div className="text-muted text-small">{t('insurers.modal_amounts', { total: fmt(editPec.row.montantTotal), share: fmt(editPec.row.montantAssurance) })}</div>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="pec-notes">{t('insurers.notes')} <span className="text-muted label-hint">{t('common.optional')}</span></label>
                <textarea id="pec-notes" className="form-textarea" rows={3} value={editPec.notes} onChange={e => setEditPec({ ...editPec, notes: e.target.value })}
                  placeholder={editPec.nextStatut === 'refusee' ? t('insurers.notes_refused') : editPec.nextStatut === 'payee' ? t('insurers.notes_paid') : ''} />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setEditPec(null)}>{t('common.cancel')}</button>
              <button className={editPec.nextStatut === 'refusee' ? 'btn-danger' : 'btn-primary'} onClick={submitChangeStatut} disabled={saving}>{saving ? t('common.saving') : t('common.confirm')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
