import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { getFacility } from '../services/api';
import type { Facility } from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { formatDate } from '../components/format';
import { FACILITY_TYPES } from '../lib/facilityTypes';
import { t } from '../i18n';

function Field({ label, children, testId }: { label: string; children: React.ReactNode; testId?: string }) {
  return <div><span className="form-label">{label}</span><p data-testid={testId}>{children}</p></div>;
}

export default function FacilityDetail() {
  const { id } = useParams<{ id: string }>();
  const [facility, setFacility] = useState<Facility | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    getFacility(Number(id)).then(({ data }) => setFacility(data)).catch(() => setError(true)).finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="loading"><div className="spinner"></div></div>;
  if (!facility) return <div className="table-empty"><i className="bi bi-building"></i>{error ? t('common.load_error') : t('facilities.not_found')}</div>;

  const typeLabel = facility.typeFacility && (FACILITY_TYPES as readonly string[]).includes(facility.typeFacility) ? t(`facilities.type.${facility.typeFacility}`) : facility.typeFacility || '-';
  const counts = facility._count;
  const created = formatDate(facility.createdAt ?? facility.created_at);

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/etablissements">{t('facilities.title')}</Link><span className="breadcrumb-separator">/</span>
        <span>{facility.nom}</span>
      </nav>

      <div className="page-header">
        <div className="service-title">
          <h1 className="page-title">{facility.nom}</h1>
          {facility.code && <span className="tag tag-gray">{facility.code}</span>}
        </div>
        <div className="d-flex gap-1">
          <Link className="btn-secondary" to="/app/etablissements"><i className="bi bi-arrow-left"></i> {t('facilities.back')}</Link>
          <Link className="btn-primary" to={`/app/etablissements/${facility.id}/modifier`}><i className="bi bi-pencil"></i> {t('common.edit')}</Link>
        </div>
      </div>

      <div className="grid-2">
        <section className="tile tile-padded">
          <h2 className="card-section-title">{t('facilities.info')}</h2>
          <div className="grid-2">
            <Field label={t('common.type')}><span className="tag tag-blue">{typeLabel}</span></Field>
            <Field label={t('common.status')}>{facility.actif !== false ? <StatusBadge tone="done">{t('common.active_m')}</StatusBadge> : <StatusBadge tone="cancelled">{t('common.inactive_m')}</StatusBadge>}</Field>
            <Field label={t('facilities.parent')}>{facility.parent ? <Link to={`/app/etablissements/${facility.parent.id}`}>{facility.parent.nom}</Link> : t('facilities.top_level')}</Field>
            <Field label={t('facilities.created')} testId="created-at">{created || '-'}</Field>
          </div>
        </section>

        <section className="tile tile-padded">
          <h2 className="card-section-title">{t('facilities.contact')}</h2>
          <div className="grid-2">
            <Field label={t('facilities.address')}>{facility.adresse || '-'}</Field>
            <Field label={t('search.city')}>{facility.ville || '-'}</Field>
            <Field label={t('billing.phone')}>{facility.telephone ? <a href={`tel:${facility.telephone}`}>{facility.telephone}</a> : '-'}</Field>
            <Field label={t('facilities.email')}>{facility.email ? <a href={`mailto:${facility.email}`}>{facility.email}</a> : '-'}</Field>
          </div>
        </section>

        {counts && (
          <section className="tile tile-padded">
            <h2 className="card-section-title">{t('facilities.stats')}</h2>
            <div className="grid-3">
              <Field label={t('facilities.users')}><span className="fw-600">{counts.users}</span></Field>
              <Field label={t('facilities.patients')}><span className="fw-600">{counts.patients}</span></Field>
              <Field label={t('services.title')}><span className="fw-600">{counts.services}</span></Field>
            </div>
          </section>
        )}

        {facility.children && facility.children.length > 0 && (
          <section className="tile tile-padded">
            <h2 className="card-section-title">{t('facilities.branches_n', { n: facility.children.length })}</h2>
            <div className="tag-list">
              {facility.children.map(b => <Link key={b.id} className="tag tag-gray" to={`/app/etablissements/${b.id}`}>{b.nom}</Link>)}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
