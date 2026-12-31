import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getConsultations, deleteConsultation } from '../services/api';
import { useConfirm } from '../components/ConfirmDialog';
import { StatusBadge, type StatusTone } from '../components/StatusBadge';
import type { Consultation } from '../types';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

/** Consultation status → shared status tone (same colours as every page). */
const STATUS_TONE: Record<string, StatusTone> = { en_cours: 'progress', terminee: 'done', annulee: 'cancelled' };

/** Translated label for a stored status, or the raw value if unknown. */
function statusLabel(statut: string): string {
  const key = `consultation.status.${statut}`;
  const label = t(key);
  return label === key ? statut : label;
}

export default function Consultations() {
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const { confirm } = useConfirm();

  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    try { const { data } = await getConsultations(); setConsultations(Array.isArray(data) ? data : (data as any).data || []); }
    catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const handleDelete = async (id: number) => {
    const ok = await confirm({ title: t('consultation.delete_title'), message: t('consultation.delete_message'), confirmLabel: t('common.delete'), variant: 'danger' });
    if (ok) { await deleteConsultation(id); loadData(); }
  };

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('module.consultations')}</span></nav>
      <div className="page-header">
        <h1 className="page-title">{t('module.consultations')}</h1>
        <button className="btn-primary" onClick={() => navigate('/app/consultations/nouvelle')}><i className="bi bi-plus"></i> {t('consultation.new')}</button>
      </div>

      {loading ? <div className="loading"><div className="spinner"></div></div> : (
        <table className="data-table">
          <thead><tr><th>{t('common.date')}</th><th>{t('common.patient')}</th><th>{t('common.doctor')}</th><th>{t('common.service')}</th><th>{t('consultation.diagnosis')}</th><th>{t('common.status')}</th><th>{t('common.actions')}</th></tr></thead>
          <tbody>
            {consultations.map((c: any) => (
              <tr key={c.id}>
                <td>{new Date(c.date_consultation).toLocaleDateString(intlLocale(), inTz())}</td>
                <td>{c.patient_prenom} {c.patient_nom}</td>
                <td>{t('common.dr_name', { name: `${c.medecin_prenom ?? ''} ${c.medecin_nom ?? ''}`.trim() })}</td>
                <td>{c.service_nom || '-'}</td>
                <td className="cell-truncate" title={c.diagnostic || undefined}>{c.diagnostic || '-'}</td>
                <td>
                  <div className="cell-badges">
                    <StatusBadge tone={STATUS_TONE[c.statut] ?? 'neutral'}>{statusLabel(c.statut)}</StatusBadge>
                    {c.examens_en_attente > 0 && (
                      <span title={t('consultation.tests_unvalidated', { n: c.examens_en_attente })}>
                        <StatusBadge tone="waiting"><i className="bi bi-hourglass-split"></i> {t('consultation.awaiting_results', { n: c.examens_en_attente })}</StatusBadge>
                      </span>
                    )}
                  </div>
                </td>
                <td>
                  <button className="btn-icon" title={t('consultation.order_test')} aria-label={t('consultation.order_test')} onClick={() => navigate(`/app/laboratoire/nouveau?patient_id=${c.patient_id}&consultation_id=${c.id}`)}><i className="bi bi-eyedropper"></i></button>
                  <button className="btn-icon" title={t('common.edit')} aria-label={t('common.edit')} onClick={() => navigate(`/app/consultations/${c.id}/modifier`)}><i className="bi bi-pencil"></i></button>
                  <button className="btn-icon" title={t('common.delete')} aria-label={t('common.delete')} onClick={() => handleDelete(c.id)}><i className="bi bi-trash"></i></button>
                </td>
              </tr>
            ))}
            {consultations.length === 0 && <tr><td colSpan={7} className="table-empty">{t('consultation.none')}</td></tr>}
          </tbody>
        </table>
      )}
    </div>
  );
}
