import { useState, useEffect, useContext, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthContext } from '../App';
import {
  getParcours, getParcoursStats, updateParcoursStatut, deleteParcours,
  type ParcoursRow,
} from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import AddPatientToParcoursModal from '../components/AddPatientToParcoursModal';
import { StatusBadge } from '../components/StatusBadge';
import { t } from '../i18n';

// Care-journey steps. Order drives the Kanban columns left → right.
const STATUTS = ['triage', 'consultation', 'examens', 'traitement', 'sortie'] as const;
type Statut = typeof STATUTS[number];

// labelKey: translation key, resolved at render so a language switch applies.
const statutLabels: Record<Statut, { labelKey: string; tag: string; icon: string }> = {
  triage:       { labelKey: 'parcours.step.triage',       tag: 'tag-orange', icon: 'bi-clipboard-pulse' },
  consultation: { labelKey: 'parcours.step.consultation', tag: 'tag-blue',   icon: 'bi-person-vcard' },
  examens:      { labelKey: 'parcours.step.examens',      tag: 'tag-purple', icon: 'bi-eyedropper' },
  traitement:   { labelKey: 'parcours.step.traitement',   tag: 'tag-yellow', icon: 'bi-capsule' },
  sortie:       { labelKey: 'parcours.step.sortie',       tag: 'tag-green',  icon: 'bi-box-arrow-right' },
};

// Forward / backward step for the action buttons. The backend state machine
// allows a few extra jumps (examens ↔ consultation), but the buttons drive the
// happy path; admins get the back arrow for corrections.
const nextStatut: Record<Statut, Statut | null> = {
  triage: 'consultation',
  consultation: 'examens',
  examens: 'traitement',
  traitement: 'sortie',
  sortie: null,
};
const nextActionKey: Record<Statut, string> = {
  triage: 'parcours.to.consultation',
  consultation: 'parcours.to.examens',
  examens: 'parcours.to.traitement',
  traitement: 'parcours.step.sortie',
  sortie: '',
};
const prevStatut: Record<Statut, Statut | null> = {
  triage: null,
  consultation: 'triage',
  examens: 'consultation',
  traitement: 'examens',
  sortie: 'traitement',
};

const prioStyle: Record<string, React.CSSProperties | undefined> = {
  urgent: { borderLeft: '4px solid var(--cds-support-error)' },
  prioritaire: { borderLeft: '4px solid var(--cds-support-warning)' },
  normal: undefined,
};

function ageFromDob(dob: string | null): string {
  if (!dob) return '';
  const d = new Date(dob);
  if (isNaN(d.getTime())) return '';
  const years = Math.floor((Date.now() - d.getTime()) / (365.25 * 24 * 3600 * 1000));
  return years >= 0 && years < 130 ? t('patient.years_old', { age: years }) : '';
}

export default function Parcours() {
  const [rows, setRows] = useState<ParcoursRow[]>([]);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const { user } = useContext(AuthContext);
  const isAdmin = user?.role === 'admin';

  const load = useCallback(async () => {
    try {
      // Pull the full board incl. 'sortie' so the last column isn't empty;
      // limit is generous since this is the daily working set.
      const [list, st] = await Promise.all([
        getParcours({ limit: 200 }),
        getParcoursStats(),
      ]);
      // The list endpoint excludes 'sortie' by default — fetch it separately so
      // the Sortie column shows recently discharged patients.
      const sorties = await getParcours({ statut: 'sortie', limit: 50 });
      setRows([...list.data.data, ...sorties.data.data]);
      setStats(st.data);
    } catch (err) {
      console.error(err);
      showSnackbar(t('parcours.load_error'), 'error');
    } finally {
      setLoading(false);
    }
  }, [showSnackbar]);

  useEffect(() => { load(); }, [load]);

  const move = async (p: ParcoursRow, to: Statut) => {
    try {
      await updateParcoursStatut(p.id, to);
      showSnackbar(`${p.patient_prenom} ${p.patient_nom} → ${t(statutLabels[to].labelKey)}`, 'success');
      load();
    } catch (err: any) {
      showSnackbar(err.response?.data?.error || t('parcours.move_refused'), 'error');
    }
  };

  const remove = async (p: ParcoursRow) => {
    const ok = await confirm({ title: t('parcours.remove_title'), message: t('parcours.remove_message', { name: `${p.patient_prenom} ${p.patient_nom}` }), confirmLabel: t('parcours.remove'), variant: 'danger' });
    if (!ok) return;
    try {
      await deleteParcours(p.id);
      load();
    } catch { showSnackbar(t('parcours.remove_failed'), 'error'); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const cardsFor = (s: Statut) => rows.filter(r => r.statut === s);
  const activeCount = rows.filter(r => r.statut !== 'sortie').length;
  // Patients with an in-progress parcours — blocked from re-adding (no dup cards).
  const activePatientIds = new Set(rows.filter(r => r.statut !== 'sortie').map(r => r.patient_id));

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('module.parcours')}</span></nav>
      <div className="page-header">
        <h1 className="page-title">{t('module.parcours')}</h1>
        <div className="d-flex gap-1">
          <button className="btn-secondary" onClick={() => setShowAdd(true)}>
            <i className="bi bi-arrow-repeat"></i> {t('parcours.existing_patient')}
          </button>
          <button className="btn-primary" onClick={() => navigate('/app/patients/nouveau')}>
            <i className="bi bi-person-plus"></i> {t('patient.new')}
          </button>
        </div>
      </div>

      <div className="grid-3 mb-3">
        <div className="tile stat-tile"><div className="stat-value">{activeCount}</div><div className="stat-label">{t('parcours.active_patients')}</div></div>
        <div className="tile stat-tile"><div className="stat-value stat-value-waiting">{stats.triage ?? 0}</div><div className="stat-label">{t('parcours.in_triage')}</div></div>
        <div className="tile stat-tile"><div className="stat-value stat-value-done">{stats.sortie ?? 0}</div><div className="stat-label">{t('parcours.discharged')}</div></div>
      </div>

      <div className="kanban">
        {STATUTS.map(s => {
          const items = cardsFor(s);
          return (
            <div className="kanban-column" key={s}>
              <div className="kanban-column-header">
                <span><i className={`bi ${statutLabels[s].icon}`}></i> {t(statutLabels[s].labelKey)}</span>
                <span className="count">{items.length}</span>
              </div>
              {items.map(p => {
                const prio = (p.priorite || 'normal') as keyof typeof prioStyle;
                const age = ageFromDob(p.patient_date_naissance);
                const next = nextStatut[s];
                const prev = prevStatut[s];
                return (
                  <div className="kanban-card" key={p.id} style={prioStyle[prio]}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <h4 style={{ cursor: 'pointer' }} onClick={() => navigate(`/app/patients/${p.patient_id}`)}>
                        {p.patient_prenom} {p.patient_nom}
                      </h4>
                      {prio === 'urgent' && <StatusBadge tone="urgent"><i className="bi bi-exclamation-octagon-fill"></i> {t('priority.urgent').toUpperCase()}</StatusBadge>}
                      {prio === 'prioritaire' && <StatusBadge tone="waiting">{t('priority.prioritaire')}</StatusBadge>}
                    </div>
                    <p className="kanban-meta">
                      {p.patient_reference || `#${p.patient_id}`}{age ? ` · ${age}` : ''}{p.patient_sexe ? ` · ${p.patient_sexe}` : ''}
                    </p>
                    {p.motif && <p className="text-xs">{p.motif}</p>}
                    {p.medecin_nom && (
                      <p className="kanban-meta">
                        <i className="bi bi-person-badge"></i> {t('common.dr_name', { name: `${p.medecin_prenom} ${p.medecin_nom}` })}
                      </p>
                    )}
                    {p.service_nom && (
                      <p className="kanban-meta">
                        <i className="bi bi-diagram-3"></i> {p.service_nom}
                      </p>
                    )}
                    <div className="d-flex gap-1 mt-1" style={{ flexWrap: 'wrap' }}>
                      {next && (
                        <button className="btn-primary btn-sm" onClick={() => move(p, next)}>
                          {t(nextActionKey[s])} →
                        </button>
                      )}
                      {isAdmin && prev && (
                        <button className="btn-ghost btn-sm" style={{ color: 'var(--cds-text-secondary)' }} title={t('parcours.prev_step')} onClick={() => move(p, prev)}>
                          ← {t(statutLabels[prev].labelKey)}
                        </button>
                      )}
                      {isAdmin && (
                        <button className="btn-icon" title={t('parcours.remove')} aria-label={t('parcours.remove')} onClick={() => remove(p)}>
                          <i className="bi bi-trash"></i>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {items.length === 0 && (
                <div className="text-muted kanban-empty">—</div>
              )}
            </div>
          );
        })}
      </div>

      {showAdd && (
        <AddPatientToParcoursModal
          activePatientIds={activePatientIds}
          onClose={() => setShowAdd(false)}
          onAdded={load}
        />
      )}
    </div>
  );
}
