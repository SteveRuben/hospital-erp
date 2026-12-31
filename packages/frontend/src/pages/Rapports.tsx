import { useContext, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { useBranding } from '../components/BrandingProvider';
import { formatMoney } from '../components/format';
import { intlLocale, t } from '../i18n';
import { lastMonths, pivotTable, type MonthRow } from '../lib/reports';
import BookingFunnel from '../components/BookingFunnel';
import { AuthContext } from '../App';

type Tab = 'finance' | 'activite' | 'patients' | 'labo';
type Granularity = 'week' | 'month' | 'year';
type LaboGranularity = 'day' | 'week' | 'month' | 'year';
interface PatientServicePeriodRow { period: string; service_id: number; service_nom: string; patients: number }
interface LaboPeriodRow { period: string; type_examen: string; count: number; revenus: number }
interface NamedTotal { nom: string; total: number }
interface DoctorTotal { nom: string | null; prenom: string | null; specialite: string | null; total: number }
interface ModeTotal { mode_paiement: string; nb: number; total: number }
interface LabTotal { type_examen: string; total: number; revenus: number }
interface RefItem { code: string; libelle: string }

const TABS: Tab[] = ['finance', 'activite', 'patients', 'labo'];

/** One labelled bar: name, figure, and a bar as wide as its share of the largest. */
function BarRow({ label, figure, value, max, tone = 'accent' }: { label: React.ReactNode; figure: React.ReactNode; value: number; max: number; tone?: 'accent' | 'success' | 'info' }) {
  return (
    <li className="bar-row">
      <div className="bar-row-head"><span className="cell-ellipsis">{label}</span><span className="fw-600 nowrap">{figure}</span></div>
      <div className="bar-track" aria-hidden="true"><div className={`bar-fill bar-${tone}`} style={{ width: `${Math.max(0, Math.min(100, (value / Math.max(max, 1)) * 100))}%` }}></div></div>
    </li>
  );
}

/** Heat-mapped period × column table with totals. */
function PivotHeat({ pivot, emptyIcon, emptyText, caption }: { pivot: ReturnType<typeof pivotTable>; emptyIcon: string; emptyText: string; caption: string }) {
  if (pivot.periods.length === 0) {
    return <div className="empty-panel text-muted"><i className={`bi ${emptyIcon}`} aria-hidden="true"></i>{emptyText}</div>;
  }
  return (
    <div className="scroll-x">
      <table className="data-table pivot-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className="pivot-sticky">{t('reports.period')}</th>
            {pivot.columns.map(c => <th scope="col" key={c.key} className="text-center">{c.label || t('common.not_specified')}</th>)}
            <th scope="col" className="text-center pivot-total">{t('reports.total')}</th>
          </tr>
        </thead>
        <tbody>
          {pivot.periods.map(p => (
            <tr key={p}>
              <th scope="row" className="pivot-sticky">{p}</th>
              {pivot.columns.map(c => {
                const v = pivot.cell(p, c.key);
                const heat = v === 0 ? 0 : 0.15 + 0.85 * (v / pivot.max);
                return (
                  <td key={c.key} className={`text-center pivot-cell${v ? ' fw-600' : ''}${heat > 0.5 ? ' pivot-strong' : ''}`} style={{ '--heat': `${Math.round(heat * 100)}%` } as React.CSSProperties}>
                    {v === 0 ? '—' : v}
                  </td>
                );
              })}
              <td className="text-center pivot-total">{pivot.rowTotal(p)}</td>
            </tr>
          ))}
          <tr className="row-total">
            <th scope="row" className="pivot-sticky pivot-total">{t('reports.total')}</th>
            {pivot.columns.map(c => <td key={c.key} className="text-center">{pivot.colTotal(c.key)}</td>)}
            <td className="text-center">{pivot.total}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: T[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o} type="button" className={`btn-sm ${value === o ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={value === o} onClick={() => onChange(o)}>
          {t(`reports.granularity.${o}`)}
        </button>
      ))}
    </div>
  );
}

export default function Rapports() {
  const isAdmin = useContext(AuthContext).user?.role === 'admin';
  const { branding } = useBranding();
  const [tab, setTab] = useState<Tab>('finance');
  const [recettesMens, setRecettesMens] = useState<MonthRow[]>([]);
  const [depensesMens, setDepensesMens] = useState<MonthRow[]>([]);
  const [recettesService, setRecettesService] = useState<NamedTotal[]>([]);
  const [consMedecin, setConsMedecin] = useState<DoctorTotal[]>([]);
  const [topDiag, setTopDiag] = useState<Array<{ diagnostic: string; total: number }>>([]);
  const [activiteLabo, setActiviteLabo] = useState<LabTotal[]>([]);
  const [modesPaiement, setModesPaiement] = useState<ModeTotal[]>([]);
  const [modeRefs, setModeRefs] = useState<RefItem[]>([]);
  const [granularity, setGranularity] = useState<Granularity>('month');
  const [patientsByService, setPatientsByService] = useState<PatientServicePeriodRow[]>([]);
  const [laboGranularity, setLaboGranularity] = useState<LaboGranularity>('month');
  const [laboParPeriode, setLaboParPeriode] = useState<LaboPeriodRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { loadAll(); }, []);
  useEffect(() => { if (tab === 'patients') loadPatientsByService(); }, [tab, granularity]);
  useEffect(() => { if (tab === 'labo') loadLaboParPeriode(); }, [tab, laboGranularity]);

  const loadAll = async () => {
    try {
      const [rm, dm, rs, cm, td, al, mp, refs] = await Promise.all([
        api.get('/reports/recettes-mensuelles'), api.get('/reports/depenses-mensuelles'),
        api.get('/reports/recettes-service'), api.get('/reports/consultations-medecin'),
        api.get('/reports/top-diagnostics'), api.get('/reports/activite-labo'),
        api.get('/reports/modes-paiement'),
        api.get('/reference-lists/mode_paiement').catch(() => ({ data: [] })),
      ]);
      setRecettesMens(rm.data); setDepensesMens(dm.data); setRecettesService(rs.data);
      setConsMedecin(cm.data); setTopDiag(td.data); setActiviteLabo(al.data); setModesPaiement(mp.data);
      setModeRefs(Array.isArray(refs.data) ? refs.data : []);
    } catch { setError(t('common.load_error')); }
    finally { setLoading(false); }
  };

  const loadPatientsByService = async () => {
    try {
      const { data } = await api.get<PatientServicePeriodRow[]>('/reports/patients-by-service-period', { params: { granularity } });
      setPatientsByService(data);
    } catch { setError(t('common.load_error')); }
  };

  const loadLaboParPeriode = async () => {
    try {
      const { data } = await api.get<LaboPeriodRow[]>('/reports/labo-par-periode', { params: { granularity: laboGranularity } });
      setLaboParPeriode(data);
    } catch { setError(t('common.load_error')); }
  };

  const money = (n: number | string) => formatMoney(typeof n === 'string' ? Number(n) : n, branding.devise);
  const count = (n: number) => new Intl.NumberFormat(intlLocale()).format(n);
  const maxOf = <R,>(rows: R[], pick: (r: R) => number) => Math.max(1, ...rows.map(r => Number(pick(r)) || 0));
  const modeLabel = (code: string) => {
    const ref = modeRefs.find(m => m.code.toLowerCase() === String(code).toLowerCase());
    if (ref) return ref.libelle;
    const k = `billing.mode.${code}`;
    return t(k) === k ? code : t(k);
  };
  const monthLabel = (mois: string) => {
    const [y, m] = mois.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(intlLocale(), { month: 'short' });
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const months = lastMonths(recettesMens);
  const expensesByMonth = new Map(lastMonths(depensesMens).map(r => [r.mois, r.total]));
  const monthMax = Math.max(1, ...months.map(m => Math.max(m.total, expensesByMonth.get(m.mois) ?? 0)));
  const yearIn = months.reduce((a, m) => a + m.total, 0);
  const yearOut = months.reduce((a, m) => a + (expensesByMonth.get(m.mois) ?? 0), 0);

  const patientsPivot = pivotTable(patientsByService.map(r => ({ period: r.period, col: r.service_id, label: r.service_nom, value: r.patients })));
  const laboPivot = pivotTable(laboParPeriode.map(r => ({ period: r.period, col: r.type_examen, label: r.type_examen, value: r.count })));

  return (
    <div>
      <nav className="breadcrumb"><Link to="/app">{t('common.home')}</Link><span className="breadcrumb-separator">/</span><span>{t('reports.title')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('reports.title')}</h1></div>
      {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-circle"></i><span>{error}</span></div>}

      <div className="tabs tabs-scroll mb-2" role="tablist">
        {TABS.map(k => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tab-item ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{t(`reports.tab.${k}`)}</button>
        ))}
      </div>

      {tab === 'finance' && (
        <div>
          <section className="tile tile-padded mb-2" aria-labelledby="rep-monthly">
            <div className="d-flex justify-between flex-wrap gap-2 mb-2">
              <h2 className="section-subtitle" id="rep-monthly">{t('reports.monthly_title')}</h2>
              <div className="chart-legend text-xs">
                <span><span className="legend-dot bar-success" aria-hidden="true"></span>{t('reports.income')} {money(yearIn)}</span>
                <span><span className="legend-dot bar-danger" aria-hidden="true"></span>{t('reports.expenses')} {money(yearOut)}</span>
                <span className={yearIn - yearOut < 0 ? 'text-danger fw-600' : 'fw-600'}>{t('reports.balance')} {money(yearIn - yearOut)}</span>
              </div>
            </div>
            <ol className="month-chart" aria-label={t('reports.monthly_title')}>
              {months.map(m => {
                const out = expensesByMonth.get(m.mois) ?? 0;
                return (
                  <li key={m.mois} className="month-col" title={`${monthLabel(m.mois)} — ${t('reports.income')} ${money(m.total)} · ${t('reports.expenses')} ${money(out)}`}>
                    <div className="month-bars">
                      <div className="month-bar bar-success" style={{ height: `${(m.total / monthMax) * 100}%` }}></div>
                      <div className="month-bar bar-danger" style={{ height: `${(out / monthMax) * 100}%` }}></div>
                    </div>
                    <span className="month-label">{monthLabel(m.mois)}</span>
                    <span className="sr-only">{t('reports.income')} {money(m.total)}, {t('reports.expenses')} {money(out)}</span>
                  </li>
                );
              })}
            </ol>
          </section>

          <div className="grid-2">
            <section className="tile tile-padded" aria-labelledby="rep-service">
              <h2 className="section-subtitle" id="rep-service">{t('reports.by_service')}</h2>
              {recettesService.length === 0 ? <p className="text-muted text-sm">{t('common.no_data')}</p> : (
                <ul className="bar-list">
                  {recettesService.map((r, i) => <BarRow key={i} label={r.nom} figure={money(r.total)} value={r.total} max={maxOf(recettesService, x => x.total)} />)}
                </ul>
              )}
            </section>
            <section className="tile tile-padded" aria-labelledby="rep-modes">
              <h2 className="section-subtitle" id="rep-modes">{t('reports.payment_modes')}</h2>
              {modesPaiement.length === 0 ? <p className="text-muted text-sm">{t('common.no_data')}</p> : (
                <ul className="bar-list">
                  {modesPaiement.map((m, i) => (
                    <BarRow key={i} tone="success" label={modeLabel(m.mode_paiement)} figure={`${t('reports.transactions', { n: count(m.nb) })} — ${money(m.total)}`} value={m.total} max={maxOf(modesPaiement, x => x.total)} />
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      {tab === 'activite' && isAdmin && <BookingFunnel />}
      {tab === 'activite' && (
        <div className="grid-2">
          <section className="tile tile-padded" aria-labelledby="rep-doctors">
            <h2 className="section-subtitle" id="rep-doctors">{t('reports.by_doctor')}</h2>
            {consMedecin.length === 0 ? <p className="text-muted text-sm">{t('common.no_data')}</p> : (
              <ul className="bar-list">
                {consMedecin.map((c, i) => (
                  <BarRow key={i}
                    label={<>{t('common.dr_name', { name: `${c.prenom ?? ''} ${c.nom ?? ''}`.trim() })}{c.specialite && <span className="text-muted"> ({c.specialite})</span>}</>}
                    figure={count(c.total)} value={c.total} max={maxOf(consMedecin, x => x.total)} />
                ))}
              </ul>
            )}
          </section>
          <section className="tile tile-padded" aria-labelledby="rep-diag">
            <h2 className="section-subtitle" id="rep-diag">{t('reports.top_diagnostics')}</h2>
            {topDiag.length === 0 ? <p className="text-muted text-sm">{t('common.no_data')}</p> : (
              <ol className="rank-list">
                {topDiag.map((d, i) => (
                  <li key={i}><span className="cell-ellipsis" title={d.diagnostic}>{d.diagnostic}</span><span className="tag tag-blue">{count(d.total)}</span></li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}

      {tab === 'patients' && (
        <div>
          <div className="tile tile-padded mb-2 toolbar-row">
            <Segmented label={t('reports.granularity_label')} value={granularity} options={['week', 'month', 'year']} onChange={setGranularity} />
            <span className="text-muted text-xs toolbar-end">{t(`reports.patients_hint.${granularity}`)}</span>
          </div>
          <div className="tile tile-padded">
            <PivotHeat pivot={patientsPivot} emptyIcon="bi-bar-chart" emptyText={t('reports.no_consultations')} caption={t('reports.tab.patients')} />
          </div>
        </div>
      )}

      {tab === 'labo' && (
        <div>
          <section className="tile tile-padded mb-2" aria-labelledby="rep-lab">
            <h2 className="section-subtitle" id="rep-lab">{t('reports.lab_cumulative')}</h2>
            <div className="scroll-x">
              <table className="data-table">
                <thead><tr><th scope="col">{t('reports.exam_type')}</th><th scope="col" className="cell-right">{t('reports.count')}</th><th scope="col" className="cell-right">{t('reports.revenue')}</th><th scope="col">{t('reports.share')}</th></tr></thead>
                <tbody>
                  {activiteLabo.map((a, i) => (
                    <tr key={i}>
                      <td>{a.type_examen}</td><td className="cell-right fw-600">{count(a.total)}</td><td className="cell-right">{money(a.revenus)}</td>
                      <td><div className="bar-track bar-track-inline" aria-hidden="true"><div className="bar-fill bar-info" style={{ width: `${(a.total / maxOf(activiteLabo, x => x.total)) * 100}%` }}></div></div></td>
                    </tr>
                  ))}
                  {activiteLabo.length === 0 && <tr><td colSpan={4} className="table-empty">{t('common.no_data')}</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <div className="tile tile-padded mb-2 toolbar-row">
            <Segmented label={t('reports.granularity_label')} value={laboGranularity} options={['day', 'week', 'month', 'year']} onChange={setLaboGranularity} />
            <span className="text-muted text-xs toolbar-end">{t(`reports.lab_hint.${laboGranularity}`)}</span>
          </div>
          <div className="tile tile-padded">
            <PivotHeat pivot={laboPivot} emptyIcon="bi-eyedropper" emptyText={t('reports.no_exams')} caption={t('reports.tab.labo')} />
          </div>
        </div>
      )}
    </div>
  );
}
