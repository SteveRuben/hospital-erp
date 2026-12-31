import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  getMedecin, getMedecinAgenda, saveMedecinDisponibilites,
  addMedecinException, deleteMedecinException,
  type DispoSlot, type AgendaException,
} from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { useConfirm } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import { intlLocale, t } from '../i18n';
import { inTz } from '../lib/hospitalTime';

// 0=dimanche … 6=samedi (convention Date.getDay()). Affichés lundi → dimanche.
const DAYS = [1, 2, 3, 4, 5, 6, 0];
// 7 January 2024 was a Sunday: day n of that week has getDay() === n.
const dayName = (d: number) => {
  const name = new Date(2024, 0, 7 + d).toLocaleDateString(intlLocale(), { weekday: 'long' });
  return name.charAt(0).toUpperCase() + name.slice(1);
};
const EMPTY_EX = { date: '', type: 'absence' as 'absence' | 'presence', heure_debut: '', heure_fin: '', motif: '' };
const errorOf = (err: unknown) => (err as { response?: { data?: { error?: string } } }).response?.data?.error;

export default function AgendaMedecin() {
  const { id } = useParams();
  const medecinId = Number(id);
  const { showSnackbar } = useSnackbar();
  const { confirm } = useConfirm();

  const [medecinNom, setMedecinNom] = useState('');
  const [slots, setSlots] = useState<DispoSlot[]>([]);
  const [exceptions, setExceptions] = useState<AgendaException[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [exForm, setExForm] = useState(EMPTY_EX);

  useEffect(() => { void load(); }, [id]);

  const load = async () => {
    try {
      const [m, a] = await Promise.all([getMedecin(medecinId), getMedecinAgenda(medecinId)]);
      const md = m.data as { prenom?: string; nom?: string };
      setMedecinNom(`${md.prenom ?? ''} ${md.nom ?? ''}`.trim());
      setSlots(a.data.disponibilites);
      setExceptions(a.data.exceptions);
      setDirty(false);
    } catch { showSnackbar(t('agenda.load_error'), 'error'); }
    finally { setLoading(false); }
  };

  const edit = (next: (s: DispoSlot[]) => DispoSlot[]) => { setSlots(next); setDirty(true); };
  const addSlot = (jour: number) => edit(s => [...s, { jour_semaine: jour, heure_debut: '09:00', heure_fin: '17:00' }]);
  const removeSlot = (idx: number) => edit(s => s.filter((_, i) => i !== idx));
  const updateSlot = (idx: number, field: 'heure_debut' | 'heure_fin', value: string) =>
    edit(s => s.map((sl, i) => (i === idx ? { ...sl, [field]: value } : sl)));

  // A range that ends before it starts would silently block every booking that day.
  const badSlot = slots.some(s => s.heure_debut && s.heure_fin && s.heure_fin <= s.heure_debut);

  const saveDispos = async () => {
    if (badSlot) { showSnackbar(t('agenda.bad_range'), 'warning'); return; }
    setSaving(true);
    try { await saveMedecinDisponibilites(medecinId, slots); setDirty(false); showSnackbar(t('agenda.saved'), 'success'); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
    finally { setSaving(false); }
  };

  const addException = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exForm.date) { showSnackbar(t('agenda.date_required'), 'warning'); return; }
    if (exForm.heure_debut && exForm.heure_fin && exForm.heure_fin <= exForm.heure_debut) { showSnackbar(t('agenda.bad_range'), 'warning'); return; }
    try {
      await addMedecinException(medecinId, {
        date: exForm.date, type: exForm.type,
        heure_debut: exForm.heure_debut || undefined,
        heure_fin: exForm.heure_fin || undefined,
        motif: exForm.motif || undefined,
      });
      setExForm(EMPTY_EX);
      showSnackbar(t('agenda.exception_added'), 'success');
      void load();
    } catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  const removeException = async (ex: AgendaException) => {
    if (!(await confirm({ message: t('agenda.exception_delete_confirm', { date: new Date(ex.date).toLocaleDateString(intlLocale(), inTz()) }), variant: 'danger' }))) return;
    try { await deleteMedecinException(medecinId, ex.id); void load(); }
    catch (err) { showSnackbar(errorOf(err) || t('common.save_error'), 'error'); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/medecins">{t('doctors.title')}</Link><span className="breadcrumb-separator">/</span>
        <span>{t('agenda.crumb')}</span>
      </nav>
      <div className="page-header">
        <h1 className="page-title">{t('agenda.title', { name: medecinNom })}</h1>
        <Link className="btn-secondary" to="/app/medecins">{t('agenda.back')}</Link>
      </div>

      <section className="tile tile-padded mb-3">
        <h2 className="section-subtitle">{t('agenda.weekly')}</h2>
        <p className="text-muted text-small mb-2">{t('agenda.weekly_hint')}</p>
        {DAYS.map(d => {
          const daySlots = slots.map((s, i) => ({ s, i })).filter(x => x.s.jour_semaine === d);
          return (
            <div key={d} className="agenda-day">
              <div className="agenda-day-name">{dayName(d)}</div>
              <div className="agenda-day-slots">
                {daySlots.length === 0 && <span className="text-muted text-small">{t('agenda.absent')}</span>}
                {daySlots.map(({ s, i }) => {
                  const bad = s.heure_fin <= s.heure_debut;
                  return (
                    <div key={i} className="agenda-slot">
                      <label className="sr-only" htmlFor={`sl-${i}-a`}>{t('agenda.from')}</label>
                      <input id={`sl-${i}-a`} type="time" className="form-input time-input" value={s.heure_debut} onChange={e => updateSlot(i, 'heure_debut', e.target.value)} aria-invalid={bad} />
                      <span aria-hidden="true">—</span>
                      <label className="sr-only" htmlFor={`sl-${i}-b`}>{t('agenda.to')}</label>
                      <input id={`sl-${i}-b`} type="time" className="form-input time-input" value={s.heure_fin} onChange={e => updateSlot(i, 'heure_fin', e.target.value)} aria-invalid={bad} />
                      <button className="btn-icon" title={t('agenda.remove_slot')} aria-label={t('agenda.remove_slot')} onClick={() => removeSlot(i)}><i className="bi bi-x-lg"></i></button>
                      {bad && <span className="text-danger text-small">{t('agenda.bad_range')}</span>}
                    </div>
                  );
                })}
                <button className="btn-ghost btn-sm" onClick={() => addSlot(d)}><i className="bi bi-plus"></i> {t('agenda.add_slot')}</button>
              </div>
            </div>
          );
        })}
        <div className="form-actions-inline">
          {dirty && <span className="text-warning text-small">{t('agenda.unsaved')}</span>}
          <button className="btn-primary" onClick={saveDispos} disabled={saving || badSlot}>{saving ? t('common.saving') : t('agenda.save')}</button>
        </div>
      </section>

      <section className="tile tile-padded">
        <h2 className="section-subtitle">{t('agenda.exceptions')}</h2>
        <p className="text-muted text-small mb-2">{t('agenda.exceptions_hint')}</p>
        <form className="filter-grid mb-2" onSubmit={addException}>
          <div className="form-group form-group-flush">
            <label className="form-label" htmlFor="ex-date">{t('common.date')} *</label>
            <input id="ex-date" type="date" className="form-input" value={exForm.date} onChange={e => setExForm({ ...exForm, date: e.target.value })} required />
          </div>
          <div className="form-group form-group-flush">
            <label className="form-label" htmlFor="ex-type">{t('common.type')}</label>
            <select id="ex-type" className="form-select" value={exForm.type} onChange={e => setExForm({ ...exForm, type: e.target.value as 'absence' | 'presence' })}>
              <option value="absence">{t('agenda.type.absence')}</option>
              <option value="presence">{t('agenda.type.presence_long')}</option>
            </select>
          </div>
          <div className="form-group form-group-flush">
            <label className="form-label" htmlFor="ex-a">{t('agenda.from_optional')}</label>
            <input id="ex-a" type="time" className="form-input" value={exForm.heure_debut} onChange={e => setExForm({ ...exForm, heure_debut: e.target.value })} />
          </div>
          <div className="form-group form-group-flush">
            <label className="form-label" htmlFor="ex-b">{t('agenda.to_optional')}</label>
            <input id="ex-b" type="time" className="form-input" value={exForm.heure_fin} onChange={e => setExForm({ ...exForm, heure_fin: e.target.value })} />
          </div>
          <div className="form-group form-group-flush">
            <label className="form-label" htmlFor="ex-why">{t('agenda.reason_optional')}</label>
            <input id="ex-why" type="text" className="form-input" value={exForm.motif} onChange={e => setExForm({ ...exForm, motif: e.target.value })} placeholder={t('agenda.reason_placeholder')} />
          </div>
          <button type="submit" className="btn-primary"><i className="bi bi-plus"></i> {t('agenda.add')}</button>
        </form>
        <table className="data-table">
          <thead><tr><th>{t('common.date')}</th><th>{t('common.type')}</th><th>{t('agenda.hours')}</th><th>{t('agenda.reason')}</th><th><span className="sr-only">{t('common.actions')}</span></th></tr></thead>
          <tbody>
            {exceptions.map(ex => (
              <tr key={ex.id}>
                <td>{new Date(ex.date).toLocaleDateString(intlLocale(), inTz())}</td>
                <td><StatusBadge tone={ex.type === 'absence' ? 'urgent' : 'done'}>{t(`agenda.type.${ex.type}`)}</StatusBadge></td>
                <td>{ex.heure_debut && ex.heure_fin ? `${ex.heure_debut}–${ex.heure_fin}` : t('agenda.all_day')}</td>
                <td>{ex.motif || '-'}</td>
                <td><button className="btn-icon" onClick={() => removeException(ex)} title={t('common.delete')} aria-label={t('common.delete')}><i className="bi bi-trash"></i></button></td>
              </tr>
            ))}
            {exceptions.length === 0 && <tr><td colSpan={5} className="table-empty">{t('agenda.no_exceptions')}</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
