import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import api from '../services/api';
import { intlLocale, useTranslation } from '../i18n';
import { useBranding } from '../components/BrandingProvider';
import LocaleSelector from '../components/LocaleSelector';
import { StatusBadge, type StatusTone } from '../components/StatusBadge';
import { localISODate } from '../lib/localDate';
import { slotDateTime, openSlots } from '../lib/portalSlots';
import { inTz } from '../lib/hospitalTime';
import { EMPTY_PICK, parseBookingLink, reportFunnel, type OpenSlot, type PickedSlot } from '../lib/portalBooking';

/**
 * Patient portal. Booking comes first and needs no account: the patient picks
 * a service, a day and a time (each time belongs to a doctor who is free
 * then), and the texted code only confirms it. Before, the code came first and
 * no free time was visible until after it.
 */
type Step = 'choose' | 'login' | 'otp' | 'dashboard';
type Rdv = { id: number; date_rdv: string; statut: string; motif?: string | null; service_nom?: string | null; medecin_nom?: string | null; medecin_prenom?: string | null };
type Service = { id: number; nom: string };

// Same tones as the staff appointment list.
const STATUS_TONE: Record<string, StatusTone> = {
  planifie: 'neutral', confirme: 'waiting', en_cours: 'progress',
  termine: 'done', annule: 'cancelled', absent: 'cancelled',
};
const errorOf = (err: unknown, fallback: string) => (err as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;
const statusOf = (err: unknown) => (err as { response?: { status?: number } })?.response?.status;
const longDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(intlLocale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

export default function Portail() {
  const { t } = useTranslation();
  const { branding } = useBranding();
  const location = useLocation();
  const wantsList = new URLSearchParams(location.search).has('mes-rdv');

  const [step, setStep] = useState<Step>(wantsList ? 'login' : 'choose');
  const [contact, setContact] = useState('');
  const [code, setCode] = useState('');
  const [token, setToken] = useState('');
  const [patient, setPatient] = useState<{ nom: string; prenom: string } | null>(null);
  const [rdvs, setRdvs] = useState<Rdv[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [slots, setSlots] = useState<OpenSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [pick, setPick] = useState<PickedSlot>(() => parseBookingLink(location.search));
  const [pending, setPending] = useState(false); // a chosen slot waits for the code
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState('');

  const go = (s: Step) => { setError(''); setSuccess(''); setStep(s); };
  const doctorName = (prenom?: string | null, nom?: string | null) => t('common.dr_name', { name: `${prenom ?? ''} ${nom ?? ''}`.trim() });
  const chosen = slots.find(s => s.heure === pick.time && String(s.medecin_id ?? '') === pick.medecin_id);

  const loadSlots = async (date: string, serviceId: string, keep?: { time: string; medecin_id: string }) => {
    setPick(p => ({ ...p, date, service_id: serviceId, time: '', medecin_id: '' }));
    if (!date) { setSlots([]); return; }
    setSlotsLoading(true);
    try {
      const { data } = await api.get<OpenSlot[]>('/portail/disponibilites', { params: { date, service_id: serviceId || undefined } });
      const open = new Set(openSlots(data.map(s => s.heure), date));
      const list = data.filter(s => open.has(s.heure));
      setSlots(list);
      if (keep?.time) {
        const still = list.find(s => s.heure === keep.time && (!keep.medecin_id || String(s.medecin_id ?? '') === keep.medecin_id))
          ?? list.find(s => s.heure === keep.time);
        if (still) setPick(p => ({ ...p, time: still.heure, medecin_id: String(still.medecin_id ?? '') }));
        else setError(t('portal.slot_gone'));
      }
    } catch { setSlots([]); }
    finally { setSlotsLoading(false); }
  };

  useEffect(() => {
    api.get<Service[]>('/portail/services').then(r => setServices(r.data)).catch(() => setServices([]));
    const linked = parseBookingLink(location.search);
    if (linked.date) loadSlots(linked.date, linked.service_id, { time: linked.time, medecin_id: linked.medecin_id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const book = async (authToken: string): Promise<boolean> => {
    try {
      await api.post('/portail/rdv', {
        service_id: pick.service_id || null, medecin_id: pick.medecin_id || null,
        date_rdv: slotDateTime(pick.date, pick.time), motif: pick.motif,
      }, { headers: { Authorization: `Bearer ${authToken}` } });
      const rdvRes = await api.get('/portail/mes-rdv', { headers: { Authorization: `Bearer ${authToken}` } });
      setRdvs(rdvRes.data);
      setPending(false);
      setPick(EMPTY_PICK); setSlots([]);
      go('dashboard');
      setSuccess(t('portal.booked'));
      return true;
    } catch (err) {
      // Taken meanwhile (another patient, another desk): pick again.
      const taken = statusOf(err) === 409;
      go('choose');
      setError(taken ? t('portal.slot_gone') : errorOf(err, t('common.error')));
      if (taken) loadSlots(pick.date, pick.service_id);
      return false;
    }
  };

  const continueBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pick.date || !pick.time) { setError(t('portal.date_time_required')); return; }
    reportFunnel('creneau');
    if (token) {
      setLoading(true);
      await book(token);
      setLoading(false);
      return;
    }
    setPending(true);
    go('login');
  };

  const requestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      await api.post('/portail/request-otp', { contact: contact.trim() });
      reportFunnel('code_demande');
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
      if (pending) { await book(data.token); return; }
      const rdvRes = await api.get('/portail/mes-rdv', { headers: { Authorization: `Bearer ${data.token}` } });
      setRdvs(rdvRes.data);
      go('dashboard');
    } catch (err) { setError(errorOf(err, t('portal.code_wrong'))); }
    finally { setLoading(false); }
  };

  const signOut = () => { setToken(''); setPatient(null); setRdvs([]); setContact(''); setCode(''); setPending(false); go('choose'); };
  const statusLabel = (s: string) => { const k = `appointment.status.${s}`; return t(k) === k ? s : t(k); };

  const errorBox = error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-circle"></i><span>{error}</span></div>;
  const pickSummary = pick.date && pick.time && (
    <div className="portal-pick tile">
      <div>
        <div className="text-xs text-muted">{t('portal.your_choice')}</div>
        <div className="fw-600">{longDay(pick.date)} · {pick.time}</div>
        {chosen?.medecin_nom && <div className="text-sm text-muted">{doctorName(chosen.medecin_prenom, chosen.medecin_nom)}</div>}
      </div>
      <button type="button" className="btn-ghost btn-sm" onClick={() => { setPending(false); go('choose'); }}>{t('portal.change_choice')}</button>
    </div>
  );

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
          {!patient && step === 'choose' && <button type="button" className="btn-ghost btn-sm" onClick={() => { setPending(false); go('login'); }}>{t('landing.my_appointments')}</button>}
          {patient && <button type="button" className="btn-ghost btn-sm" onClick={signOut}><i className="bi bi-box-arrow-right" aria-hidden="true"></i> {t('auth.logout')}</button>}
        </div>
      </header>

      <main className="portal-main">
        {step === 'choose' && (
          <form className="tile tile-padded" onSubmit={continueBooking}>
            <div className="page-header">
              <h1 className="page-title">{t('portal.choose_title')}</h1>
              {patient && <button type="button" className="btn-ghost btn-sm" onClick={() => go('dashboard')}><i className="bi bi-arrow-left" aria-hidden="true"></i> {t('portal.back')}</button>}
            </div>
            <p className="text-muted text-sm mb-2">{t('portal.choose_hint')}</p>
            {errorBox}
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="portal-service">{t('common.service')}</label>
                <select id="portal-service" className="form-select" value={pick.service_id} onChange={e => loadSlots(pick.date, e.target.value)}>
                  <option value="">{t('portal.all_services')}</option>
                  {services.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="portal-date">{t('common.date')}</label>
                <input id="portal-date" type="date" className="form-input input-date" value={pick.date} min={localISODate()} onChange={e => { setError(''); loadSlots(e.target.value, pick.service_id); }} required />
              </div>
            </div>
            {pick.date && (
              <fieldset className="form-group">
                <legend className="form-label">{t('portal.slot')}</legend>
                {slotsLoading ? <p className="text-muted text-sm">{t('landing.slot_loading')}</p>
                  : slots.length === 0 ? <p className="text-muted text-sm">{t('portal.no_slots')}</p> : (
                  <div className="portal-slots">
                    {slots.map(s => {
                      const active = pick.time === s.heure && pick.medecin_id === String(s.medecin_id ?? '');
                      return (
                        <button key={`${s.heure}-${s.medecin_id ?? ''}`} type="button" className={`portal-slot${active ? ' portal-slot-active' : ''}`} aria-pressed={active}
                          onClick={() => { setError(''); setPick({ ...pick, time: s.heure, medecin_id: String(s.medecin_id ?? '') }); }}>
                          <span className="portal-slot-time">{s.heure}</span>
                          {s.medecin_nom && <span className="portal-slot-doctor">{doctorName(s.medecin_prenom, s.medecin_nom)}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </fieldset>
            )}
            <div className="form-group">
              <label className="form-label" htmlFor="portal-motif">{t('portal.reason_optional')}</label>
              <input id="portal-motif" className="form-input" maxLength={500} value={pick.motif} onChange={e => setPick({ ...pick, motif: e.target.value })} placeholder={t('portal.reason_placeholder')} />
            </div>
            <button type="submit" className="btn-primary login-submit" disabled={!pick.date || !pick.time || loading}>
              {loading ? t('portal.booking') : token ? t('portal.confirm_booking') : t('portal.continue')}
            </button>
            {!token && <p className="login-footnote text-xs text-muted">{t('portal.code_next')}</p>}
          </form>
        )}

        {step === 'login' && (
          <form className="tile tile-padded" onSubmit={requestOtp}>
            {pending && pickSummary}
            <div className="login-brand">
              <i className="bi bi-calendar-check login-logo-icon" aria-hidden="true"></i>
              <h1 className="portal-title">{pending ? t('portal.confirm_title') : t('portal.login_title')}</h1>
              <p className="text-muted text-sm">{pending ? t('portal.confirm_hint') : t('portal.login_hint')}</p>
            </div>
            {errorBox}
            <div className="form-group">
              <label className="form-label" htmlFor="portal-contact">{t('portal.contact_label')}</label>
              <input id="portal-contact" className="form-input" autoComplete="tel" value={contact} onChange={e => setContact(e.target.value)} placeholder={t('portal.contact_placeholder')} required autoFocus />
            </div>
            <button type="submit" className="btn-primary login-submit" disabled={!contact.trim() || loading}>{loading ? t('portal.sending') : t('portal.send_code')}</button>
            {!pending && <p className="login-footnote"><button type="button" className="link-button" onClick={() => go('choose')}>{t('portal.book_without_account')}</button></p>}
          </form>
        )}

        {step === 'otp' && (
          <form className="tile tile-padded" onSubmit={verifyOtp}>
            {pending && pickSummary}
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
            <button type="submit" className="btn-primary login-submit" disabled={code.length !== 6 || loading}>
              {loading ? t('portal.verifying') : pending ? t('portal.verify_and_book') : t('portal.verify')}
            </button>
            <p className="login-footnote"><button type="button" className="link-button" onClick={() => go('login')}>{t('portal.change_contact')}</button></p>
          </form>
        )}

        {step === 'dashboard' && (
          <section aria-labelledby="portal-rdvs">
            {success && <div className="notification notification-success mb-2" role="status"><i className="bi bi-check-circle"></i><span>{success}</span></div>}
            <div className="page-header">
              <h1 className="page-title" id="portal-rdvs">{t('portal.my_appointments')}</h1>
              <button type="button" className="btn-primary" onClick={() => go('choose')}><i className="bi bi-plus" aria-hidden="true"></i> {t('portal.new_appointment')}</button>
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
      </main>
    </div>
  );
}
