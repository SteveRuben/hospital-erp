import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { StatusBadge } from '../components/StatusBadge';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

interface GardeData {
  user: { id: number; role: string };
  window_hours: number;
  since: string;
  patients_actifs: Array<{ id: number; nom: string; prenom: string; referenceId: string | null; telephone: string | null }>;
  labs_valides: Array<{ id: number; type_examen: string; date_examen: string; patient_id: number; patient_nom: string; patient_prenom: string; resultat: string | null }>;
  alertes_actives: Array<{ id: number; message: string; severite: string | null; type_alerte: string | null; patient_id: number; patient_nom: string; patient_prenom: string }>;
  hospitalisations_sorties: Array<{ id: number; statut: string; date_sortie: string | null; patient_id: number; patient_nom: string; patient_prenom: string }>;
  examens_urgents: Array<{ id: number; type_examen: string; statut: string; date_examen: string; patient_id: number; patient_nom: string; patient_prenom: string }>;
}

const EXIT_TONE: Record<string, 'urgent' | 'waiting' | 'neutral'> = { deces: 'urgent', transfere: 'waiting', sortie: 'neutral' };
const WINDOWS = [12, 24, 72, 168];

/**
 * Prise de garde — dashboard du médecin au début de service. Montre
 * en un coup d'œil : ses patients actifs, les résultats labo validés
 * depuis la dernière fois (par défaut 24h), les alertes en cours, les
 * sorties d'hospi dans son unité, les examens urgents en attente.
 *
 * Lookback ajustable : un médecin qui revient de vacances passe à 168h
 * (7 jours). Un médecin de garde matinale passe à 12h pour ne voir que la nuit.
 */
export default function Garde() {
  const [data, setData] = useState<GardeData | null>(null);
  const [hours, setHours] = useState(24);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.get<GardeData>('/dashboard/garde', { params: { hours } })
      .then(r => setData(r.data))
      .catch(err => console.error('[GARDE] load failed:', err))
      .finally(() => setLoading(false));
  }, [hours]);

  if (loading && !data) return <div className="loading"><div className="spinner"></div></div>;
  if (!data) return <div className="table-empty">{t('common.load_error')}</div>;

  const name = (p: { patient_prenom: string; patient_nom: string }) => `${p.patient_prenom} ${p.patient_nom}`;
  const day = (v: string) => new Date(v).toLocaleDateString(intlLocale(), inTz());
  const windowLabel = (h: number) => (h < 24 ? t('garde.hours', { n: h }) : t('garde.days', { n: h / 24 }));
  const alertCount = data.alertes_actives.length;

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('garde.title')}</span></nav>
      <div className="page-header">
        <h1 className="page-title">{t('garde.title')}</h1>
        <div className="d-flex gap-1" role="group" aria-label={t('garde.window')}>
          {WINDOWS.map(h => (
            <button key={h} aria-pressed={hours === h} className={`btn-sm ${hours === h ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setHours(h)}>
              {windowLabel(h)}
            </button>
          ))}
        </div>
      </div>

      <p className="text-muted page-intro mb-2">
        {t('garde.since', { date: new Date(data.since).toLocaleString(intlLocale(), inTz()), n: data.window_hours })}
      </p>

      <div className="grid-3 mb-3">
        <div className="tile stat-tile">
          <div className="stat-value">{data.patients_actifs.length}</div>
          <div className="stat-label">{t('garde.stat.patients')}</div>
        </div>
        <div className="tile stat-tile">
          <div className="stat-value text-info">{data.labs_valides.length}</div>
          <div className="stat-label">{t('garde.stat.results')}</div>
        </div>
        <div className="tile stat-tile">
          <div className={`stat-value ${alertCount > 0 ? 'text-danger' : ''}`}>{alertCount}</div>
          <div className="stat-label">{t('garde.stat.alerts')}</div>
        </div>
      </div>

      {data.examens_urgents.length > 0 && (
        <section className="tile tile-padded tile-urgent mb-3">
          <h2 className="section-subtitle"><i className="bi bi-exclamation-octagon-fill text-danger"></i> {t('garde.urgent_tests')}</h2>
          <table className="data-table">
            <thead><tr><th>{t('common.patient')}</th><th>{t('garde.test')}</th><th>{t('common.status')}</th><th>{t('common.date')}</th></tr></thead>
            <tbody>
              {data.examens_urgents.map(e => (
                <tr key={e.id}>
                  <td className="fw-600"><Link to={`/app/patients/${e.patient_id}#examens`}>{name(e)}</Link></td>
                  <td>{e.type_examen}</td>
                  <td><StatusBadge tone="waiting">{t(`lab.status.${e.statut}`)}</StatusBadge></td>
                  <td>{day(e.date_examen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {alertCount > 0 && (
        <section className="tile tile-padded mb-3">
          <h2 className="section-subtitle">{t('garde.patient_alerts')}</h2>
          {data.alertes_actives.map(a => (
            <div key={a.id} className={`notification notification-${a.severite === 'critical' || a.severite === 'danger' ? 'error' : 'warning'} mb-1`}>
              <i className="bi bi-bell-fill"></i>
              <div className="notice-body">
                <strong>{name(a)}</strong>
                {a.type_alerte && <span className="text-muted text-small notice-time">{a.type_alerte}</span>}
                <div className="notice-detail">{a.message}</div>
              </div>
              <Link className="btn-ghost btn-sm" to={`/app/patients/${a.patient_id}`}>{t('garde.open')}</Link>
            </div>
          ))}
        </section>
      )}

      <div className="grid-2 mb-3">
        <section className="tile tile-padded">
          <h2 className="section-subtitle">{t('garde.results')}</h2>
          {data.labs_valides.length === 0 ? (
            <p className="text-muted text-small">{t('garde.no_results')}</p>
          ) : (
            <ul className="feed-list">
              {data.labs_valides.map(l => (
                <li key={l.id}>
                  <div className="feed-head">
                    <Link className="fw-600" to={`/app/patients/${l.patient_id}#examens`}>{name(l)}</Link>
                    <span className="text-muted text-small">{day(l.date_examen)}</span>
                  </div>
                  <div className="text-muted text-small">{l.type_examen}</div>
                  {l.resultat && <div className="text-small">{l.resultat.length > 120 ? `${l.resultat.substring(0, 120)}…` : l.resultat}</div>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="tile tile-padded">
          <h2 className="section-subtitle">{t('garde.unit_moves')}</h2>
          {data.hospitalisations_sorties.length === 0 ? (
            <p className="text-muted text-small">{t('garde.no_moves')}</p>
          ) : (
            <ul className="feed-list">
              {data.hospitalisations_sorties.map(h => (
                <li key={h.id}>
                  <div className="feed-head">
                    <Link className="fw-600" to={`/app/patients/${h.patient_id}`}>{name(h)}</Link>
                    <StatusBadge tone={EXIT_TONE[h.statut] ?? 'neutral'}>{t(`garde.exit.${h.statut}`)}</StatusBadge>
                  </div>
                  {h.date_sortie && <div className="text-muted text-small">{new Date(h.date_sortie).toLocaleString(intlLocale(), inTz())}</div>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="tile tile-padded">
        <h2 className="section-subtitle">{t('garde.my_patients')}</h2>
        {data.patients_actifs.length === 0 ? (
          <p className="text-muted text-small">{t('garde.no_patients')}</p>
        ) : (
          <table className="data-table">
            <thead><tr><th>{t('common.patient')}</th><th>{t('garde.reference')}</th><th>{t('billing.phone')}</th></tr></thead>
            <tbody>
              {data.patients_actifs.map(p => (
                <tr key={p.id}>
                  <td className="fw-600"><Link to={`/app/patients/${p.id}`}>{p.prenom} {p.nom}</Link></td>
                  <td className="text-muted">{p.referenceId || '-'}</td>
                  <td>{p.telephone || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
