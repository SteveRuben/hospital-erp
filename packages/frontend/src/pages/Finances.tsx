import { useState, useEffect } from 'react';
import api, { getRecettes, createRecette, deleteRecette, getDepenses, createDepense, deleteDepense, getCaisse, getClotures, createCloture, exportSortiesFonds, printSortieFonds, printClotureCaisse, getSortiesFonds, createSortieFonds, deleteSortieFonds, getBilan, getServices } from '../services/api';
import PatientTypeahead from '../components/PatientTypeahead';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import type { Recette, Depense, SortieFonds, ClotureCaisse, Service, Bilan } from '../types';
import { useMoney } from '../components/format';
import { intlLocale } from '../i18n';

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
    try { await createRecette(recForm); setShowModal(false); setRecForm({ patient_id: '', service_id: '', type_acte: '', montant: '', mode_paiement: 'especes', description: '' }); loadData(); } catch { showSnackbar('Erreur', 'error'); }
  };

  const handleDepense = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await createDepense(depForm); setShowModal(false); setDepForm({ type_depense: '', nature: '', montant: '', fournisseur: '', description: '', date_depense: '' }); loadData(); } catch { showSnackbar('Erreur', 'error'); }
  };

  const loadClotures = async () => { try { const { data } = await getClotures(); setClotures(data); } catch (err) { console.error(err); } };

  const handleCloture = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createCloture(clotureForm);
      setShowModal(false);
      setClotureForm({ solde_compte: '', commentaire: '' });
      showSnackbar('Caisse clôturée', 'success');
      loadData(); loadClotures();
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } }).response?.data?.error;
      showSnackbar(msg || 'Erreur', 'error');
    }
  };

  // Bon rendu côté serveur : logo, coordonnées et en-tête/pied de l'établissement.
  const printRecu = (x: SortieFonds) => {
    printSortieFonds(x.id).catch(() => showSnackbar("Impossible d'ouvrir le bon de sortie", 'error'));
  };

  const handleSortie = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createSortieFonds(sortieForm);
      setShowModal(false);
      setSortieForm({ montant: '', motif: '', beneficiaire: '', description: '', est_depense: false, type_depense: '' });
      showSnackbar('Sortie de fonds enregistrée', 'success');
      loadData();
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } }).response?.data?.error;
      showSnackbar(msg || 'Erreur', 'error');
    }
  };


  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">Accueil</a><span className="breadcrumb-separator">/</span><span>Finances</span></nav>
      <div className="page-header"><h1 className="page-title">Finances</h1><button className="btn-primary" onClick={() => setShowModal(true)}><i className="bi bi-plus"></i> {tab === 'depenses' ? 'Nouvelle dépense' : tab === 'sorties' ? 'Sortie de fonds' : tab === 'clotures' ? 'Clôturer la caisse' : 'Nouvelle recette'}</button></div>

      {listesError && (
        <div className="notification notification-warning mb-2">
          <i className="bi bi-exclamation-triangle"></i>
          <span>Impossible de charger les listes de référence (types d'acte, modes de paiement). Vérifiez la connexion au serveur puis rechargez la page.</span>
        </div>
      )}

      {caisse && (
        <div className="grid-4 mb-3">
          <div className="tile stat-tile"><div className="stat-value stat-value-done">{fmt(caisse.recettes)}</div><div className="stat-label">Recettes du jour (espèces)</div></div>
          <div className="tile stat-tile"><div className="stat-value stat-value-urgent">{fmt(caisse.depenses)}</div><div className="stat-label">Dépenses du jour</div></div>
          <div className="tile stat-tile"><div className="stat-value stat-value-waiting">{fmt(caisse.sorties)}</div><div className="stat-label">Sorties de fonds du jour</div></div>
          <div className="tile stat-tile"><div className={`stat-value ${caisse.solde >= 0 ? 'stat-value-done' : 'stat-value-urgent'}`}>{fmt(caisse.solde)}</div><div className="stat-label">Solde caisse{caisse.report !== 0 ? ` (dont report ${fmt(caisse.report)})` : ''}</div></div>
        </div>
      )}

      <div className="tabs">
        <button className={`tab-item ${tab === 'recettes' ? 'active' : ''}`} onClick={() => setTab('recettes')}>Recettes</button>
        <button className={`tab-item ${tab === 'depenses' ? 'active' : ''}`} onClick={() => setTab('depenses')}>Dépenses</button>
        <button className={`tab-item ${tab === 'sorties' ? 'active' : ''}`} onClick={() => setTab('sorties')}>Sorties de fonds</button>
        <button className={`tab-item ${tab === 'clotures' ? 'active' : ''}`} onClick={() => { setTab('clotures'); loadClotures(); }}>Clôtures de caisse</button>
        <button className={`tab-item ${tab === 'bilan' ? 'active' : ''}`} onClick={() => { setTab('bilan'); loadBilan(); }}>Bilan mensuel</button>
      </div>

      {tab === 'recettes' && (
        <table className="data-table"><thead><tr><th>Date</th><th>Patient</th><th>Type</th><th>Montant</th><th>Paiement</th><th></th></tr></thead>
          <tbody>
            {recettes.map(r => <tr key={r.id}><td>{new Date(r.date_recette).toLocaleDateString(intlLocale())}</td><td>{r.patient_prenom} {r.patient_nom}</td><td>{r.type_acte}</td><td className="text-success fw-600">{fmt(r.montant)}</td><td><span className="tag tag-gray">{r.mode_paiement}</span></td><td><button className="btn-icon" onClick={async () => { const ok = await confirm({ message: 'Supprimer cette recette ?', variant: 'danger' }); if (ok) { await deleteRecette(r.id); loadData(); }}}><i className="bi bi-trash"></i></button></td></tr>)}
            {recettes.length === 0 && <tr><td colSpan={6} className="table-empty"><i className="bi bi-cash-coin"></i>Aucune recette</td></tr>}
          </tbody>
        </table>
      )}

      {tab === 'depenses' && (
        <table className="data-table"><thead><tr><th>Date</th><th>Type</th><th>Nature</th><th>Fournisseur</th><th>Montant</th><th></th></tr></thead>
          <tbody>
            {depenses.map(d => <tr key={d.id}><td>{new Date(d.date_depense).toLocaleDateString(intlLocale())}</td><td>{d.type_depense}</td><td>{d.nature}</td><td>{d.fournisseur}</td><td className="text-danger fw-600">{fmt(d.montant)}</td><td><button className="btn-icon" onClick={async () => { const ok = await confirm({ message: 'Supprimer cette dépense ?', variant: 'danger' }); if (ok) { await deleteDepense(d.id); loadData(); }}}><i className="bi bi-trash"></i></button></td></tr>)}
            {depenses.length === 0 && <tr><td colSpan={6} className="table-empty"><i className="bi bi-wallet2"></i>Aucune dépense</td></tr>}
          </tbody>
        </table>
      )}

      {tab === 'sorties' && (
        <div className="mb-2" style={{ textAlign: 'right' }}>
          <button className="btn-ghost btn-sm" onClick={() => exportSortiesFonds().catch(() => showSnackbar("Erreur d'export", 'error'))}><i className="bi bi-download"></i> Exporter CSV</button>
        </div>
      )}
      {tab === 'sorties' && (
        <table className="data-table"><thead><tr><th>Date</th><th>Motif</th><th>Bénéficiaire</th><th>Saisi par</th><th>Montant</th><th></th></tr></thead>
          <tbody>
            {sorties.map(x => <tr key={x.id}><td>{new Date(x.date_sortie).toLocaleDateString(intlLocale())}</td><td>{x.motif}{x.depense_id ? <span className="tag tag-gray" style={{ marginLeft: '0.375rem' }}>Dépense</span> : null}{x.description ? <div className="text-muted" style={{ fontSize: '0.75rem' }}>{x.description}</div> : null}</td><td>{x.beneficiaire}</td><td>{[x.auteur_prenom, x.auteur_nom].filter(Boolean).join(' ')}</td><td className="text-danger fw-600">{fmt(x.montant)}</td><td style={{ whiteSpace: 'nowrap' }}><button className="btn-icon" title="Imprimer le bon" onClick={() => printRecu(x)}><i className="bi bi-printer"></i></button><button className="btn-icon" onClick={async () => { const ok = await confirm({ message: 'Annuler cette sortie de fonds ?', variant: 'danger' }); if (ok) { try { await deleteSortieFonds(x.id); loadData(); } catch { showSnackbar('Erreur', 'error'); } }}}><i className="bi bi-trash"></i></button></td></tr>)}
            {sorties.length === 0 && <tr><td colSpan={6} className="table-empty"><i className="bi bi-box-arrow-up"></i>Aucune sortie de fonds</td></tr>}
          </tbody>
        </table>
      )}

      {tab === 'clotures' && (
        <table className="data-table"><thead><tr><th>Date</th><th>Report</th><th>Recettes</th><th>Dépenses</th><th>Sorties</th><th>Théorique</th><th>Compté</th><th>Écart</th><th>Par</th><th></th></tr></thead>
          <tbody>
            {clotures.map(c => <tr key={c.id}><td>{new Date(c.date_cloture).toLocaleDateString(intlLocale())}</td><td>{fmt(c.report)}</td><td className="text-success">{fmt(c.recettes)}</td><td className="text-danger">{fmt(c.depenses)}</td><td className="text-warning">{fmt(c.sorties)}</td><td>{fmt(c.solde_theorique)}</td><td className="fw-600">{fmt(c.solde_compte)}</td><td className={Number(c.ecart) === 0 ? '' : 'text-danger fw-600'} title={c.commentaire || ''}>{fmt(c.ecart)}</td><td>{[c.auteur_prenom, c.auteur_nom].filter(Boolean).join(' ')}</td><td><button className="btn-icon" title="Imprimer le bon de clôture" onClick={() => printClotureCaisse(c.id).catch(() => showSnackbar("Impossible d'ouvrir le bon de clôture", 'error'))}><i className="bi bi-printer"></i></button></td></tr>)}
            {clotures.length === 0 && <tr><td colSpan={10} className="table-empty"><i className="bi bi-lock"></i>Aucune clôture de caisse</td></tr>}
          </tbody>
        </table>
      )}

      {tab === 'bilan' && bilan && (
        <div className="grid-3">
          <div className="tile stat-tile"><div className="stat-value stat-value-done">{fmt(bilan.totalRecettes)}</div><div className="stat-label">Total Recettes</div></div>
          <div className="tile stat-tile"><div className="stat-value stat-value-urgent">{fmt(bilan.totalDepenses)}</div><div className="stat-label">Total Dépenses</div></div>
          <div className="tile stat-tile"><div className={`stat-value ${bilan.resultatNet >= 0 ? 'stat-value-done' : 'stat-value-urgent'}`}>{fmt(bilan.resultatNet)}</div><div className="stat-label">Résultat Net</div></div>
        </div>
      )}

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-container" onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3>{tab === 'depenses' ? 'Nouvelle dépense' : tab === 'sorties' ? 'Sortie de fonds' : tab === 'clotures' ? 'Clôture de caisse' : 'Nouvelle recette'}</h3><button className="btn-icon" onClick={() => setShowModal(false)}><i className="bi bi-x-lg"></i></button></div>
            {tab === 'clotures' ? (
              <form onSubmit={handleCloture}>
                <div className="modal-body">
                  {caisse && <div className="notification notification-info mb-2"><i className="bi bi-info-circle"></i><span>Solde théorique : <strong>{fmt(caisse.solde)}</strong> (report {fmt(caisse.report)})</span></div>}
                  <div className="form-group"><label className="form-label">Espèces comptées en caisse *</label><input type="number" min="0" className="form-input" value={clotureForm.solde_compte} onChange={e => setClotureForm({ ...clotureForm, solde_compte: e.target.value })} required /></div>
                  {clotureForm.solde_compte !== '' && Number(clotureForm.solde_compte) !== caisse?.solde && (
                    <div className="form-group"><label className="form-label">Commentaire sur l'écart ({fmt(Number(clotureForm.solde_compte) - (caisse?.solde ?? 0))}) *</label><input type="text" className="form-input" value={clotureForm.commentaire} onChange={e => setClotureForm({ ...clotureForm, commentaire: e.target.value })} required /></div>
                  )}
                  <p className="text-muted" style={{ fontSize: '0.75rem' }}>Le montant compté sera le report d'ouverture de demain. Une seule clôture par jour.</p>
                </div>
                <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>Annuler</button><button type="submit" className="btn-primary">Clôturer</button></div>
              </form>
            ) : tab === 'sorties' ? (
              <form onSubmit={handleSortie}>
                <div className="modal-body">
                  {caisse && <div className="notification notification-info mb-2"><i className="bi bi-info-circle"></i><span>Solde disponible en caisse : <strong>{fmt(caisse.solde)}</strong></span></div>}
                  <div className="grid-2">
                    <div className="form-group"><label className="form-label">Montant *</label><input type="number" min="1" className="form-input" value={sortieForm.montant} onChange={e => setSortieForm({ ...sortieForm, montant: e.target.value })} required /></div>
                    <div className="form-group"><label className="form-label">Motif *</label><input type="text" className="form-input" list="motifs-sortie" placeholder="Ex : Versement banque" value={sortieForm.motif} onChange={e => setSortieForm({ ...sortieForm, motif: e.target.value })} required /><datalist id="motifs-sortie"><option value="Versement en banque" /><option value="Remise à la direction" /><option value="Avance" /><option value="Fonds de caisse" /></datalist></div>
                  </div>
                  <div className="form-group"><label className="form-label">Bénéficiaire</label><input type="text" className="form-input" value={sortieForm.beneficiaire} onChange={e => setSortieForm({ ...sortieForm, beneficiaire: e.target.value })} /></div>
                  <div className="form-group"><label className="form-label">Description</label><input type="text" className="form-input" value={sortieForm.description} onChange={e => setSortieForm({ ...sortieForm, description: e.target.value })} /></div>
                  <div className="form-group">
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}><input type="checkbox" checked={sortieForm.est_depense} onChange={e => setSortieForm({ ...sortieForm, est_depense: e.target.checked, type_depense: e.target.checked ? sortieForm.type_depense : '' })} /> Cette sortie constitue une dépense (comptée au bilan)</label>
                  </div>
                  {sortieForm.est_depense && (
                    <div className="form-group"><label className="form-label">Type de dépense *</label><select className="form-select" value={sortieForm.type_depense} onChange={e => setSortieForm({ ...sortieForm, type_depense: e.target.value })} required><option value="">Sélectionner...</option>{typeDepenses.map(t => <option key={t.code} value={t.libelle}>{t.libelle}</option>)}</select></div>
                  )}
                </div>
                <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>Annuler</button><button type="submit" className="btn-primary">Enregistrer</button></div>
              </form>
            ) : tab !== 'depenses' ? (
              <form onSubmit={handleRecette}>
                <div className="modal-body">
                  <div className="grid-2">
                    <div className="form-group">
                      <label className="form-label">Patient <span className="text-muted" style={{ fontSize: '0.6875rem', fontWeight: 400 }}>(optionnel)</span></label>
                      <PatientTypeahead value={recForm.patient_id} onChange={id => setRecForm({ ...recForm, patient_id: id })} />
                    </div>
                    <div className="form-group"><label className="form-label">Service</label><select className="form-select" value={recForm.service_id} onChange={e => setRecForm({...recForm, service_id: e.target.value})}><option value="">Sélectionner...</option>{services.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}</select></div>
                  </div>
                  <div className="grid-2">
                    <div className="form-group"><label className="form-label">Type d'acte *</label><select className="form-select" value={recForm.type_acte} onChange={e => setRecForm({...recForm, type_acte: e.target.value})} required><option value="">Sélectionner...</option>{typeActes.map(t => <option key={t.code} value={t.libelle}>{t.libelle}</option>)}</select></div>
                    <div className="form-group"><label className="form-label">Montant *</label><input type="number" className="form-input" value={recForm.montant} onChange={e => setRecForm({...recForm, montant: e.target.value})} required /></div>
                  </div>
                  <div className="form-group"><label className="form-label">Mode de paiement</label><select className="form-select" value={recForm.mode_paiement} onChange={e => setRecForm({...recForm, mode_paiement: e.target.value})}>{modesPaiement.map(m => <option key={m.code} value={m.code.toLowerCase()}>{m.libelle}</option>)}</select></div>
                </div>
                <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>Annuler</button><button type="submit" className="btn-primary">Enregistrer</button></div>
              </form>
            ) : (
              <form onSubmit={handleDepense}>
                <div className="modal-body">
                  <div className="grid-2">
                    <div className="form-group"><label className="form-label">Type *</label><select className="form-select" value={depForm.type_depense} onChange={e => setDepForm({...depForm, type_depense: e.target.value})} required><option value="">Sélectionner...</option>{typeDepenses.map(t => <option key={t.code} value={t.libelle}>{t.libelle}</option>)}</select></div>
                    <div className="form-group"><label className="form-label">Montant *</label><input type="number" className="form-input" value={depForm.montant} onChange={e => setDepForm({...depForm, montant: e.target.value})} required /></div>
                  </div>
                  <div className="grid-2">
                    <div className="form-group"><label className="form-label">Fournisseur</label><input type="text" className="form-input" value={depForm.fournisseur} onChange={e => setDepForm({...depForm, fournisseur: e.target.value})} /></div>
                    <div className="form-group"><label className="form-label">Date</label><input type="date" className="form-input" value={depForm.date_depense} onChange={e => setDepForm({...depForm, date_depense: e.target.value})} /></div>
                  </div>
                  <div className="form-group"><label className="form-label">Description</label><input type="text" className="form-input" value={depForm.description} onChange={e => setDepForm({...depForm, description: e.target.value})} /></div>
                </div>
                <div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>Annuler</button><button type="submit" className="btn-primary">Enregistrer</button></div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}