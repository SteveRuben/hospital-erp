import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { getPavillons, createPavillon, getLits, createLit, updateLitStatut, getHospitalisations, sortieHospitalisation, getLitsStats, getServices, printResumeSortie } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import type { Service } from '../types';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

type Tone = 'done' | 'urgent' | 'waiting' | 'progress' | 'neutral';
const BED_TONE: Record<string, Tone> = { disponible: 'done', occupe: 'urgent', maintenance: 'waiting', reserve: 'progress' };
const BED_TYPES = ['standard', 'soins_intensifs', 'pediatrique', 'maternite', 'isolement'];
const EMPTY_WARD = { nom: '', etage: '', service_id: '', capacite: '', description: '' };
const EMPTY_BED = { pavillon_id: '', numero: '', type_lit: 'standard' };
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

interface Pavillon { id: number; nom: string; etage: string | null; service_nom: string | null; nb_lits: number; lits_disponibles: number }
interface Lit { id: number; numero: string; pavillon_nom: string; etage: string | null; type_lit: string; statut: string }
interface Hosp { id: number; patient_id: number; patient_nom: string; patient_prenom: string; lit_numero: string | null; pavillon_nom: string | null; medecin_nom: string | null; medecin_prenom: string | null; service_nom: string | null; date_admission: string }
interface Stats { totalLits: number; disponibles: number; occupes: number; hospitalisations: number }

export default function Lits() {
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const [tab, setTab] = useState<'lits' | 'hospitalisations' | 'pavillons'>('lits');
  const [pavillons, setPavillons] = useState<Pavillon[]>([]);
  const [lits, setLits] = useState<Lit[]>([]);
  const [hosps, setHosps] = useState<Hosp[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState<'pavillon' | 'lit' | null>(null);
  const [pavForm, setPavForm] = useState(EMPTY_WARD);
  const [litForm, setLitForm] = useState(EMPTY_BED);

  useEffect(() => { void loadAll(); }, []);

  // The page no longer downloads the full patient and doctor lists it never used.
  const loadAll = async () => {
    try {
      const [p, l, h, s, srv] = await Promise.all([getPavillons(), getLits(), getHospitalisations(), getLitsStats(), getServices()]);
      setPavillons(p.data); setLits(l.data); setHosps(h.data); setStats(s.data); setServices(srv.data);
    } catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const run = async (action: () => Promise<unknown>, done: string) => {
    try { await action(); showSnackbar(done, 'success'); await loadAll(); return true; }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); return false; }
  };
  const handlePavillon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run(() => createPavillon(pavForm), t('beds.ward_created'))) { setShowModal(null); setPavForm(EMPTY_WARD); }
  };
  const handleLit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run(() => createLit(litForm), t('beds.bed_created'))) { setShowModal(null); setLitForm(EMPTY_BED); }
  };
  // Discharge frees the bed and ends the stay: confirm first (it was one click).
  const handleSortie = async (h: Hosp) => {
    if (!(await confirm({ message: t('beds.discharge_confirm', { name: `${h.patient_prenom} ${h.patient_nom}` }) }))) return;
    await run(() => sortieHospitalisation(h.id), t('beds.discharged'));
  };
  const setBedStatus = (l: Lit, statut: string) => run(() => updateLitStatut(l.id, statut), t('beds.status_saved'));

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const TABS = [['lits', 'beds.tab.beds'], ['hospitalisations', 'beds.tab.stays'], ['pavillons', 'beds.tab.wards']] as const;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('beds.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('beds.title')}</h1>
        {tab === 'pavillons' && <button className="btn-primary" onClick={() => setShowModal('pavillon')}><i className="bi bi-plus"></i> {t('beds.new_ward')}</button>}
        {tab === 'lits' && <button className="btn-primary" onClick={() => setShowModal('lit')}><i className="bi bi-plus"></i> {t('beds.new_bed')}</button>}
        {tab === 'hospitalisations' && <Link className="btn-primary" to="/app/lits/admission"><i className="bi bi-plus"></i> {t('beds.admit')}</Link>}
      </div>

      <div className="grid-4 mb-3">
        <div className="tile stat-tile"><div className="stat-value">{stats?.totalLits ?? 0}</div><div className="stat-label">{t('beds.stat.total')}</div></div>
        <div className="tile stat-tile"><div className="stat-value stat-value-done">{stats?.disponibles ?? 0}</div><div className="stat-label">{t('beds.stat.free')}</div></div>
        <div className="tile stat-tile"><div className="stat-value stat-value-urgent">{stats?.occupes ?? 0}</div><div className="stat-label">{t('beds.stat.occupied')}</div></div>
        <div className="tile stat-tile"><div className="stat-value">{stats?.hospitalisations ?? 0}</div><div className="stat-label">{t('beds.stat.stays')}</div></div>
      </div>

      <div className="tabs tabs-scroll mb-2" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tab-item ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{t(label)}</button>
        ))}
      </div>

      {tab === 'lits' && (
        <table className="data-table">
          <thead><tr><th>{t('billing.number')}</th><th>{t('beds.ward')}</th><th>{t('beds.floor')}</th><th>{t('common.type')}</th><th>{t('common.status')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
          <tbody>
            {lits.map(l => (
              <tr key={l.id}>
                <td className="fw-600">{l.numero}</td><td>{l.pavillon_nom}</td><td>{l.etage || '-'}</td><td>{t(`beds.type.${l.type_lit}`)}</td>
                <td><StatusBadge tone={BED_TONE[l.statut] ?? 'neutral'}>{t(`beds.status.${l.statut}`)}</StatusBadge></td>
                <td className="cell-actions">
                  {l.statut === 'disponible' && <button className="btn-ghost btn-sm" onClick={() => setBedStatus(l, 'maintenance')}>{t('beds.to_maintenance')}</button>}
                  {l.statut === 'maintenance' && <button className="btn-ghost btn-sm" onClick={() => setBedStatus(l, 'disponible')}>{t('beds.to_free')}</button>}
                </td>
              </tr>
            ))}
            {lits.length === 0 && <tr><td colSpan={6} className="table-empty"><i className="bi bi-hospital"></i>{t('beds.no_beds')}</td></tr>}
          </tbody>
        </table>
      )}

      {tab === 'hospitalisations' && (
        <table className="data-table">
          <thead><tr><th>{t('common.patient')}</th><th>{t('beds.bed')}</th><th>{t('beds.ward')}</th><th>{t('imaging.doctor')}</th><th>{t('common.service')}</th><th>{t('beds.admitted')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
          <tbody>
            {hosps.map(h => (
              <tr key={h.id}>
                <td className="fw-600"><Link to={`/app/patients/${h.patient_id}`}>{h.patient_prenom} {h.patient_nom}</Link></td>
                <td>{h.lit_numero || '-'}</td><td>{h.pavillon_nom || '-'}</td>
                <td>{h.medecin_nom ? t('common.dr_name', { name: `${h.medecin_prenom ?? ''} ${h.medecin_nom}`.trim() }) : '-'}</td>
                <td>{h.service_nom || '-'}</td><td>{new Date(h.date_admission).toLocaleDateString(intlLocale(), inTz())}</td>
                <td className="cell-actions">
                  <button className="btn-ghost btn-sm" onClick={() => handleSortie(h)}><i className="bi bi-box-arrow-right"></i> {t('beds.discharge')}</button>
                  <button className="btn-icon" onClick={() => printResumeSortie(h.id)} title={t('beds.print_summary')} aria-label={t('beds.print_summary')}><i className="bi bi-printer"></i></button>
                </td>
              </tr>
            ))}
            {hosps.length === 0 && <tr><td colSpan={7} className="table-empty"><i className="bi bi-person-badge"></i>{t('beds.no_stays')}</td></tr>}
          </tbody>
        </table>
      )}

      {tab === 'pavillons' && (
        pavillons.length === 0 ? <div className="table-empty"><i className="bi bi-building"></i>{t('beds.no_wards')}</div> : (
          <div className="card-grid">
            {pavillons.map(p => (
              <div className="tile tile-padded" key={p.id}>
                <h2 className="section-subtitle">{p.nom}</h2>
                {p.etage && <p className="text-muted text-small">{t('beds.floor_value', { v: p.etage })}</p>}
                {p.service_nom && <p className="text-muted text-small">{t('beds.service_value', { v: p.service_nom })}</p>}
                <div className="ward-counts">
                  <span><strong>{p.nb_lits}</strong> <span className="text-muted text-small">{t('beds.beds_count')}</span></span>
                  <span><strong className="text-success">{p.lits_disponibles}</strong> <span className="text-muted text-small">{t('beds.free_count')}</span></span>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {showModal === 'pavillon' && (
        <div className="modal-overlay" onClick={() => setShowModal(null)}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="ward-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="ward-title">{t('beds.new_ward')}</h3><button className="btn-icon" onClick={() => setShowModal(null)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <form onSubmit={handlePavillon}>
              <div className="modal-body">
                <div className="grid-2">
                  <div className="form-group"><label className="form-label" htmlFor="w-name">{t('pharmacy.name')} *</label><input id="w-name" type="text" className="form-input" value={pavForm.nom} onChange={e => setPavForm({ ...pavForm, nom: e.target.value })} required /></div>
                  <div className="form-group"><label className="form-label" htmlFor="w-floor">{t('beds.floor')}</label><input id="w-floor" type="text" className="form-input" value={pavForm.etage} onChange={e => setPavForm({ ...pavForm, etage: e.target.value })} /></div>
                </div>
                <div className="grid-2">
                  <div className="form-group"><label className="form-label" htmlFor="w-svc">{t('common.service')}</label><select id="w-svc" className="form-select" value={pavForm.service_id} onChange={e => setPavForm({ ...pavForm, service_id: e.target.value })}><option value="">{t('common.select')}</option>{services.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}</select></div>
                  <div className="form-group"><label className="form-label" htmlFor="w-cap">{t('beds.capacity')}</label><input id="w-cap" type="number" min="0" className="form-input" value={pavForm.capacite} onChange={e => setPavForm({ ...pavForm, capacite: e.target.value })} /></div>
                </div>
              </div>
              <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(null)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('beds.create')}</button></div>
            </form>
          </div>
        </div>
      )}

      {showModal === 'lit' && (
        <div className="modal-overlay" onClick={() => setShowModal(null)}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="bed-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="bed-title">{t('beds.new_bed')}</h3><button className="btn-icon" onClick={() => setShowModal(null)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <form onSubmit={handleLit}>
              <div className="modal-body">
                <div className="grid-3">
                  <div className="form-group"><label className="form-label" htmlFor="b-ward">{t('beds.ward')} *</label><select id="b-ward" className="form-select" value={litForm.pavillon_id} onChange={e => setLitForm({ ...litForm, pavillon_id: e.target.value })} required><option value="">{t('common.select')}</option>{pavillons.map(p => <option key={p.id} value={p.id}>{p.nom}</option>)}</select></div>
                  <div className="form-group"><label className="form-label" htmlFor="b-num">{t('beds.bed_number')} *</label><input id="b-num" type="text" className="form-input" value={litForm.numero} onChange={e => setLitForm({ ...litForm, numero: e.target.value })} required placeholder={t('beds.bed_number_placeholder')} /></div>
                  <div className="form-group"><label className="form-label" htmlFor="b-type">{t('common.type')}</label><select id="b-type" className="form-select" value={litForm.type_lit} onChange={e => setLitForm({ ...litForm, type_lit: e.target.value })}>{BED_TYPES.map(ty => <option key={ty} value={ty}>{t(`beds.type.${ty}`)}</option>)}</select></div>
                </div>
              </div>
              <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(null)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('beds.create')}</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
