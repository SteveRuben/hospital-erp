import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getFacilities, deleteFacility } from '../services/api';
import type { Facility } from '../types';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import { FACILITY_TYPES } from '../lib/facilityTypes';
import { t } from '../i18n';

const typeLabel = (v?: string | null) => (v && (FACILITY_TYPES as readonly string[]).includes(v) ? t(`facilities.type.${v}`) : v || '-');
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

export default function Facilities() {
  // The API returns the top-level facilities, each with its `branches`.
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();

  useEffect(() => { void loadData(); }, []);

  const loadData = async () => {
    try { const { data } = await getFacilities(); setFacilities(data); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const handleDelete = async (f: Facility) => {
    if (!(await confirm({ message: t('facilities.deactivate_confirm', { name: f.nom }), confirmLabel: t('facilities.deactivate'), variant: 'danger' }))) return;
    try { await deleteFacility(f.id); showSnackbar(t('facilities.deactivated'), 'success'); void loadData(); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const branchCount = facilities.reduce((n, f) => n + (f.branches?.length ?? 0), 0);

  const actions = (f: Facility) => (
    <div className="d-flex gap-05 nowrap">
      <Link className="btn-icon" to={`/app/etablissements/${f.id}`} title={t('common.view')} aria-label={`${t('common.view')} ${f.nom}`}><i className="bi bi-eye"></i></Link>
      <Link className="btn-icon" to={`/app/etablissements/${f.id}/modifier`} title={t('common.edit')} aria-label={`${t('common.edit')} ${f.nom}`}><i className="bi bi-pencil"></i></Link>
      {f.actif !== false && <button className="btn-icon" onClick={() => handleDelete(f)} title={t('facilities.deactivate')} aria-label={`${t('facilities.deactivate')} ${f.nom}`}><i className="bi bi-slash-circle text-danger"></i></button>}
    </div>
  );

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('facilities.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('facilities.heading')}</h1>
        <button className="btn-primary" onClick={() => navigate('/app/etablissements/nouveau')}><i className="bi bi-plus-lg"></i> {t('facilities.new')}</button>
      </div>

      <div className="grid-3 mb-3">
        <div className="tile stat-tile"><div className="stat-value" data-testid="count-facilities">{facilities.length}</div><div className="stat-label">{t('facilities.title')}</div></div>
        <div className="tile stat-tile"><div className="stat-value" data-testid="count-branches">{branchCount}</div><div className="stat-label">{t('facilities.branches')}</div></div>
        <div className="tile stat-tile"><div className="stat-value">{facilities.length + branchCount}</div><div className="stat-label">{t('facilities.total')}</div></div>
      </div>

      {facilities.map(f => (
        <section key={f.id} className={`tile tile-padded mb-2 ${f.actif === false ? 'row-muted' : ''}`}>
          <div className="detail-head mb-1">
            <div className="service-title">
              <Link className="section-title" to={`/app/etablissements/${f.id}`}>{f.nom}</Link>
              {f.code && <span className="tag tag-gray">{f.code}</span>}
              <span className="tag tag-blue">{typeLabel(f.typeFacility)}</span>
              {f.actif === false && <StatusBadge tone="cancelled">{t('common.inactive_m')}</StatusBadge>}
              {f.ville && <span className="text-muted text-small">{f.ville}</span>}
            </div>
            {actions(f)}
          </div>
          <table className="data-table">
            <thead><tr><th>{t('facilities.branch')}</th><th>{t('common.type')}</th><th>{t('search.city')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
            <tbody>
              {(f.branches ?? []).map(b => (
                <tr key={b.id} className={b.actif === false ? 'row-muted' : undefined}>
                  <td className="fw-600"><Link to={`/app/etablissements/${b.id}`}>{b.nom}</Link>{b.actif === false && <> <StatusBadge tone="cancelled">{t('common.inactive_m')}</StatusBadge></>}</td>
                  <td><span className="tag tag-gray">{typeLabel(b.typeFacility)}</span></td>
                  <td>{b.ville || '-'}</td>
                  <td>{actions(b)}</td>
                </tr>
              ))}
              {(f.branches ?? []).length === 0 && <tr><td colSpan={4} className="text-muted text-small">{t('facilities.no_branches')}</td></tr>}
            </tbody>
          </table>
        </section>
      ))}

      {facilities.length === 0 && <div className="table-empty"><i className="bi bi-building"></i>{t('facilities.none')}</div>}
    </div>
  );
}
