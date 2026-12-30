import { onceForSession } from '../lib/onceForSession';
import { NavLink, useNavigate } from 'react-router-dom';
import { Fragment, useContext, useEffect, useRef, useState } from 'react';
import { AuthContext } from '../App';
import { getMyHabilitations, getMenuConfig, getStockAlerts } from '../services/api';
import { useSnackbar } from './Snackbar';
import PatientSearch from './PatientSearch';
import LocaleSelector from './LocaleSelector';
import FacilitySelector from './FacilitySelector';
import { useBranding } from './BrandingProvider';
import OnboardingWizard from './OnboardingWizard';
import NotificationsBell from './NotificationsBell';
import MentionHandleDialog from './MentionHandleDialog';
import { useTranslation } from '../i18n';
import { menuLabel } from './menuLabel';

// Server-seeded menu groups arrive in French (the seed language). We map them
// to translation keys here so the sidebar still localises even though the
// database itself isn't translated.
const GROUP_KEY: Record<string, string> = {
  'Accueil': 'menu.group.home',
  'Clinique': 'menu.group.clinical',
  'Administration': 'menu.group.admin',
};


interface MenuItemDB {
  id: number; groupe: string; groupe_ordre: number; module: string;
  label: string; icon: string; path: string; ordre: number;
  // Prisma camelCase passes straight through the API layer — accept both
  // shapes so a future renaming/refactor doesn't silently break the menu.
  parentModule?: string | null;
  parent_module?: string | null;
}

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout, impersonating, stopImpersonate } = useContext(AuthContext);
  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const { branding } = useBranding();
  const { t, locale } = useTranslation();
  const [menuGroups, setMenuGroups] = useState<Array<{ label: string; items: MenuItemDB[] }>>([]);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showHandleDialog, setShowHandleDialog] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!userMenuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [userMenuOpen]);

  // Onboarding state is now per-admin in the DB (User.onboardingDismissedAt).
  // The wizard auto-pops if:
  //   - user is admin
  //   - the establishment still has its default name
  //   - the admin has never dismissed it, OR last dismissal is older than 7 days
  // The banner stays visible regardless of dismissal until the data is actually
  // filled in — it's the persistent re-entry point.
  const ONBOARDING_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
  const establishmentLooksDefault = branding.nom_etablissement === 'Hospital ERP' || branding.nom_etablissement === '';
  const dismissedAt = user?.onboarding_dismissed_at ? new Date(user.onboarding_dismissed_at).getTime() : 0;
  const recentlyDismissed = dismissedAt > 0 && (Date.now() - dismissedAt) < ONBOARDING_COOLDOWN_MS;
  const needsOnboarding = user?.role === 'admin' && establishmentLooksDefault && !recentlyDismissed;

  useEffect(() => {
    if (needsOnboarding) setShowOnboarding(true);
  }, [needsOnboarding]);

  useEffect(() => {
    if (user) {
      loadMenu();
      checkStockAlerts();
    }
  }, [user]);

  const checkStockAlerts = async () => {
    try {
      // Once per login: the effect can run twice and the user object can be
      // refreshed, which stacked identical warnings over the page.
      if (!onceForSession('stock-alert', user?.id)) return;
      const { data } = await getStockAlerts();
      if (Array.isArray(data) && data.length > 0) {
        showSnackbar(t(data.length > 1 ? 'shell.low_stock.other' : 'shell.low_stock.one', { n: data.length }), 'warning', 8000);
      }
    } catch { /* ignore if endpoint not available */ }
  };

  const loadMenu = async () => {
    try {
      const [habRes, menuRes] = await Promise.all([getMyHabilitations(), getMenuConfig()]);
      const allowedModules: string[] = habRes.data;
      const allItems: MenuItemDB[] = menuRes.data;

      // Filter by habilitations (admin sees all)
      const filtered = user?.role === 'admin' ? allItems : allItems.filter(i => allowedModules.includes(i.module));

      // Group by groupe
      const groups: Record<string, MenuItemDB[]> = {};
      const groupOrder: Record<string, number> = {};
      for (const item of filtered) {
        if (!groups[item.groupe]) { groups[item.groupe] = []; groupOrder[item.groupe] = item.groupe_ordre; }
        groups[item.groupe].push(item);
      }

      const sorted = Object.entries(groups)
        .sort(([a], [b]) => (groupOrder[a] || 0) - (groupOrder[b] || 0))
        .map(([label, items]) => ({ label, items: items.sort((a, b) => a.ordre - b.ordre) }));

      setMenuGroups(sorted);
    } catch (err) {
      console.error('Failed to load menu:', err);
    }
  };

  const handleLogout = () => { logout(); navigate('/login'); };

  // Tiroir de navigation mobile. Fermé par défaut ; ouvert via le hamburger,
  // refermé au clic sur un lien ou sur le voile.
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Banner stays visible whenever the establishment is unconfigured AND the
  // wizard isn't currently open — gives admins a way back into the wizard
  // even after a dismissal.
  const onboardingPending = user?.role === 'admin' && establishmentLooksDefault && !showOnboarding;

  return (
    <>
      {showOnboarding && <OnboardingWizard onClose={() => setShowOnboarding(false)} />}
      {showHandleDialog && <MentionHandleDialog onClose={() => setShowHandleDialog(false)} />}

      {impersonating && (
        <div className="impersonate-banner">
          <i className="bi bi-eye"></i>
          <span className="impersonate-banner-text">{t('shell.viewing_as')} <strong>{user?.prenom} {user?.nom}</strong> ({user?.role})</span>
          <button onClick={stopImpersonate} className="banner-action">← {t('shell.back_to_admin')}</button>
        </div>
      )}

      <header className="header" style={impersonating ? { top: '36px' } : {}}>
        <button className="menu-toggle" onClick={() => setSidebarOpen(o => !o)} aria-label={t('shell.menu')} title={t('shell.menu')}>
          <i className="bi bi-list"></i>
        </button>
        <div className="header-logo">
          {branding.logo_url
            ? <img src={branding.logo_url} alt="" style={{ height: '24px', width: 'auto', objectFit: 'contain' }} />
            : <i className="bi bi-hospital"></i>}
          <span>{branding.nom_etablissement}</span>
        </div>
        <PatientSearch />
        <div className="header-actions">
          <LocaleSelector />
          <button title={t('chat.title')} onClick={() => navigate('/app/chat')}><i className="bi bi-chat-dots"></i></button>
          <NotificationsBell />
          <div ref={userMenuRef} style={{ position: 'relative' }}>
            <div className="header-user" onClick={() => setUserMenuOpen(o => !o)} style={{ cursor: 'pointer' }} title={`@${user?.mention_handle || user?.username}`}>
              <i className="bi bi-person-circle"></i>
              <span>{user?.prenom} {user?.nom}</span>
              {user?.mention_handle && <span className="header-user-handle">@{user.mention_handle}</span>}
              <i className="bi bi-chevron-down header-user-chevron"></i>
            </div>
            {userMenuOpen && (
              <div className="user-menu">
                <div className="user-menu-head">
                  <div className="user-menu-name">{user?.prenom} {user?.nom}</div>
                  <div className="user-menu-sub">@{user?.mention_handle || user?.username} · {user?.role}</div>
                </div>
                <button onClick={() => { setUserMenuOpen(false); navigate('/app/profil'); }} className="user-menu-item">
                  <i className="bi bi-person-circle"></i> Mon profil
                </button>
                <button onClick={() => { setUserMenuOpen(false); setShowHandleDialog(true); }} className="user-menu-item">
                  <i className="bi bi-at"></i> Mon @-handle
                </button>
                <button onClick={() => { setUserMenuOpen(false); navigate('/change-password'); }} className="user-menu-item">
                  <i className="bi bi-shield-lock"></i> Changer le mot de passe
                </button>
                <div style={{ borderTop: '1px solid var(--cds-ui-03)' }}>
                  <button onClick={() => { setUserMenuOpen(false); handleLogout(); }} className="user-menu-item user-menu-item-danger">
                    <i className="bi bi-box-arrow-right"></i> {t('auth.logout')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {sidebarOpen && <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} />}

      <nav
        className={`sidebar ${sidebarOpen ? 'open' : ''}`}
        style={impersonating ? { top: `calc(var(--cds-header-height) + 36px)` } : {}}
        onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setSidebarOpen(false); }}
      >
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {menuGroups.map((group, gi) => {
            // Build the parent → children index for this group. An item with
            // parent_module (either camel or snake from the API) renders
            // indented right under its parent instead of as a sibling.
            const childrenByParent = new Map<string, MenuItemDB[]>();
            for (const item of group.items) {
              const parent = item.parentModule ?? item.parent_module ?? null;
              if (parent) {
                if (!childrenByParent.has(parent)) childrenByParent.set(parent, []);
                childrenByParent.get(parent)!.push(item);
              }
            }
            const topLevel = group.items.filter(i => !(i.parentModule ?? i.parent_module));

            return (
              <div className="sidebar-group" key={gi}>
                <div className="sidebar-group-label">{GROUP_KEY[group.label] ? t(GROUP_KEY[group.label]) : group.label}</div>
                {topLevel.map(item => {
                  const children = childrenByParent.get(item.module) ?? [];
                  return (
                    <div key={item.path}>
                      <NavLink to={item.path} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} end={item.path === '/app'}>
                        <i className={`bi ${item.icon}`}></i>{menuLabel(item.module, item.label)}
                      </NavLink>
                      {children.map(child => (
                        <NavLink
                          key={child.path}
                          to={child.path}
                          className={({ isActive }) => `nav-link nav-link-nested ${isActive ? 'active' : ''}`}
                        >
                          <i className={`bi ${child.icon}`}></i>{menuLabel(child.module, child.label)}
                        </NavLink>
                      ))}
                    </div>
                  );
                })}
                {gi < menuGroups.length - 1 && <div className="sidebar-divider"></div>}
              </div>
            );
          })}
        </div>
        <div className="sidebar-footer">
          <FacilitySelector />
          <div className="user-info"><div>{user?.prenom} {user?.nom}</div><div><span className="tag tag-blue">{user?.role}</span></div></div>
          <button className="btn-secondary w-100 text-xs" onClick={handleLogout}><i className="bi bi-box-arrow-right"></i> {t('auth.logout')}</button>
        </div>
      </nav>

      <main className="main-content" style={impersonating ? { marginTop: `calc(var(--cds-header-height) + 36px)` } : {}}>
        {onboardingPending && (
          <div className="notification notification-info setup-banner">
            <span><i className="bi bi-info-circle me-2"></i>{t('shell.setup_pending')}</span>
            <button onClick={() => setShowOnboarding(true)} className="btn-primary btn-sm">{t('shell.setup_now')}</button>
          </div>
        )}
        {/* Keyed by language: the page remounts on a switch, so dates and
            labels in components that do not subscribe to it redraw too. */}
        <Fragment key={locale}>{children}</Fragment>
      </main>
    </>
  );
}