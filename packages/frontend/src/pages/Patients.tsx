import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getPatients, deletePatient, advancedSearchPatients, getMedecins } from '../services/api';
import { useConfirm } from '../components/ConfirmDialog';
import { useBranding } from '../components/BrandingProvider';
import { formatPhone } from '../components/format';
import type { Patient, Medecin } from '../types';
import { t } from '../i18n';

const emptyAdvFilters = { nom: '', prenom: '', telephone: '', ville: '', sexe: '', age_min: '', age_max: '', medecin_id: '', reference: '', contact_urgence: '' };

export default function Patients() {
  const { branding } = useBranding();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [advFilters, setAdvFilters] = useState(emptyAdvFilters);
  const [advActive, setAdvActive] = useState(false);
  const [medecins, setMedecins] = useState<Medecin[]>([]);
  const navigate = useNavigate();
  const { confirm } = useConfirm();

  useEffect(() => { loadPatients(); }, []);

  const loadPatients = async () => {
    try { const { data } = await getPatients({}); setPatients(data.data || data); }
    catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const toggleAdvanced = () => {
    const next = !showAdvanced;
    setShowAdvanced(next);
    if (next && medecins.length === 0) getMedecins().then(r => setMedecins(r.data)).catch(() => {});
  };

  const runAdvancedSearch = async () => {
    setLoading(true);
    try {
      const params: Record<string, string> = {};
      Object.entries(advFilters).forEach(([k, v]) => { if (v) params[k] = v; });
      const { data } = await advancedSearchPatients(params);
      setPatients(data.data);
      setAdvActive(true);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const resetAdvanced = () => {
    setAdvFilters(emptyAdvFilters);
    setAdvActive(false);
    setShowAdvanced(false);
    setLoading(true);
    loadPatients();
  };

  const handleDelete = async (id: number) => {
    const ok = await confirm({ title: t('patients.archive_title'), message: t('patients.archive_message'), confirmLabel: t('patients.archive'), variant: 'warning' });
    if (ok) { await deletePatient(id); loadPatients(); }
  };

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('module.patients')}</span></nav>
      <div className="page-header">
        <h1 className="page-title">{t('module.patients')}</h1>
        <div className="d-flex gap-1">
          <button className={`btn-secondary ${showAdvanced ? 'active' : ''}`} onClick={toggleAdvanced}><i className="bi bi-search"></i> {t('patients.advanced_search')}</button>
          <button className="btn-primary" onClick={() => navigate('/app/patients/nouveau')}><i className="bi bi-plus"></i> {t('patient.new')}</button>
        </div>
      </div>

      {showAdvanced && (
        <div className="tile mb-2 tile-roomy">
          <div className="grid-4">
            <div className="form-group"><label className="form-label">{t('patient.last_name')}</label><input type="text" className="form-input" value={advFilters.nom} onChange={e => setAdvFilters({ ...advFilters, nom: e.target.value })} /></div>
            <div className="form-group"><label className="form-label">{t('patient.first_name')}</label><input type="text" className="form-input" value={advFilters.prenom} onChange={e => setAdvFilters({ ...advFilters, prenom: e.target.value })} /></div>
            <div className="form-group"><label className="form-label">{t('patient.phone')}</label><input type="text" className="form-input" value={advFilters.telephone} onChange={e => setAdvFilters({ ...advFilters, telephone: e.target.value })} /></div>
            <div className="form-group"><label className="form-label">{t('patient.city')}</label><input type="text" className="form-input" value={advFilters.ville} onChange={e => setAdvFilters({ ...advFilters, ville: e.target.value })} /></div>
          </div>
          <div className="grid-4">
            <div className="form-group"><label className="form-label">{t('patient.sex')}</label><select className="form-select" value={advFilters.sexe} onChange={e => setAdvFilters({ ...advFilters, sexe: e.target.value })}><option value="">{t('common.all')}</option><option value="M">{t('patient.sex.male')}</option><option value="F">{t('patient.sex.female')}</option></select></div>
            <div className="form-group"><label className="form-label">{t('patients.age_min')}</label><input type="number" className="form-input" value={advFilters.age_min} onChange={e => setAdvFilters({ ...advFilters, age_min: e.target.value })} /></div>
            <div className="form-group"><label className="form-label">{t('patients.age_max')}</label><input type="number" className="form-input" value={advFilters.age_max} onChange={e => setAdvFilters({ ...advFilters, age_max: e.target.value })} /></div>
            <div className="form-group"><label className="form-label">{t('common.doctor')}</label><select className="form-select" value={advFilters.medecin_id} onChange={e => setAdvFilters({ ...advFilters, medecin_id: e.target.value })}><option value="">{t('common.all')}</option>{medecins.map(m => <option key={m.id} value={m.id}>{t('common.dr_name', { name: `${m.prenom} ${m.nom}` })}</option>)}</select></div>
          </div>
          <div className="grid-4">
            <div className="form-group"><label className="form-label">{t('patients.reference')}</label><input type="text" className="form-input" value={advFilters.reference} onChange={e => setAdvFilters({ ...advFilters, reference: e.target.value })} /></div>
            <div className="form-group"><label className="form-label">{t('patient.emergency_contact')}</label><input type="text" className="form-input" value={advFilters.contact_urgence} onChange={e => setAdvFilters({ ...advFilters, contact_urgence: e.target.value })} /></div>
            <div className="form-group" style={{ display: 'flex', alignItems: 'flex-end', gap: '0.5rem' }}>
              <button className="btn-primary" onClick={runAdvancedSearch} style={{ width: '100%' }}><i className="bi bi-search"></i> {t('common.search')}</button>
              {advActive && <button className="btn-ghost" onClick={resetAdvanced} title={t('common.reset')}><i className="bi bi-x-lg"></i></button>}
            </div>
          </div>
        </div>
      )}

      {loading ? <div className="loading"><div className="spinner"></div></div> : (
        <table className="data-table">
          <thead><tr><th>{t('patient.id')}</th><th>{t('patient.last_name')}</th><th>{t('patient.first_name')}</th><th>{t('patient.sex')}</th><th>{t('patient.phone')}</th><th>{t('patient.city')}</th><th>{t('common.actions')}</th></tr></thead>
          <tbody>
            {patients.map(p => (
              <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/app/patients/${p.id}`)}>
                <td>#{(p as any).referenceId || (p as any).reference_id || p.id}</td>
                <td>{p.nom}</td>
                <td>{p.prenom}</td>
                <td>{(p as any).sexe === 'M' ? <span className="tag tag-blue">M</span> : (p as any).sexe === 'F' ? <span className="tag tag-purple">F</span> : '-'}</td>
                <td>{p.telephone ? formatPhone(p.telephone, branding.code_pays) : '-'}</td>
                <td>{(p as any).ville || '-'}</td>
                <td onClick={e => e.stopPropagation()}>
                  <button className="btn-icon" onClick={() => navigate(`/app/patients/${p.id}/modifier`)} title={t('common.edit')} aria-label={t('common.edit')}><i className="bi bi-pencil"></i></button>
                  <button className="btn-icon" onClick={() => handleDelete(p.id)} title={t('patients.archive')} aria-label={t('patients.archive')}><i className="bi bi-archive"></i></button>
                </td>
              </tr>
            ))}
            {patients.length === 0 && <tr><td colSpan={7} className="table-empty"><i className="bi bi-people"></i>{t('patients.none')}</td></tr>}
          </tbody>
        </table>
      )}
    </div>
  );
}
