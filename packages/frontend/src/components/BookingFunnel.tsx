import { useEffect, useState } from 'react';
import api from '../services/api';
import { useTranslation } from '../i18n';

type Step = 'accueil' | 'creneau' | 'code_demande' | 'confirme';
const STEPS: Step[] = ['accueil', 'creneau', 'code_demande', 'confirme'];
type Totals = Record<Step, number>;

/** Share of `part` in `whole`, as a whole percent; 0 when nothing to compare. */
export const pct = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/**
 * Online booking funnel over the last 30 days: front-page visits → time chosen
 * → code requested → appointment booked. Counters only (no visitor data).
 * Admins only: the endpoint refuses everyone else, and the tile hides itself.
 */
export default function BookingFunnel() {
  const { t } = useTranslation();
  const [total, setTotal] = useState<Totals | null>(null);

  useEffect(() => {
    api.get<{ total: Totals }>('/portail/funnel', { params: { jours: 30 } })
      .then(r => setTotal(r.data.total))
      .catch(() => setTotal(null));
  }, []);

  if (!total) return null;
  const max = Math.max(total.accueil, 1);

  return (
    <section className="tile tile-padded mb-2" aria-labelledby="rep-funnel">
      <div className="d-flex justify-between flex-wrap gap-2 mb-2">
        <h2 className="section-subtitle" id="rep-funnel">{t('reports.funnel.title')}</h2>
        <span className="text-xs text-muted">{t('reports.funnel.period')}</span>
      </div>
      {total.accueil === 0 && total.confirme === 0 ? <p className="text-muted text-sm">{t('reports.funnel.empty')}</p> : (
        <>
          <ol className="bar-list">
            {STEPS.map((s, i) => (
              <li key={s} className="bar-row">
                <div className="bar-row-head">
                  <span>{t(`reports.funnel.${s}`)}</span>
                  <span className="fw-600">
                    {total[s]}
                    {i > 0 && <span className="text-xs text-muted"> · {t('reports.funnel.of_previous', { pct: pct(total[s], total[STEPS[i - 1]]) })}</span>}
                  </span>
                </div>
                <div className="bar-track" aria-hidden="true"><div className={`bar-fill ${s === 'confirme' ? 'bar-success' : 'bar-accent'}`} style={{ width: `${Math.min(100, (total[s] / max) * 100)}%` }}></div></div>
              </li>
            ))}
          </ol>
          <p className="text-sm mt-1">{t('reports.funnel.rate')} : <strong>{pct(total.confirme, total.accueil)} %</strong></p>
        </>
      )}
    </section>
  );
}
