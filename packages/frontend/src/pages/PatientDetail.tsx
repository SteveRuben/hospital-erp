import { useState, useEffect, useContext } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getPatient, getPatientHistorique, getRendezVous, getVitaux, createVitaux, getAllergies, createAllergie, getPathologies, createPathologie, getPrescriptions, createPrescription, getVaccinations, createVaccination, getNotes, createNote, getAlertes, createAlerte, toggleAlerte, getOrdonnances, getMedecins, getAttributions, createAttribution, validateAttribution, cloturerAttribution, printFicheTransmission, type AttributionRow } from '../services/api';
import { AuthContext } from '../App';
import type { Patient, RendezVous, Medecin } from '../types';
import MentionTextarea from '../components/MentionTextarea';
import MentionContent from '../components/MentionContent';
import FormRenderer from '../components/FormRenderer';
import Cim10Input from '../components/Cim10Input';
import { useBranding } from '../components/BrandingProvider';
import { useSnackbar } from '../components/Snackbar';
import { formatPhone, useMoney } from '../components/format';
import { listFormulaires, getFormulaireReponsesPatient, postFormulaireReponse, type Formulaire as FormulaireDef, type FormulaireReponse } from '../services/api';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

const tabs = ['resume','vitaux','allergies','pathologies','prescriptions','vaccinations','notes','alertes','consultations','examens','finances','rendezvous','formulaires','timeline'];
// Tab labels: pd.tab.<key> in the i18n dictionaries.

/** Translated label for a stored enum value (ns.value), or the raw value. */
const tv = (ns: string, v?: string | null): string => {
  if (!v) return '-';
  const k = `${ns}.${v}`;
  const r = t(k);
  return r === k ? v : r;
};

export default function PatientDetail() {
  const fmt = useMoney();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { branding } = useBranding();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [tab, setTab] = useState('resume');
  const [loading, setLoading] = useState(true);
  const [hist, setHist] = useState<any>(null);
  const [rdvs, setRdvs] = useState<RendezVous[]>([]);
  const [vitaux, setVitauxData] = useState<any[]>([]);
  const [allergies, setAllergiesData] = useState<any[]>([]);
  const [pathologies, setPathologiesData] = useState<any[]>([]);
  const [prescriptions, setPrescriptionsData] = useState<any[]>([]);
  const [vaccinations, setVaccinationsData] = useState<any[]>([]);
  const [notesData, setNotesData] = useState<any[]>([]);
  const [alertes, setAlertesData] = useState<any[]>([]);
  const [ordonnances, setOrdonnancesData] = useState<any[]>([]);
  const [medecins, setMedecins] = useState<Medecin[]>([]);
  const [attributions, setAttributions] = useState<AttributionRow[]>([]);
  const [showModal, setShowModal] = useState<string | null>(null);
  const { user } = useContext(AuthContext);

  useEffect(() => { if (id) loadAll(); }, [id]);

  const loadAll = async () => {
    try {
      const pid = Number(id);
      // Only the patient itself is critical — every clinical sub-list is
      // best-effort: a failing tab (server error, missing column, rights)
      // must not take the whole page down ("Patient non trouvé").
      const safe = (p: Promise<any>) => p.catch(() => ({ data: [] as any }));
      const [p, h, r, v, al, pa, pr, va, n, alt, ord, med, attr] = await Promise.all([
        getPatient(pid),
        safe(getPatientHistorique(pid)), safe(getRendezVous({ patient_id: id })),
        safe(getVitaux(pid)), safe(getAllergies(pid)), safe(getPathologies(pid)), safe(getPrescriptions(pid)),
        safe(getVaccinations(pid)), safe(getNotes(pid)), safe(getAlertes(pid)), safe(getOrdonnances(pid)), safe(getMedecins()),
        safe(getAttributions({ patient_id: pid })),
      ]);
      setPatient(p.data); setHist(h.data); setRdvs(r.data); setVitauxData(v.data);
      setAllergiesData(al.data); setPathologiesData(pa.data); setPrescriptionsData(pr.data);
      setVaccinationsData(va.data); setNotesData(n.data); setAlertesData(alt.data);
      setOrdonnancesData(ord.data); setMedecins(med.data); setAttributions(attr.data);
    } catch (err) {
      console.error(err);
      // Patient fetch itself failed → show the "not found" state.
      setPatient(null);
    }
    finally { setLoading(false); }
  };


  if (loading) return <div className="loading"><div className="spinner"></div></div>;
  if (!patient) return <div className="table-empty">{t('pd.not_found')}</div>;

  // API returns Prisma camelCase (dateNaissance); tolerate both shapes.
  const dob = patient.date_naissance ?? patient.dateNaissance;
  const age = dob ? Math.floor((Date.now() - new Date(dob).getTime()) / 31557600000) : (patient.ageEstime ?? patient.age_estime ?? null);
  const activeAlertes = alertes.filter((a: any) => a.active);

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><a href="/app/patients">{t('module.patients')}</a><span className="breadcrumb-separator">/</span><span>{patient.prenom} {patient.nom}</span></nav>

      {activeAlertes.length > 0 && activeAlertes.map((a: any) => (
        <div key={a.id} className={`notification notification-${a.severite === 'critical' ? 'error' : a.severite === 'danger' ? 'error' : a.severite} mb-1`}>
          <i className="bi bi-exclamation-triangle"></i><span>{a.message}</span>
          <button className="btn-ghost btn-sm ms-auto" onClick={async () => { await toggleAlerte(a.id); loadAll(); }}>{t('pd.hide')}</button>
        </div>
      ))}

      <div className="patient-banner">
        <div className="patient-avatar"><i className="bi bi-person"></i></div>
        <div className="patient-info">
          <h2>{patient.prenom} {patient.nom}</h2>
          <div className="patient-meta">
            <span>{t('patient.id')} : #{patient.id}</span>
            {age !== null && <span>{t('patient.years_old', { age })}</span>}
            {patient.telephone && <span>{formatPhone(patient.telephone, branding.code_pays)}</span>}
          </div>
        </div>
        <div className="patient-actions">
          {/* Gating by role mirrors the route RoleGuards so a user
              never lands on a 403 page. */}
          {(user?.role === 'admin' || user?.role === 'medecin' || user?.role === 'reception') && (
            <button className="btn-primary btn-sm" onClick={() => navigate(`/app/rendezvous?new=1&patient_id=${patient.id}`)}><i className="bi bi-calendar-plus"></i> {t('pd.tab.rendezvous')}</button>
          )}
          {(user?.role === 'admin' || user?.role === 'medecin') && (
            <button className="btn-primary btn-sm" onClick={() => navigate(`/app/consultations/nouvelle?patient_id=${patient.id}`)}><i className="bi bi-clipboard-plus"></i> {t('parcours.step.consultation')}</button>
          )}
          {(user?.role === 'admin' || user?.role === 'laborantin' || user?.role === 'medecin') && (
            <button className="btn-primary btn-sm" onClick={() => navigate(`/app/laboratoire/nouveau?patient_id=${patient.id}`)}><i className="bi bi-eyedropper"></i> {t('pd.test')}</button>
          )}
          <button className="btn-primary btn-sm" onClick={() => setShowModal('alerte')}><i className="bi bi-bell-fill"></i> {t('pd.alert')}</button>
          <button className="btn-ghost btn-sm" onClick={() => printFicheTransmission(patient.id)} title={t('pd.handover_title')}><i className="bi bi-printer"></i> {t('pd.handover')}</button>
        </div>
      </div>

      {(() => {
        // Alerte : examens en attente de résultat (statut pas encore validé/transmis).
        const pending = (hist?.examens ?? []).filter((e: any) => e.statut && !['valide', 'transmis'].includes(e.statut));
        return pending.length > 0 ? (
          <div className="notification notification-warning mb-2" role="status" style={{ alignItems: 'center' }}>
            <i className="bi bi-hourglass-split"></i>
            <span>
              {t(pending.length > 1 ? 'pd.pending_tests.other' : 'pd.pending_tests.one', { n: pending.length })}{' '}
              <a style={{ textDecoration: 'underline', cursor: 'pointer' }} onClick={() => setTab('examens')}>{t('pd.see_tests')}</a>
            </span>
          </div>
        ) : null;
      })()}

      <div className="tabs" style={{overflowX:'auto',flexWrap:'nowrap'}}>
        {tabs.map(k => <button key={k} className={`tab-item ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{t(`pd.tab.${k}`)}</button>)}
      </div>

      <div className="mt-2">
        {tab === 'resume' && <ResumeTab patient={patient} dob={dob} hist={hist} rdvs={rdvs} vitaux={vitaux} allergies={allergies} pathologies={pathologies} fmt={fmt} attributions={attributions} medecins={medecins} user={user} onRefresh={loadAll} />}
        {tab === 'vitaux' && <VitauxTab data={vitaux} patientId={patient.id} medecins={medecins} onRefresh={loadAll} showModal={showModal} setShowModal={setShowModal} />}
        {tab === 'allergies' && <AllergiesTab data={allergies} patientId={patient.id} onRefresh={loadAll} showModal={showModal} setShowModal={setShowModal} />}
        {tab === 'pathologies' && <PathologiesTab data={pathologies} patientId={patient.id} onRefresh={loadAll} showModal={showModal} setShowModal={setShowModal} />}
        {tab === 'prescriptions' && <PrescriptionsTab data={prescriptions} patientId={patient.id} medecins={medecins} onRefresh={loadAll} showModal={showModal} setShowModal={setShowModal} />}
        {tab === 'vaccinations' && <VaccinationsTab data={vaccinations} patientId={patient.id} medecins={medecins} onRefresh={loadAll} showModal={showModal} setShowModal={setShowModal} />}
        {tab === 'notes' && <NotesTab data={notesData} patientId={patient.id} onRefresh={loadAll} showModal={showModal} setShowModal={setShowModal} />}
        {tab === 'alertes' && <AlertesTab data={alertes} patientId={patient.id} onRefresh={loadAll} showModal={showModal} setShowModal={setShowModal} />}
        {tab === 'consultations' && <table className="data-table"><thead><tr><th>{t('common.date')}</th><th>{t('common.doctor')}</th><th>{t('common.service')}</th><th>{t('pd.diagnosis')}</th></tr></thead><tbody>{hist?.consultations?.map((c:any) => <tr key={c.id}><td>{new Date(c.date_consultation).toLocaleDateString(intlLocale(), inTz())}</td><td>{t('common.dr_name', { name: `${c.medecin_prenom} ${c.medecin_nom}` })}</td><td>{c.service_nom}</td><td>{c.diagnostic||'-'}</td></tr>)}{!hist?.consultations?.length && <tr><td colSpan={4} className="table-empty">{t('common.none_f')}</td></tr>}</tbody></table>}
        {tab === 'examens' && <table className="data-table"><thead><tr><th>{t('common.date')}</th><th>{t('common.type')}</th><th>{t('pd.result')}</th><th>{t('pd.prescribed_by')}</th></tr></thead><tbody>{hist?.examens?.map((e:any) => <tr key={e.id}><td>{new Date(e.date_examen).toLocaleDateString(intlLocale(), inTz())}</td><td>{e.type_examen}</td><td>{e.resultat||'-'}</td><td>{`${e.medecin_prenom ?? ''} ${e.medecin_nom ?? ''}`.trim() || '-'}</td></tr>)}{!hist?.examens?.length && <tr><td colSpan={4} className="table-empty">{t('common.none_m')}</td></tr>}</tbody></table>}
        {tab === 'finances' && <table className="data-table"><thead><tr><th>{t('common.date')}</th><th>{t('common.type')}</th><th>{t('common.amount')}</th><th>{t('pd.payment')}</th></tr></thead><tbody>{hist?.recettes?.map((r:any) => <tr key={r.id}><td>{new Date(r.date_recette).toLocaleDateString(intlLocale(), inTz())}</td><td>{r.type_acte}</td><td className="text-success fw-600">{fmt(r.montant)}</td><td><span className="tag tag-gray">{r.mode_paiement}</span></td></tr>)}{!hist?.recettes?.length && <tr><td colSpan={4} className="table-empty">{t('common.none_m')}</td></tr>}</tbody></table>}
        {tab === 'rendezvous' && <table className="data-table"><thead><tr><th>{t('common.date')}</th><th>{t('common.doctor')}</th><th>{t('appointment.motif')}</th><th>{t('common.status')}</th></tr></thead><tbody>{rdvs.map(r => <tr key={r.id}><td>{new Date(r.date_rdv).toLocaleString(intlLocale(), inTz())}</td><td>{t('common.dr_name', { name: `${r.medecin_prenom} ${r.medecin_nom}` })}</td><td>{r.motif||'-'}</td><td><span className={`tag ${r.statut==='termine'?'tag-green':r.statut==='annule'?'tag-red':'tag-blue'}`}>{tv('appointment.status', r.statut)}</span></td></tr>)}{!rdvs.length && <tr><td colSpan={4} className="table-empty">{t('common.none_m')}</td></tr>}</tbody></table>}
        {tab === 'formulaires' && <FormulairesTab patientId={patient.id} />}
        {tab === 'timeline' && <TimelineTab hist={hist} fmt={fmt} />}
      </div>

      {showModal === 'alerte' && <AlerteModal patientId={patient.id} onClose={() => setShowModal(null)} onRefresh={loadAll} />}
    </div>
  );
}

// === SUB COMPONENTS ===

function ResumeTab({ patient, dob, hist, rdvs, vitaux, allergies, pathologies, fmt, attributions, medecins, user, onRefresh }: any) {
  const { branding } = useBranding();
  const lastVitaux = vitaux[0];
  return (
    <div className="grid-2">
      <div className="tile">
        <h4 className="pd-section-title mb-3">{t('pd.information')}</h4>
        <div className="grid-2">
          <div><span className="form-label">{t('patient.date_birth')}</span><p>{dob ? new Date(dob).toLocaleDateString(intlLocale(), inTz()) : '-'}</p></div>
          <div><span className="form-label">{t('patient.address')}</span><p>{patient.adresse || '-'}</p></div>
          <div><span className="form-label">{t('patient_form.occupation')}</span><p>{patient.profession || '-'}</p></div>
          <div><span className="form-label">{t('patient.emergency_contact')}</span><p>{(() => {
            // The API returns camelCase fields (contactUrgenceNom etc.);
            // reading a non-existent patient.contact_urgence always showed
            // "-" even when the contact was correctly saved.
            const cuNom = patient.contactUrgenceNom ?? patient.contact_urgence_nom;
            const cuTel = patient.contactUrgenceTelephone ?? patient.contact_urgence_telephone;
            const cuRel = patient.contactUrgenceRelation ?? patient.contact_urgence_relation;
            if (!cuNom && !cuTel) return '-';
            const relKey = `relation.${cuRel}`;
            const rel = cuRel ? ` (${t(relKey) === relKey ? cuRel : t(relKey)})` : '';
            const tel = cuTel ? formatPhone(cuTel, branding.code_pays) : '';
            return [cuNom + rel, tel].filter(Boolean).join(' — ');
          })()}</p></div>
        </div>
      </div>
      <AttributionTile patientId={patient.id} attributions={attributions} medecins={medecins} user={user} onRefresh={onRefresh} />
      <div className="tile">
        <h4 className="pd-section-title mb-3">{t('pd.last_vitals')}</h4>
        {lastVitaux ? (
          <div className="grid-3">
            {lastVitaux.temperature && <div><span className="form-label">{t('vitals.temperature')}</span><p>{lastVitaux.temperature}°C</p></div>}
            {lastVitaux.tension_systolique && <div><span className="form-label">{t('vitals.blood_pressure')}</span><p>{lastVitaux.tension_systolique}/{lastVitaux.tension_diastolique} mmHg</p></div>}
            {lastVitaux.pouls && <div><span className="form-label">{t('vitals.pulse')}</span><p>{lastVitaux.pouls} bpm</p></div>}
            {lastVitaux.poids && <div><span className="form-label">{t('vitals.weight')}</span><p>{lastVitaux.poids} kg</p></div>}
            {lastVitaux.taille && <div><span className="form-label">{t('vitals.height')}</span><p>{lastVitaux.taille} cm</p></div>}
            {lastVitaux.saturation_o2 && <div><span className="form-label">SpO2</span><p>{lastVitaux.saturation_o2}%</p></div>}
          </div>
        ) : <p className="text-muted">{t('pd.no_measurement')}</p>}
      </div>
      <div className="tile">
        <h4 className="pd-section-title mb-2">{t('pd.active_allergies')}</h4>
        {allergies.filter((a:any)=>a.active).map((a:any) => <span key={a.id} className={`tag ${a.severite==='severe'||a.severite==='fatale'?'tag-red':'tag-orange'} me-1`}>{a.allergene}</span>)}
        {!allergies.filter((a:any)=>a.active).length && <p className="text-muted">{t('common.none_f')}</p>}
      </div>
      <div className="tile">
        <h4 className="pd-section-title mb-2">{t('pd.active_conditions')}</h4>
        {pathologies.filter((p:any)=>p.statut==='active').map((p:any) => <span key={p.id} className="tag tag-purple me-1">{p.nom}</span>)}
        {!pathologies.filter((p:any)=>p.statut==='active').length && <p className="text-muted">{t('common.none_f')}</p>}
      </div>
    </div>
  );
}

function AttributionTile({ patientId, attributions, medecins, user, onRefresh }: { patientId: number; attributions: AttributionRow[]; medecins: Medecin[]; user: { id: number; role: string; username: string } | null; onRefresh: () => void }) {
  const [adding, setAdding] = useState(false);
  const [medecinId, setMedecinId] = useState('');
  const [propose, setPropose] = useState(false);
  const { showSnackbar } = useSnackbar();
  const actifs = attributions.filter(a => a.statut === 'actif');
  const proposes = attributions.filter(a => a.statut === 'propose');
  const cloturees = attributions.filter(a => a.statut === 'cloture');
  const canCreate = user && ['admin', 'medecin', 'infirmier', 'reception'].includes(user.role);
  const canPropose = user && (user.role === 'infirmier' || user.role === 'reception');

  const handleCreate = async () => {
    if (!medecinId) return;
    try {
      await createAttribution({ patient_id: patientId, medecin_user_id: Number(medecinId), propose: canPropose ? propose : false });
      setMedecinId(''); setPropose(false); setAdding(false);
      onRefresh();
    } catch (err: any) { showSnackbar(err.response?.data?.error || t('common.error'), 'error'); }
  };

  const handleValidate = async (id: number) => {
    try { await validateAttribution(id); onRefresh(); }
    catch (err: any) { showSnackbar(err.response?.data?.error || t('common.error'), 'error'); }
  };
  const handleCloture = async (id: number) => {
    const motif = prompt(t('pd.close_reason_prompt')) ?? undefined;
    try { await cloturerAttribution(id, motif); onRefresh(); }
    catch (err: any) { showSnackbar(err.response?.data?.error || t('common.error'), 'error'); }
  };

  return (
    <div className="tile">
      <div className="d-flex justify-between align-center mb-2">
        <h4 className="pd-section-title">{t('pd.attending_doctor')}</h4>
        {canCreate && !adding && (
          <button className="btn-ghost btn-sm" onClick={() => setAdding(true)}><i className="bi bi-plus"></i> {t('pd.assign')}</button>
        )}
      </div>
      {actifs.length === 0 && proposes.length === 0 && !adding && (
        <p className="text-muted text-xs">{t('pd.no_attending')}</p>
      )}
      {actifs.map(a => (
        <div className="pd-card" key={a.id}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <strong>{t('common.dr_name', { name: `${a.medecin_prenom} ${a.medecin_nom}` })}</strong>
              {a.medecin_specialite && <span className="text-muted ms-1 text-xs">{a.medecin_specialite}</span>}
              <span className="tag tag-green ms-2">{t('pd.attr.active')}</span>
            </div>
            {(user?.role === 'admin' || user?.role === 'reception' || (user?.role === 'medecin' && a.medecin_user_id === user.id)) && (
              <button className="btn-ghost btn-sm" onClick={() => handleCloture(a.id)} title={t('pd.close')} aria-label={t('pd.close')}><i className="bi bi-x-circle text-danger"></i></button>
            )}
          </div>
          {a.created_by_nom && (
            <div className="text-muted text-xs mt-1">
              {t('pd.assigned_by', { name: `${a.created_by_prenom} ${a.created_by_nom}`, role: a.created_by_role ?? '' })}
            </div>
          )}
        </div>
      ))}
      {proposes.map(a => (
        <div className="pd-card pd-card-proposed" key={a.id}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <strong>{t('common.dr_name', { name: `${a.medecin_prenom} ${a.medecin_nom}` })}</strong>
              <span className="tag tag-orange ms-2">{t('pd.attr.proposed')}</span>
            </div>
            {user?.role === 'medecin' && a.medecin_user_id === user.id && (
              <button className="btn-primary btn-sm" onClick={() => handleValidate(a.id)}>{t('pd.validate')}</button>
            )}
          </div>
          {a.created_by_nom && (
            <div className="text-muted text-xs mt-1">
              {t('pd.proposed_by', { name: `${a.created_by_prenom} ${a.created_by_nom}`, role: a.created_by_role ?? '' })}
            </div>
          )}
        </div>
      ))}
      {adding && canCreate && (
        <div className="pd-card pd-card-form">
          <select className="form-select mb-1" value={medecinId} onChange={e => setMedecinId(e.target.value)}>
            <option value="">{t('pd.choose_doctor')}</option>
            {medecins.map(m => <option key={m.id} value={m.id}>{t('common.dr_name', { name: `${m.prenom} ${m.nom}` })}{m.specialite ? ` — ${m.specialite}` : ''}</option>)}
          </select>
          {canPropose && (
            <label className="d-flex align-center gap-1 text-xs mb-1">
              <input type="checkbox" checked={propose} onChange={e => setPropose(e.target.checked)} />
              <span className="text-muted">{t('pd.ask_doctor_validation')}</span>
            </label>
          )}
          <div className="d-flex gap-1">
            <button className="btn-primary btn-sm" onClick={handleCreate} disabled={!medecinId}>{propose ? t('pd.propose') : t('pd.assign')}</button>
            <button className="btn-ghost btn-sm" onClick={() => { setAdding(false); setMedecinId(''); setPropose(false); }}>{t('common.cancel')}</button>
          </div>
        </div>
      )}
      {cloturees.length > 0 && (
        <details className="mt-2">
          <summary className="text-muted text-xs pd-summary">{t('pd.history', { n: cloturees.length })}</summary>
          {cloturees.map(a => (
            <div className="pd-history-item" key={a.id}>
              {t('common.dr_name', { name: `${a.medecin_prenom} ${a.medecin_nom}` })}
              <span className="text-muted"> — {t('pd.closed_on')} {a.date_cloture ? new Date(a.date_cloture).toLocaleDateString(intlLocale(), inTz()) : ''}</span>
              {a.motif_cloture && <div className="text-muted text-xs">{a.motif_cloture}</div>}
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

function VitauxTab({ data, patientId, medecins, onRefresh, showModal, setShowModal }: any) {
  const [form, setForm] = useState({ patient_id: patientId, medecin_id: '', temperature: '', tension_systolique: '', tension_diastolique: '', pouls: '', frequence_respiratoire: '', saturation_o2: '', poids: '', taille: '', glycemie: '', notes: '' });
  const handleSubmit = async (e: React.FormEvent) => { e.preventDefault(); await createVitaux(form); setShowModal(null); onRefresh(); };
  return (
    <div>
      <div className="d-flex justify-between align-center mb-2"><h3 className="pd-tab-title">{t('pd.tab.vitaux')}</h3><button className="btn-primary btn-sm" onClick={() => setShowModal('vitaux')}><i className="bi bi-plus"></i> {t('pd.measurement')}</button></div>
      <table className="data-table"><thead><tr><th>{t('common.date')}</th><th>{t('vitals.temp_short')}</th><th>{t('vitals.bp_short')}</th><th>{t('vitals.pulse')}</th><th>SpO2</th><th>{t('vitals.weight')}</th><th>{t('vitals.height')}</th></tr></thead>
        <tbody>{data.map((v:any) => <tr key={v.id}><td>{new Date(v.date_mesure).toLocaleString(intlLocale(), inTz())}</td><td>{v.temperature ? `${v.temperature}°C` : '-'}</td><td>{v.tension_systolique ? `${v.tension_systolique}/${v.tension_diastolique}` : '-'}</td><td>{v.pouls || '-'}</td><td>{v.saturation_o2 ? `${v.saturation_o2}%` : '-'}</td><td>{v.poids ? `${v.poids}kg` : '-'}</td><td>{v.taille ? `${v.taille}cm` : '-'}</td></tr>)}
        {!data.length && <tr><td colSpan={7} className="table-empty">{t('pd.no_measurement')}</td></tr>}</tbody>
      </table>
      {showModal === 'vitaux' && (
        <div className="modal-overlay" onClick={() => setShowModal(null)}><div className="modal-container modal-lg" onClick={e=>e.stopPropagation()}>
          <div className="modal-header"><h3>{t('pd.new_vitals')}</h3><button className="btn-icon" onClick={() => setShowModal(null)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
          <form onSubmit={handleSubmit}><div className="modal-body"><div className="grid-3">
            <div className="form-group"><label className="form-label">{t('vitals.temperature_c')}</label><input type="number" step="0.1" className="form-input" value={form.temperature} onChange={e=>setForm({...form,temperature:e.target.value})} /></div>
            <div className="form-group"><label className="form-label">{t('vitals.systolic')}</label><input type="number" className="form-input" value={form.tension_systolique} onChange={e=>setForm({...form,tension_systolique:e.target.value})} /></div>
            <div className="form-group"><label className="form-label">{t('vitals.diastolic')}</label><input type="number" className="form-input" value={form.tension_diastolique} onChange={e=>setForm({...form,tension_diastolique:e.target.value})} /></div>
            <div className="form-group"><label className="form-label">{t('vitals.pulse_bpm')}</label><input type="number" className="form-input" value={form.pouls} onChange={e=>setForm({...form,pouls:e.target.value})} /></div>
            <div className="form-group"><label className="form-label">SpO2 (%)</label><input type="number" className="form-input" value={form.saturation_o2} onChange={e=>setForm({...form,saturation_o2:e.target.value})} /></div>
            <div className="form-group"><label className="form-label">{t('vitals.resp_rate')}</label><input type="number" className="form-input" value={form.frequence_respiratoire} onChange={e=>setForm({...form,frequence_respiratoire:e.target.value})} /></div>
            <div className="form-group"><label className="form-label">{t('vitals.weight_kg')}</label><input type="number" step="0.1" className="form-input" value={form.poids} onChange={e=>setForm({...form,poids:e.target.value})} /></div>
            <div className="form-group"><label className="form-label">{t('vitals.height_cm')}</label><input type="number" step="0.1" className="form-input" value={form.taille} onChange={e=>setForm({...form,taille:e.target.value})} /></div>
            <div className="form-group"><label className="form-label">{t('vitals.glucose')}</label><input type="number" step="0.01" className="form-input" value={form.glycemie} onChange={e=>setForm({...form,glycemie:e.target.value})} /></div>
          </div></div><div className="modal-footer"><button type="button" className="btn-secondary" onClick={()=>setShowModal(null)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('common.save')}</button></div></form>
        </div></div>
      )}
    </div>
  );
}

function AllergiesTab({ data, patientId, onRefresh, showModal, setShowModal }: any) {
  const [form, setForm] = useState({ patient_id: patientId, allergene: '', type_allergie: 'medicament', severite: 'legere', reaction: '', date_debut: '' });
  const handleSubmit = async (e: React.FormEvent) => { e.preventDefault(); await createAllergie(form); setShowModal(null); onRefresh(); };
  return (
    <div>
      <div className="d-flex justify-between align-center mb-2"><h3 className="pd-tab-title">{t('pd.tab.allergies')}</h3><button className="btn-primary btn-sm" onClick={() => setShowModal('allergie')}><i className="bi bi-plus"></i> {t('pd.allergy')}</button></div>
      <table className="data-table"><thead><tr><th>{t('pd.allergen')}</th><th>{t('common.type')}</th><th>{t('pd.severity')}</th><th>{t('pd.reaction')}</th><th>{t('common.status')}</th></tr></thead>
        <tbody>{data.map((a:any) => <tr key={a.id}><td>{a.allergene}</td><td><span className="tag tag-blue">{tv('allergy.type', a.type_allergie)}</span></td><td><span className={`tag ${a.severite==='severe'||a.severite==='fatale'?'tag-red':a.severite==='moderee'?'tag-orange':'tag-yellow'}`}>{tv('allergy.severity', a.severite)}</span></td><td>{a.reaction||'-'}</td><td>{a.active ? <span className="tag tag-red">{t('common.active_f')}</span> : <span className="tag tag-gray">{t('common.inactive_f')}</span>}</td></tr>)}
        {!data.length && <tr><td colSpan={5} className="table-empty">{t('pd.no_allergy')}</td></tr>}</tbody>
      </table>
      {showModal === 'allergie' && (
        <div className="modal-overlay" onClick={()=>setShowModal(null)}><div className="modal-container" onClick={e=>e.stopPropagation()}>
          <div className="modal-header"><h3>{t('pd.new_allergy')}</h3><button className="btn-icon" onClick={()=>setShowModal(null)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
          <form onSubmit={handleSubmit}><div className="modal-body">
            <div className="form-group"><label className="form-label">{t('pd.allergen_req')}</label><input type="text" className="form-input" value={form.allergene} onChange={e=>setForm({...form,allergene:e.target.value})} required /></div>
            <div className="grid-2">
              <div className="form-group"><label className="form-label">{t('common.type')}</label><select className="form-select" value={form.type_allergie} onChange={e=>setForm({...form,type_allergie:e.target.value})}><option value="medicament">{t('allergy.type.medicament')}</option><option value="alimentaire">{t('allergy.type.alimentaire')}</option><option value="environnement">{t('allergy.type.environnement')}</option><option value="autre">{t('allergy.type.autre')}</option></select></div>
              <div className="form-group"><label className="form-label">{t('pd.severity')}</label><select className="form-select" value={form.severite} onChange={e=>setForm({...form,severite:e.target.value})}><option value="legere">{t('allergy.severity.legere')}</option><option value="moderee">{t('allergy.severity.moderee')}</option><option value="severe">{t('allergy.severity.severe')}</option><option value="fatale">{t('allergy.severity.fatale')}</option></select></div>
            </div>
            <div className="form-group"><label className="form-label">{t('pd.reaction')}</label><input type="text" className="form-input" value={form.reaction} onChange={e=>setForm({...form,reaction:e.target.value})} /></div>
          </div><div className="modal-footer"><button type="button" className="btn-secondary" onClick={()=>setShowModal(null)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('common.save')}</button></div></form>
        </div></div>
      )}
    </div>
  );
}

function PathologiesTab({ data, patientId, onRefresh, showModal, setShowModal }: any) {
  const [form, setForm] = useState({ patient_id: patientId, nom: '', code_cim: '', statut: 'active', date_debut: '', notes: '' });
  const handleSubmit = async (e: React.FormEvent) => { e.preventDefault(); await createPathologie(form); setShowModal(null); onRefresh(); };
  return (
    <div>
      <div className="d-flex justify-between align-center mb-2"><h3 className="pd-tab-title">{t('pd.tab.pathologies')}</h3><button className="btn-primary btn-sm" onClick={() => setShowModal('pathologie')}><i className="bi bi-plus"></i> {t('pd.condition')}</button></div>
      <table className="data-table"><thead><tr><th>{t('pd.name')}</th><th>{t('pd.icd_code')}</th><th>{t('common.status')}</th><th>{t('pd.start')}</th><th>{t('pd.tab.notes')}</th></tr></thead>
        <tbody>{data.map((p:any) => <tr key={p.id}><td>{p.nom}</td><td>{p.code_cim||'-'}</td><td><span className={`tag ${p.statut==='active'?'tag-red':p.statut==='resolue'?'tag-green':'tag-gray'}`}>{tv('condition.status', p.statut)}</span></td><td>{p.date_debut ? new Date(p.date_debut).toLocaleDateString(intlLocale(), inTz()) : '-'}</td><td>{p.notes||'-'}</td></tr>)}
        {!data.length && <tr><td colSpan={5} className="table-empty">{t('pd.no_condition')}</td></tr>}</tbody>
      </table>
      {showModal === 'pathologie' && (
        <div className="modal-overlay" onClick={()=>setShowModal(null)}><div className="modal-container" onClick={e=>e.stopPropagation()}>
          <div className="modal-header"><h3>{t('pd.new_condition')}</h3><button className="btn-icon" onClick={()=>setShowModal(null)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
          <form onSubmit={handleSubmit}><div className="modal-body">
            <div className="grid-2">
              <div className="form-group"><label className="form-label">{t('pd.name_req')}</label><input type="text" className="form-input" value={form.nom} onChange={e=>setForm({...form,nom:e.target.value})} required /></div>
              <div className="form-group"><label className="form-label">{t('pd.icd10_code')}</label><Cim10Input value={form.code_cim} onChange={(code, suggestion) => setForm({ ...form, code_cim: code, nom: suggestion ? suggestion.libelle : form.nom })} /></div>
            </div>
            <div className="grid-2">
              <div className="form-group"><label className="form-label">{t('common.status')}</label><select className="form-select" value={form.statut} onChange={e=>setForm({...form,statut:e.target.value})}><option value="active">{t('condition.status.active')}</option><option value="inactive">{t('condition.status.inactive')}</option><option value="resolue">{t('condition.status.resolue')}</option></select></div>
              <div className="form-group"><label className="form-label">{t('pd.start_date')}</label><input type="date" className="form-input" value={form.date_debut} onChange={e=>setForm({...form,date_debut:e.target.value})} /></div>
            </div>
            <div className="form-group"><label className="form-label">{t('pd.tab.notes')}</label><textarea className="form-textarea" rows={2} value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})} /></div>
          </div><div className="modal-footer"><button type="button" className="btn-secondary" onClick={()=>setShowModal(null)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('common.save')}</button></div></form>
        </div></div>
      )}
    </div>
  );
}

function PrescriptionsTab({ data, patientId, medecins, onRefresh, showModal, setShowModal }: any) {
  const [form, setForm] = useState({ patient_id: patientId, medecin_id: '', medicament: '', dosage: '', frequence: '', duree: '', voie: '', instructions: '', date_debut: '', date_fin: '' });
  // Allergy-check state: the backend returns 409 with the matching
  // allergies when the medicament hits a documented allergie.active=TRUE.
  // The medecin must explicitly tick a checkbox to override (recorded
  // in audit). A 'fatale' allergy is hard-blocked — the user has to
  // remove the allergy from the patient chart first.
  const [allergyWarning, setAllergyWarning] = useState<{ allergies: Array<{ allergene: string; severite: string | null; reaction: string | null }>; fatal: boolean } | null>(null);
  const [acknowledgedOverride, setAcknowledgedOverride] = useState(false);
  const { showSnackbar } = useSnackbar();
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createPrescription({ ...form, override_allergy: acknowledgedOverride });
      setShowModal(null);
      setAllergyWarning(null);
      setAcknowledgedOverride(false);
      onRefresh();
    } catch (err: any) {
      const r = err.response?.data;
      if (r?.code === 'allergy_warning' || r?.code === 'allergy_fatal') {
        setAllergyWarning({ allergies: r.allergies ?? [], fatal: r.code === 'allergy_fatal' });
        return;
      }
      showSnackbar(r?.error || t('common.error'), 'error');
    }
  };
  return (
    <div>
      <div className="d-flex justify-between align-center mb-2"><h3 className="pd-tab-title">{t('pd.tab.prescriptions')}</h3><button className="btn-primary btn-sm" onClick={() => setShowModal('prescription')}><i className="bi bi-plus"></i> {t('pd.prescription')}</button></div>
      <table className="data-table"><thead><tr><th>{t('pd.drug')}</th><th>{t('pd.dosage')}</th><th>{t('pd.frequency')}</th><th>{t('pd.duration')}</th><th>{t('pd.route')}</th><th>{t('common.doctor')}</th><th>{t('pd.dispensed')}</th><th>{t('common.status')}</th></tr></thead>
        <tbody>{data.map((p:any) => <tr key={p.id}>
          <td className="fw-600">{p.medicament}</td>
          <td>{p.dosage||'-'}</td>
          <td>{p.frequence||'-'}</td>
          <td>{p.duree||'-'}</td>
          <td>{p.voie||'-'}</td>
          <td>{t('common.dr_name', { name: `${p.medecin_prenom} ${p.medecin_nom}` })}</td>
          <td>
            {p.dispensations_count > 0 ? (
              <span className="tag tag-blue" title={t('pd.units_dispensed', { n: p.dispensations_total })}>
                <i className="bi bi-capsule"></i> {p.dispensations_count}× ({p.dispensations_total})
              </span>
            ) : (
              <span className="text-muted text-xs">—</span>
            )}
          </td>
          <td><span className={`tag ${p.statut==='active'?'tag-green':p.statut==='terminee'?'tag-gray':'tag-red'}`}>{tv('prescription.status', p.statut)}</span></td>
        </tr>)}
        {!data.length && <tr><td colSpan={8} className="table-empty">{t('pd.no_prescription')}</td></tr>}</tbody>
      </table>
      {showModal === 'prescription' && (
        <div className="modal-overlay" onClick={()=>setShowModal(null)}><div className="modal-container modal-lg" onClick={e=>e.stopPropagation()}>
          <div className="modal-header"><h3>{t('pd.new_prescription')}</h3><button className="btn-icon" onClick={()=>setShowModal(null)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
          <form onSubmit={handleSubmit}><div className="modal-body">
            {allergyWarning && (
              <div className={`notification notification-${allergyWarning.fatal ? 'error' : 'warning'} mb-2`}>
                <i className="bi bi-exclamation-octagon"></i>
                <div>
                  <strong>{allergyWarning.fatal ? t('pd.allergy_fatal_block') : t('pd.allergy_documented')}</strong>
                  <ul className="pd-list">
                    {allergyWarning.allergies.map((a, i) => (
                      <li key={i}>{a.allergene}{a.severite ? ` (${tv('allergy.severity', a.severite)})` : ''}{a.reaction ? ` — ${a.reaction}` : ''}</li>
                    ))}
                  </ul>
                  {!allergyWarning.fatal && (
                    <label className="d-flex align-center gap-1 mt-2 text-sm">
                      <input type="checkbox" checked={acknowledgedOverride} onChange={e => setAcknowledgedOverride(e.target.checked)} />
                      <span>{t('pd.allergy_override')}</span>
                    </label>
                  )}
                  {allergyWarning.fatal && (
                    <p className="text-muted text-xs mt-1">
                      {t('pd.allergy_fatal_help')}
                    </p>
                  )}
                </div>
              </div>
            )}
            <div className="grid-2">
              <div className="form-group"><label className="form-label">{t('pd.drug_req')}</label><input type="text" className="form-input" value={form.medicament} onChange={e=>{setForm({...form,medicament:e.target.value}); setAllergyWarning(null); setAcknowledgedOverride(false);}} required /></div>
              <div className="form-group"><label className="form-label">{t('common.doctor')}</label><select className="form-select" value={form.medecin_id} onChange={e=>setForm({...form,medecin_id:e.target.value})}><option value="">{t('common.select')}</option>{medecins.map((m:any) => <option key={m.id} value={m.id}>{t('common.dr_name', { name: `${m.prenom} ${m.nom}` })}</option>)}</select></div>
            </div>
            <div className="grid-3">
              <div className="form-group"><label className="form-label">{t('pd.dosage')}</label><input type="text" className="form-input" value={form.dosage} onChange={e=>setForm({...form,dosage:e.target.value})} placeholder={t('pd.dosage_placeholder')} /></div>
              <div className="form-group"><label className="form-label">{t('pd.frequency')}</label><input type="text" className="form-input" value={form.frequence} onChange={e=>setForm({...form,frequence:e.target.value})} placeholder={t('pd.frequency_placeholder')} /></div>
              <div className="form-group"><label className="form-label">{t('pd.duration')}</label><input type="text" className="form-input" value={form.duree} onChange={e=>setForm({...form,duree:e.target.value})} placeholder={t('pd.duration_placeholder')} /></div>
            </div>
            <div className="form-group"><label className="form-label">{t('pd.route_full')}</label><select className="form-select" value={form.voie} onChange={e=>setForm({...form,voie:e.target.value})}><option value="">{t('common.select')}</option><option value="orale">{t('route.orale')}</option><option value="iv">{t('route.iv')}</option><option value="im">{t('route.im')}</option><option value="sc">{t('route.sc')}</option><option value="topique">{t('route.topique')}</option><option value="rectale">{t('route.rectale')}</option></select></div>
            <div className="form-group"><label className="form-label">{t('pd.instructions')}</label><textarea className="form-textarea" rows={2} value={form.instructions} onChange={e=>setForm({...form,instructions:e.target.value})} /></div>
          </div><div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={()=>{setShowModal(null); setAllergyWarning(null); setAcknowledgedOverride(false);}}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={!!(allergyWarning?.fatal) || (!!allergyWarning && !acknowledgedOverride)}>
              {allergyWarning && !allergyWarning.fatal ? t('pd.confirm_prescription') : t('pd.prescribe')}
            </button>
          </div></form>
        </div></div>
      )}
    </div>
  );
}

function VaccinationsTab({ data, patientId, medecins, onRefresh, showModal, setShowModal }: any) {
  const [form, setForm] = useState({ patient_id: patientId, medecin_id: '', vaccin: '', lot: '', dose: '', site_injection: '', date_vaccination: '', date_rappel: '', notes: '' });
  const handleSubmit = async (e: React.FormEvent) => { e.preventDefault(); await createVaccination(form); setShowModal(null); onRefresh(); };
  return (
    <div>
      <div className="d-flex justify-between align-center mb-2"><h3 className="pd-tab-title">{t('pd.tab.vaccinations')}</h3><button className="btn-primary btn-sm" onClick={() => setShowModal('vaccination')}><i className="bi bi-plus"></i> {t('pd.vaccination')}</button></div>
      <table className="data-table"><thead><tr><th>{t('common.date')}</th><th>{t('pd.vaccine')}</th><th>{t('pd.dose')}</th><th>{t('pd.batch')}</th><th>{t('pd.site')}</th><th>{t('pd.booster')}</th></tr></thead>
        <tbody>{data.map((v:any) => <tr key={v.id}><td>{new Date(v.date_vaccination).toLocaleDateString(intlLocale(), inTz())}</td><td className="fw-600">{v.vaccin}</td><td>{v.dose||'-'}</td><td>{v.lot||'-'}</td><td>{v.site_injection||'-'}</td><td>{v.date_rappel ? new Date(v.date_rappel).toLocaleDateString(intlLocale(), inTz()) : '-'}</td></tr>)}
        {!data.length && <tr><td colSpan={6} className="table-empty">{t('pd.no_vaccination')}</td></tr>}</tbody>
      </table>
      {showModal === 'vaccination' && (
        <div className="modal-overlay" onClick={()=>setShowModal(null)}><div className="modal-container" onClick={e=>e.stopPropagation()}>
          <div className="modal-header"><h3>{t('pd.new_vaccination')}</h3><button className="btn-icon" onClick={()=>setShowModal(null)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
          <form onSubmit={handleSubmit}><div className="modal-body">
            <div className="form-group"><label className="form-label">{t('pd.vaccine_req')}</label><input type="text" className="form-input" value={form.vaccin} onChange={e=>setForm({...form,vaccin:e.target.value})} required /></div>
            <div className="grid-3">
              <div className="form-group"><label className="form-label">{t('pd.dose')}</label><input type="text" className="form-input" value={form.dose} onChange={e=>setForm({...form,dose:e.target.value})} placeholder={t('pd.dose_placeholder')} /></div>
              <div className="form-group"><label className="form-label">{t('pd.batch')}</label><input type="text" className="form-input" value={form.lot} onChange={e=>setForm({...form,lot:e.target.value})} /></div>
              <div className="form-group"><label className="form-label">{t('pd.injection_site')}</label><input type="text" className="form-input" value={form.site_injection} onChange={e=>setForm({...form,site_injection:e.target.value})} placeholder={t('pd.site_placeholder')} /></div>
            </div>
            <div className="grid-2">
              <div className="form-group"><label className="form-label">{t('common.date')}</label><input type="date" className="form-input" value={form.date_vaccination} onChange={e=>setForm({...form,date_vaccination:e.target.value})} /></div>
              <div className="form-group"><label className="form-label">{t('pd.booster_date')}</label><input type="date" className="form-input" value={form.date_rappel} onChange={e=>setForm({...form,date_rappel:e.target.value})} /></div>
            </div>
          </div><div className="modal-footer"><button type="button" className="btn-secondary" onClick={()=>setShowModal(null)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('common.save')}</button></div></form>
        </div></div>
      )}
    </div>
  );
}

function NotesTab({ data, patientId, onRefresh, showModal, setShowModal }: any) {
  const [form, setForm] = useState({ patient_id: patientId, titre: '', contenu: '', type_note: 'general' });
  const handleSubmit = async (e: React.FormEvent) => { e.preventDefault(); await createNote(form); setShowModal(null); onRefresh(); };
  const typeColors: Record<string,string> = { general:'tag-gray', clinique:'tag-blue', infirmier:'tag-green', administratif:'tag-purple' };
  return (
    <div>
      <div className="d-flex justify-between align-center mb-2"><h3 className="pd-tab-title">{t('pd.notes_title')}</h3><button className="btn-primary btn-sm" onClick={() => setShowModal('note')}><i className="bi bi-plus"></i> {t('pd.note')}</button></div>
      {data.map((n:any) => (
        <div key={n.id} className="tile mb-1">
          <div className="d-flex justify-between align-center mb-1">
            <div className="d-flex align-center gap-1"><span className={`tag ${typeColors[n.type_note]||'tag-gray'}`}>{tv('note.type', n.type_note)}</span><strong>{n.titre || t('pd.untitled')}</strong></div>
            <span className="text-muted text-xs">{new Date(n.created_at).toLocaleString(intlLocale(), inTz())} — {n.auteur_prenom} {n.auteur_nom}</span>
          </div>
          <p className="text-md"><MentionContent content={n.contenu} mentions={n.mentions} /></p>
        </div>
      ))}
      {!data.length && <div className="table-empty"><i className="bi bi-journal-text"></i>{t('pd.no_note')}</div>}
      {showModal === 'note' && (
        <div className="modal-overlay" onClick={()=>setShowModal(null)}><div className="modal-container" onClick={e=>e.stopPropagation()}>
          <div className="modal-header"><h3>{t('pd.new_note')}</h3><button className="btn-icon" onClick={()=>setShowModal(null)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
          <form onSubmit={handleSubmit}><div className="modal-body">
            <div className="grid-2">
              <div className="form-group"><label className="form-label">{t('pd.title')}</label><input type="text" className="form-input" value={form.titre} onChange={e=>setForm({...form,titre:e.target.value})} /></div>
              <div className="form-group"><label className="form-label">{t('common.type')}</label><select className="form-select" value={form.type_note} onChange={e=>setForm({...form,type_note:e.target.value})}><option value="general">{t('note.type.general')}</option><option value="clinique">{t('note.type.clinique')}</option><option value="infirmier">{t('note.type.infirmier')}</option><option value="administratif">{t('note.type.administratif')}</option></select></div>
            </div>
            <div className="form-group">
              <label className="form-label">{t('pd.content_req')} <span className="text-muted label-hint">{t('pd.mention_hint')}</span></label>
              <MentionTextarea rows={4} value={form.contenu} onChange={v => setForm({ ...form, contenu: v })} required />
            </div>
          </div><div className="modal-footer"><button type="button" className="btn-secondary" onClick={()=>setShowModal(null)}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('common.save')}</button></div></form>
        </div></div>
      )}
    </div>
  );
}

function AlertesTab({ data, patientId, onRefresh, showModal, setShowModal }: any) {
  const sevColors: Record<string,string> = { info:'tag-blue', warning:'tag-yellow', danger:'tag-orange', critical:'tag-red' };
  return (
    <div>
      <div className="d-flex justify-between align-center mb-2"><h3 className="pd-tab-title">{t('pd.tab.alertes')}</h3><button className="btn-primary btn-sm" onClick={() => setShowModal('alerte')}><i className="bi bi-plus"></i> {t('pd.alert')}</button></div>
      <table className="data-table"><thead><tr><th>{t('common.type')}</th><th>{t('pd.message')}</th><th>{t('pd.severity')}</th><th>{t('common.status')}</th><th></th></tr></thead>
        <tbody>{data.map((a:any) => <tr key={a.id}><td><span className="tag tag-gray">{tv('alert.type', a.type_alerte)}</span></td><td>{a.message}</td><td><span className={`tag ${sevColors[a.severite]||'tag-gray'}`}>{tv('alert.severity', a.severite)}</span></td><td>{a.active ? <span className="tag tag-green">{t('common.active_f')}</span> : <span className="tag tag-gray">{t('common.inactive_f')}</span>}</td><td><button className="btn-ghost btn-sm" onClick={async () => { await toggleAlerte(a.id); onRefresh(); }}>{a.active ? t('pd.deactivate') : t('pd.activate')}</button></td></tr>)}
        {!data.length && <tr><td colSpan={5} className="table-empty">{t('pd.no_alert')}</td></tr>}</tbody>
      </table>
    </div>
  );
}

function AlerteModal({ patientId, onClose, onRefresh }: { patientId: number; onClose: () => void; onRefresh: () => void }) {
  const [form, setForm] = useState({ patient_id: patientId, type_alerte: 'autre', message: '', severite: 'info' });
  const handleSubmit = async (e: React.FormEvent) => { e.preventDefault(); await createAlerte(form); onClose(); onRefresh(); };
  return (
    <div className="modal-overlay" onClick={onClose}><div className="modal-container" onClick={e=>e.stopPropagation()}>
      <div className="modal-header"><h3>{t('pd.new_alert')}</h3><button className="btn-icon" onClick={onClose} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
      <form onSubmit={handleSubmit}><div className="modal-body">
        <div className="grid-2">
          <div className="form-group"><label className="form-label">{t('common.type')}</label><select className="form-select" value={form.type_alerte} onChange={e=>setForm({...form,type_alerte:e.target.value})}><option value="allergie">{t('alert.type.allergie')}</option><option value="pathologie">{t('alert.type.pathologie')}</option><option value="medicament">{t('alert.type.medicament')}</option><option value="administratif">{t('alert.type.administratif')}</option><option value="urgent">{t('alert.type.urgent')}</option><option value="autre">{t('alert.type.autre')}</option></select></div>
          <div className="form-group"><label className="form-label">{t('pd.severity')}</label><select className="form-select" value={form.severite} onChange={e=>setForm({...form,severite:e.target.value})}><option value="info">{t('alert.severity.info')}</option><option value="warning">{t('alert.severity.warning')}</option><option value="danger">{t('alert.severity.danger')}</option><option value="critical">{t('alert.severity.critical')}</option></select></div>
        </div>
        <div className="form-group"><label className="form-label">{t('pd.message_req')}</label><textarea className="form-textarea" rows={3} value={form.message} onChange={e=>setForm({...form,message:e.target.value})} required /></div>
      </div><div className="modal-footer"><button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button><button type="submit" className="btn-primary">{t('pd.create_alert')}</button></div></form>
    </div></div>
  );
}

function TimelineTab({ hist, fmt }: any) {
  // Flatten every clinical category the historique endpoint returns into a
  // unified event stream sorted desc. Each line has a distinctive icon/color
  // so the reader can scan the chronology and spot the type of activity at a
  // glance. Notes / allergies / pathologies use the createdAt as the
  // canonical timestamp since they don't have a domain-specific date.
  const medecinLabel = (prenom?: string | null, nom?: string | null) =>
    (prenom || nom) ? ` — ${t('common.dr_name', { name: `${prenom ?? ''} ${nom ?? ''}`.trim() })}` : '';
  const auteurLabel = (prenom?: string | null, nom?: string | null) =>
    (prenom || nom) ? ` — ${prenom ?? ''} ${nom ?? ''}`.trim() : '';

  const timeline: Array<{ date: string; title: string; detail: string; icon: string; color: string }> = [
    ...(hist?.consultations?.map((c: any) => ({ date: c.date_consultation, title: `${t('parcours.step.consultation')}${c.service_nom ? ' — ' + c.service_nom : ''}${medecinLabel(c.medecin_prenom, c.medecin_nom)}`, detail: c.diagnostic || c.motif || '', icon: 'bi-clipboard-pulse', color: '#0f62fe' })) || []),
    ...(hist?.examens?.map((e: any) => ({ date: e.date_examen, title: `${t('pd.test')} — ${e.type_examen}`, detail: e.resultat || t('queue.status.en_attente'), icon: 'bi-eyedropper', color: '#8a3ffc' })) || []),
    ...(hist?.recettes?.map((r: any) => ({ date: r.date_recette, title: `${t('pd.payment')} — ${r.type_acte}`, detail: `${fmt(r.montant)}${r.mode_paiement ? ' • ' + r.mode_paiement : ''}`, icon: 'bi-cash', color: '#198038' })) || []),
    ...(hist?.notes?.map((n: any) => ({ date: n.created_at, title: `${t('pd.note')} ${tv('note.type', n.type_note)}${n.titre ? ' — ' + n.titre : ''}${auteurLabel(n.auteur_prenom, n.auteur_nom)}`, detail: n.contenu, icon: 'bi-journal-text', color: '#525252' })) || []),
    ...(hist?.allergies?.map((a: any) => ({ date: a.created_at, title: `${t('pd.allergy')} — ${a.allergene}`, detail: `${a.severite ? tv('allergy.severity', a.severite) : t('common.not_specified')}${a.reaction ? ' • ' + a.reaction : ''}`, icon: 'bi-exclamation-triangle', color: '#f1c21b' })) || []),
    ...(hist?.pathologies?.map((p: any) => ({ date: p.created_at, title: `${t('pd.condition')} — ${p.nom}`, detail: `${tv('condition.status', p.statut)}${p.code_cim ? ` • ${t('pd.icd_code')} ${p.code_cim}` : ''}`, icon: 'bi-heart-pulse', color: '#da1e28' })) || []),
    ...(hist?.prescriptions?.map((p: any) => ({ date: p.created_at, title: `${t('pd.prescription')} — ${p.medicament}${medecinLabel(p.medecin_prenom, p.medecin_nom)}`, detail: [p.dosage, p.frequence, p.duree].filter(Boolean).join(' • '), icon: 'bi-capsule', color: '#1192e8' })) || []),
    ...(hist?.ordonnances?.map((o: any) => ({ date: o.created_at, title: `${t('pd.ordonnance')}${medecinLabel(o.medecin_prenom, o.medecin_nom)}`, detail: o.notes || o.statut, icon: 'bi-receipt', color: '#0043ce' })) || []),
    ...(hist?.vaccinations?.map((v: any) => ({ date: v.date_vaccination, title: `${t('pd.vaccination')} — ${v.vaccin}`, detail: `${v.dose || ''}${v.date_rappel ? ` • ${t('pd.booster')} ` + new Date(v.date_rappel).toLocaleDateString(intlLocale(), inTz()) : ''}`, icon: 'bi-shield-plus', color: '#198038' })) || []),
    ...(hist?.alertes?.map((a: any) => ({ date: a.created_at, title: `${t('pd.alert')} ${tv('alert.severity', a.severite)} — ${a.type_alerte ? tv('alert.type', a.type_alerte) : t('note.type.general')}${auteurLabel(a.created_prenom, a.created_nom)}`, detail: a.message, icon: 'bi-bell-fill', color: '#fa4d56' })) || []),
    ...(hist?.rendez_vous?.map((r: any) => ({ date: r.date_rdv, title: `${t('pd.appointment')}${r.service_nom ? ' — ' + r.service_nom : ''}${medecinLabel(r.medecin_prenom, r.medecin_nom)}`, detail: `${tv('appointment.status', r.statut)}${r.motif ? ' • ' + r.motif : ''}`, icon: 'bi-calendar-event', color: '#0f62fe' })) || []),
    ...(hist?.vitaux?.map((v: any) => ({ date: v.date_mesure, title: t('pd.tab.vitaux'), detail: [v.temperature && `T° ${v.temperature}`, (v.tension_systolique && v.tension_diastolique) && `TA ${v.tension_systolique}/${v.tension_diastolique}`, v.pouls && `${t('vitals.pulse')} ${v.pouls}`, v.poids && `${v.poids}kg`, v.glycemie && `${t('vitals.glucose')} ${v.glycemie}`].filter(Boolean).join(' • '), icon: 'bi-activity', color: '#8a3ffc' })) || []),
    ...(hist?.hospitalisations?.flatMap((h: any) => {
      const out: Array<any> = [{ date: h.date_admission, title: `${t('pd.admission')}${h.service_nom ? ' — ' + h.service_nom : ''}${medecinLabel(h.medecin_prenom, h.medecin_nom)}`, detail: h.motif || '', icon: 'bi-hospital', color: '#0f62fe' }];
      if (h.date_sortie) out.push({ date: h.date_sortie, title: t('pd.discharge'), detail: '', icon: 'bi-box-arrow-right', color: '#198038' });
      return out;
    }) || []),
    ...(hist?.visites?.map((v: any) => ({ date: v.date_debut, title: `${t('pd.visit')} ${v.type_visite}${v.service_nom ? ' — ' + v.service_nom : ''}`, detail: v.statut, icon: 'bi-door-open', color: '#525252' })) || []),
    ...(hist?.documents?.map((d: any) => ({ date: d.created_at, title: `${t('pd.document')} — ${d.type_document || t('pd.file')}`, detail: d.description || '', icon: 'bi-file-earmark', color: '#525252' })) || []),
  ]
    .filter(e => e.date) // skip rows with no usable timestamp
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <div className="timeline">
      {timeline.map((item, i) => (
        <div className="timeline-item" key={i}>
          <div className="timeline-date">{new Date(item.date).toLocaleString(intlLocale(), inTz({ dateStyle: 'short', timeStyle: 'short' }))}</div>
          <div className="timeline-content">
            <div className="d-flex align-center gap-1"><i className={`bi ${item.icon}`} style={{ color: item.color }}></i><strong>{item.title}</strong></div>
            {item.detail && <p className="text-muted text-sm mt-1">{item.detail}</p>}
          </div>
        </div>
      ))}
      {!timeline.length && <div className="table-empty">{t('pd.no_activity')}</div>}
    </div>
  );
}

function FormulairesTab({ patientId }: { patientId: number }) {
  const [forms, setForms] = useState<FormulaireDef[]>([]);
  const [reponses, setReponses] = useState<FormulaireReponse[]>([]);
  const [selectedFormId, setSelectedFormId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewing, setViewing] = useState<FormulaireReponse | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [f, r] = await Promise.all([
        listFormulaires({ actif: true }),
        getFormulaireReponsesPatient(patientId),
      ]);
      setForms(f.data);
      setReponses(r.data);
    } catch { /* ignored — empty state */ }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [patientId]);

  const selectedForm = forms.find(f => f.id === selectedFormId);

  const handleSubmit = async (donnees: Record<string, unknown>) => {
    if (!selectedFormId) return;
    await postFormulaireReponse({ formulaire_id: selectedFormId, patient_id: patientId, donnees });
    setSelectedFormId(null);
    load();
  };

  if (loading) return <div className="text-muted text-sm">{t('common.loading')}</div>;

  return (
    <div>
      <div className="d-flex justify-between align-center mb-2">
        <h3 className="pd-tab-title">{t('pd.tab.formulaires')}</h3>
        <select className="form-select" style={{ maxWidth: '280px' }} value={selectedFormId ?? ''} onChange={e => setSelectedFormId(e.target.value ? Number(e.target.value) : null)}>
          <option value="">— {t('pd.fill_form')} —</option>
          {forms.map(f => <option key={f.id} value={f.id}>{f.nom}</option>)}
        </select>
      </div>

      {selectedForm && selectedForm.schema && (
        <div className="tile mb-2 tile-roomy">
          <h4 className="pd-form-title mb-1">{selectedForm.nom}</h4>
          {selectedForm.description && <p className="text-muted mb-2 text-sm">{selectedForm.description}</p>}
          <FormRenderer schema={selectedForm.schema} onSubmit={handleSubmit} onCancel={() => setSelectedFormId(null)} submitLabel={t('pd.save_response')} />
        </div>
      )}

      <h4 className="pd-form-title mb-2">{t('pd.previous_responses')}</h4>
      {reponses.length === 0 ? (
        <div className="table-empty">{t('pd.no_response')}</div>
      ) : (
        <table className="data-table">
          <thead><tr><th>{t('common.date')}</th><th>{t('pd.form')}</th><th>{t('pd.filled_by')}</th><th></th></tr></thead>
          <tbody>
            {reponses.map(r => (
              <tr key={r.id}>
                <td>{new Date(r.createdAt).toLocaleString(intlLocale(), inTz())}</td>
                <td>{r.formulaire_nom ?? '—'}</td>
                <td>{r.rempli_par_prenom ?? ''} {r.rempli_par_nom ?? ''}</td>
                <td><button className="btn-ghost btn-sm" onClick={() => setViewing(r)}><i className="bi bi-eye"></i> {t('common.view')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {viewing && (
        <div className="modal-overlay" onClick={() => setViewing(null)}>
          <div className="modal-container" onClick={e => e.stopPropagation()} style={{ maxWidth: '600px' }}>
            <div className="modal-header"><h3>{viewing.formulaire_nom ?? t('pd.response')}</h3><button className="btn-icon" onClick={() => setViewing(null)} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button></div>
            <div className="modal-body">
              <p className="text-muted text-xs mb-3">
                {new Date(viewing.createdAt).toLocaleString(intlLocale(), inTz())} — {viewing.rempli_par_prenom ?? ''} {viewing.rempli_par_nom ?? ''}
              </p>
              <dl className="pd-dl">
                {(viewing.schema?.fields ?? []).map(f => (
                  <>
                    <dt key={`l-${f.id}`} style={{ color: 'var(--cds-text-secondary)' }}>{f.label}</dt>
                    <dd key={`v-${f.id}`}>{formatValue(viewing.donnees?.[f.id])}</dd>
                  </>
                ))}
              </dl>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function formatValue(v: unknown): string {
  if (v === undefined || v === null || v === '') return '—';
  if (typeof v === 'boolean') return v ? t('common.yes') : t('common.no');
  return String(v);
}