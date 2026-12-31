import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { getPatientDuplicates, mergePatients } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

interface Pair { id1: number; nom1: string; prenom1: string; dob1: string | null; tel1: string | null; id2: number; nom2: string; prenom2: string; dob2: string | null; tel2: string | null }
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

function Side({ id, nom, prenom, dob, tel, align }: { id: number; nom: string; prenom: string; dob: string | null; tel: string | null; align: 'start' | 'end' }) {
  const details = [
    t('merge.id', { id }),
    dob ? t('merge.born', { date: new Date(dob).toLocaleDateString(intlLocale(), inTz()) }) : null,
    tel,
  ].filter(Boolean).join(' · ');
  return (
    <div className={align === 'end' ? 'merge-side merge-side-end' : 'merge-side'}>
      <Link className="fw-600" to={`/app/patients/${id}`}>{prenom} {nom}</Link>
      <div className="text-muted text-small">{details}</div>
    </div>
  );
}

export default function PatientMerge() {
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const [duplicates, setDuplicates] = useState<Pair[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { void loadDuplicates(); }, []);

  const loadDuplicates = async () => {
    try { const { data } = await getPatientDuplicates(); setDuplicates(data); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const handleMerge = async (keepId: number, mergeId: number) => {
    const ok = await confirm({ message: t('merge.confirm', { merge: mergeId, keep: keepId }), variant: 'warning' });
    if (!ok) return;
    try { await mergePatients(keepId, mergeId); showSnackbar(t('merge.done'), 'success'); void loadDuplicates(); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('merge.crumb')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('merge.title')}</h1></div>

      <div className="notification notification-info mb-2"><i className="bi bi-info-circle"></i><span>{t('merge.hint')}</span></div>

      {duplicates.length === 0 ? (
        <div className="table-empty"><i className="bi bi-check-circle text-success"></i>{t('merge.none')}</div>
      ) : (
        <div>
          <p className="text-muted mb-2">{t('merge.count', { n: duplicates.length })}</p>
          {duplicates.map(d => (
            <div key={`${d.id1}-${d.id2}`} className="tile tile-padded mb-1 merge-row">
              <Side id={d.id1} nom={d.nom1} prenom={d.prenom1} dob={d.dob1} tel={d.tel1} align="start" />
              <div className="merge-actions">
                <i className="bi bi-arrow-left-right text-warning" aria-hidden="true"></i>
                <button className="btn-ghost btn-sm" onClick={() => handleMerge(d.id1, d.id2)}><i className="bi bi-arrow-left"></i> {t('merge.keep', { id: d.id1 })}</button>
                <button className="btn-ghost btn-sm" onClick={() => handleMerge(d.id2, d.id1)}>{t('merge.keep', { id: d.id2 })} <i className="bi bi-arrow-right"></i></button>
              </div>
              <Side id={d.id2} nom={d.nom2} prenom={d.prenom2} dob={d.dob2} tel={d.tel2} align="end" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
