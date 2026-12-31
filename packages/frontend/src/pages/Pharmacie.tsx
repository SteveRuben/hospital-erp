import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { getMedicaments, deleteMedicament, getStock, createStock, getMouvements, createMouvement, getPharmacieAlertes, getDispensations, approuverMouvement, rejeterMouvement } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { useMoney } from '../components/format';
import { StatusBadge, type StatusTone } from '../components/StatusBadge';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

const MVT_TONE: Record<string, StatusTone> = { entree: 'done', sortie: 'progress', ajustement: 'waiting', perime: 'cancelled' };
const MVT_STATUS_TONE: Record<string, StatusTone> = { valide: 'done', rejete: 'cancelled', en_attente: 'waiting' };
const lowStock = (s: { quantite: number; quantite_min: number }) => Number(s.quantite) <= Number(s.quantite_min);

function currentRole(): string | undefined {
  try { return JSON.parse(localStorage.getItem('user') || '{}').role; } catch { return undefined; }
}

export default function Pharmacie() {
  const fmt = useMoney();
  const navigate = useNavigate();
  const role = currentRole();
  const [tab, setTab] = useState<'catalogue' | 'stock' | 'mouvements' | 'dispensations' | 'alertes'>('catalogue');
  const [medicaments, setMedicaments] = useState<any[]>([]);
  const [stock, setStockData] = useState<any[]>([]);
  const [mouvements, setMouvements] = useState<any[]>([]);
  const [dispensations, setDispensations] = useState<any[]>([]);
  const [alertes, setAlertes] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState<string | null>(null);
  const [stockForm, setStockForm] = useState({ medicament_id: '', lot: '', date_expiration: '', quantite: '', quantite_min: '10', prix_achat: '', fournisseur: '' });
  const [mvtForm, setMvtForm] = useState({ medicament_id: '', type_mouvement: 'entree', quantite: '', lot: '', motif: '' });
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();

  useEffect(() => { loadAll(); }, []);

  const loadAll = async () => {
    try {
      const [m, s, mv, a, , d] = await Promise.all([
        getMedicaments(), getStock(), getMouvements(), getPharmacieAlertes(),
        api.get('/reference-lists/forme_pharmaceutique').catch(() => ({ data: [] })),
        getDispensations(),
      ]);
      setMedicaments(m.data); setStockData(s.data); setMouvements(mv.data); setAlertes(a.data);
      setDispensations(d.data);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const handleDeleteMed = async (id: number, nom: string) => {
    const ok = await confirm({ message: t('pharmacy.deactivate_confirm', { name: nom }), variant: 'danger' });
    if (!ok) return;
    try {
      await deleteMedicament(id);
      showSnackbar(t('pharmacy.deactivated'), 'success');
      loadAll();
    } catch { showSnackbar(t('common.save_error'), 'error'); }
  };

  const handleStock = async (e: React.FormEvent) => { e.preventDefault(); try { await createStock({ ...stockForm, quantite: Number(stockForm.quantite), quantite_min: Number(stockForm.quantite_min), prix_achat: stockForm.prix_achat ? Number(stockForm.prix_achat) : null }); setShowModal(null); loadAll(); showSnackbar(t('pharmacy.stock_saved'), 'success'); } catch (err: any) { showSnackbar(err.response?.data?.error || t('common.save_error'), 'error'); } };
  const handleMvt = async (e: React.FormEvent) => { e.preventDefault(); try { await createMouvement({ ...mvtForm, quantite: Number(mvtForm.quantite) }); setShowModal(null); setMvtForm({ medicament_id: '', type_mouvement: 'entree', quantite: '', lot: '', motif: '' }); loadAll(); showSnackbar(t('pharmacy.movement_saved'), 'success'); } catch (err: any) { showSnackbar(err.response?.data?.error || t('common.save_error'), 'error'); } };

  const handleApprouverMvt = async (id: number) => {
    const ok = await confirm({ message: t('pharmacy.approve_confirm'), variant: 'warning' });
    if (!ok) return;
    try { await approuverMouvement(id); showSnackbar(t('pharmacy.approved'), 'success'); loadAll(); }
    catch (err: any) { showSnackbar(err.response?.data?.error || t('common.save_error'), 'error'); }
  };
  const handleRejeterMvt = async (id: number) => {
    const ok = await confirm({ message: t('pharmacy.reject_confirm'), variant: 'danger' });
    if (!ok) return;
    try { await rejeterMouvement(id); showSnackbar(t('pharmacy.rejected'), 'success'); loadAll(); }
    catch (err: any) { showSnackbar(err.response?.data?.error || t('common.save_error'), 'error'); }
  };

  const totalAlertes = alertes ? (alertes.stockBas?.length || 0) + (alertes.rupture?.length || 0) + (alertes.perimes?.length || 0) + (alertes.bientotPerimes?.length || 0) : 0;

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const date = (v: string) => new Date(v).toLocaleDateString(intlLocale(), inTz());
  const dateTime = (v: string) => new Date(v).toLocaleString(intlLocale(), inTz());

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('pharmacy.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('pharmacy.title')}</h1>
        <div className="d-flex gap-1">
          {tab === 'catalogue' && <button className="btn-primary" onClick={() => navigate('/app/pharmacie/nouveau')}><i className="bi bi-plus-lg"></i> {t('pharmacy.new_medicine')}</button>}
          {tab === 'stock' && <button className="btn-primary" aria-expanded={showModal === 'stock'} onClick={() => setShowModal(showModal === 'stock' ? null : 'stock')}><i className={`bi ${showModal === 'stock' ? 'bi-dash-lg' : 'bi-plus'}`}></i> {t('pharmacy.stock_in')}</button>}
          {tab === 'mouvements' && <button className="btn-primary" aria-expanded={showModal === 'mvt'} onClick={() => setShowModal(showModal === 'mvt' ? null : 'mvt')}><i className={`bi ${showModal === 'mvt' ? 'bi-dash-lg' : 'bi-plus'}`}></i> {t('pharmacy.movement')}</button>}
        </div>
      </div>

      <div className="grid-4 mb-3">
        <div className="tile stat-tile"><div className="stat-value">{medicaments.length}</div><div className="stat-label">{t('pharmacy.stat.medicines')}</div></div>
        <div className="tile stat-tile"><div className="stat-value">{stock.length}</div><div className="stat-label">{t('pharmacy.stat.lots')}</div></div>
        <div className="tile stat-tile"><div className="stat-value text-danger">{totalAlertes}</div><div className="stat-label">{t('pharmacy.stat.alerts')}</div></div>
        <div className="tile stat-tile"><div className="stat-value">{mouvements.length}</div><div className="stat-label">{t('pharmacy.stat.movements')}</div></div>
      </div>

      <div className="tabs tabs-scroll mb-2" role="tablist">
        <button role="tab" aria-selected={tab === 'catalogue'} className={`tab-item ${tab === 'catalogue' ? 'active' : ''}`} onClick={() => setTab('catalogue')}>{t('pharmacy.tab.catalogue')}</button>
        <button role="tab" aria-selected={tab === 'stock'} className={`tab-item ${tab === 'stock' ? 'active' : ''}`} onClick={() => setTab('stock')}>{t('pharmacy.tab.stock')}</button>
        <button role="tab" aria-selected={tab === 'mouvements'} className={`tab-item ${tab === 'mouvements' ? 'active' : ''}`} onClick={() => setTab('mouvements')}>{t('pharmacy.tab.movements')}</button>
        <button role="tab" aria-selected={tab === 'dispensations'} className={`tab-item ${tab === 'dispensations' ? 'active' : ''}`} onClick={() => setTab('dispensations')}>{t('pharmacy.tab.dispensations')}</button>
        <button role="tab" aria-selected={tab === 'alertes'} className={`tab-item ${tab === 'alertes' ? 'active' : ''}`} onClick={() => setTab('alertes')}>{t('pharmacy.tab.alerts')} {totalAlertes > 0 && <StatusBadge tone="urgent">{totalAlertes}</StatusBadge>}</button>
      </div>

      {tab === 'stock' && showModal === 'stock' && (
        <div className="tile tile-padded mb-2">
          <h3 className="section-subtitle">{t('pharmacy.stock_in_title')}</h3>
          <form onSubmit={handleStock}>
            <div className="form-group"><label className="form-label" htmlFor="st-med">{t('pharmacy.medicine')} *</label><select id="st-med" className="form-select" value={stockForm.medicament_id} onChange={e => setStockForm({...stockForm, medicament_id: e.target.value})} required><option value="">{t('common.select')}</option>{medicaments.map((m: any) => <option key={m.id} value={m.id}>{m.nom} {m.forme ? `(${m.forme})` : ''}</option>)}</select></div>
            <div className="grid-3">
              <div className="form-group"><label className="form-label" htmlFor="st-qty">{t('pharmacy.quantity')} *</label><input id="st-qty" type="number" min="0" className="form-input" value={stockForm.quantite} onChange={e => setStockForm({...stockForm, quantite: e.target.value})} required /></div>
              <div className="form-group"><label className="form-label" htmlFor="st-min">{t('pharmacy.min_level')}</label><input id="st-min" type="number" min="0" className="form-input" value={stockForm.quantite_min} onChange={e => setStockForm({...stockForm, quantite_min: e.target.value})} /></div>
              <div className="form-group"><label className="form-label" htmlFor="st-lot">{t('pharmacy.lot')}</label><input id="st-lot" type="text" className="form-input" value={stockForm.lot} onChange={e => setStockForm({...stockForm, lot: e.target.value})} /></div>
            </div>
            <div className="grid-2">
              <div className="form-group"><label className="form-label" htmlFor="st-exp">{t('pharmacy.expiry')}</label><input id="st-exp" type="date" className="form-input" value={stockForm.date_expiration} onChange={e => setStockForm({...stockForm, date_expiration: e.target.value})} /></div>
              <div className="form-group"><label className="form-label" htmlFor="st-sup">{t('pharmacy.supplier')}</label><input id="st-sup" type="text" className="form-input" value={stockForm.fournisseur} onChange={e => setStockForm({...stockForm, fournisseur: e.target.value})} /></div>
            </div>
            <div className="form-actions-inline"><button type="button" className="btn-secondary" onClick={() => setShowModal(null)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('common.save')}</button></div>
          </form>
        </div>
      )}

      {tab === 'mouvements' && showModal === 'mvt' && (
        <div className="tile tile-padded mb-2">
          <h3 className="section-subtitle">{t('pharmacy.movement_title')}</h3>
          <form onSubmit={handleMvt}>
            <div className="grid-2">
              <div className="form-group"><label className="form-label" htmlFor="mv-med">{t('pharmacy.medicine')} *</label><select id="mv-med" className="form-select" value={mvtForm.medicament_id} onChange={e => setMvtForm({...mvtForm, medicament_id: e.target.value})} required><option value="">{t('common.select')}</option>{medicaments.map((m: any) => <option key={m.id} value={m.id}>{m.nom}</option>)}</select></div>
              <div className="form-group"><label className="form-label" htmlFor="mv-type">{t('common.type')} *</label><select id="mv-type" className="form-select" value={mvtForm.type_mouvement} onChange={e => setMvtForm({...mvtForm, type_mouvement: e.target.value})}>
                <option value="entree">{t('pharmacy.mvt.entree')}</option><option value="sortie">{t('pharmacy.mvt.sortie')}</option>
                <option value="ajustement">{t('pharmacy.mvt.ajustement_long')}</option><option value="perime">{t('pharmacy.mvt.perime_long')}</option>
              </select></div>
            </div>
            <div className="grid-2">
              <div className="form-group"><label className="form-label" htmlFor="mv-qty">{t('pharmacy.quantity')} *</label><input id="mv-qty" type="number" min="1" className="form-input" value={mvtForm.quantite} onChange={e => setMvtForm({...mvtForm, quantite: e.target.value})} required /></div>
              <div className="form-group"><label className="form-label" htmlFor="mv-lot">{t('pharmacy.lot')}</label><input id="mv-lot" type="text" className="form-input" value={mvtForm.lot} onChange={e => setMvtForm({...mvtForm, lot: e.target.value})} /></div>
            </div>
            <div className="form-group"><label className="form-label" htmlFor="mv-why">{t('pharmacy.reason')}</label><input id="mv-why" type="text" className="form-input" value={mvtForm.motif} onChange={e => setMvtForm({...mvtForm, motif: e.target.value})} /></div>
            <div className="form-actions-inline"><button type="button" className="btn-secondary" onClick={() => setShowModal(null)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('common.save')}</button></div>
          </form>
        </div>
      )}

      {tab === 'catalogue' && (
        <table className="data-table">
          <thead><tr><th>{t('pharmacy.name')}</th><th>{t('pharmacy.inn')}</th><th>{t('pharmacy.form')}</th><th>{t('pharmacy.dosage')}</th><th>{t('billing.category')}</th><th>{t('pharmacy.price')}</th><th>{t('common.actions')}</th></tr></thead>
          <tbody>{medicaments.map((m: any) => <tr key={m.id}>
            <td className="fw-600"><button className="link-button" onClick={() => navigate(`/app/pharmacie/${m.id}`)}>{m.nom}</button></td>
            <td>{m.dci || '-'}</td><td>{m.forme || '-'}</td><td>{m.dosage_standard || '-'}</td>
            <td>{m.categorie ? <StatusBadge tone="neutral">{m.categorie}</StatusBadge> : '-'}</td>
            <td>{m.prix_unitaire ? fmt(parseFloat(m.prix_unitaire)) : '-'}</td>
            <td className="cell-actions">
              <button className="btn-icon" onClick={() => navigate(`/app/pharmacie/${m.id}`)} title={t('common.view')} aria-label={t('common.view')}><i className="bi bi-eye"></i></button>
              <button className="btn-icon" onClick={() => navigate(`/app/pharmacie/${m.id}/modifier`)} title={t('common.edit')} aria-label={t('common.edit')}><i className="bi bi-pencil"></i></button>
              <button className="btn-icon" onClick={() => handleDeleteMed(m.id, m.nom)} title={t('pharmacy.deactivate')} aria-label={t('pharmacy.deactivate')}><i className="bi bi-trash text-danger"></i></button>
            </td>
          </tr>)}
          {medicaments.length === 0 && <tr><td colSpan={7} className="table-empty">{t('pharmacy.no_medicines')}</td></tr>}</tbody>
        </table>
      )}

      {tab === 'stock' && (
        <table className="data-table">
          <thead><tr><th>{t('pharmacy.medicine')}</th><th>{t('pharmacy.lot')}</th><th>{t('pharmacy.quantity')}</th><th>{t('pharmacy.min_level')}</th><th>{t('pharmacy.expiry')}</th><th>{t('pharmacy.supplier')}</th></tr></thead>
          <tbody>{stock.map((s: any) => <tr key={s.id} className={lowStock(s) ? 'row-alert' : undefined}>
            <td className="fw-600">{s.medicament_nom}</td><td>{s.lot || '-'}</td>
            <td className={lowStock(s) ? 'text-danger fw-600' : ''}>{s.quantite}{lowStock(s) && <> <StatusBadge tone="urgent">{t('pharmacy.low')}</StatusBadge></>}</td>
            <td>{s.quantite_min}</td><td>{s.date_expiration ? date(s.date_expiration) : '-'}</td><td>{s.fournisseur || '-'}</td>
          </tr>)}
          {stock.length === 0 && <tr><td colSpan={6} className="table-empty">{t('pharmacy.no_stock')}</td></tr>}</tbody>
        </table>
      )}

      {tab === 'mouvements' && (
        <table className="data-table">
          <thead><tr><th>{t('common.date')}</th><th>{t('pharmacy.medicine')}</th><th>{t('common.type')}</th><th>{t('pharmacy.quantity')}</th><th>{t('pharmacy.lot')}</th><th>{t('pharmacy.reason')}</th><th>{t('pharmacy.by')}</th><th>{t('common.status')}</th>{role === 'admin' && <th>{t('common.actions')}</th>}</tr></thead>
          <tbody>{mouvements.map((m: any) => <tr key={m.id} className={m.orphelin ? 'row-alert' : undefined}>
            <td>{dateTime(m.created_at)}</td>
            <td>{m.orphelin && m.medicament_id
              ? <button className="link-button" onClick={() => navigate(`/app/pharmacie/${m.medicament_id}`)} title={t('pharmacy.orphan_open')}>{m.medicament_nom} <i className="bi bi-box-arrow-up-right"></i></button>
              : m.medicament_nom}
            </td>
            <td><StatusBadge tone={MVT_TONE[m.type_mouvement] ?? 'neutral'}>{t(`pharmacy.mvt.${m.type_mouvement}`)}</StatusBadge></td>
            <td>{m.quantite}</td>
            <td className={m.orphelin ? 'text-danger fw-600' : ''} title={m.orphelin ? t('pharmacy.orphan_hint', { lot: m.lot }) : undefined}>
              {m.lot || '-'}{m.orphelin && <> <i className="bi bi-exclamation-triangle-fill"></i></>}
            </td>
            <td>{m.motif || '-'}</td><td>{m.user_prenom} {m.user_nom}</td>
            <td><StatusBadge tone={MVT_STATUS_TONE[m.statut] ?? 'waiting'}>{t(`pharmacy.mvt_status.${m.statut ?? 'en_attente'}`)}</StatusBadge></td>
            {role === 'admin' && <td className="cell-actions">{m.statut === 'en_attente' && <>
              <button className="btn-icon" title={t('pharmacy.approve')} aria-label={t('pharmacy.approve')} onClick={() => handleApprouverMvt(m.id)}><i className="bi bi-check-lg text-success"></i></button>
              <button className="btn-icon" title={t('pharmacy.reject')} aria-label={t('pharmacy.reject')} onClick={() => handleRejeterMvt(m.id)}><i className="bi bi-x-lg text-danger"></i></button>
            </>}</td>}
          </tr>)}
          {mouvements.length === 0 && <tr><td colSpan={role === 'admin' ? 9 : 8} className="table-empty">{t('pharmacy.no_movements')}</td></tr>}</tbody>
        </table>
      )}

      {tab === 'dispensations' && (
        <table className="data-table">
          <thead><tr><th>{t('common.date')}</th><th>{t('common.patient')}</th><th>{t('pharmacy.medicine')}</th><th>{t('pharmacy.quantity')}</th><th>{t('receipt.notes')}</th><th>{t('pharmacy.dispensed_by')}</th></tr></thead>
          <tbody>{dispensations.map((d: any) => <tr key={d.id}><td>{dateTime(d.date_dispensation)}</td><td>{d.patient_prenom ? `${d.patient_prenom} ${d.patient_nom}` : '-'}</td><td className="fw-600">{d.medicament_nom || '-'}</td><td>{d.quantite_delivree || '-'}</td><td>{d.notes || '-'}</td><td>{d.dispenseur_prenom} {d.dispenseur_nom}</td></tr>)}
          {dispensations.length === 0 && <tr><td colSpan={6} className="table-empty">{t('pharmacy.no_dispensations')}</td></tr>}</tbody>
        </table>
      )}

      {tab === 'alertes' && alertes && (
        <div>
          {alertes.rupture?.length > 0 && <div className="notification notification-error mb-2"><i className="bi bi-exclamation-octagon"></i><div><strong>{t('pharmacy.alert.out', { n: alertes.rupture.length })}</strong><ul className="alert-list">{alertes.rupture.map((a: any) => <li key={a.id}>{a.medicament_nom}</li>)}</ul></div></div>}
          {alertes.stockBas?.length > 0 && <div className="notification notification-warning mb-2"><i className="bi bi-exclamation-triangle"></i><div><strong>{t('pharmacy.alert.low', { n: alertes.stockBas.length })}</strong><ul className="alert-list">{alertes.stockBas.map((a: any) => <li key={a.id}>{t('pharmacy.alert.low_item', { name: a.medicament_nom, qty: a.quantite, min: a.quantite_min })}</li>)}</ul></div></div>}
          {alertes.perimes?.length > 0 && <div className="notification notification-error mb-2"><i className="bi bi-calendar-x"></i><div><strong>{t('pharmacy.alert.expired', { n: alertes.perimes.length })}</strong><ul className="alert-list">{alertes.perimes.map((a: any) => <li key={a.id}>{t('pharmacy.alert.expired_item', { name: a.medicament_nom, lot: a.lot, date: date(a.date_expiration) })}</li>)}</ul></div></div>}
          {alertes.bientotPerimes?.length > 0 && <div className="notification notification-info mb-2"><i className="bi bi-clock"></i><div><strong>{t('pharmacy.alert.soon', { n: alertes.bientotPerimes.length })}</strong><ul className="alert-list">{alertes.bientotPerimes.map((a: any) => <li key={a.id}>{t('pharmacy.alert.soon_item', { name: a.medicament_nom, date: date(a.date_expiration) })}</li>)}</ul></div></div>}
          {totalAlertes === 0 && <div className="table-empty"><i className="bi bi-check-circle text-success"></i>{t('pharmacy.no_alerts')}</div>}
        </div>
      )}

    </div>
  );
}
