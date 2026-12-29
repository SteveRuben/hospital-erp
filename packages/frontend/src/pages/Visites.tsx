import { useState, useEffect } from 'react';
import api, { getVisites, getVisitesStats, createVisite, terminerVisite, getServices } from '../services/api';
import PatientTypeahead from '../components/PatientTypeahead';
import { useSnackbar } from '../components/Snackbar';
import type { Service } from '../types';
import { intlLocale } from '../i18n';

interface RefItem { code: string; libelle: string }

// Per-statut tag colour — the labels themselves come from the reference
// list at runtime, so a renamed entry is reflected on the chip too.
const TYPE_TAG: Record<string, string> = {
  ambulatoire: 'tag-blue',
  hospitalisation: 'tag-purple',
  urgence: 'tag-red',
};

export default function Visites() {
  const { showSnackbar } = useSnackbar();
  const [visites, setVisites] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [typesVisite, setTypesVisite] = useState<RefItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ patient_id: '', service_id: '', type_visite: 'ambulatoire', notes: '' });

  // Quick lookup from stored value ('ambulatoire') to displayed libellé.
  const labelFor = (code: string) =>
    typesVisite.find(t => t.code.toLowerCase() === code.toLowerCase())?.libelle ?? code;

  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    try {
      const [v, s, sv, tv] = await Promise.all([
        getVisites(), getVisitesStats(), getServices(),
        api.get('/reference-lists/type_visite').catch(() => ({ data: [] })),
      ]);
      setVisites(v.data); setStats(s.data); setServices(sv.data);
      setTypesVisite(tv.data);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await createVisite(form); setShowModal(false); setForm({ patient_id: '', service_id: '', type_visite: 'ambulatoire', notes: '' }); loadData(); }
    catch (err: any) { showSnackbar(err.response?.data?.error || 'Erreur', 'error'); }
  };

  const handleTerminer = async (id: number) => {
    try { await terminerVisite(id); loadData(); } catch { showSnackbar('Erreur', 'error'); }
  };

  const elapsed = (date: string) => {
    const mins = Math.floor((Date.now() - new Date(date).getTime()) / 60000);
    if (mins < 60) return `${mins}min`;
    return `${Math.floor(mins / 60)}h${mins % 60}min`;
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">Accueil</a><span className="breadcrumb-separator">/</span><span>Visites actives</span></nav>
      <div className="page-header"><h1 className="page-title">Visites actives</h1><button className="btn-primary" onClick={() => setShowModal(true)}><i className="bi bi-plus"></i> Nouvelle visite</button></div>

      <div className="grid-4 mb-3">
        <div className="tile stat-tile"><div className="stat-value">{stats?.actives || 0}</div><div className="stat-label">Visites actives</div></div>
        <div className="tile stat-tile"><div className="stat-value">{stats?.today || 0}</div><div className="stat-label">Total aujourd'hui</div></div>
        <div className="tile stat-tile"><div className="stat-value">{stats?.parType?.find((t: any) => t.type_visite === 'urgence')?.total || 0}</div><div className="stat-label">Urgences</div></div>
        <div className="tile stat-tile"><div className="stat-value">{stats?.parType?.find((t: any) => t.type_visite === 'hospitalisation')?.total || 0}</div><div className="stat-label">Hospitalisations</div></div>
      </div>

      <table className="data-table">
        <thead><tr><th>Patient</th><th>Service</th><th>Type</th><th>Début</th><th>Durée</th><th>Actions</th></tr></thead>
        <tbody>
          {visites.map(v => (
            <tr key={v.id}>
              <td className="fw-600">{v.patient_prenom} {v.patient_nom}</td>
              <td>{v.service_nom || '-'}</td>
              <td><span className={`tag ${TYPE_TAG[v.type_visite] || 'tag-gray'}`}>{labelFor(v.type_visite)}</span></td>
              <td>{new Date(v.date_debut).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' })}</td>
              <td>{elapsed(v.date_debut)}</td>
              <td><button className="btn-ghost btn-sm" onClick={() => handleTerminer(v.id)}>Terminer ✓</button></td>
            </tr>
          ))}
          {visites.length === 0 && <tr><td colSpan={6} className="table-empty"><i className="bi bi-door-open" style={{fontSize:'2rem',display:'block',marginBottom:'0.5rem'}}></i>Aucune visite active</td></tr>}
        </tbody>
      </table>

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}><div className="modal-container" onClick={e => e.stopPropagation()}>
          <div className="modal-header"><h3>Nouvelle visite</h3><button className="btn-icon" onClick={() => setShowModal(false)}><i className="bi bi-x-lg"></i></button></div>
          <form onSubmit={handleSubmit}><div className="modal-body">
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Patient * <span className="text-muted" style={{ fontSize: '0.6875rem', fontWeight: 400 }}>(nom ou référence)</span></label>
                <PatientTypeahead value={form.patient_id} onChange={id => setForm({ ...form, patient_id: id })} required autoFocus />
              </div>
              <div className="form-group"><label className="form-label">Service</label><select className="form-select" value={form.service_id} onChange={e => setForm({...form, service_id: e.target.value})}><option value="">Sélectionner...</option>{services.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}</select></div>
            </div>
            <div className="form-group"><label className="form-label">Type de visite</label><select className="form-select" value={form.type_visite} onChange={e => setForm({...form, type_visite: e.target.value})}>{typesVisite.length === 0 ? (<><option value="ambulatoire">Ambulatoire</option><option value="hospitalisation">Hospitalisation</option><option value="urgence">Urgence</option></>) : typesVisite.map(t => <option key={t.code} value={t.code.toLowerCase()}>{t.libelle}</option>)}</select></div>
            <div className="form-group"><label className="form-label">Notes</label><textarea className="form-textarea" rows={2} value={form.notes} onChange={e => setForm({...form, notes: e.target.value})} /></div>
          </div><div className="modal-footer"><button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>Annuler</button><button type="submit" className="btn-primary">Démarrer la visite</button></div></form>
        </div></div>
      )}
    </div>
  );
}