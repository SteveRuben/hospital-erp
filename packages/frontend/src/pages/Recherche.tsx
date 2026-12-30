import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { advancedSearchPatients, getMedecins } from '../services/api';
import { patientAge } from '../lib/patientAge';
import type { Medecin, Patient } from '../types';
import { t } from '../i18n';

const EMPTY = { nom: '', prenom: '', telephone: '', ville: '', sexe: '', age_min: '', age_max: '', medecin_id: '', reference: '', contact_urgence: '' };
type Filters = typeof EMPTY;

export default function Recherche() {
  const [searchParams] = useSearchParams();
  const [results, setResults] = useState<Patient[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState(false);
  const [medecins, setMedecins] = useState<Medecin[]>([]);
  const [filters, setFilters] = useState<Filters>({ ...EMPTY, nom: searchParams.get('q') || '' });

  useEffect(() => { getMedecins().then(r => setMedecins(r.data)).catch(() => setMedecins([])); }, []);
  useEffect(() => { if (filters.nom) void search(1); }, []);

  const search = async (pg = 1) => {
    setLoading(true); setError(false);
    try {
      const params: Record<string, string | number> = { page: pg, limit: 20 };
      Object.entries(filters).forEach(([k, v]) => { if (v) params[k] = v; });
      const { data } = await advancedSearchPatients(params);
      setResults(data.data); setTotal(data.total); setPage(data.page); setTotalPages(data.totalPages);
    } catch { setResults([]); setTotal(0); setError(true); }
    finally { setLoading(false); setSearched(true); }
  };

  const field = (k: keyof Filters, label: string, type = 'text', placeholder?: string) => (
    <div className="form-group">
      <label className="form-label" htmlFor={`rs-${k}`}>{label}</label>
      <input id={`rs-${k}`} type={type} min={type === 'number' ? 0 : undefined} className="form-input" value={filters[k]} placeholder={placeholder} onChange={e => setFilters({ ...filters, [k]: e.target.value })} />
    </div>
  );

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('search.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('search.title')}</h1></div>

      <form className="tile tile-padded mb-2" onSubmit={e => { e.preventDefault(); void search(1); }}>
        <div className="grid-4">
          {field('nom', t('doctors.last_name'))}
          {field('prenom', t('doctors.first_name'))}
          {field('telephone', t('billing.phone'), 'tel')}
          {field('ville', t('search.city'))}
        </div>
        <div className="grid-4">
          <div className="form-group"><label className="form-label" htmlFor="rs-sexe">{t('programmes.sex')}</label><select id="rs-sexe" className="form-select" value={filters.sexe} onChange={e => setFilters({ ...filters, sexe: e.target.value })}><option value="">{t('search.all')}</option><option value="M">{t('programmes.sex.M')}</option><option value="F">{t('programmes.sex.F')}</option></select></div>
          {field('age_min', t('search.age_min'), 'number')}
          {field('age_max', t('search.age_max'), 'number')}
          <div className="form-group"><label className="form-label" htmlFor="rs-doc">{t('imaging.doctor')}</label><select id="rs-doc" className="form-select" value={filters.medecin_id} onChange={e => setFilters({ ...filters, medecin_id: e.target.value })}><option value="">{t('search.all')}</option>{medecins.map(m => <option key={m.id} value={m.id}>{t('common.dr_name', { name: `${m.prenom} ${m.nom}` })}</option>)}</select></div>
        </div>
        <div className="grid-2">
          {field('reference', t('search.reference'), 'text', t('search.reference_placeholder'))}
          {field('contact_urgence', t('search.emergency_contact'))}
        </div>
        <div className="form-actions-inline">
          <button type="button" className="btn-ghost" onClick={() => { setFilters(EMPTY); setResults([]); setSearched(false); setTotal(0); }}>{t('search.reset')}</button>
          <button type="submit" className="btn-primary"><i className="bi bi-search"></i> {t('search.run')}</button>
        </div>
      </form>

      {loading ? <div className="loading"><div className="spinner"></div></div> : (
        <>
          {total > 0 && <p className="text-muted text-small mb-1" aria-live="polite">{t('search.results', { n: total, page, pages: totalPages })}</p>}
          {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{t('common.load_error')}</span></div>}
          <table className="data-table">
            <thead><tr><th>{t('doctors.last_name')}</th><th>{t('doctors.first_name')}</th><th>{t('programmes.sex')}</th><th>{t('billing.phone')}</th><th>{t('search.city')}</th><th>{t('search.age')}</th></tr></thead>
            <tbody>
              {results.map(p => {
                const age = patientAge(p);
                return (
                  <tr key={p.id}>
                    <td className="fw-600"><Link to={`/app/patients/${p.id}`}>{p.nom}</Link></td>
                    <td>{p.prenom}</td>
                    <td>{p.sexe === 'M' || p.sexe === 'F' ? t(`programmes.sex.${p.sexe}`) : '-'}</td>
                    <td>{p.telephone || '-'}</td><td>{p.ville || '-'}</td>
                    <td>{age ?? '-'}</td>
                  </tr>
                );
              })}
              {results.length === 0 && <tr><td colSpan={6} className="table-empty"><i className="bi bi-search"></i>{searched ? t('search.none') : t('search.hint')}</td></tr>}
            </tbody>
          </table>
          {totalPages > 1 && (
            <div className="pager">
              <button className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => search(page - 1)}><i className="bi bi-chevron-left"></i> {t('doctors.previous')}</button>
              <span className="text-muted">{t('doctors.page', { page, total: totalPages })}</span>
              <button className="btn-ghost btn-sm" disabled={page >= totalPages} onClick={() => search(page + 1)}>{t('doctors.next')} <i className="bi bi-chevron-right"></i></button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
