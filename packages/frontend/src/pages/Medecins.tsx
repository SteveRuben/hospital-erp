import { useState, useEffect, useCallback, useContext } from 'react';
import { Link } from 'react-router-dom';
import { AuthContext } from '../App';
import { searchMedecins, getMedecinSpecialites, deleteMedecin, getMedecin } from '../services/api';
import { useConfirm } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import { useBranding } from '../components/BrandingProvider';
import { formatPhone } from '../components/format';
import { useSnackbar } from '../components/Snackbar';
import { t } from '../i18n';
import type { Medecin } from '../types';

/**
 * Medecins page with multi-criteria search.
 *   - Single "search" box ORs across nom / prenom / specialite (most common case)
 *   - Specialite dropdown for the focused filter
 *   - Telephone field for finding a doctor when only the phone number is known
 *   - Pagination kicks in via the `searchMedecins` envelope
 *   - Debounced 250ms so each keystroke doesn't hammer the API
 */
export default function Medecins() {
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();
  const { branding } = useBranding();
  const { user } = useContext(AuthContext);
  // Un médecin ne voit pas l'annuaire complet : il accède seulement à son
  // propre espace (profil + agenda). La liste/recherche reste réservée à l'admin.
  const isMedecin = user?.role === 'medecin';
  // Creating, editing and deleting doctors are admin-only routes: other roles
  // that can read the directory no longer see buttons that end in an error.
  const canManage = user?.role === 'admin' || user?.role === 'super_admin';
  const [selfMedecin, setSelfMedecin] = useState<Medecin | null>(null);
  const [filters, setFilters] = useState({ search: '', specialite: '', telephone: '' });
  const [specialites, setSpecialites] = useState<string[]>([]);
  const [medecins, setMedecins] = useState<Medecin[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const LIMIT = 25;

  useEffect(() => {
    getMedecinSpecialites().then(({ data }) => setSpecialites(data)).catch(() => {});
  }, []);

  // Vue médecin : charge uniquement sa propre fiche.
  useEffect(() => {
    if (isMedecin && user?.id) getMedecin(user.id).then(({ data }) => setSelfMedecin(data)).catch(() => {});
  }, [isMedecin, user?.id]);

  const load = useCallback(async () => {
    if (isMedecin) { setLoading(false); return; } // pas d'annuaire pour les médecins
    setLoading(true);
    try {
      const { data } = await searchMedecins({ ...filters, page, limit: LIMIT });
      setMedecins(data.data);
      setTotal(data.total);
    } catch {
      showSnackbar(t('common.load_error'), 'error');
    } finally {
      setLoading(false);
    }
  }, [filters, page, isMedecin]);

  // Debounce the search so typing doesn't fire on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 250);
    return () => clearTimeout(timer);
  }, [load]);

  // Reset to page 1 when filters change so the user doesn't end up on an
  // empty page 4 after narrowing the criteria.
  useEffect(() => { setPage(1); }, [filters.search, filters.specialite, filters.telephone]);

  const handleDelete = async (m: Medecin) => {
    const ok = await confirm({ title: t('doctors.delete_title'), message: t('doctors.delete_confirm', { name: `${m.prenom} ${m.nom}` }), confirmLabel: t('common.delete'), variant: 'danger' });
    if (!ok) return;
    try { await deleteMedecin(m.id); showSnackbar(t('doctors.deleted'), 'success'); void load(); }
    catch (err) { showSnackbar((err as { response?: { data?: { error?: string } } }).response?.data?.error || t('common.save_error'), 'error'); }
  };

  const clearFilters = () => setFilters({ search: '', specialite: '', telephone: '' });
  const hasFilters = !!(filters.search || filters.specialite || filters.telephone);
  const totalPages = Math.max(1, Math.ceil(total / LIMIT));
  const phone = (v: string | null | undefined) => (v ? formatPhone(v, branding.code_pays) : '-');

  // Vue dédiée médecin : son propre espace, sans annuaire des autres médecins.
  if (isMedecin) {
    return (
      <div>
        <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('doctors.my_space')}</span></nav>
        <div className="page-header"><h1 className="page-title">{t('doctors.my_space')}</h1></div>
        <div className="tile tile-padded field-wide">
          {selfMedecin ? (
            <>
              <h2 className="section-title">{t('common.dr_name', { name: `${selfMedecin.prenom} ${selfMedecin.nom}` })}</h2>
              <p className="text-muted">
                {selfMedecin.specialite || t('doctors.doctor')}
                {selfMedecin.telephone ? ` · ${phone(selfMedecin.telephone)}` : ''}
              </p>
              <div className="form-actions-inline form-actions-start">
                <Link className="btn-primary" to={`/app/medecins/${selfMedecin.id}/agenda`}><i className="bi bi-calendar-week"></i> {t('doctors.my_agenda')}</Link>
              </div>
            </>
          ) : <div className="loading"><div className="spinner"></div></div>}
        </div>
      </div>
    );
  }

  const countLabel = loading ? t('common.loading') : t(hasFilters ? 'doctors.count_matching' : 'doctors.count', { n: total });

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('doctors.title')}</span></nav>
      <div className="page-header">
        <h1 className="page-title">{t('doctors.title')}</h1>
        {canManage && <Link className="btn-primary" to="/app/medecins/nouveau"><i className="bi bi-plus"></i> {t('doctors.new')}</Link>}
      </div>

      <div className="tile tile-padded mb-2">
        <div className="filter-grid">
          <div className="form-group form-group-flush">
            <label className="form-label" htmlFor="d-q">{t('doctors.search')}</label>
            <input id="d-q" type="search" className="form-input" placeholder={t('doctors.search_placeholder')} value={filters.search} onChange={e => setFilters({ ...filters, search: e.target.value })} />
          </div>
          <div className="form-group form-group-flush">
            <label className="form-label" htmlFor="d-spec">{t('doctors.specialty')}</label>
            <select id="d-spec" className="form-select" value={filters.specialite} onChange={e => setFilters({ ...filters, specialite: e.target.value })}>
              <option value="">{t('doctors.all_specialties')}</option>
              {specialites.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="form-group form-group-flush">
            <label className="form-label" htmlFor="d-tel">{t('billing.phone')}</label>
            <input id="d-tel" type="tel" className="form-input" placeholder={t('doctors.phone_placeholder')} value={filters.telephone} onChange={e => setFilters({ ...filters, telephone: e.target.value })} />
          </div>
          {hasFilters && <button className="btn-ghost btn-sm" onClick={clearFilters}><i className="bi bi-x-circle"></i> {t('doctors.clear')}</button>}
        </div>
        <div className="text-muted text-small mt-1" aria-live="polite">{countLabel}</div>
      </div>

      {loading && medecins.length === 0 ? <div className="loading"><div className="spinner"></div></div> : (
        <>
          <table className="data-table">
            <thead><tr><th>{t('doctors.last_name')}</th><th>{t('doctors.first_name')}</th><th>{t('doctors.specialty')}</th><th>{t('billing.phone')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
            <tbody>
              {medecins.map(m => (
                <tr key={m.id}>
                  <td className="fw-600">{m.nom}</td>
                  <td>{m.prenom}</td>
                  <td>{m.specialite ? <StatusBadge tone="progress">{m.specialite}</StatusBadge> : '-'}</td>
                  <td>{phone(m.telephone)}</td>
                  <td className="cell-actions">
                    <Link className="btn-icon" to={`/app/medecins/${m.id}/agenda`} title={t('doctors.agenda')} aria-label={t('doctors.agenda')}><i className="bi bi-calendar-week"></i></Link>
                    {canManage && <Link className="btn-icon" to={`/app/medecins/${m.id}/modifier`} title={t('common.edit')} aria-label={t('common.edit')}><i className="bi bi-pencil"></i></Link>}
                    {canManage && <button className="btn-icon" onClick={() => handleDelete(m)} title={t('common.delete')} aria-label={t('common.delete')}><i className="bi bi-trash"></i></button>}
                  </td>
                </tr>
              ))}
              {medecins.length === 0 && <tr><td colSpan={5} className="table-empty"><i className="bi bi-person-vcard"></i>{hasFilters ? t('doctors.none_found') : t('doctors.none')}</td></tr>}
            </tbody>
          </table>

          {totalPages > 1 && (
            <div className="pager">
              <span className="text-muted">{t('doctors.page', { page, total: totalPages })}</span>
              <div className="d-flex gap-1">
                <button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}><i className="bi bi-chevron-left"></i> {t('doctors.previous')}</button>
                <button className="btn-ghost btn-sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>{t('doctors.next')} <i className="bi bi-chevron-right"></i></button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
