import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getServices, deleteService } from '../services/api';
import { useConfirm } from '../components/ConfirmDialog';
import { useSnackbar } from '../components/Snackbar';
import { StatusBadge } from '../components/StatusBadge';
import { useMoney } from '../components/format';
import { t } from '../i18n';

interface Svc { id: number; nom: string; description: string | null; parent_id: number | null; prix: number | string | null; poids: number | null; code: string | null; actif: boolean }
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

export default function Services() {
  const [services, setServices] = useState<Svc[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const { confirm } = useConfirm();
  const { showSnackbar } = useSnackbar();
  const money = useMoney();

  useEffect(() => { void loadServices(); }, []);

  const loadServices = async () => {
    try { const { data } = await getServices(); setServices(data as unknown as Svc[]); }
    catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const handleDelete = async (s: Svc) => {
    const ok = await confirm({ title: t('services.delete_title', { name: s.nom }), message: t('services.delete_message'), confirmLabel: t('common.delete'), variant: 'danger' });
    if (!ok) return;
    try { await deleteService(s.id); showSnackbar(t('services.deleted'), 'success'); void loadServices(); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const parents = services.filter(s => !s.parent_id);
  // A sub-department whose parent is not in the list (inactive parent) would
  // otherwise vanish: show it at the top level.
  const ids = new Set(services.map(s => s.id));
  const orphans = services.filter(s => s.parent_id && !ids.has(s.parent_id));
  const childrenOf = (parentId: number) => services.filter(s => s.parent_id === parentId);
  const actions = (s: Svc) => (
    <>
      <button className="btn-icon" onClick={() => navigate(`/app/services/${s.id}/modifier`)} title={t('common.edit')} aria-label={`${t('common.edit')} ${s.nom}`}><i className="bi bi-pencil"></i></button>
      <button className="btn-icon" onClick={() => handleDelete(s)} title={t('common.delete')} aria-label={`${t('common.delete')} ${s.nom}`}><i className="bi bi-trash"></i></button>
    </>
  );

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('services.title')}</span></nav>
      <div className="page-header">
        <h1 className="page-title">{t('services.title')}</h1>
        <button className="btn-primary" onClick={() => navigate('/app/services/nouveau')}><i className="bi bi-plus"></i> {t('services.new')}</button>
      </div>

      <div className="notification notification-info mb-2">
        <i className="bi bi-info-circle"></i>
        <span>{t('services.hint')} <Link to="/app/configuration">{t('services.hint_link')}</Link></span>
      </div>

      {loading ? <div className="loading"><div className="spinner"></div></div> : (
        <div>
          {[...parents, ...orphans].map(service => {
            const children = childrenOf(service.id);
            return (
              <section key={service.id} className="tile tile-padded mb-2">
                <div className="detail-head">
                  <div>
                    <h2 className="section-title service-title">
                      {service.nom}
                      {!service.actif && <StatusBadge tone="cancelled">{t('common.inactive_m')}</StatusBadge>}
                      {service.code && <span className="tag tag-gray">{service.code}</span>}
                    </h2>
                    <p className="text-muted text-small">{service.description || t('services.no_description')}</p>
                  </div>
                  <div className="d-flex align-center gap-2">
                    {Number(service.prix) > 0 && <span className="fw-600 text-success">{money(service.prix)}</span>}
                    {Number(service.poids) > 0 && <span className="tag tag-blue">{t('services.weight_n', { n: service.poids ?? 0 })}</span>}
                    {actions(service)}
                  </div>
                </div>

                {children.length > 0 && (
                  <div className="service-children">
                    <table className="data-table">
                      <thead><tr><th>{t('services.sub')}</th><th>{t('services.code')}</th><th>{t('services.price')}</th><th>{t('services.weight')}</th><th>{t('common.status')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
                      <tbody>
                        {children.map(sub => (
                          <tr key={sub.id} className={sub.actif ? undefined : 'row-muted'}>
                            <td className="fw-600">{sub.nom}</td>
                            <td className="text-muted">{sub.code || '-'}</td>
                            <td className="text-success">{money(sub.prix ?? 0)}</td>
                            <td>{sub.poids || 0}</td>
                            <td>{sub.actif ? <StatusBadge tone="done">{t('common.active_m')}</StatusBadge> : <StatusBadge tone="cancelled">{t('common.inactive_m')}</StatusBadge>}</td>
                            <td className="nowrap">{actions(sub)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            );
          })}
          {parents.length + orphans.length === 0 && <div className="table-empty"><i className="bi bi-diagram-3"></i>{t('services.none')}</div>}
        </div>
      )}
    </div>
  );
}
