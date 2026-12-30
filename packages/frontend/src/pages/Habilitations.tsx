import { useState, useEffect } from 'react';
import { getHabilitations, updateHabilitation, getMenuConfig, updateMenuItem, updateMenuOrder } from '../services/api';
import { useSnackbar } from '../components/Snackbar';
import { StatusBadge } from '../components/StatusBadge';
import { ROLES, ROLE_TAG } from '../lib/roles';
import { t } from '../i18n';

// super_admin, like admin, always has every module: not configurable here.
// Nurses and heads of division were missing from the matrix.
const MATRIX_ROLES = ROLES.filter(r => r !== 'super_admin');

interface Hab { id: number; role: string; module: string; acces: boolean }
interface MenuItem { id: number; groupe: string; groupe_ordre: number; module: string; label: string; icon: string; path: string; ordre: number; actif: boolean }

export default function Habilitations() {
  const { showSnackbar } = useSnackbar();
  const [tab, setTab] = useState<'permissions' | 'menu' | 'resume'>('permissions');
  const [habs, setHabs] = useState<Hab[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');

  useEffect(() => { void loadData(); }, []);

  const loadData = async () => {
    try {
      const [h, m] = await Promise.all([getHabilitations(), getMenuConfig(true)]);
      setHabs(h.data); setMenuItems(m.data);
    } catch { showSnackbar(t('common.load_error'), 'error'); }
    finally { setLoading(false); }
  };
  const fail = () => showSnackbar(t('common.save_error'), 'error');

  const toggleAccess = async (role: string, module: string, current: boolean) => {
    setSaving(`${role}-${module}`);
    try {
      await updateHabilitation({ role, module, acces: !current });
      setHabs(prev => prev.some(h => h.role === role && h.module === module)
        ? prev.map(h => h.role === role && h.module === module ? { ...h, acces: !current } : h)
        : [...prev, { id: -1, role, module, acces: !current }]);
    } catch { fail(); }
    finally { setSaving(''); }
  };

  const getAccess = (role: string, module: string) => habs.find(h => h.role === role && h.module === module)?.acces ?? false;
  const modules = [...new Set(habs.map(h => h.module))];
  // Show the menu's own wording for a module when it has one.
  const moduleLabel = (m: string) => menuItems.find(i => i.module === m)?.label || m;

  const moveItem = async (item: MenuItem, direction: 'up' | 'down') => {
    const group = menuItems.filter(m => m.groupe === item.groupe).sort((a, b) => a.ordre - b.ordre);
    const idx = group.findIndex(m => m.id === item.id);
    const other = group[direction === 'up' ? idx - 1 : idx + 1];
    if (!other) return;
    try {
      await updateMenuOrder([
        { id: item.id, groupe: item.groupe, groupe_ordre: item.groupe_ordre, ordre: other.ordre },
        { id: other.id, groupe: other.groupe, groupe_ordre: other.groupe_ordre, ordre: item.ordre },
      ]);
      void loadData();
    } catch { fail(); }
  };

  const saveItem = async (item: MenuItem, patch: Partial<MenuItem>) => {
    try { await updateMenuItem(item.id, { ...item, ...patch }); void loadData(); }
    catch { fail(); }
  };

  if (loading) return <div className="loading"><div className="spinner"></div></div>;

  const groupedMenu = menuItems.reduce<Record<string, MenuItem[]>>((acc, item) => {
    (acc[item.groupe] ||= []).push(item);
    return acc;
  }, {});

  return (
    <div>
      <nav className="breadcrumb"><a href="/app">{t('common.home')}</a><span className="breadcrumb-separator">/</span><span>{t('perms.crumb')}</span></nav>
      <div className="page-header"><h1 className="page-title">{t('perms.title')}</h1></div>

      <div className="tabs tabs-scroll mb-2" role="tablist">
        {(['permissions', 'menu', 'resume'] as const).map(k => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tab-item ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{t(`perms.tab.${k}`)}</button>
        ))}
      </div>

      {tab === 'permissions' && (
        <div>
          <div className="notification notification-info mb-2"><i className="bi bi-info-circle"></i><span>{t('perms.hint')}</span></div>
          <table className="data-table perm-matrix">
            <thead>
              <tr>
                <th>{t('perms.module')}</th>
                {MATRIX_ROLES.map(r => <th key={r} className="text-center"><span className={`tag ${ROLE_TAG[r]}`}>{t(`roles.${r}`)}</span></th>)}
              </tr>
            </thead>
            <tbody>
              {modules.map(mod => (
                <tr key={mod}>
                  <th scope="row" className="perm-module">{moduleLabel(mod)}</th>
                  {MATRIX_ROLES.map(r => {
                    const isAdmin = r === 'admin';
                    const has = isAdmin || getAccess(r, mod);
                    const label = t(has ? 'perms.revoke' : 'perms.grant', { role: t(`roles.${r}`), module: moduleLabel(mod) });
                    return (
                      <td key={r} className="text-center">
                        <button type="button" className={`perm-toggle ${has ? 'perm-on' : ''}`} role="switch" aria-checked={has}
                          onClick={() => toggleAccess(r, mod, has)} disabled={isAdmin || saving === `${r}-${mod}`}
                          title={isAdmin ? t('perms.admin_always') : label} aria-label={isAdmin ? t('perms.admin_always') : label}>
                          <i className={`bi ${has ? 'bi-check-lg' : 'bi-dash'}`} aria-hidden="true"></i>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'menu' && (
        <div>
          <div className="notification notification-info mb-2"><i className="bi bi-info-circle"></i><span>{t('perms.menu_hint')}</span></div>
          {Object.entries(groupedMenu).sort(([, a], [, b]) => (a[0]?.groupe_ordre || 0) - (b[0]?.groupe_ordre || 0)).map(([groupe, items]) => {
            const sorted = [...items].sort((a, b) => a.ordre - b.ordre);
            return (
              <section key={groupe} className="tile tile-padded mb-2">
                <h2 className="group-heading">{groupe}</h2>
                {sorted.map((item, idx) => (
                  <div key={item.id} className={`menu-row ${item.actif ? '' : 'row-muted'}`}>
                    <div className="menu-move">
                      <button className="btn-icon" onClick={() => moveItem(item, 'up')} disabled={idx === 0} title={t('perms.move_up')} aria-label={`${t('perms.move_up')} ${item.label}`}><i className="bi bi-chevron-up"></i></button>
                      <button className="btn-icon" onClick={() => moveItem(item, 'down')} disabled={idx === sorted.length - 1} title={t('perms.move_down')} aria-label={`${t('perms.move_down')} ${item.label}`}><i className="bi bi-chevron-down"></i></button>
                    </div>
                    <i className={`bi ${item.icon} menu-icon`} aria-hidden="true"></i>
                    <input type="text" className="form-input menu-label" aria-label={t('perms.label_for', { path: item.path })} defaultValue={item.label}
                      onBlur={e => { const v = e.target.value.trim(); if (v && v !== item.label) void saveItem(item, { label: v }); else e.target.value = item.label; }} />
                    <span className="text-muted text-small menu-path">{item.path}</span>
                    <button className="btn-ghost btn-sm" role="switch" aria-checked={item.actif} onClick={() => saveItem(item, { actif: !item.actif })}>
                      {item.actif ? <StatusBadge tone="done">{t('common.active_m')}</StatusBadge> : <StatusBadge tone="cancelled">{t('common.inactive_m')}</StatusBadge>}
                    </button>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}

      {tab === 'resume' && (
        <div className="card-grid">
          {MATRIX_ROLES.map(r => {
            const roleModules = r === 'admin' ? modules : modules.filter(m => getAccess(r, m));
            return (
              <section className="tile tile-padded" key={r}>
                <div className="d-flex align-center gap-1 mb-1">
                  <span className={`tag ${ROLE_TAG[r]}`}>{t(`roles.${r}`)}</span>
                  <span className="text-muted text-small">{t('perms.modules_n', { n: roleModules.length })}</span>
                </div>
                <p className="text-muted text-small">{t(`roles.${r}.desc`)}</p>
                <ul className="perm-list">{roleModules.map(m => <li key={m}>{moduleLabel(m)}</li>)}</ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
