import { useState, useEffect, useContext } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { createUser, getUsers, getFacilitiesAll } from '../services/api';
import api from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { PasswordChecklist } from '../components/PasswordChecklist';
import { passwordValid } from '../lib/passwordRules';
import { assignableRoles } from '../lib/roles';
import { AuthContext } from '../App';
import type { User } from '../types';
import { t } from '../i18n';

const USERNAME = /^[a-zA-Z0-9_]{3,100}$/; // same rule as the API (createUserSchema)

export default function UtilisateurForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;
  const { showSnackbar } = useSnackbar();
  const { user: currentUser } = useContext(AuthContext);
  const isSuper = currentUser?.role === 'super_admin';
  const [form, setForm] = useState({ username: '', password: '', role: 'reception', nom: '', prenom: '', telephone: '', facility_id: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [facilities, setFacilities] = useState<Array<{ id: number; nom: string }>>([]);

  useEffect(() => {
    Promise.all([
      isEdit ? getUsers() : Promise.resolve(null),
      isSuper && !isEdit ? getFacilitiesAll() : Promise.resolve(null),
    ]).then(([usersRes, facRes]) => {
      if (facRes?.data) setFacilities(facRes.data);
      if (isEdit && usersRes) {
        const u = (usersRes.data as User[]).find(x => x.id === Number(id));
        if (u) setForm(f => ({ ...f, username: u.username || '', role: u.role || 'reception', nom: u.nom || '', prenom: u.prenom || '', telephone: u.telephone || '' }));
        else setError(t('users.not_found'));
      }
    }).catch(() => setError(t('common.load_error'))).finally(() => setLoading(false));
  }, [id, isEdit, isSuper]);

  const usernameOk = isEdit || USERNAME.test(form.username);
  const canSubmit = isEdit || (usernameOk && passwordValid(form.password));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setError(''); setSaving(true);
    try {
      if (isEdit) {
        // The password is changed from the list (reset), never here: the
        // update route ignored it, so a "new password" typed here was lost.
        await api.put(`/auth/users/${id}`, { role: form.role, nom: form.nom || null, prenom: form.prenom || null, telephone: form.telephone || null });
      } else {
        const payload: Record<string, unknown> = {
          username: form.username, password: form.password, role: form.role,
          nom: form.nom || undefined, prenom: form.prenom || undefined, telephone: form.telephone || undefined,
        };
        if (isSuper && form.facility_id) payload.facility_id = Number(form.facility_id);
        await createUser(payload);
      }
      showSnackbar(isEdit ? t('users.saved') : t('users.created'), 'success');
      navigate('/app/utilisateurs');
    } catch (err) { setError((err as { response?: { data?: { error?: string } } }).response?.data?.error || t('common.save_error')); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;
  const title = isEdit ? t('users.edit_title') : t('users.new');
  const roles = assignableRoles(currentUser?.role);

  return (
    <div>
      <nav className="breadcrumb">
        <a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span>
        <Link to="/app/utilisateurs">{t('users.crumb')}</Link><span className="breadcrumb-separator">/</span>
        <span>{title}</span>
      </nav>
      <div className="page-header"><h1 className="page-title">{title}</h1></div>

      {error && <div className="notification notification-error mb-2" role="alert"><i className="bi bi-exclamation-triangle"></i><span>{error}</span></div>}

      <div className="tile tile-roomy">
        <form onSubmit={handleSubmit}>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="uf-username">{t('users.username')} *</label>
              <input id="uf-username" type="text" className="form-input" autoComplete="off" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} required readOnly={isEdit} autoFocus={!isEdit}
                placeholder={t('users.username_placeholder')} aria-invalid={!usernameOk && form.username !== ''} aria-describedby="uf-username-hint" />
              <p id="uf-username-hint" className="text-muted text-small">{isEdit ? t('users.username_locked') : t('users.username_rule')}</p>
            </div>
            {isEdit ? (
              <div className="form-group">
                <span className="form-label">{t('users.password')}</span>
                <p className="text-muted text-small">{t('users.password_from_list')}</p>
              </div>
            ) : (
              <div className="form-group">
                <label className="form-label" htmlFor="uf-pwd">{t('users.password')} *</label>
                <div className="input-reveal">
                  <input id="uf-pwd" type={showPwd ? 'text' : 'password'} autoComplete="new-password" className="form-input" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} required />
                  <button type="button" className="btn-icon" onClick={() => setShowPwd(!showPwd)} aria-pressed={showPwd} title={showPwd ? t('users.hide_password') : t('users.show_password')} aria-label={showPwd ? t('users.hide_password') : t('users.show_password')}>
                    <i className={`bi ${showPwd ? 'bi-eye-slash' : 'bi-eye'}`}></i>
                  </button>
                </div>
                <PasswordChecklist password={form.password} />
              </div>
            )}
          </div>

          <div className="grid-3">
            <div className="form-group"><label className="form-label" htmlFor="uf-nom">{t('doctors.last_name')}</label><input id="uf-nom" type="text" className="form-input" value={form.nom} onChange={e => setForm({ ...form, nom: e.target.value })} /></div>
            <div className="form-group"><label className="form-label" htmlFor="uf-prenom">{t('doctors.first_name')}</label><input id="uf-prenom" type="text" className="form-input" value={form.prenom} onChange={e => setForm({ ...form, prenom: e.target.value })} /></div>
            <div className="form-group"><label className="form-label" htmlFor="uf-tel">{t('billing.phone')}</label><input id="uf-tel" type="tel" className="form-input" value={form.telephone} onChange={e => setForm({ ...form, telephone: e.target.value })} /></div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="uf-role">{t('users.role')} *</label>
            <select id="uf-role" className="form-select" value={form.role} onChange={e => setForm({ ...form, role: e.target.value as User['role'] })} required aria-describedby="uf-role-desc">
              {roles.map(r => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
            </select>
            <p id="uf-role-desc" className="text-muted text-small">{t(`roles.${form.role}.desc`)}</p>
          </div>

          {isSuper && !isEdit && (
            <div className="form-group">
              <label className="form-label" htmlFor="uf-fac">{t('facilities.title')}</label>
              <select id="uf-fac" className="form-select" value={form.facility_id} onChange={e => setForm({ ...form, facility_id: e.target.value })}>
                <option value="">{t('users.no_facility')}</option>
                {facilities.map(f => <option key={f.id} value={f.id}>{f.nom}</option>)}
              </select>
            </div>
          )}

          <div className="form-actions-ruled">
            <button type="button" className="btn-secondary" onClick={() => navigate('/app/utilisateurs')}>{t('common.cancel')}</button>
            <button type="submit" className="btn-primary" disabled={saving || !canSubmit}>{saving ? t('common.saving') : isEdit ? t('common.save') : t('users.create')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
