import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { intlLocale, useTranslation } from '../i18n';
import { useBranding } from '../components/BrandingProvider';
import LocaleSelector from '../components/LocaleSelector';
import { StatusBadge, type StatusTone } from '../components/StatusBadge';
import { localISODate } from '../lib/localDate';
import { slotDateTime, openSlots } from '../lib/portalSlots';
import { inTz } from '../lib/hospitalTime';

type Step = 'login' | 'otp' | 'dashboard' | 'book';
type Rdv = { id: number; date_rdv: string; statut: string; motif?: string | null; service_nom?: string | null; medecin_nom?: string | null; medecin_prenom?: string | null };
type Option = { id: number; nom: string; prenom?: string; specialite?: string | null };

// Same tones as the staff appointment list.
const STATUS_TONE: Record<string, StatusTone> = {
  planifie: 'neutral', confirme: 'waiting', en_cours: 'progress',
  termine: 'done', annule: 'cancelled', absent: 'cancelled',
};
const EMPTY_BOOKING = { service_id: '', medecin_id: '', date: '', time: '', motif: '' };
const errorOf = (err: unknown, fallback: string) => (err as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;

export default function Portail() {
  const { t } = useTranslation();
  const { branding } = useBranding();
  const [step, setStep] = useState<Step>('login');
  const [contact, setContact] = useState('');
  const [code, setCode] = useState('');
  const [token, setToken] = useState('');
  const [patient, setPatient] = useState<{ nom: string; prenom: string } | null>(null);
  const [rdvs, setRdvs] = useState<Rdv[]>([]);
  const [services, setServices] = useState<Option[]>([]);
  const [medecins, setMedecins] = useState<Option[]>([]);
  const [slots, setSlots] = useState<string[]>([]);
  const [bookForm, setBookForm] = useState(EMPTY_BOOKING);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState('');

  const auth = () => ({ headers: { Authorization: `Bearer ${token}` } });
  const go = (s: Step) => { setError(''); setSuccess(''); setStep(s); };

  const requestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      await api.post('/portail/request-otp', { contact: contact.trim() });
      setCode('');
      go('otp');
    } catch (err) { setError(errorOf(err, t('common.error'))); }
    finally { setLoading(false); }
  };

  const verifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      const { data } = await api.post('/portail/verify-otp', { contact: contact.trim(), code });
      setToken(data.token); setPatient(data.patient);
      const headers = { headers: { Authorization: `Bearer ${data.token}` } };
      const [rdvRes, srvRes, medRes] = await Promise.all([
        api.get('/portail/mes-rdv', headers), api.get('/portail/services'), api.get('/portail/medecins'),
      ]);
      setRdvs(rdvRes.data); setServices(srvRes.data); setMedecins(medRes.data);
      go('dashboard');
    } catch (err) { setError(errorOf(err, t('portal.code_wrong'))); }
    finally { setLoading(false); }
  };

  const loadSlots = async (date: string, serviceId: string) => {
    setBookForm(f => ({ ...f, date, service_id: serviceId, time: '' }));
    if (!date) { setSlots([]); return; }
    try {
      const { data } = await api.get('/portail/creneaux', { params: { date, service_id: serviceId || undefined } });
      setSlots(openSlots(data, date));
    } catch { setSlots([]); }
  };

  const bookRdv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookForm.date || !bookForm.time) { setError(t('portal.date_time_required')); return; }
    setError(''); setLoading(true);
    try {
      await api.post('/portail/rdv', {
        service_id: bookForm.service_id || null, medecin_id: bookForm.medecin_id || null,
        date_rdv: slotDateTime(bookForm.date, bookForm.time), motif: bookForm.motif,
      }, auth());
      const rdvRes = await api.get('/portail/mes-rdv', auth());
      setRdvs(rdvRes.data);
      setBookForm(EMPTY_BOOKING); setSlots([]);
      go('dashboard');
      setSuccess(t('portal.booked'));
    } catch (err) { setError(errorOf(err, t('common.error'))); }
    finally { setLoading(false); }
  };

  const signOut = () => { setToken(''); setPatient(null); setRdvs([]); setContact(''); setCode(''); go('login'); };

  const statusLabel = (s: string) => { const k = `appointment.status.${s}`; return t(k) === k ? s : t(k); };
  const doctorName = (prenom?: string | null, nom?: string | null) => t('common.dr_name', { name: `${prenom ?? ''} ${nom ?? ''}`.trim() });

  const errorBox = error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-circle"></i><span>{error}</span></div>;

  return (
    <div className="portal">
      <header className="portal-header">
        <Link to="/" className="portal-brand">
          {branding.logo_url ? <img src={branding.logo_url} alt="" className="landing-logo" /> : <i className="bi bi-hospital" aria-hidden="true"></i>}
          <span>{branding.nom_etablissement}</span>
          <span className="portal-brand-sub">{t('portal.title')}</span>
        </Link>
        <div className="portal-header-end">
          <LocaleSelector />
          {patient && <button type="button" className="btn-ghost btn-sm" onClick={signOut}><i className="bi bi-box-arrow-right" aria-hidden="true"></i> {t('auth.logout')}</button>}
        </div>
      </header>

      <main className="portal-main">
        {step === 'login' && (
          <form className="tile tile-padded" onSubmit={requestOtp}>
            <div className="login-brand">
              <i className="bi bi-calendar-check login-logo-icon" aria-hidden="true"></i>
              <h1 className="portal-title">{t('portal.login_title')}</h1>
              <p className="text-muted text-sm">{t('portal.login_hint')}</p>
            </div>
            {errorBox}
            <div className="form-group">
              <label className="form-label" htmlFor="portal-contact">{t('portal.contact_label')}</label>
              <input id="portal-contact" className="form-input" autoComplete="tel" value={contact} onChange={e => setContact(e.target.value)} placeholder={t('portal.contact_placeholder')} required autoFocus />
            </div>
            <button type="submit" className="btn-primary login-submit" disabled={!contact.trim() || loading}>{loading ? t('portal.sending') : t('portal.send_code')}</button>
          </form>
        )}

        {step === 'otp' && (
          <form className="tile tile-padded" onSubmit={verifyOtp}>
            <div className="login-brand">
              <i className="bi bi-shield-lock login-logo-icon" aria-hidden="true"></i>
              <h1 className="portal-title">{t('portal.verify_title')}</h1>
              <p className="text-muted text-sm">{t('portal.code_sent', { contact: contact.trim() })}</p>
            </div>
            {errorBox}
            <div className="form-group">
              <label className="form-label" htmlFor="portal-code">{t('portal.code_label')}</label>
              <input id="portal-code" className="form-input portal-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus />
            </div>
            <button type="submit" className="btn-primary login-submit" disabled={code.length !== 6 || loading}>{loading ? t('portal.verifying') : t('portal.verify')}</button>
            <p className="login-footnote"><button type="button" className="link-button" onClick={() => go('login')}>{t('portal.change_contact')}</button></p>
          </form>
        )}

        {step === 'dashboard' && (
          <section aria-labelledby="portal-rdvs">
            {success && <div className="notification notification-success mb-2" role="status"><i className="bi bi-check-circle"></i><span>{success}</span></div>}
            <div className="page-header">
              <h1 className="page-title" id="portal-rdvs">{t('portal.my_appointments')}</h1>
              <button type="button" className="btn-primary" onClick={() => go('book')}><i className="bi bi-plus" aria-hidden="true"></i> {t('portal.new_appointment')}</button>
            </div>
            {rdvs.length === 0 ? (
              <div className="tile empty-panel">
                <i className="bi bi-calendar-x" aria-hidden="true"></i>
                <p>{t('portal.no_appointments')}</p>
              </div>
            ) : (
              <ul className="portal-rdv-list">
                {rdvs.map(r => (
                  <li key={r.id} className="tile portal-rdv">
                    <div>
                      <div className="fw-600">{new Date(r.date_rdv).toLocaleDateString(intlLocale(), inTz({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</div>
                      <div className="text-sm text-muted">
                        {new Date(r.date_rdv).toLocaleTimeString(intlLocale(), inTz({ hour: '2-digit', minute: '2-digit' }))} — {r.service_nom || t('portal.consultation')}
                        {r.medecin_nom ? ` • ${doctorName(r.medecin_prenom, r.medecin_nom)}` : ''}
                      </div>
                      {r.motif && <div className="text-xs text-muted mt-1">{r.motif}</div>}
                    </div>
                    <StatusBadge tone={STATUS_TONE[r.statut] ?? 'neutral'}>{statusLabel(r.statut)}</StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {step === 'book' && (
          <form className="tile tile-padded" onSubmit={bookRdv}>
            <div className="page-header">
              <h1 className="page-title">{t('portal.new_appointment')}</h1>
              <button type="button" className="btn-ghost btn-sm" onClick={() => go('dashboard')}><i className="bi bi-arrow-left" aria-hidden="true"></i> {t('portal.back')}</button>
            </div>
            {errorBox}
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="portal-service">{t('common.service')}</label>
                <select id="portal-service" className="form-select" value={bookForm.service_id} onChange={e => loadSlots(bookForm.date, e.target.value)}>
                  <option value="">{t('common.select')}</option>
                  {services.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="portal-doctor">{t('portal.doctor_optional')}</label>
                <select id="portal-doctor" className="form-select" value={bookForm.medecin_id} onChange={e => setBookForm({ ...bookForm, medecin_id: e.target.value })}>
                  <option value="">{t('portal.no_preference')}</option>
                  {medecins.map(m => <option key={m.id} value={m.id}>{doctorName(m.prenom, m.nom)}{m.specialite ? ` — ${m.specialite}` : ''}</option>)}
                </select>
              </div>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="portal-date">{t('common.date')}</label>
              <input id="portal-date" type="date" className="form-input input-date" value={bookForm.date} min={localISODate()} onChange={e => loadSlots(e.target.value, bookForm.service_id)} required />
            </div>
            {bookForm.date && (
              <fieldset className="form-group">
                <legend className="form-label">{t('portal.slot')}</legend>
                {slots.length === 0 ? <p className="text-muted text-sm">{t('portal.no_slots')}</p> : (
                  <div className="portal-slots">
                    {slots.map(s => (
                      <button key={s} type="button" className={`portal-slot${bookForm.time === s ? ' portal-slot-active' : ''}`} aria-pressed={bookForm.time === s} onClick={() => setBookForm({ ...bookForm, time: s })}>{s}</button>
                    ))}
                  </div>
                )}
              </fieldset>
            )}
            <div className="form-group">
              <label className="form-label" htmlFor="portal-motif">{t('portal.reason_optional')}</label>
              <input id="portal-motif" className="form-input" maxLength={500} value={bookForm.motif} onChange={e => setBookForm({ ...bookForm, motif: e.target.value })} placeholder={t('portal.reason_placeholder')} />
            </div>
            <button type="submit" className="btn-primary login-submit" disabled={!bookForm.date || !bookForm.time || loading}>{loading ? t('portal.booking') : t('portal.confirm_booking')}</button>
          </form>
        )}
      </main>
    </div>
  );
}
