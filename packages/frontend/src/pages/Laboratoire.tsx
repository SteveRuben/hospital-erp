import { useState, useEffect, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthContext } from '../App';
import { getExamens, updateExamen, deleteExamen } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { useBranding } from '../components/BrandingProvider';
import { formatMoney } from '../components/format';
import ExamenFichiers from '../components/ExamenFichiers';
import { StatusBadge, type StatusTone } from '../components/StatusBadge';
import { labStats } from '../lib/labStats';
import type { Examen } from '../types';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

// Statuts à partir desquels les pièces jointes existent (et sont
// uploadables). Avant 'analyse' il n'y a logiquement rien à joindre.
const FICHIERS_STATUTS = new Set(['analyse', 'resultat', 'valide', 'transmis']);

type Priorite = 'urgent' | 'prioritaire' | 'normal';
type ExamenAug = Examen & {
  statut?: string;
  priorite?: Priorite;
  paye?: boolean;
  date_paiement?: string | null;
  mode_paiement?: string | null;
  demandeur_id?: number | null;
  demandeur_nom?: string | null;
  demandeur_prenom?: string | null;
};

// Same status vocabulary as the other pages: waiting on someone else
// (cash desk, validating doctor) is amber, lab work in progress is blue.
const STATUS_TONE: Record<string, StatusTone> = {
  demande: 'neutral',
  a_payer: 'waiting',
  prelevement: 'progress',
  analyse: 'progress',
  resultat: 'waiting',
  valide: 'done',
  transmis: 'done',
};
const statusLabel = (s: string) => t(`lab.status.${s}`);

// Workflow: a paid-at-creation examen goes 'demande' → 'prelevement' directly.
// An unpaid one starts at 'a_payer'; marquer-paye advances it to 'prelevement'.
const STATUTS = ['demande', 'a_payer', 'prelevement', 'analyse', 'resultat', 'valide', 'transmis'];
const nextStatut: Record<string, string> = {
  demande: 'prelevement',
  prelevement: 'analyse',
  analyse: 'resultat',
  resultat: 'valide',
  valide: 'transmis',
};
// Retour en arrière le long des étapes cliniques — réservé à l'admin (flux
// bidirectionnel). On ne recule pas dans les états de paiement (a_payer/demande),
// gérés à la caisse.
const prevStatut: Record<string, string> = {
  analyse: 'prelevement',
  resultat: 'analyse',
  valide: 'resultat',
  transmis: 'valide',
};

const doctorName = (ex: ExamenAug) =>
  (ex.demandeur_prenom || ex.demandeur_nom)
    ? t('common.dr_name', { name: `${ex.demandeur_prenom ?? ''} ${ex.demandeur_nom ?? ''}`.trim() })
    : '';

function PriorityBadge({ priorite }: { priorite?: Priorite }) {
  if (priorite === 'urgent') return <StatusBadge tone="urgent"><i className="bi bi-exclamation-octagon-fill"></i> {t('priority.urgent')}</StatusBadge>;
  if (priorite === 'prioritaire') return <StatusBadge tone="waiting">{t('priority.prioritaire')}</StatusBadge>;
  return null;
}

export default function Laboratoire() {
  const [examens, setExamens] = useState<ExamenAug[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'table' | 'kanban'>('kanban');
  const [resultModal, setResultModal] = useState<ExamenAug | null>(null);
  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const { branding } = useBranding();
  const { user } = useContext(AuthContext);
  const money = (n: number) => formatMoney(n, branding.devise);
  // admin + laborantin pilotent tout le workflow ; le médecin a un accès en
  // lecture et ne peut que valider un résultat (résultat → validé).
  const canLabWorkflow = user?.role === 'admin' || user?.role === 'laborantin';
  const isMedecin = user?.role === 'medecin';

  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    try {
      const e = await getExamens();
      setExamens(e.data as ExamenAug[]);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const changeStatut = async (examen: ExamenAug, newStatut: string) => {
    try {
      await updateExamen(examen.id, { statut: newStatut });
      loadData();
    } catch { showSnackbar(t('lab.status_error'), 'error'); }
  };

  const removeExamen = async (examen: ExamenAug) => {
    const ok = await confirm({ message: t('lab.delete_confirm'), variant: 'danger' });
    if (!ok) return;
    await deleteExamen(examen.id);
    loadData();
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const stats = labStats(examens);
  const cardForStatut = (s: string) => examens.filter(e => (e.statut ?? 'demande') === s);
  const dateOf = (ex: ExamenAug) => {
    const dt = ex.date_examen ? new Date(ex.date_examen) : null;
    return dt && !isNaN(dt.getTime()) ? dt : null;
  };

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('module.laboratoire')}</span></nav>
      <div className="page-header">
        <h1 className="page-title">{t('module.laboratoire')}</h1>
        <div className="d-flex gap-1 flex-wrap">
          <button className={view === 'kanban' ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'} aria-pressed={view === 'kanban'} onClick={() => setView('kanban')}><i className="bi bi-kanban"></i> {t('lab.view.board')}</button>
          <button className={view === 'table' ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'} aria-pressed={view === 'table'} onClick={() => setView('table')}><i className="bi bi-table"></i> {t('lab.view.table')}</button>
          <button className="btn-primary" onClick={() => navigate('/app/laboratoire/nouveau')}><i className="bi bi-plus"></i> {t('lab.new')}</button>
        </div>
      </div>

      <div className="grid-4 mb-3">
        <div className="tile stat-tile"><div className="stat-value">{stats.total}</div><div className="stat-label">{t('lab.stat.total')}</div></div>
        <div className="tile stat-tile"><div className="stat-value text-danger">{stats.urgentOpen}</div><div className="stat-label">{t('lab.stat.urgent_open')}</div></div>
        <div className="tile stat-tile"><div className="stat-value">{stats.awaitingResult}</div><div className="stat-label">{t('lab.stat.awaiting_result')}</div></div>
        <div className="tile stat-tile"><div className="stat-value text-success">{money(stats.collected)}</div><div className="stat-label">{t('lab.stat.collected')}</div></div>
      </div>

      {view === 'kanban' ? (
        <div className="kanban">
          {STATUTS.map(s => {
            const items = cardForStatut(s);
            return (
              <div className={`kanban-column${items.length === 0 ? ' kanban-column-empty' : ''}`} key={s}>
                <div className="kanban-column-header"><span>{statusLabel(s)}</span><span className="count">{items.length}</span></div>
                {items.length === 0 && <div className="kanban-empty text-muted">{t('lab.column_empty')}</div>}
                {items.map(ex => {
                  const dt = dateOf(ex);
                  const prio = ex.priorite;
                  // Ancienneté pour les examens en attente de résultat. Au-delà
                  // de 2 j, on le signale en ambre.
                  const ageDays = dt ? Math.floor((Date.now() - dt.getTime()) / 86400000) : 0;
                  const awaitingResult = s === 'prelevement' || s === 'analyse';
                  const awaitingLabel = ageDays >= 1 ? t('lab.awaiting_days', { days: ageDays }) : t('lab.awaiting');
                  const doctor = doctorName(ex);
                  return (
                    <div className={`kanban-card${prio === 'urgent' || prio === 'prioritaire' ? ` kanban-card-${prio}` : ''}`} key={ex.id}>
                      <h4>{ex.patient_prenom} {ex.patient_nom}</h4>
                      {(prio === 'urgent' || prio === 'prioritaire' || awaitingResult) && (
                        <div className="cell-badges">
                          <PriorityBadge priorite={prio} />
                          {awaitingResult && (
                            <StatusBadge tone={ageDays >= 2 ? 'waiting' : 'progress'}>
                              <i className="bi bi-hourglass-split"></i> {awaitingLabel}
                            </StatusBadge>
                          )}
                        </div>
                      )}
                      <p>{ex.type_examen}</p>
                      {doctor && <p className="kanban-meta" title={t('lab.prescriber')}><i className="bi bi-person"></i> {doctor}</p>}
                      <p className="kanban-meta">{dt ? dt.toLocaleDateString(intlLocale(), inTz()) : '—'}</p>
                      {ex.montant != null && Number(ex.montant) > 0 && (
                        <p className="kanban-amount">
                          {money(Number(ex.montant))}
                          {ex.paye && <span className="kanban-paid"><i className="bi bi-check"></i> {t('lab.paid')}</span>}
                        </p>
                      )}
                      {/* Result preview from 'resultat' onwards, so it stays
                          visible all the way through 'transmis'. */}
                      {ex.resultat && ['resultat', 'valide', 'transmis'].includes(s) && (
                        <p className="kanban-result">{ex.resultat.length > 80 ? ex.resultat.substring(0, 80) + '…' : ex.resultat}</p>
                      )}
                      {s === 'a_payer' && (
                        // Payment is collected at the cash desk, not at the
                        // lab: tell the lab why the card has not moved yet.
                        <p className="kanban-note"><i className="bi bi-cash-stack"></i> {t('lab.awaiting_payment')}</p>
                      )}
                      {FICHIERS_STATUTS.has(s) && (
                        <ExamenFichiers examenId={ex.id} canUpload={true} variant="compact" />
                      )}
                      <div className="kanban-actions">
                        {s === 'analyse' && canLabWorkflow && (
                          <button className="btn-primary btn-sm" onClick={() => setResultModal(ex)}>
                            {t('lab.action.analyse')} →
                          </button>
                        )}
                        {s === 'resultat' && canLabWorkflow && (
                          <button className="btn-ghost btn-sm" onClick={() => setResultModal(ex)} title={t('lab.edit_result_hint')}>
                            <i className="bi bi-pencil"></i> {t('lab.edit_result')}
                          </button>
                        )}
                        {s !== 'a_payer' && s !== 'analyse' && nextStatut[s] &&
                          (canLabWorkflow || (isMedecin && s === 'resultat')) && (
                          <button className="btn-ghost btn-sm" onClick={() => changeStatut(ex, nextStatut[s])}>
                            {t(`lab.action.${s}`)} →
                          </button>
                        )}
                        {user?.role === 'admin' && prevStatut[s] && (
                          <button className="btn-ghost btn-sm btn-subtle" title={t('lab.back_hint')} onClick={() => changeStatut(ex, prevStatut[s])}>
                            ← {statusLabel(prevStatut[s])}
                          </button>
                        )}
                        {canLabWorkflow && (
                          <button className="btn-ghost btn-sm btn-subtle" title={t('lab.edit_exam_hint')} onClick={() => navigate(`/app/laboratoire/${ex.id}/modifier`)}>
                            <i className="bi bi-pencil-square"></i> {t('lab.edit_exam')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      ) : (
        <table className="data-table">
          <thead><tr>
            <th>{t('common.date')}</th><th>{t('common.patient')}</th><th>{t('common.type')}</th><th>{t('lab.prescriber')}</th>
            <th>{t('common.status')}</th><th>{t('lab.result')}</th><th>{t('common.amount')}</th><th><span className="sr-only">{t('common.actions')}</span></th>
          </tr></thead>
          <tbody>
            {examens.map(ex => {
              const dt = dateOf(ex);
              const statut = ex.statut ?? 'demande';
              return (
                <tr key={ex.id}>
                  <td>{dt ? dt.toLocaleDateString(intlLocale(), inTz()) : '—'}</td>
                  <td>
                    {ex.patient_prenom} {ex.patient_nom}
                    {(ex.priorite === 'urgent' || ex.priorite === 'prioritaire') && <div className="cell-badges"><PriorityBadge priorite={ex.priorite} /></div>}
                  </td>
                  <td>{ex.type_examen}</td>
                  <td>{doctorName(ex) || '-'}</td>
                  <td><StatusBadge tone={STATUS_TONE[statut] ?? 'neutral'}>{statusLabel(statut)}</StatusBadge></td>
                  <td>{ex.resultat || '-'}</td>
                  <td>
                    {ex.montant ? money(Number(ex.montant)) : '-'}
                    {ex.montant && ex.paye ? <div className="kanban-paid"><i className="bi bi-check"></i> {t('lab.paid')}</div> : null}
                  </td>
                  <td className="cell-actions">
                    {isMedecin && statut === 'resultat' && (
                      <button className="btn-ghost btn-sm" onClick={() => changeStatut(ex, 'valide')}>{t('lab.action.resultat')}</button>
                    )}
                    {canLabWorkflow && (
                      <button className="btn-icon" title={t('lab.edit_exam')} aria-label={t('lab.edit_exam')} onClick={() => navigate(`/app/laboratoire/${ex.id}/modifier`)}><i className="bi bi-pencil"></i></button>
                    )}
                    {user?.role === 'admin' && (
                      <button className="btn-icon" title={t('common.delete')} aria-label={t('common.delete')} onClick={() => removeExamen(ex)}><i className="bi bi-trash"></i></button>
                    )}
                  </td>
                </tr>
              );
            })}
            {examens.length === 0 && <tr><td colSpan={8} className="table-empty"><i className="bi bi-eyedropper"></i>{t('lab.none')}</td></tr>}
          </tbody>
        </table>
      )}

      {resultModal && (
        <ResultEntryModal
          examen={resultModal}
          onClose={() => setResultModal(null)}
          onDone={() => { setResultModal(null); showSnackbar(t('lab.result_saved'), 'success'); loadData(); }}
        />
      )}
    </div>
  );
}

function ResultEntryModal({ examen, onClose, onDone }: { examen: ExamenAug; onClose: () => void; onDone: () => void }) {
  const [resultat, setResultat] = useState(examen.resultat ?? '');
  const [saving, setSaving] = useState(false);
  const { showSnackbar } = useSnackbar();
  // Correction d'un résultat déjà saisi (statut 'resultat') vs première saisie
  // depuis 'analyse'. Le PUT reste idempotent (resultat -> resultat autorisé).
  const isEditingResult = (examen.statut ?? '') === 'resultat';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resultat.trim()) { showSnackbar(t('lab.result_required'), 'warning'); return; }
    setSaving(true);
    try {
      // Single PUT carries the text AND advances the board — one round-trip,
      // and the prescriber notification lands in the same call.
      await updateExamen(examen.id, { resultat: resultat.trim(), statut: 'resultat' });
      onDone();
    } catch (err: any) {
      showSnackbar(err.response?.data?.error || t('common.save_error'), 'error');
    } finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-container" role="dialog" aria-modal="true" aria-labelledby="result-modal-title" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 id="result-modal-title">{isEditingResult ? t('lab.result_edit_title') : t('lab.result_enter_title')}</h3>
          <button className="btn-icon" onClick={onClose} title={t('common.close')} aria-label={t('common.close')}><i className="bi bi-x-lg"></i></button>
        </div>
        <form onSubmit={submit}>
          <div className="modal-body">
            <p className="text-muted mb-2">
              {t('lab.result_for', { type: examen.type_examen, patient: `${examen.patient_prenom ?? ''} ${examen.patient_nom ?? ''}`.trim() })}
            </p>
            <div className="form-group">
              <label className="form-label" htmlFor="result-text">{t('lab.result')} *</label>
              <textarea id="result-text" className="form-input" rows={5} value={resultat} onChange={e => setResultat(e.target.value)} autoFocus required />
            </div>
            <ExamenFichiers examenId={examen.id} canUpload={true} variant="full" />
          </div>
          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('common.saving') : (isEditingResult ? t('lab.result_save_fix') : t('lab.result_save_next'))}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
