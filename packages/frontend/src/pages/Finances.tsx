import { useState, useEffect } from 'react';
import api, { getRecettes, createRecette, deleteRecette, getDepenses, createDepense, deleteDepense, getCaisse, getClotures, createCloture, exportSortiesFonds, printSortieFonds, printClotureCaisse, getSortiesFonds, createSortieFonds, deleteSortieFonds, getBilan, getServices } from '../services/api';
import PatientTypeahead from '../components/PatientTypeahead';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import type { Recette, Depense, SortieFonds, ClotureCaisse, Service, Bilan } from '../types';
import { useMoney } from '../components/format';
import { StatusBadge } from '../components/StatusBadge';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

interface RefItem { code: string; libelle: string; par_defaut: boolean }

export default function Finances() {
  const fmt = useMoney();
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const [tab, setTab] = useState<'recettes' | 'depenses' | 'sorties' | 'clotures' | 'bilan'>('recettes');
  const [recettes, setRecettes] = useState<Recette[]>([]);
  const [depenses, setDepenses] = useState<Depense[]>([]);
  const [sorties, setSorties] = useState<SortieFonds[]>([]);
  const [caisse, setCaisse] = useState<{ report: number; recettes: number; depenses: number; sorties: number; solde: number } | null>(null);
  const [clotures, setClotures] = useState<ClotureCaisse[]>([]);
  const [clotureForm, setClotureForm] = useState({ solde_compte: '', commentaire: '' });
  const [bilan, setBilan] = useState<Bilan | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  // Configurable picklists (sourced from /reference-lists/<categorie>).
  const [typeActes, setTypeActes] = useState<RefItem[]>([]);
  const [typeDepenses, setTypeDepenses] = useState<RefItem[]>([]);
  const [modesPaiement, setModesPaiement] = useState<RefItem[]>([]);
  // Set when a reference list fails to load — previously the silent
  // .catch(() => ({ data: [] })) left the dropdowns empty with no feedback,
  // which looked like "the types no longer load" with no clue why.
  const [listesError, setListesError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [recForm, setRecForm] = useState({ patient_id: '', service_id: '', type_acte: '', montant: '', mode_paiement: 'especes', description: '' });
  const [sortieForm, setSortieForm] = useState({ montant: '', motif: '', beneficiaire: '', description: '', est_depense: false, type_depense: '' });
  const [depForm, setDepForm] = useState({ type_depense: '', nature: '', montant: '', fournisseur: '', description: '', date_depense: '' });

  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    try {
      // Track reference-list failures separately so a backend outage shows
      // a visible warning instead of silently empty dropdowns.
      let listesFailed = false;
      const safeGet = (url: string) => api.get(url).catch(() => { listesFailed = true; return { data: [] }; });
      const [r, d, c, s, sf, ta, td, mp] = await Promise.all([
        getRecettes(), getDepenses(), getCaisse(), getServices(),
        getSortiesFonds().catch(() => ({ data: [] as SortieFonds[] })),
        safeGet('/reference-lists/type_acte'),
        safeGet('/reference-lists/type_depense'),
        safeGet('/reference-lists/mode_paiement'),
      ]);
      setListesError(listesFailed);
      setRecettes(r.data); setDepenses(d.data); setCaisse(c.data); setServices(s.data); setSorties(sf.data);
      setTypeActes(ta.data); setTypeDepenses(td.data); setModesPaiement(mp.data);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const loadBilan = async () => { try { const { data } = await getBilan(); setBilan(data); } catch (err) { console.error(err); } };

  const handleRecette = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await createRecette(recForm); setShowModal(false); setRecForm({ patient_id: '', service_id: '', type_acte: '', montant: '', mode_paiement: 'especes', description: '' }); showSnackbar(t('finance.income_saved'), 'success'); loadData(); } catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const handleDepense = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await createDepense(depForm); setShowModal(false); setDepForm({ type_depense: '', nature: '', montant: '', fournisseur: '', description: '', date_depense: '' }); showSnackbar(t('finance.expense_saved'), 'success'); loadData(); } catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const loadClotures = async () => { try { const { data } = await getClotures(); setClotures(data); } catch (err) { console.error(err); } };

  const handleCloture = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createCloture(clotureForm);
      setShowModal(false);
      setClotureForm({ solde_compte: '', commentaire: '' });
      showSnackbar(t('finance.closed'), 'success');
      loadData(); loadClotures();
    } catch (err) {
      showSnackbar(errorOf(err) || t('common.save_error'), 'error');
    }
  };

  // Bon rendu côté serveur : logo, coordonnées et en-tête/pied de l'établissement.
  const printRecu = (x: SortieFonds) => {
    printSortieFonds(x.id).catch(() => showSnackbar(t('finance.print_error'), 'error'));
  };

  const handleSortie = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createSortieFonds(sortieForm);
      setShowModal(false);
      setSortieForm({ montant: '', motif: '', beneficiaire: '', description: '', est_depense: false, type_depense: '' });
      showSnackbar(t('finance.withdrawal_saved'), 'success');
      loadData();
    } catch (err) {
      showSnackbar(errorOf(err) || t('common.save_error'), 'error');
    }
  };


  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const date = (v: string) => new Date(v).toLocaleDateString(intlLocale(), inTz());
  const who = (p?: string | null, n?: string | null) => [p, n].filter(Boolean).join(' ');
  const modeLabel = (code?: string | null) =>
    modesPaiement.find(m => m.code.toLowerCase() === String(code ?? '').toLowerCase())?.libelle ?? (code ? t(`billing.mode.${code}`) : '-');
  const actionLabel: Record<string, string> = {
    recettes: t('finance.new_income'), depenses: t('finance.new_expense'), sorties: t('finance.new_withdrawal'), clotures: t('finance.close_till'),
  };
  const remove = async (message: string, run: () => Promise<unknown>) => {
    if (!(await confirm({ message, variant: 'danger' }))) return;
    try { await run(); loadData(); } catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };
  const TABS = [
    ['recettes', 'finance.tab.income'], ['depenses', 'finance.tab.expenses'], ['sorties', 'finance.tab.withdrawals'],
    ['clotures', 'finance.tab.closings'], ['bilan', 'finance.tab.summary'],
  ] as const;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('finance.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('finance.title')}</h1>
        {/* No action on the monthly summary: the button used to open a new cash entry there. */}
        {tab !== 'bilan' && <button className="btn-primary" onClick={() => setShowModal(true)}><i className="bi bi-plus"></i> {actionLabel[tab]}</button>}
      </div>

      {listesError && (
        <div className="notification notification-warning mb-2">
          <i className="bi bi-exclamation-triangle"></i>
          <span>{t('finance.lists_error')}</span>
        </div>
      )}

      {caisse && (
        <div className="grid-4 mb-3">
          <div className="tile stat-tile"><div className="stat-value stat-value-done">{fmt(caisse.recettes)}</div><div className="stat-label">{t('finance.stat.income_today')}</div></div>
          <div className="tile stat-tile"><div className="stat-value stat-value-urgent">{fmt(caisse.depenses)}</div><div className="stat-label">{t('finance.stat.expenses_today')}</div></div>
          <div className="tile stat-tile"><div className="stat-value stat-value-waiting">{fmt(caisse.sorties)}</div><div className="stat-label">{t('finance.stat.withdrawals_today')}</div></div>
          <div className="tile stat-tile"><div className={`stat-value ${caisse.solde >= 0 ? 'stat-value-done' : 'stat-value-urgent'}`}>{fmt(caisse.solde)}</div><div className="stat-label">{caisse.report !== 0 ? t('finance.stat.balance_carry', { amount: fmt(caisse.report) }) : t('finance.stat.balance')}</div></div>
        </div>
      )}

      <div className="tabs tabs-scroll" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tab-item ${tab === k ? 'active' : ''}`}
            onClick={() => { setTab(k); if (k === 'clotures') loadClotures(); if (k === 'bilan') loadBilan(); }}>{t(label)}</button>
        ))}
      </div>

      {tab === 'recettes' && (
        <table className="data-table">
          <thead><tr><th>{t('common.date')}</th><th>{t('common.patient')}</th><th>{t('common.type')}</th><th>{t('common.amount')}</th><th>{t('billing.mode')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
          <tbody>
            {recettes.map(r => <tr key={r.id}>
              <td>{date(r.date_recette)}</td><td>{who(r.patient_prenom, r.patient_nom) || '-'}</td><td>{r.type_acte}</td>
              <td className="text-success fw-600">{fmt(r.montant)}</td>
              <td><StatusBadge tone="neutral">{modeLabel(r.mode_paiement)}</StatusBadge></td>
              <td><button className="btn-icon" title={t('common.delete')} aria-label={t('common.delete')} onClick={() => remove(t('finance.delete_income'), () => deleteRecette(r.id))}><i className="bi bi-trash"></i></button></td>
            </tr>)}
            {recettes.length === 0 && <tr><td colSpan={6} className="table-empty"><i className="bi bi-cash-coin"></i>{t('finance.no_income')}</td></tr>}
          </tbody>
        </table>
      )}

      {tab === 'depenses' && (
        <table className="data-table">
          <thead><tr><th>{t('common.date')}</th><th>{t('common.type')}</th><th>{t('finance.nature')}</th><th>{t('pharmacy.supplier')}</th><th>{t('common.amount')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
          <tbody>
            {depenses.map(d => <tr key={d.id}>
              <td>{date(d.date_depense)}</td><td>{d.type_depense}</td><td>{d.nature || '-'}</td><td>{d.fournisseur || '-'}</td>
              <td className="text-danger fw-600">{fmt(d.montant)}</td>
              <td><button className="btn-icon" title={t('common.delete')} aria-label={t('common.delete')} onClick={() => remove(t('finance.delete_expense'), () => deleteDepense(d.id))}><i className="bi bi-trash"></i></button></td>
            </tr>)}
            {depenses.length === 0 && <tr><td colSpan={6} className="table-empty"><i className="bi bi-wallet2"></i>{t('finance.no_expenses')}</td></tr>}
          </tbody>
        </table>
      )}

      {tab === 'sorties' && (
        <>
          <div className="mb-2 toolbar-end">
            <button className="btn-ghost btn-sm" onClick={() => exportSortiesFonds().catch(() => showSnackbar(t('finance.export_error'), 'error'))}><i className="bi bi-download"></i> {t('finance.export_csv')}</button>
          </div>
          <table className="data-table">
            <thead><tr><th>{t('common.date')}</th><th>{t('finance.reason')}</th><th>{t('finance.beneficiary')}</th><th>{t('finance.entered_by')}</th><th>{t('common.amount')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
            <tbody>
              {sorties.map(x => <tr key={x.id}>
                <td>{date(x.date_sortie)}</td>
                <td>{x.motif}{x.depense_id ? <> <StatusBadge tone="neutral">{t('finance.is_expense_tag')}</StatusBadge></> : null}{x.description ? <div className="text-muted text-small">{x.description}</div> : null}</td>
                <td>{x.beneficiaire || '-'}</td><td>{who(x.auteur_prenom, x.auteur_nom)}</td>
                <td className="text-danger fw-600">{fmt(x.montant)}</td>
                <td className="cell-actions">
                  <button className="btn-icon" title={t('finance.print_voucher')} aria-label={t('finance.print_voucher')} onClick={() => printRecu(x)}><i className="bi bi-printer"></i></button>
                  <button className="btn-icon" title={t('finance.cancel_withdrawal')} aria-label={t('finance.cancel_withdrawal')} onClick={() => remove(t('finance.cancel_withdrawal_confirm'), () => deleteSortieFonds(x.id))}><i className="bi bi-trash"></i></button>
                </td>
              </tr>)}
              {sorties.length === 0 && <tr><td colSpan={6} className="table-empty"><i className="bi bi-box-arrow-up"></i>{t('finance.no_withdrawals')}</td></tr>}
            </tbody>
          </table>
        </>
      )}

      {tab === 'clotures' && (
        <table className="data-table">
          <thead><tr>
            <th>{t('common.date')}</th><th>{t('finance.carry')}</th><th>{t('finance.tab.income')}</th><th>{t('finance.tab.expenses')}</th><th>{t('finance.tab.withdrawals')}</th>
            <th>{t('finance.expected')}</th><th>{t('finance.counted')}</th><th>{t('finance.gap')}</th><th>{t('pharmacy.by')}</th><th><span className="sr-only">{t('common.actions')}</span></th>
          </tr></thead>
          <tbody>
            {clotures.map(c => <tr key={c.id}>
              <td>{date(c.date_cloture)}</td><td>{fmt(c.report)}</td><td className="text-success">{fmt(c.recettes)}</td><td className="text-danger">{fmt(c.depenses)}</td>
              <td className="text-warning">{fmt(c.sorties)}</td><td>{fmt(c.solde_theorique)}</td><td className="fw-600">{fmt(c.solde_compte)}</td>
              <td className={Number(c.ecart) === 0 ? '' : 'text-danger fw-600'} title={c.commentaire || ''}>{fmt(c.ecart)}</td>
              <td>{who(c.auteur_prenom, c.auteur_nom)}</td>
              <td><button className="btn-icon" title={t('finance.print_closing')} aria-label={t('finance.print_closing')} onClick={() => printClotureCaisse(c.id).catch(() => showSnackbar(t('finance.print_error'), 'error'))}><i className="bi bi-printer"></i></button></td>
            </tr>)}
            {clotures.length === 0 && <tr><td colSpan={10} className="table-empty"><i className="bi bi-lock"></i>{t('finance.no_closings')}</td></tr>}
          </tbody>
        </table>
      )}

      {tab === 'bilan' && bilan && (
        <div className="grid-3">
          <div className="tile stat-tile"><div className="stat-value stat-value-done">{fmt(bilan.totalRecettes)}</div><div className="stat-label">{t('finance.total_income')}</div></div>
          <div className="tile stat-tile"><div className="stat-value stat-value-urgent">{fmt(bilan.totalDepenses)}</div><div className="stat-label">{t('finance.total_expenses')}</div></div>
          <div className="tile stat-tile"><div className={`stat-value ${bilan.resultatNet >= 0 ? 'stat-value-done' : 'stat-value-urgent'}`}>{fmt(bilan.resultatNet)}</div><div className="stat-label">{t('finance.net')}</div></div>
        </div>
      )}

      {showModal && tab !== 'bilan' && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="fin-modal-title" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3 id="fin-modal-title">{actionLabel[tab]}</h3><button className="btn-icon" onClick={() => setShowModal(false)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            {tab === 'clotures' ? (
              <form onSubmit={handleCloture}>
                <div className="modal-body">
                  {caisse && <div className="notification notification-info mb-2"><i className="bi bi-info-circle"></i><span>{t('finance.expected_balance', { amount: fmt(caisse.solde), carry: fmt(caisse.report) })}</span></div>}
                  <div className="form-group"><label className="form-label" htmlFor="cl-count">{t('finance.cash_counted')} *</label><input id="cl-count" type="number" min="0" className="form-input" value={clotureForm.solde_compte} onChange={e => setClotureForm({ ...clotureForm, solde_compte: e.target.value })} required /></div>
                  {clotureForm.solde_compte !== '' && Number(clotureForm.solde_compte) !== caisse?.solde && (
                    <div className="form-group"><label className="form-label" htmlFor="cl-why">{t('finance.gap_comment', { amount: fmt(Number(clotureForm.solde_compte) - (caisse?.solde ?? 0)) })} *</label><input id="cl-why" type="text" className="form-input" value={clotureForm.commentaire} onChange={e => setClotureForm({ ...clotureForm, commentaire: e.target.value })} required /></div>
                  )}
                  <p className="text-muted text-small">{t('finance.closing_hint')}</p>
                </div>
                <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('finance.close_button')}</button></div>
              </form>
            ) : tab === 'sorties' ? (
              <form onSubmit={handleSortie}>
                <div className="modal-body">
                  {caisse && <div className="notification notification-info mb-2"><i className="bi bi-info-circle"></i><span>{t('finance.available', { amount: fmt(caisse.solde) })}</span></div>}
                  <div className="grid-2">
                    <div className="form-group"><label className="form-label" htmlFor="so-amount">{t('common.amount')} *</label><input id="so-amount" type="number" min="1" className="form-input" value={sortieForm.montant} onChange={e => setSortieForm({ ...sortieForm, montant: e.target.value })} required /></div>
                    <div className="form-group"><label className="form-label" htmlFor="so-why">{t('finance.reason')} *</label><input id="so-why" type="text" className="form-input" list="motifs-sortie" placeholder={t('finance.reason_placeholder')} value={sortieForm.motif} onChange={e => setSortieForm({ ...sortieForm, motif: e.target.value })} required />
                      <datalist id="motifs-sortie"><option value={t('finance.reason.bank')} /><option value={t('finance.reason.management')} /><option value={t('finance.reason.advance')} /><option value={t('finance.reason.float')} /></datalist></div>
                  </div>
                  <div className="form-group"><label className="form-label" htmlFor="so-ben">{t('finance.beneficiary')}</label><input id="so-ben" type="text" className="form-input" value={sortieForm.beneficiaire} onChange={e => setSortieForm({ ...sortieForm, beneficiaire: e.target.value })} /></div>
                  <div className="form-group"><label className="form-label" htmlFor="so-desc">{t('finance.description')}</label><input id="so-desc" type="text" className="form-input" value={sortieForm.description} onChange={e => setSortieForm({ ...sortieForm, description: e.target.value })} /></div>
                  <div className="form-group">
                    <label className="checkbox-label"><input type="checkbox" checked={sortieForm.est_depense} onChange={e => setSortieForm({ ...sortieForm, est_depense: e.target.checked, type_depense: e.target.checked ? sortieForm.type_depense : '' })} /> {t('finance.is_expense')}</label>
                  </div>
                  {sortieForm.est_depense && (
                    <div className="form-group"><label className="form-label" htmlFor="so-type">{t('finance.expense_type')} *</label><select id="so-type" className="form-select" value={sortieForm.type_depense} onChange={e => setSortieForm({ ...sortieForm, type_depense: e.target.value })} required><option value="">{t('common.select')}</option>{typeDepenses.map(x => <option key={x.code} value={x.libelle}>{x.libelle}</option>)}</select></div>
                  )}
                </div>
                <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('common.save')}</button></div>
              </form>
            ) : tab !== 'depenses' ? (
              <form onSubmit={handleRecette}>
                <div className="modal-body">
                  <div className="grid-2">
                    <div className="form-group">
                      <label className="form-label">{t('common.patient')} <span className="text-muted label-hint">{t('finance.optional')}</span></label>
                      <PatientTypeahead value={recForm.patient_id} onChange={id => setRecForm({ ...recForm, patient_id: id })} />
                    </div>
                    <div className="form-group"><label className="form-label" htmlFor="re-svc">{t('common.service')}</label><select id="re-svc" className="form-select" value={recForm.service_id} onChange={e => setRecForm({...recForm, service_id: e.target.value})}><option value="">{t('common.select')}</option>{services.map(x => <option key={x.id} value={x.id}>{x.nom}</option>)}</select></div>
                  </div>
                  <div className="grid-2">
                    <div className="form-group"><label className="form-label" htmlFor="re-type">{t('finance.act_type')} *</label><select id="re-type" className="form-select" value={recForm.type_acte} onChange={e => setRecForm({...recForm, type_acte: e.target.value})} required><option value="">{t('common.select')}</option>{typeActes.map(x => <option key={x.code} value={x.libelle}>{x.libelle}</option>)}</select></div>
                    <div className="form-group"><label className="form-label" htmlFor="re-amount">{t('common.amount')} *</label><input id="re-amount" type="number" min="1" className="form-input" value={recForm.montant} onChange={e => setRecForm({...recForm, montant: e.target.value})} required /></div>
                  </div>
                  <div className="form-group"><label className="form-label" htmlFor="re-mode">{t('billing.mode')}</label><select id="re-mode" className="form-select" value={recForm.mode_paiement} onChange={e => setRecForm({...recForm, mode_paiement: e.target.value})}>{modesPaiement.map(m => <option key={m.code} value={m.code.toLowerCase()}>{m.libelle}</option>)}</select></div>
                </div>
                <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('common.save')}</button></div>
              </form>
            ) : (
              <form onSubmit={handleDepense}>
                <div className="modal-body">
                  <div className="grid-2">
                    <div className="form-group"><label className="form-label" htmlFor="de-type">{t('common.type')} *</label><select id="de-type" className="form-select" value={depForm.type_depense} onChange={e => setDepForm({...depForm, type_depense: e.target.value})} required><option value="">{t('common.select')}</option>{typeDepenses.map(x => <option key={x.code} value={x.libelle}>{x.libelle}</option>)}</select></div>
                    <div className="form-group"><label className="form-label" htmlFor="de-amount">{t('common.amount')} *</label><input id="de-amount" type="number" min="1" className="form-input" value={depForm.montant} onChange={e => setDepForm({...depForm, montant: e.target.value})} required /></div>
                  </div>
                  {/* The list shows a "Nature" column; the form had no field for it. */}
                  <div className="form-group"><label className="form-label" htmlFor="de-nature">{t('finance.nature')}</label><input id="de-nature" type="text" className="form-input" maxLength={100} value={depForm.nature} onChange={e => setDepForm({...depForm, nature: e.target.value})} placeholder={t('finance.nature_placeholder')} /></div>
                  <div className="grid-2">
                    <div className="form-group"><label className="form-label" htmlFor="de-sup">{t('pharmacy.supplier')}</label><input id="de-sup" type="text" className="form-input" value={depForm.fournisseur} onChange={e => setDepForm({...depForm, fournisseur: e.target.value})} /></div>
                    <div className="form-group"><label className="form-label" htmlFor="de-date">{t('common.date')}</label><input id="de-date" type="date" className="form-input" value={depForm.date_depense} onChange={e => setDepForm({...depForm, date_depense: e.target.value})} /></div>
                  </div>
                  <div className="form-group"><label className="form-label" htmlFor="de-desc">{t('finance.description')}</label><input id="de-desc" type="text" className="form-input" value={depForm.description} onChange={e => setDepForm({...depForm, description: e.target.value})} /></div>
                </div>
                <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('common.save')}</button></div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
