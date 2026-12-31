import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { useBranding } from '../components/BrandingProvider';
import { intlLocale, useTranslation } from '../i18n';
import LocaleSelector from '../components/LocaleSelector';
import { bookingLink, reportFunnel, type NextSlot } from '../lib/portalBooking';

type Service = { id: number; nom: string };

/** A date-only YYYY-MM-DD as "lundi 4 janvier", whatever the device's zone. */
const longDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(intlLocale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/**
 * The hospital's public front page. Its visitors are patients: it leads with
 * booking — the next real free slot and one button — then services, how it
 * works and contact. Staff sign in from the header.
 *
 * Search engines and assistants get the same content in the HTML itself
 * (filled in by the server, services/seo.ts); this page replaces it on load.
 */
export default function Landing() {
  const { branding } = useBranding();
  const { t } = useTranslation();
  const [next, setNext] = useState<NextSlot | null | undefined>(undefined); // undefined: loading
  const [services, setServices] = useState<Service[]>([]);

  useEffect(() => {
    reportFunnel('accueil');
    api.get<NextSlot | null>('/portail/prochain-creneau').then(r => setNext(r.data)).catch(() => setNext(null));
    api.get<Service[]>('/portail/services').then(r => setServices(r.data)).catch(() => setServices([]));
  }, []);

  const doctor = next?.medecin_nom ? t('common.dr_name', { name: `${next.medecin_prenom ?? ''} ${next.medecin_nom}`.trim() }) : '';
  const contactLine = [branding.adresse, branding.ville].filter(Boolean).join(', ');
  const hasContact = !!(contactLine || branding.telephone || branding.email);

  return (
    <div className="landing">
      <header className="landing-header">
        <div className="landing-brand">
          {branding.logo_url
            ? <img src={branding.logo_url} alt="" className="landing-logo" />
            : <i className="bi bi-hospital landing-logo-icon" aria-hidden="true"></i>}
          <span>{branding.nom_etablissement}</span>
        </div>
        <nav className="landing-nav" aria-label={t('landing.nav_label')}>
          <LocaleSelector />
          <Link to="/portail?mes-rdv=1" className="btn-ghost">{t('landing.my_appointments')}</Link>
          <Link to="/login" className="btn-ghost landing-staff-link">{t('landing.staff_space')}</Link>
        </nav>
      </header>

      <main>
        <section className="landing-hero">
          <p className="landing-kicker">{t('landing.kicker')}</p>
          <h1>{t('landing.title', { name: branding.nom_etablissement })}</h1>
          <p className="landing-lead">{t('landing.lead')}</p>

          <div className="landing-slot tile" aria-live="polite">
            {next === undefined && <p className="text-muted text-sm">{t('landing.slot_loading')}</p>}
            {next && (
              <>
                <p className="landing-slot-label">{t('landing.next_slot')}</p>
                <p className="landing-slot-when">
                  <span>{longDay(next.date)}</span> · <strong>{next.heure}</strong>
                </p>
                {doctor && <p className="landing-slot-doctor">{doctor}{next.specialite ? ` — ${next.specialite}` : ''}</p>}
                <div className="landing-ctas">
                  <Link to={bookingLink({ date: next.date, heure: next.heure, medecin_id: next.medecin_id })} className="btn-primary">
                    {t('landing.book_this')} <i className="bi bi-arrow-right" aria-hidden="true"></i>
                  </Link>
                  <Link to="/portail" className="btn-secondary">{t('landing.other_slot')}</Link>
                </div>
              </>
            )}
            {next === null && (
              <div className="landing-ctas">
                <Link to="/portail" className="btn-primary">{t('landing.choose_slot')} <i className="bi bi-arrow-right" aria-hidden="true"></i></Link>
              </div>
            )}
          </div>

          <ul className="landing-trust">
            <li><i className="bi bi-phone" aria-hidden="true"></i>{t('landing.trust_sms')}</li>
            {next?.medecin_id && <li><i className="bi bi-calendar-check" aria-hidden="true"></i>{t('landing.trust_reserved')}</li>}
            <li><i className="bi bi-shield-lock" aria-hidden="true"></i>{t('landing.trust_private')}</li>
          </ul>
        </section>

        {services.length > 0 && (
          <section className="landing-section" aria-labelledby="landing-services">
            <h2 id="landing-services">{t('landing.services_title')}</h2>
            <ul className="landing-chips">
              {services.map(s => (
                <li key={s.id}><Link to={`/portail?service=${s.id}`} className="landing-chip">{s.nom}</Link></li>
              ))}
            </ul>
          </section>
        )}

        <section className="landing-section landing-section-plain" aria-labelledby="landing-how">
          <h2 id="landing-how">{t('landing.how_title')}</h2>
          <ol className="landing-steps">
            <li><i className="bi bi-calendar-week" aria-hidden="true"></i><span>{t('landing.step_choose')}</span></li>
            <li><i className="bi bi-chat-dots" aria-hidden="true"></i><span>{t('landing.step_code')}</span></li>
            <li><i className="bi bi-check2-circle" aria-hidden="true"></i><span>{t('landing.step_done')}</span></li>
          </ol>
        </section>

        {hasContact && (
          <section className="landing-section" aria-labelledby="landing-contact">
            <h2 id="landing-contact">{t('landing.contact_title')}</h2>
            <address className="landing-contact">
              {contactLine && <span><i className="bi bi-geo-alt" aria-hidden="true"></i>{contactLine}</span>}
              {branding.telephone && <a href={`tel:${branding.telephone.replace(/\s+/g, '')}`}><i className="bi bi-telephone" aria-hidden="true"></i>{branding.telephone}</a>}
              {branding.email && <a href={`mailto:${branding.email}`}><i className="bi bi-envelope" aria-hidden="true"></i>{branding.email}</a>}
            </address>
          </section>
        )}
      </main>

      <footer className="landing-footer">
        <span>{branding.nom_etablissement}</span>
        <span>{t('landing.footer')}</span>
      </footer>
    </div>
  );
}
