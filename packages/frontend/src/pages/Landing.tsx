import { Link } from 'react-router-dom';
import { useBranding } from '../components/BrandingProvider';
import { useTranslation } from '../i18n';
import LocaleSelector from '../components/LocaleSelector';

const MODULES = [
  { icon: 'bi-people', key: 'patients' },
  { icon: 'bi-clipboard-pulse', key: 'consultations' },
  { icon: 'bi-eyedropper', key: 'lab' },
  { icon: 'bi-capsule', key: 'pharmacy' },
  { icon: 'bi-cash-coin', key: 'billing' },
  { icon: 'bi-calendar-event', key: 'appointments' },
  { icon: 'bi-hospital', key: 'wards' },
  { icon: 'bi-shield-check', key: 'security' },
];

/** Public front page: staff sign in, patients reach their portal. */
export default function Landing() {
  const { branding } = useBranding();
  const { t } = useTranslation();

  return (
    <div className="landing">
      <header className="landing-header">
        <div className="landing-brand">
          {branding.logo_url
            ? <img src={branding.logo_url} alt="" className="landing-logo" />
            : <i className="bi bi-hospital landing-logo-icon" aria-hidden="true"></i>}
          <span>{branding.nom_etablissement}</span>
        </div>
        <nav className="landing-nav">
          <LocaleSelector />
          <Link to="/portail" className="btn-ghost">{t('landing.patient_space')}</Link>
          <Link to="/login" className="btn-primary">{t('auth.login')}</Link>
        </nav>
      </header>

      <main>
        <section className="landing-hero">
          <p className="landing-kicker">{t('landing.kicker')}</p>
          <h1>{t('landing.title')}</h1>
          <p className="landing-lead">{t('landing.lead')}</p>
          <div className="landing-ctas">
            <Link to="/login" className="btn-primary">{t('landing.staff_cta')} <i className="bi bi-arrow-right" aria-hidden="true"></i></Link>
            <Link to="/portail" className="btn-secondary">{t('landing.patient_cta')}</Link>
          </div>
        </section>

        <section className="landing-section" aria-labelledby="landing-modules">
          <h2 id="landing-modules">{t('landing.modules_title')}</h2>
          <ul className="landing-grid">
            {MODULES.map(m => (
              <li key={m.key} className="landing-card">
                <i className={`bi ${m.icon}`} aria-hidden="true"></i>
                <h3>{t(`landing.module.${m.key}`)}</h3>
                <p>{t(`landing.module.${m.key}_desc`)}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="landing-footer">
        <span>{branding.nom_etablissement}</span>
        <span>{t('landing.footer')}</span>
      </footer>
    </div>
  );
}
